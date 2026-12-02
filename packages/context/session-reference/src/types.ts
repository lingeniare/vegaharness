/**
 * Public session-reference request, candidate, and preparation records.
 * Imports stay on type-only subpaths so generated Remote clients can consume
 * this module without Host runtime code.
 * @module @deepseek-ai/dsh-session-reference/types
 */

import type { UserMessage } from '@deepseek-ai/dsh-llm/message'
import type { ContentBlock } from '@deepseek-ai/dsh-llm/types'
import type { OptionalSessionSeq, SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionProjectionSummaryExcluded } from '@deepseek-ai/dsh-session-projection/types'

/** Durable source session, cited event seqs, and snapshot facts for prepared cross-session context. */
export interface SessionReferenceSource {
  kind: 'session-reference'
  /** Material lifted out of another session's log (`recall` context form). */
  form: 'recall'
  version: 1
  references: {
    sessionId: string
    label: string
    /** Source Session format generation; absence identifies version 0. */
    capturedFormatVersion?: number
    capturedThroughSeq: OptionalSessionSeq
    compacted: boolean
    originalMessages: number
    retainedMessages: number
    omittedMessages: number
    omittedBytes: number
    truncated: boolean
    inputIndex: number
  }[]
}

/** Durable provenance for one automatic same-workspace digest injection. */
export interface WorkspaceBriefingSource {
  kind: 'workspace-briefing'
  /** Material lifted out of other sessions' logs (`recall` context form). */
  form: 'recall'
  version: 1
  /** Display title of the workspace whose boundary selected the digest. */
  workspace: string
  /** Included sessions in digest order. */
  sessions: readonly { label: string }[]
  /** Same-workspace sessions skipped because no usable projected facts were available. */
  unavailableSessions: number
  /** Included candidates dropped only by the digest byte budget. */
  budgetOmittedSessions: number
  /** Whether optional detail lines were reduced by the digest byte budget. */
  detailsReduced: boolean
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'session-reference': SessionReferenceSource
    'workspace-briefing': WorkspaceBriefingSource
  }
}

/** One compact deliverable fact retained for workspace recall. */
export interface WorkspaceMemoryDeliverable {
  /** Bounded delivered path text; clipping ends in an ellipsis. */
  readonly path: string
  /** Bounded optional model-supplied description; clipping ends in an ellipsis. */
  readonly description?: string | undefined
}

/** Compact same-session facts used to render a workspace briefing. */
export interface WorkspaceMemoryProjection {
  /** Question sentences from the newest settled text-bearing assistant response, newest last. */
  readonly questions: readonly string[]
  /** Recent declared deliverables, oldest to newest within the retained bound. */
  readonly deliverables: readonly WorkspaceMemoryDeliverable[]
  /** Current positive and negative message-feedback counts for the session itself. */
  readonly feedback: {
    readonly positive: number
    readonly negative: number
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /**
     * Compact bounded facts for automatic same-workspace recall. Excluded from
     * Session summary payloads: no list row renders them.
     */
    workspaceMemory: SessionProjectionSummaryExcluded<WorkspaceMemoryProjection>
  }
}

/** One source session selected by a host. */
export interface SessionReferenceInput {
  /** Opaque source session identity. */
  sessionId: SessionId
  /** Optional user-facing mention label. */
  label?: string
}

/** One host-facing candidate from exact session metadata. */
export interface SessionReferenceCandidate {
  /** Opaque source session identity. */
  sessionId: SessionId
  /** Latest log-backed title, falling back to the opaque session id. */
  label: string
  /** Display and canonical-mention text, preferring a subagent's durable creation label over {@link label}. */
  displayTitle?: string
  /** Source session working directory, when recorded. */
  cwd?: string
  /**
   * True when {@link SessionReferenceCandidate.cwd} is recorded and equals the
   * requesting agent's. Hosts that only surface a distinguishing location
   * read this instead of comparing paths they never received.
   */
  sameWorkspace: boolean
  /** Source session creation time in Unix epoch milliseconds. */
  createdAt: number
}

/** One discovery candidate carrying its canonical prompt mention. */
export interface SessionReferenceMentionCandidate extends SessionReferenceCandidate {
  /** Canonical `@[label](dsh-session:…)` mention serialized into the prompt draft. */
  mention: string
}

/** Direct message content and optional referenced-session context. */
export interface PreparedReferencedMessage {
  /** Readable message content after host mention tokens are removed. */
  content: ContentBlock[]
  /** Aggregated untrusted snapshot, absent when the message has no references. */
  additionalContext?: UserMessage
}

/** Text-only projected conversation item. */
export interface ReferencedConversationItem {
  /** Original message role. */
  role: 'user' | 'assistant'
  /** Visible text retained from that message. */
  text: string
}
