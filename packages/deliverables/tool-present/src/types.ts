/** Durable file deliveries produced by the present tool. */
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import type { FileAttachmentRef } from '@deepseek-ai/dsh-attachment/types'

/**
 * The content capture of one presented file, taken through the Session
 * filesystem when the tool ran. Absent on a deployment without verbatim file
 * storage and on deliveries recorded before capture existed.
 */
export type PresentedFileCapture =
  /** Verbatim bytes committed to the durable attachment store, named by the reference's sanitized leaf name. */
  | { kind: 'stored'; attachment: FileAttachmentRef }
  /** The file exceeded the plugin's capture byte cap; its contents were not copied. `bytes` is the observed size when known. */
  | { kind: 'oversized'; bytes?: number }

/** A declared filesystem file whose current contents remain at its source path,
 * with the durable capture taken at declaration time when the deployment stores files. */
export interface PresentedFile {
  /** Original absolute path or path relative to the Session working directory. */
  path: string
  /** Optional description supplied by the model. */
  description?: string
  /** The content capture taken at declaration time; absent when no capture exists. */
  capture?: PresentedFileCapture
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Declared filesystem files from a successful final present result, including nested calls. */
    'deliverables/presented': { turn: number; callId: ToolCallId; files: PresentedFile[] }
  }
}
