/** Scoped tool that declares filesystem deliveries in their owning Session. */
import type {} from '@deepseek-ai/dsh-working-directory'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { FsError, type FsTarget } from '@deepseek-ai/dsh-fs'
import { isAttachmentError, type AttachmentStore } from '@deepseek-ai/dsh-attachment'
import { ToolArgsError, ToolContextUnavailableError, defineTool, type ToolExecution } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-agent'
import type { Session } from '@deepseek-ai/dsh-session'
import type { PresentedFile, PresentedFileCapture } from './types.ts'

/** Stable Loader identity. */
export const name = 'tool-present'

/** Per-call delivery limit and capture byte cap. */
export interface Config {
  /** Maximum number of files in one call. */
  maxFiles: number
  /**
   * Inclusive byte cap on one file's captured copy. A larger file is still
   * declared; its event entry records an oversized capture note instead of
   * content. Keeps the durable store and the export archive bounded.
   */
  maxFileBytes: number
}

/** Validated delivery limit. */
export const Config: z<Config> = z.object({
  maxFiles: z.number().default(8),
  maxFileBytes: z.number().default(32 * 1024 * 1024),
})

/** Services used by the scoped delivery tool. */
export const inject = ['tools', 'fs', 'agents', 'workingDirectory']

/** Trailing path segment of one presented path, the display name its captured copy is stored under. */
function leafName(path: string): string {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return at === -1 ? path : path.slice(at + 1)
}

/**
 * Copy one declared file's bytes into the durable attachment store, reading
 * through the same `ctx.fs` capability the filesystem tools use so capture
 * never reaches a file they could not read. A file whose metadata already
 * reports it beyond the byte cap is not read; a file discovered beyond the
 * cap during the read records the note without a size, since its real size
 * is then unknown.
 * @param ctx - host context carrying the optional attachment store.
 * @param target - the resolved presented file.
 * @param size - the file's observed byte size when metadata reported one.
 * @param maxFileBytes - inclusive byte cap on the captured copy.
 * @param signal - tool execution cancellation.
 * @param unsupported - shared capability note flipped when the mounted store cannot hold verbatim files.
 * @returns the capture for the file's event entry, or undefined when the deployment stores no files.
 * @throws filesystem read failures other than the byte cap, and storage failures of a store that accepts files.
 */
async function captureContents(
  ctx: Context,
  target: FsTarget,
  size: number | undefined,
  maxFileBytes: number,
  signal: AbortSignal,
  unsupported: { store: boolean },
): Promise<PresentedFileCapture | undefined> {
  if (unsupported.store) return undefined
  const attachments: AttachmentStore | undefined = ctx.get('attachments')
  if (attachments === undefined) return undefined
  if (size !== undefined && size > maxFileBytes) return { kind: 'oversized', bytes: size }
  const path = ctx.fs.processPath(target)
  let data: Uint8Array
  try {
    data = await ctx.fs.readBytes(target, signal, maxFileBytes)
  } catch (error: unknown) {
    if (error instanceof FsError && error.code === 'FS_TOO_LARGE') return { kind: 'oversized' }
    throw error
  }
  try {
    const attachment = await attachments.saveFile({ data, name: leafName(path) })
    return { kind: 'stored', attachment }
  } catch (error: unknown) {
    // A store without verbatim file storage is a deployment fact, probed once here.
    if (isAttachmentError(error) && error.code === 'ATTACHMENT_FILES_UNSUPPORTED') {
      unsupported.store = true
      return undefined
    }
    throw error
  }
}

/**
 * Register present with durable file references in its tool result.
 * @param ctx - agent-scoped services.
 * @param config - maximum files per call and the capture byte cap.
 */
