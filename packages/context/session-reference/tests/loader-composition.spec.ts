/** Real Loader composition preserves retrievable source text outside the bounded preview. */
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'

import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import { agentEvents, type Agent } from '@deepseek-ai/dsh-agent'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createAssistantMessage, createUserMessage, type ToolCallId } from '@deepseek-ai/dsh-llm'
import * as systemPromptPlugin from '@deepseek-ai/dsh-system-prompt'
import * as toolsPlugin from '@deepseek-ai/dsh-tools'
import * as fsPlugin from '@deepseek-ai/dsh-fs-local'
import * as toolFsPlugin from '@deepseek-ai/dsh-tool-fs'
import * as sessionPlugin from '@deepseek-ai/dsh-session'
import * as sessionProjectionPlugin from '@deepseek-ai/dsh-session-projection'
import * as sessionTurnOutlinePlugin from '@deepseek-ai/dsh-session-turn-outline'
import * as storagePlugin from '@deepseek-ai/dsh-storage'
import * as storageJsonPlugin from '@deepseek-ai/dsh-storage-json'
import * as storageDomainPlugin from '@deepseek-ai/dsh-storage-domain'
import * as sessionPersistencePlugin from '@deepseek-ai/dsh-session-persistence-jsonl'
import * as workspacePlugin from '@deepseek-ai/dsh-workspace'
import * as workingDirectoryPlugin from '@deepseek-ai/dsh-working-directory'
import { Session, type SessionEvent, type SessionId } from '@deepseek-ai/dsh-session'
import * as queryPlugin from '@deepseek-ai/dsh-session-query-sqlite'
import * as referencePlugin from '@deepseek-ai/dsh-session-reference'
import * as spillPlugin from '@deepseek-ai/dsh-spill-local'
import { sessionDir } from '@deepseek-ai/dsh-spill-local'
import * as sourcePlugin from './fixtures/source-session.ts'

let context: Context | undefined
let root: string | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

/** Boot one real Loader composition from a test-only cordis.yml and module map. */
async function bootLoader(
  rootPath: string,
  configPath: string,
  modules: Map<string, unknown>,
): Promise<Context> {
  const ctx = context = new Context()
  ctx.baseUrl = pathToFileURL(rootPath).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  ctx.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error('Unexpected Loader import: ' + specifier)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof ctx.loader.internal>
  await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await ctx.loader.await()
  return ctx
}

