/**
 * Wire-safe approval identifiers and outcome vocabulary, free of
 * cordis/service imports so browser type chains can
 * consume them without loading this package's Context augmentation.
 * @module @deepseek-ai/dsh-user-approval/types
 */

import type { Branded } from '@deepseek-ai/dsh-brand'
import type { Scoped } from '@deepseek-ai/dsh-scope'
import type { Agent } from '@deepseek-ai/dsh-agent/types'
import type { ToolCallId } from '@deepseek-ai/dsh-llm/types'
import type {} from '@deepseek-ai/dsh-session-projection/types'

/**
 * Pairs one `approval/asked` audit event with its `approval/decided`.
 * Service-issued (one fresh id per {@link ApprovalService.request} call).
 */
export type ApprovalRequestId = Branded<'ApprovalRequestId'>

/**
 * Brand a string as an {@link ApprovalRequestId}.
 * @param id - the raw id string to brand.
 * @returns the same string carrying the brand.
 */
export function ApprovalRequestId(id: string): ApprovalRequestId {
  return id as ApprovalRequestId
}

/**
 * Closed approval outcomes: a one-shot or durable grant, explicit rejection,
 * withdrawn request, or unavailable answerer. Callers treat both grant
 * outcomes as permission for this request only; durability is owned by the
 * approval service, and callers fail closed on `unavailable`.
 */
export type ApprovalOutcome = 'allowed-once' | 'allowed-always' | 'rejected' | 'cancelled' | 'unavailable'

/** Opaque durable grant identifier derived from the exact grant scope. */
export type ApprovalGrantId = Branded<'ApprovalGrantId'>

/**
 * Brand a string as an {@link ApprovalGrantId}.
 * @param id - the raw id string to brand.
 * @returns the same string carrying the brand.
 */
export function ApprovalGrantId(id: string): ApprovalGrantId {
  return id as ApprovalGrantId
}

/**
 * Exact durable scope covered by one always-allow grant. Matching is equality
 * on every field after normalization by the approval service; a request with a
 * different workspace, tool, command, per-call working directory, or sandbox
 * target is outside the grant. The service never treats one scope as covering
 * a broader or merely similar request.
 */
export interface ApprovalGrantTarget {
  /** Canonical working directory recorded in the requesting Session header. */
  readonly workspace: string
  /** Shell tool whose command requires a decision. */
  readonly toolName: string
  /** Exact command text approved by the user. */
  readonly command: string
  /** Exact per-call working-directory argument when the call supplies one. */
  readonly workdir?: string | undefined
  /** Exact wider sandbox mode being approved when the call requests one. */
  readonly sandboxMode?: string | undefined
  /** Exact background-lifecycle choice of the shell invocation. */
  readonly runInBackground?: boolean | undefined
}

/** One durable always-allow grant and the metadata needed to manage it. */
export interface ApprovalGrant extends ApprovalGrantTarget {
  /** Stable identifier derived from the exact scope. */
  readonly id: ApprovalGrantId
  /** ISO-8601 creation or latest re-grant time. */
  readonly createdAt: string
}

/** One durable approval ask whose matching decision has not committed. */
export interface PendingApprovalRequest {
  /** Ask/decision pair identifier. */
  readonly id: ApprovalRequestId
  /** Tool whose operation requires a decision. */
  readonly toolName: string
  /** Exact tool call being decided, when available. */
  readonly callId?: ToolCallId
  /** Human-readable reason supplied by the asker. */
  readonly reason?: string
}

/** Client-safe pending approval state reconstructed from the Session log. */
export interface ApprovalRequestProjectionView {
  /** Asks without a committed decision, in ask order. */
  readonly active: readonly PendingApprovalRequest[]
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Approval asks that remain unanswered in this Session. */
    approvalRequests: ApprovalRequestProjectionView
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * An approval question was put to the answerer chain — log-only audit
     * (like `hook/*`; NOT a surface event, carries no `surfaceOp`). `id` pairs
     * it with the `approval/decided` that always follows; `toolName` is the
     * tool the question is about, `callId` the exact tool call when the asker
     * had one, `reason` the asker's human-readable explanation (e.g. a hook's
     * permission-decision reason).
     */
    'approval/asked': {
      id: ApprovalRequestId
      toolName: string
      callId?: ToolCallId
      reason?: string
      /** Exact scope a durable grant would cover; absent when always-allow is unavailable. */
      grant?: ApprovalGrantTarget
    }
    /**
     * The outcome of a prior `approval/asked` (same `id`) — log-only audit.
     * Exactly one per ask, appended when the outcome is known: a decision, a
     * cancellation, or the fail-closed `'unavailable'`.
     */
    'approval/decided': {
      id: ApprovalRequestId
      outcome: ApprovalOutcome
    }
  }
}

/** Client-safe payload declared for the approval answerer waterfall. */
export interface ApprovalRequestEvent {
  /** Agent identity projected to the corresponding Client Context in transit. */
  readonly agent: Agent
  /** Tool whose operation requires a decision. */
  readonly toolName: string
  /** Exact tool call being decided, when available. */
  readonly callId?: ToolCallId
  /** Human-readable reason supplied by the asker. */
  readonly reason?: string
  /** Localized presentation only; never persisted in approval audit events. */
  readonly displayReason?: { readonly en: string; readonly [locale: string]: string }
  /**
   * Exact scope a durable grant would cover. The service adds this field only
   * when it can prove a conservative shell-command scope from the correlated
   * tool call; answerers must not widen or replace it.
   */
  readonly grant?: ApprovalGrantTarget
  /** Cancellation lifetime of the pending request. */
  readonly signal?: AbortSignal
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * Ask composed answerers for one decision. Return an outcome to claim the
     * request or call `next()` to delegate. Scope-filtered dispatch
     * (`@deepseek-ai/dsh-scope`): agent-scoped listeners receive only that agent.
     * @param req - pending approval request.
     * @mode waterfall
     */
    'approval/request'(
      this: Scoped<Agent>,
      req: ApprovalRequestEvent,
      next: () => Promise<ApprovalOutcome>,
    ): Promise<ApprovalOutcome>
  }
}
