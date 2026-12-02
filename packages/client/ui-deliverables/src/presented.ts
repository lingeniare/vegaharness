/** Validate declared workspace paths and address their native-open actions. */
import type { PresentedFile, PresentedFileCapture } from '@deepseek-ai/dsh-tool-present/types'
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'

/** Authenticated POST route for opening a workspace file on the Host desktop. */
export const PRESENT_OPEN_PATH = '/api/present.open'

/** Authenticated desktop availability and destination metadata. */
export const PRESENT_HOST_PATH = '/api/present.host'

/** Authenticated GET route streaming one declared file's captured contents. */
export const PRESENT_CAPTURE_PATH = '/api/present.capture'

/**
 * Browser-relative form of {@link PRESENT_OPEN_PATH}; see
 * .agents/notes/implemented/architecture/2026-09-14-web-document-relative-app-routes.md.
 */
export const PRESENT_OPEN_ROUTE = PRESENT_OPEN_PATH.slice(1)

/** Browser-relative form of {@link PRESENT_HOST_PATH}. */
export const PRESENT_HOST_ROUTE = PRESENT_HOST_PATH.slice(1)

/** Browser-relative form of {@link PRESENT_CAPTURE_PATH}. */
export const PRESENT_CAPTURE_ROUTE = PRESENT_CAPTURE_PATH.slice(1)

/** Native file action selected by an explicit user gesture. */
export type PresentedAction = 'open' | 'reveal'

/** Serving Host information; file-manager names never derive from the browser's OS. */
export interface PresentedHost {
  name: string
  available: boolean
  fileManager: 'finder' | 'explorer' | 'directory' | null
}

/**
 * Validate desktop metadata received over HTTP.
 * @param value - decoded response.
 * @returns whether all displayed and actionable fields are supported.
 */
export function isPresentedHost(value: unknown): value is PresentedHost {
  if (typeof value !== 'object' || value === null) return false
  const host = value as Record<string, unknown>
  return typeof host.name === 'string' && typeof host.available === 'boolean'
    && (host.fileManager === null || host.fileManager === 'finder'
      || host.fileManager === 'explorer' || host.fileManager === 'directory')
}

/**
 * Validate a verbatim file reference read from a Session log.
 * @param value - decoded durable data.
 * @returns whether the reference carries an id, a leaf name, and a byte length.
 */
export function isFileAttachmentRef(value: unknown): value is FileAttachmentRef {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { attachmentId, name, bytes } = value as Record<string, unknown>
  return typeof attachmentId === 'string' && attachmentId.length > 0
    && typeof name === 'string' && name.length > 0
    && Number.isSafeInteger(bytes) && (bytes as number) >= 0
}

/**
 * Validate a declaration capture read from a Session log.
 * @param value - decoded durable data.
 * @returns whether the capture is a stored reference or an oversized note.
 */
export function isPresentedFileCapture(value: unknown): value is PresentedFileCapture {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { kind, attachment, bytes } = value as Record<string, unknown>
  if (kind === 'stored') return isFileAttachmentRef(attachment)
  if (kind === 'oversized') return bytes === undefined || Number.isSafeInteger(bytes) && (bytes as number) >= 0
  return false
}

/**
 * Validate a file declaration read from a Session log.
 * @param value - decoded durable data.
 * @returns whether the declaration contains a path and optional description.
 */
export function isPresentedFile(value: unknown): value is PresentedFile {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { path, description } = value as Record<string, unknown>
  return typeof path === 'string' && path.trim().length > 0
    && (description === undefined || typeof description === 'string')
}

/**
 * A file declaration with a capture that failed validation keeps the
 * declaration and drops the capture, so a capture shape written by a newer
 * Host never hides the delivery itself.
 * @param file - validated declaration read from a Session log.
 * @returns the declaration with only a valid capture retained.
 */
export function presentedFileWithValidCapture(file: PresentedFile): PresentedFile {
  const { capture } = file
  if (capture === undefined) return file
  return isPresentedFileCapture(capture)
    ? file
    : { path: file.path, ...file.description === undefined ? {} : { description: file.description } }
}

/**
 * Build authenticated coordinates for a declared file.
 * @param sessionId - owning Session.
 * @param seq - deliverables/presented event sequence.
 * @param index - original index in the event's files array.
 * @returns document-relative file action route.
 */
export function presentedFileUrl(sessionId: SessionId, seq: number, index: number): string {
  return `${PRESENT_OPEN_ROUTE}?${new URLSearchParams({ sessionId, seq: String(seq), index: String(index) })}`
}

/**
 * Build authenticated coordinates for downloading one declared file's captured contents.
 * @param sessionId - owning Session.
 * @param seq - deliverables/presented event sequence.
 * @param index - original index in the event's files array.
 * @returns document-relative capture route.
 */
export function presentedCaptureUrl(sessionId: SessionId, seq: number, index: number): string {
  return `${PRESENT_CAPTURE_ROUTE}?${new URLSearchParams({ sessionId, seq: String(seq), index: String(index) })}`
}

/**
 * Validate a delivery event before reading its turn or file declarations.
 * @param value - decoded durable event data.
 * @returns whether the event identifies a turn, call, and file list.
 */
export function isPresentedData(value: unknown): value is { turn: number; callId: ToolCallId; files: unknown[] } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const { turn, callId, files } = value as Record<string, unknown>
  return typeof turn === 'number' && Number.isSafeInteger(turn) && turn >= 1
    && typeof callId === 'string' && callId.length > 0 && Array.isArray(files)
}

/**
 * Trailing path segment, the part that identifies the file at a glance.
 * @param path - Slash- or backslash-separated path.
 * @returns The final segment, or the whole string when separator-free.
 */
export function basename(path: string): string {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return at === -1 ? path : path.slice(at + 1)
}