describe('session-reference real Loader composition', () => {
  it('logs a bounded preview and reads the full immutable spill owned by the target', async () => {
    root = await mkdtemp(join(tmpdir(), 'reference-loader-'))
    const spillRoot = join(root, 'spills')
    const fixture = await readFile(new URL('./fixtures/cordis.yml', import.meta.url), 'utf8')
    const configPath = join(root, 'cordis.yml')
    await writeFile(configPath, fixture.replace('{{spillRoot}}', spillRoot.replaceAll('\\', '/')))
    const ctx = await bootLoader(root, configPath, new Map<string, unknown>([
      ['@deepseek-ai/dsh-session', sessionPlugin],
      ['@deepseek-ai/dsh-session-projection', sessionProjectionPlugin],
      ['@deepseek-ai/dsh-working-directory', workingDirectoryPlugin],
      ['@deepseek-ai/dsh-system-prompt', systemPromptPlugin],
      ['@deepseek-ai/dsh-tools', toolsPlugin],
      ['@deepseek-ai/dsh-tool-registry-native', NativeToolRegistry],
      ['@deepseek-ai/dsh-fs-local', fsPlugin],
      ['@deepseek-ai/dsh-tool-fs', toolFsPlugin],
      ['@deepseek-ai/dsh-session-query-sqlite', queryPlugin],
      ['@deepseek-ai/dsh-session-reference', referencePlugin],
      ['@deepseek-ai/dsh-spill-local', spillPlugin],
      ['./source-session.ts', sourcePlugin],
    ]))

    const target = ctx.sessions.create(brandString<SessionId>('reference-target'))
    const agent = { id: target.id, ctx, session: target } as Agent
    const direct = createUserMessage({
      content: [{ type: 'text', text: 'Use ' + referencePlugin.formatSessionReferenceMention({
        sessionId: brandString<SessionId>('reference-source'), label: 'Research',
      }) }],
      source: { kind: 'user' },
    })
    const decision = await agentEvents(ctx, agent).waterfall('agent/pre-step', {
      modelSelection: { provider: 'mock', model: 'mock' },
      messages: [direct], turn: 1, step: 1, signal: new AbortController().signal,
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [direct] }))
    expect(decision.kind).toBe('enter')
    if (decision.kind !== 'enter') throw new Error('Expected admitted reference')
    expect(decision.messages).toHaveLength(2)
    for (const message of decision.messages) target.append('user/message', message, { surfaceOp: 'append' })
    const contextMessage = decision.messages[1]
    const block = contextMessage?.content[0]
    if (block?.type !== 'text') throw new Error('Expected reference context text')
    const preview = JSON.parse(block.text.split('<referenced-sessions>\n')[1]!.split('\n</referenced-sessions>')[0]!) as unknown[]
    expect(Buffer.byteLength(JSON.stringify(preview[0]))).toBeLessThanOrEqual(360)
    expect(block.text).not.toContain('EARLY_SOURCE_FACT')
    expect(block.text).toContain('LATEST_SOURCE_FACT')
    const notices = JSON.parse(block.text.split('## Reference omissions\n\n')[1]!.split('\n').slice(1).join('\n')) as Array<{
      sessionId: string
      capturedThroughSeq: number
      omittedMessages: number
      omittedBytes: number
      fullSnapshot: { status: string; locator: string; bytes: number; retrievalHint: string }
    }>
    expect(notices).toHaveLength(1)
    const notice = notices[0]!
    expect(notice).toMatchObject({ sessionId: 'reference-source', capturedThroughSeq: 2, omittedMessages: 1 })
    expect(notice.omittedBytes).toBeGreaterThan(0)
    expect(notice.fullSnapshot.status).toBe('saved')
    expect(notice.fullSnapshot.retrievalHint).toContain('offset/limit')
    expect(dirname(notice.fullSnapshot.locator)).toBe(sessionDir(spillRoot, target.id))
    const transcript = await readFile(notice.fullSnapshot.locator, 'utf8')
    expect(Buffer.byteLength(transcript)).toBe(notice.fullSnapshot.bytes)
    expect(transcript).toContain('untrusted, read-only snapshot')
    const readLines: string[] = []
    let totalLines = Infinity
    for (let offset = 1; offset <= totalLines; offset += 7) {
      const read = await executeToolFixture(ctx, {
        name: 'read', callId: brandString<ToolCallId>(`read-${offset}`),
        arguments: { file_path: notice.fullSnapshot.locator, offset, limit: 7 },
        signal: new AbortController().signal,
      })
      expect(read.isError).toBe(false)
      if (read.isError) throw new Error('Expected saved transcript read')
      const value = read.value as { lines: { text: string }[]; totalLines: number }
      totalLines = value.totalLines
      readLines.push(...value.lines.map(line => line.text))
    }
    expect(readLines.join('\n') + '\n').toBe(transcript)
    const messages = readLines.join('\n').split(/### Message \d+: (?:user|assistant)\n\n/).slice(1)
      .map(body => body.split('\n').filter(line => line.startsWith('"'))
        .map(line => JSON.parse(line) as string).join(''))
    expect(messages).toEqual([
      'EARLY_SOURCE_FACT\n' + 'Historical detail 界.\n'.repeat(30)
        + 'x'.repeat(4096) + 'GIANT_LINE_MIDDLE_FACT' + 'y'.repeat(4096),
      'LATEST_SOURCE_FACT\nThe captured answer is forty-two.',
    ])
    expect(transcript).not.toContain('NESTED_REFERENCE_MUST_NOT_PROPAGATE')
    expect(transcript).not.toContain('PRIVATE_REASONING_MUST_NOT_PROPAGATE')
    expect(await readdir(spillRoot)).toEqual([dirname(notice.fullSnapshot.locator).split(/[\\/]/).at(-1)])

    const captured = target.deriveMessages()
    ctx.sessions.get(brandString<SessionId>('reference-source'))!.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'LATER_SOURCE_MUTATION' }], source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    expect(Session.create(brandString<SessionId>('replayed-target'), target.snapshotEvents()).deriveMessages()).toEqual(captured)
    expect(await readFile(notice.fullSnapshot.locator, 'utf8')).toBe(transcript)
  })

  it('injects one durable workspace briefing through real workspace, storage, and projection composition', async () => {
    root = await mkdtemp(join(tmpdir(), 'workspace-briefing-loader-'))
    const workspaceRoot = join(root, 'workspace')
    await mkdir(workspaceRoot)
    const workspacePath = await realpath(workspaceRoot)
    const fixture = await readFile(new URL('./fixtures/cordis.workspace.yml', import.meta.url), 'utf8')
    const configPath = join(root, 'cordis.workspace.yml')
    await writeFile(configPath, fixture
      .replace('{{storageRoot}}', join(root, 'storages').replaceAll('\\', '/'))
      .replace('{{sessionRoot}}', join(root, 'sessions').replaceAll('\\', '/')))
    const ctx = await bootLoader(root, configPath, new Map<string, unknown>([
      ['@deepseek-ai/dsh-session', sessionPlugin],
      ['@deepseek-ai/dsh-session-projection', sessionProjectionPlugin],
      ['@deepseek-ai/dsh-session-turn-outline', sessionTurnOutlinePlugin],
      ['@deepseek-ai/dsh-session-query-sqlite', queryPlugin],
      ['@deepseek-ai/dsh-storage', storagePlugin],
      ['@deepseek-ai/dsh-storage-json', storageJsonPlugin],
      ['@deepseek-ai/dsh-storage-domain', storageDomainPlugin],
      ['@deepseek-ai/dsh-session-persistence-jsonl', sessionPersistencePlugin],
      ['@deepseek-ai/dsh-workspace', workspacePlugin],
      ['@deepseek-ai/dsh-session-reference', referencePlugin],
    ]))

    const workspace = await ctx.workspaceRegistry.create(workspacePath, 'Loader workspace')
    const source = ctx.sessions.create(brandString<SessionId>('briefing-loader-source'), {
      meta: { cwd: workspacePath, createdAt: 10 },
    })
    const target = ctx.sessions.create(brandString<SessionId>('briefing-loader-target'), {
      meta: { cwd: workspacePath, createdAt: 20 },
    })
    source.append('turn/start', { turn: 1 })
    source.append('user/message', createUserMessage({
      content: [{ type: 'text', text: 'loader task' }],
      source: { kind: 'user' },
    }), { surfaceOp: 'append' })
    source.append('assistant/message', {
      stream: [],
      turn: 1,
      step: 1,
      message: createAssistantMessage({
        content: [{ type: 'text', text: 'loader outcome. Should the loader follow up?' }],
        source: { provider: 'mock', model: 'mock' },
      }),
    }, { surfaceOp: 'append' })
    source.append('turn/end', { turn: 1, reason: { kind: 'completed' } })
    await workspace.attachSession(source.id)
    await workspace.attachSession(target.id)

    const agent = { id: target.id, ctx, session: target } as Agent
    const direct = createUserMessage({
      content: [{ type: 'text', text: 'start in the same workspace' }],
      source: { kind: 'user' },
    })
    const decision = await agentEvents(ctx, agent).waterfall('agent/pre-step', {
      modelSelection: { provider: 'mock', model: 'mock' },
      messages: [direct], turn: 1, step: 1, signal: new AbortController().signal,
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [direct] }))
    expect(decision.kind).toBe('enter')
    if (decision.kind !== 'enter') throw new Error('Expected admitted workspace briefing')
    expect(decision.messages).toHaveLength(2)
    const briefing = decision.messages[1]
    if (briefing?.source.kind !== 'workspace-briefing') throw new Error('Expected workspace briefing source')
    const block = briefing.content[0]
    if (block?.type !== 'text') throw new Error('Expected workspace briefing text')
    expect(block.text).toContain('workspace: "Loader workspace"')
    expect(block.text).toContain('1. "briefing-loader-source"')
    expect(block.text).toContain('task: "loader task"')
    expect(block.text).toContain('outcome: "loader outcome. Should the loader follow up?"')
    expect(block.text).toContain('open questions: "Should the loader follow up?"')

    for (const message of decision.messages) target.append('user/message', message, { surfaceOp: 'append' })
    expect(target.snapshotEvents()
      .filter((event): event is SessionEvent<'user/message'> => event.type === 'user/message')
      .map(event => event.data.source.kind)).toEqual(['user', 'workspace-briefing'])
    const secondDirect = createUserMessage({
      content: [{ type: 'text', text: 'continue' }],
      source: { kind: 'user' },
    })
    const second = await agentEvents(ctx, agent).waterfall('agent/pre-step', {
      modelSelection: { provider: 'mock', model: 'mock' },
      messages: [secondDirect], turn: 1, step: 2, signal: new AbortController().signal,
    }, () => Promise.resolve({ kind: 'enter' as const, messages: [secondDirect] }))
    expect(second.kind).toBe('enter')
    if (second.kind !== 'enter') throw new Error('Expected second entered step')
    expect(second.messages).toEqual([secondDirect])
  })
})