export function apply(ctx: Context, config: Config): void {
  if (!Number.isSafeInteger(config.maxFiles) || config.maxFiles < 1) {
    throw new Error('present requires a positive integer maxFiles')
  }
  if (!Number.isSafeInteger(config.maxFileBytes) || config.maxFileBytes < 1) {
    throw new Error('present requires a positive integer maxFileBytes')
  }
  const unsupported = { store: false }
  const pending = new WeakMap<ToolExecution, { session: Session; turn: number; files: PresentedFile[] }>()
  ctx.tools.register(defineTool({
    name: 'present',
    description: 'Declare existing files as final deliverables for the user. '
      + 'Hosts may show presented files only after your turn ends, so call it once the files are final. '
      + 'If the user needs to review files earlier, such as before a tool call that waits for their answer, link them in your message instead. '
      + 'Use it when the user needs a separate file, especially Office documents, spreadsheets, and slide decks; '
      + 'prefer your final response when that suffices. The user opens the files at their current paths.',
    parameters: {
      files: {
        type: 'array', required: true,
        // 4 is the recommended per-call count; `maxFiles` is the enforced ceiling above it.
        description: 'Usually the 1-2 most important deliverables; at most 4 per call.',
        items: {
          type: 'object', additionalProperties: false,
          properties: {
            path: { type: 'string', required: true, description: 'Path of an existing regular file. Relative paths use the Session working directory.' },
            description: { type: 'string', description: 'Brief description for the user.' },
          },
        },
      },
    },
    output: {
      schema: {
        type: 'object', additionalProperties: false,
        properties: {
          turn: { type: 'integer', required: true },
          files: {
            type: 'array', required: true,
            items: {
              type: 'object', additionalProperties: false,
              properties: {
                path: { type: 'string', required: true },
                description: { type: 'string' },
              },
            },
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.files.map(file => `Presented ${file.path}`).join('\n') }],
    },
    async execute(args, exec) {
      if (exec.agent === undefined) throw new ToolContextUnavailableError('present requires an agent Session')
      const boundary = ctx.agents.turnBoundaryOf(exec.agent.session)
      if (boundary.openTurnStartSeq === null) throw new ToolContextUnavailableError('present requires an open turn')
      if (args.files.length === 0 || args.files.length > config.maxFiles) throw new ToolArgsError([`present accepts 1 to ${config.maxFiles} files`])
      const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      const options = { cwd, signal: exec.signal }
      const validated: { file: PresentedFile; target: FsTarget; size: number | undefined }[] = []
      for (const file of args.files) {
        if (file.path.trim().length === 0) throw new ToolArgsError(['present requires a non-empty file path'])
        const entry = await ctx.fs.lstat(file.path, { cwd }, exec.signal)
        if (entry !== undefined && entry.type !== 'file') throw new FsError(`Cannot present ${file.path}: not a regular file`, 'FS_NOT_REGULAR_FILE')
        const target = await ctx.fs.resolve(file.path, options)
        const info = await ctx.fs.stat(target, exec.signal)
        if (info === undefined) throw new FsError(`Cannot present ${file.path}: file not found. Check the path, create the file if needed, and retry.`, 'FS_NOT_FOUND')
        if (info.type !== 'file') throw new FsError(`Cannot present ${file.path}: not a regular file`, 'FS_NOT_REGULAR_FILE')
        validated.push({ file: { ...file, path: ctx.fs.processPath(target) }, target, size: info.size })
      }
      // Validation is all-or-nothing before any capture; the model-facing result keeps
      // the capture-free shape while the durable event carries the copies.
      const delivered: PresentedFile[] = []
      for (const { file, target, size } of validated) {
        const capture = await captureContents(ctx, target, size, config.maxFileBytes, exec.signal, unsupported)
        delivered.push(capture === undefined ? file : { ...file, capture })
      }
      exec.signal.throwIfAborted()
      pending.set(exec, { session: exec.agent.session, turn: boundary.lastTurn, files: delivered })
      return { turn: boundary.lastTurn, files: validated.map(entry => entry.file) }
    },
  }))
  ctx.on('tools/result', (exec, result) => {
    const delivery = pending.get(exec)
    pending.delete(exec)
    if (delivery === undefined || result.isError) return
    const { session, turn, files } = delivery
    session.append('deliverables/presented', {
      turn, callId: exec.callId, files,
    })
  })
}
