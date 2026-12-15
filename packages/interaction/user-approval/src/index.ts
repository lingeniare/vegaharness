/**
 * Service Definition for the approval capability seam, covering requests, cancellation, audit, and per-session policy. Missing
 * answerers fail closed; grants apply only to the requested action.
 * @module @deepseek-ai/dsh-user-approval
 */

import { randomUUID } from 'node:crypto'
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { z as zod } from 'zod'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { createUserMessage, ToolCallId } from '@deepseek-ai/dsh-llm'
import type { ContextFormed } from '@deepseek-ai/dsh-llm'
declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'user-approval': { kind: 'user-approval' } & ContextFormed
  }
}

import { scopeTarget } from '@deepseek-ai/dsh-scope'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition, ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-working-directory'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { KvTable } from '@deepseek-ai/dsh-storage-domain'
import { approvalGrantCovers, approvalGrantDomainSpec, approvalGrantIdOf } from './grants.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    approval: ApprovalService
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * The session's approval policy was switched — log-only, durable,
     * replayable, never in the model transcript (the model learns the policy
     * from the runtime-context snapshot and live switch notices). The LAST
     * such event is the session's override.
     * `source: 'delegation'` marks an override seeded into a child; an absent
     * source is a runtime switch.
     */
    'approval/policy': {
      policy: ApprovalPolicy
      /** Marks an override seeded into a child at delegation. */
      source?: 'delegation'
    }
  }
}

import { brandString } from '@deepseek-ai/dsh-brand'
import { ApprovalRequestId } from './types.ts'
import type {
  ApprovalGrant,
  ApprovalGrantId,
  ApprovalGrantTarget,
  ApprovalOutcome,
  ApprovalRequestEvent,
  ApprovalRequestProjectionView,
  PendingApprovalRequest,
} from './types.ts'

export { ApprovalGrantId, ApprovalRequestId } from './types.ts'
export type { ApprovalGrant, ApprovalGrantTarget, ApprovalOutcome } from './types.ts'

/** Every {@link ApprovalOutcome}, for runtime normalization of answerer returns. */
const OUTCOMES: readonly ApprovalOutcome[] = ['allowed-once', 'allowed-always', 'rejected', 'cancelled', 'unavailable']

/**
 * A session's approval policy — what happens to an {@link ApprovalService}
 * ask BEFORE any interactive answerer sees it:
 *
 * - `'ask'` (the default) — delegate to the composed answerers; with none
 *   composed the chain falls through to the fail-closed `'unavailable'`.
 * - `'never'` — never prompt anyone: every ask resolves `'rejected'`
 *   deterministically. The strict headless stance (CI, unattended runs) and
 *   the policy whose outcome is knowable without asking.
 */
export type ApprovalPolicy = 'ask' | 'never'

/** Every {@link ApprovalPolicy}, for option advertisement and runtime validation of untrusted policy strings. */
export const APPROVAL_POLICIES: readonly ApprovalPolicy[] = ['ask', 'never']

/** Model-facing statement for the deterministic `'never'` policy. */
const NEVER_SENTENCE = 'Approval prompts are disabled in this session: actions that require approval are rejected automatically — do not request sandbox escalation (do not set `sandbox_permissions`).'
/** Model-facing statement for an interactive policy that may still fail closed. */
const ASK_SENTENCE = 'Approval prompts are enabled in this session: operations that require approval may ask through the configured answerers; without an available answerer, the request fails closed.'
/** Model-facing policy names in switch notices; a bare `never` reads as "approval is never granted". */
const POLICY_NOTICE_NAMES: Readonly<Record<ApprovalPolicy, string>> = {
  ask: 'ask the user for approval',
  never: 'never ask the user for approval',
}

interface ApprovalState {
  policy: ApprovalPolicy | null
  // Mirrors AgentRegistry's turn enclosure without requiring an agent registry.
  turnOpen: boolean
}

const approvalStateDefinition = {
  key: 'approvalState',
  stateVersion: 1,
  stateSchema: zod.object({
    policy: zod.enum(['ask', 'never']).nullable(),
    turnOpen: zod.boolean(),
  }),
  init: (): ApprovalState => ({ policy: null, turnOpen: false }),
  apply(state: ApprovalState, event: SessionEvent): ApprovalState {
    switch (event.type) {
      case 'approval/policy':
        return state.policy === event.data.policy ? state : { ...state, policy: event.data.policy }
      case 'turn/start':
        return state.turnOpen ? state : { ...state, turnOpen: true }
      case 'turn/end':
        return state.turnOpen ? { ...state, turnOpen: false } : state
      default:
        return state
    }
  },
} satisfies ProjectionDefinition<'approvalState', ApprovalState>

const pendingApprovalSchema = zod.object({
  id: zod.string().min(1).transform(ApprovalRequestId),
  toolName: zod.string(),
  callId: zod.string().min(1).transform(ToolCallId).optional(),
  reason: zod.string().optional(),
}).strict().transform((request): PendingApprovalRequest => ({
  id: request.id,
  toolName: request.toolName,
  ...(request.callId === undefined ? {} : { callId: request.callId }),
  ...(request.reason === undefined ? {} : { reason: request.reason }),
}))

const approvalRequestViewSchema: zod.ZodType<ApprovalRequestProjectionView> = zod.object({
  active: zod.array(pendingApprovalSchema),
}).strict()

/**
 * Fold unanswered approval asks into a client-safe read model. A turn cannot
 * close while one of its approval requests is still alive in a healthy log;
 * if crash repair closes it without the decision, the ask belongs to the dead
 * process and must not reappear as answerable.
 */
export const approvalRequestProjectionDefinition = {
  key: 'approvalRequests',
  stateVersion: 1,
  stateSchema: approvalRequestViewSchema,
  init: (): ApprovalRequestProjectionView => ({ active: [] }),
  apply(state: ApprovalRequestProjectionView, event: SessionEvent): ApprovalRequestProjectionView {
    switch (event.type) {
      case 'approval/asked': {
        const request: PendingApprovalRequest = {
          id: event.data.id,
          toolName: event.data.toolName,
          ...(event.data.callId === undefined ? {} : { callId: event.data.callId }),
          ...(event.data.reason === undefined ? {} : { reason: event.data.reason }),
        }
        return { active: [...state.active.filter(item => item.id !== request.id), request] }
      }
      case 'approval/decided': {
        if (!state.active.some(item => item.id === event.data.id)) return state
        return { active: state.active.filter(item => item.id !== event.data.id) }
      }
      case 'turn/end':
        return state.active.length === 0 ? state : { active: [] }
      default:
        return state
    }
  },
  wire: { viewSchema: approvalRequestViewSchema, view: state => state },
} satisfies ProjectionDefinition<'approvalRequests', ApprovalRequestProjectionView>

/**
 * Append the sole durable representation of a session policy override. Invalid
 * values throw before the log changes; projected state follows the committed record.
 * @param session - the session the override belongs to.
 * @param policy - the policy in effect until the next switch.
 */
export function setApprovalPolicy(session: Session, policy: ApprovalPolicy): void {
  if (!APPROVAL_POLICIES.includes(policy)) {
    throw new TypeError('approval policy must be one of "ask" or "never"')
  }
  session.append('approval/policy', { policy })
}

/**
 * Readonly same-process permission question. `callId` links to an already
 * presented tool call, so arguments are not duplicated here.
 */
export interface ApprovalRequest extends ApprovalRequestEvent {
  /**
   * The agent on whose behalf the question is asked. Routes the question (a
   * UI answerer only answers for agents it owns) and receives the audit
   * events on its session log.
   */
  readonly agent: Agent
  /** The tool the question is about (presentation and audit). */
  readonly toolName: string
  /**
   * The exact tool call being decided, when the asker has one — lets a UI
   * attach the prompt to the tool call it already streamed.
   */
  readonly callId?: ToolCallId
  /** The asker's human-readable explanation of WHY it is asking. */
  readonly reason?: string
  /**
   * Aborting withdraws the question: the request settles `'cancelled'`
   * immediately and a late answer from a still-pending answerer is discarded.
   */
  readonly signal?: AbortSignal
}

/** Plugin config. All optional — `static Config` supplies the defaults. */
export interface Config {
  /**
   * The deployment's default {@link ApprovalPolicy} for sessions without an
   * `approval/policy` override — `'ask'` delegates to the composed answerers
   * (fail-closed with none); `'never'` auto-rejects every ask without
   * prompting (the deterministic CI/unattended stance).
   */
  readonly policy?: ApprovalPolicy
}

/**
 * Approval service that applies session policy before answerers and logs every
 * ask/outcome pair to the requesting session. It exposes deterministic policy
 * changes to the model through the runtime-context snapshot and switch notices.
 */
export class ApprovalService extends TypertRemoteService {
  static inject = ['sessionProjections']

  static Config: z<Config> = z.object({
    policy: z.union(['ask', 'never'] as const).default('ask'),
  })

  private approvalProjectionHandle!: ProjectionHandle<ApprovalState>
  private grants!: KvTable<ApprovalGrantId, ApprovalGrant>

  constructor(ctx: Context, public config: Config) {
    super(ctx, 'approval')
  }

  /** Whether this fiber has been disposed (uid cleared) while an await was pending. */
  private isDisposed(): boolean {
    return this.ctx.fiber.uid === null
  }

  protected async [Service.init](): Promise<void> {
    this.approvalProjectionHandle = await this.ctx.sessionProjections.register(approvalStateDefinition)
    // Either registration can finish after an unload has started. Do not add the next one then.
    if (this.isDisposed()) return
    await this.ctx.sessionProjections.register(approvalRequestProjectionDefinition)
    if (this.isDisposed()) return
    const storageDomain = this.ctx.get('storageDomain')
    if (storageDomain !== undefined) {
      const domain = await storageDomain.open(approvalGrantDomainSpec)
      this.ctx.effect(() => () => domain.close(), 'approval.grantDomainClose')
      this.grants = domain.table('grants')
    } else {
      this.grants = memoryGrantsTable()
    }
    if (this.isDisposed()) return

    const effective = (agent: Agent): ApprovalPolicy => this.effectivePolicy(agent.session)

    // The complete current value travels after retained history, so switching
    // policy does not rewrite the stable system-prompt cache prefix.
    await this.ctx.inject(['systemPrompt'], (scope: Context) => {
      scope.systemPrompt.context({
        name: 'approval:policy',
        order: scope.systemPrompt.getContextOrder('APPROVAL_POLICY'),
        text: (context) => {
          const agent = context.agent
          // A bare assemble() (tests, diagnostics) has no session to state.
          if (agent === undefined) return ''
          const policy = effective(agent)
          return policy === 'never' ? NEVER_SENTENCE : ASK_SENTENCE
        },
      })
    })
  }

  /**
   * List durable always-allow grants for the profile, newest first. Returned
   * records are detached so callers cannot mutate the authoritative table
   * values in place.
   * @returns every durable grant in deterministic newest-first order.
   */
  @Remote
  listGrants(): ApprovalGrant[] {
    return [...this.grants.entries()]
      .map(([, grant]) => ({ ...grant }))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || left.id.localeCompare(right.id))
  }

  /**
   * Revoke one durable grant. A missing id is a completed no-op so repeated
   * clicks and concurrent management surfaces converge without a special case.
   * @param id - opaque durable grant identifier.
   * @returns whether a grant existed and was removed.
   */
  @Remote
  async revokeGrant(id: ApprovalGrantId): Promise<boolean> {
    if (!/^[0-9a-f]{64}$/.test(id)) throw new TypeError('approval grant id must be a lowercase SHA-256 hex digest')
    return await this.grants.delete(id)
  }

  /**
   * Switch one live agent's policy and queue the transition for its next model
   * step. Session initialization uses {@link setApprovalPolicy} directly
   * because there is no previously visible policy to change.
   * @param agent - the live agent whose policy is changing.
   * @param policy - the new effective policy.
   */
  setPolicy(agent: Agent, policy: ApprovalPolicy): void {
    const previous = this.effectivePolicy(agent.session)
    if (previous === policy) return
    setApprovalPolicy(agent.session, policy)
    agent.inject(createUserMessage({
      content: [{
        type: 'text',
        text: `The user changed the approval policy from "${POLICY_NOTICE_NAMES[previous]}" to "${POLICY_NOTICE_NAMES[policy]}".`,
      }],
      source: { kind: 'user-approval' },
    }))
  }

  /**
   * Ask the composed answerers to decide one readonly same-process request.
   * The service borrows the request, agent, session, and live signal directly.
   * The request requires an open turn because the audit pair must be enclosed
   * by the durable log's commit/replay boundary; an idle ask rejects before
   * appending anything. The answerer phase always produces an outcome: an
   * aborted signal yields `'cancelled'`, a missing or throwing answerer yields
   * `'unavailable'` (fail closed), and a rogue non-vocabulary return value is
   * normalized to `'unavailable'`. A failure that prevents either audit append
   * from committing still rejects because returning an unlogged decision would
   * violate the pair. Session contains post-commit observer failures, so an
   * authoritative append cannot reject the request or suppress its matching
   * audit event.
   * @param req - the pending decision (agent, tool identity, reason, signal).
   * @returns the closed outcome; both allowance outcomes permit this operation,
   *   and `allowed-always` additionally denotes exact durable coverage.
   * @throws when no turn is open or either audit event fails before the session
   *   append commit point.
   */
  async request(req: ApprovalRequest): Promise<ApprovalOutcome> {
    const session = req.agent.session
    if (!this.approvalStateOf(session).turnOpen) {
      throw new Error(
        'approval.request() outside an open turn: the approval/asked + approval/decided audit pair '
        + 'must be turn-enclosed (a bare event between turns is crash-tail garbage on reload). '
        + 'Ask from inside the turn that needs the decision.',
      )
    }
    const id = brandString<ApprovalRequestId>(randomUUID())
    const grant = this.grantTargetOf(req, session)
    const decisionRequest: ApprovalRequest = grant === undefined ? req : { ...req, grant }
    let preauthorized = false
    if (grant !== undefined) {
      try {
        preauthorized = this.grantCovers(grant)
      } catch {
        preauthorized = false
      }
    }
    session.append('approval/asked', {
      id,
      toolName: req.toolName,
      ...req.callId !== undefined ? { callId: req.callId } : {},
      ...req.reason !== undefined ? { reason: req.reason } : {},
      ...grant !== undefined ? { grant } : {},
    })
    let outcome = await this.decide(decisionRequest, session)
    if (outcome === 'allowed-always') {
      if (grant === undefined) {
        // An answerer cannot invent a durable scope; without the service-derived
        // exact target the only safe interpretation is fail-closed.
        outcome = 'unavailable'
      } else if (!preauthorized) {
        const grantId = approvalGrantIdOf(grant)
        try {
          await this.grants.put(grantId, { ...grant, id: grantId, createdAt: new Date().toISOString() })
        } catch {
          // A durable grant that cannot reach the medium must not become a
          // one-shot permission smuggled through the always-allow answer.
          outcome = 'unavailable'
        }
      }
    }
    session.append('approval/decided', { id, outcome })
    return outcome
  }

  /**
   * The session's effective policy: its projected override, else the
   * configured default (the schema already defaulted an omitted policy to
   * `'ask'`; the `??` only narrows the optional-input TYPE).
   * @param session - the exact accepted session whose policy applies.
   * @returns the policy every ask for this session resolves under right now.
   */
  private effectivePolicy(session: Session): ApprovalPolicy {
    return this.overrideOf(session) ?? this.config.policy ?? 'ask'
  }

  /**
   * Read the session override without applying the configured default.
   * @param session - session whose log supplies the override.
   * @returns the last logged policy, or `undefined` without one.
   */
  overrideOf(session: Session): ApprovalPolicy | undefined {
    return this.approvalStateOf(session).policy ?? undefined
  }

  private approvalStateOf(session: Session): ApprovalState {
    return this.approvalProjectionHandle.stateOf(session)
  }

  /**
   * Derive the narrowest durable scope the service can prove. Only shell tools
   * with an exact `command` argument participate because generic tool argument
   * objects may carry authority-bearing fields this package cannot interpret.
   * Per-call `workdir` and `sandbox_permissions` remain exact dimensions;
   * non-authority metadata such as descriptions and timeouts is not part of
   * the shell command scope.
   * @param req - approval request under consideration.
   * @param session - session whose already-logged tool call supplies context.
   * @returns the exact grant target, or `undefined` when no conservative one exists.
   */
  private grantTargetOf(req: ApprovalRequest, session: Session): ApprovalGrantTarget | undefined {
    if (req.callId === undefined) return undefined
    if (req.toolName !== 'bash' && req.toolName !== 'pwsh') return undefined
    const workingDirectory = this.ctx.get('workingDirectory')
    if (workingDirectory === undefined) return undefined
    const workspace = workingDirectory.get(session)
    if (workspace.length === 0) return undefined
    // oxlint-disable-next-line typescript/no-deprecated -- Grant target needs the logged tool call arguments; no projection carries them.
    const events = session.snapshotEvents()
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event?.type !== 'tool/call' || event.data.callId !== req.callId || event.data.name !== req.toolName) continue
      let parsed: unknown
      try {
        parsed = JSON.parse(event.data.arguments)
      } catch {
        return undefined
      }
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
      const args = parsed as Record<string, unknown>
      const command = args.command
      if (typeof command !== 'string' || command.length === 0) return undefined
      const workdir = args.workdir
      const sandboxMode = args.sandbox_permissions
      const runInBackground = args.run_in_background
      return {
        workspace,
        toolName: req.toolName,
        command,
        ...typeof workdir === 'string' ? { workdir } : {},
        ...typeof sandboxMode === 'string' && sandboxMode.length > 0 ? { sandboxMode } : {},
        ...typeof runInBackground === 'boolean' ? { runInBackground } : {},
      }
    }
    return undefined
  }

  /**
   * Test durable coverage synchronously from the validated in-memory table.
   * @param target - normalized exact request scope.
   * @returns whether an existing record covers exactly this scope.
   */
  private grantCovers(target: ApprovalGrantTarget): boolean {
    const stored = this.grants.get(approvalGrantIdOf(target))
    return stored !== undefined && approvalGrantCovers(stored, target)
  }

  /**
   * Dispatch the waterfall, contained and raced against the request signal.
   * @param req - the borrowed public request.
   * @param session - the request agent's session used for policy lookup.
   * @returns the normalized closed outcome.
   */
  private async decide(req: ApprovalRequest, session: Session): Promise<ApprovalOutcome> {
    const signal = req.signal
    if (signal?.aborted) return 'cancelled'
    // The 'never' policy is decided HERE, before any dispatch: a listener
    // registered with `prepend: true` after this service mounts would sit
    // ahead of any gate LISTENER, so a listener-shaped gate cannot keep the
    // documented promise that 'never' rejects deterministically regardless
    // of registration order — only the service's own request path can.
    if (this.effectivePolicy(session) === 'never') return 'rejected'
    if (req.grant !== undefined) {
      try {
        if (this.grantCovers(req.grant)) return 'allowed-always'
      } catch {
        // A quarantined or otherwise unreadable grant store cannot prove
        // coverage. The question fails closed rather than asking a user to
        // make a durable decision on an unreliable store.
        return 'unavailable'
      }
    }
    // Enter the promise chain BEFORE dispatching: a listener that throws
    // SYNCHRONOUSLY (before its first await) must land in the same rejection
    // path as an async one — `Promise.resolve(call())` would let it escape
    // the containment into the caller.
    const answer: Promise<ApprovalOutcome> = Promise.resolve().then(
      () => this.ctx.waterfall(
        scopeTarget(req.agent, req.agent), 'approval/request', req,
        () => Promise.resolve<ApprovalOutcome>('unavailable'),
      ),
    ).then(
      // Normalize a rogue (non-vocabulary) answerer return to the fail-closed
      // outcome instead of leaking it into callers' closed-union switches.
      outcome => OUTCOMES.includes(outcome) ? outcome : 'unavailable',
      // A throwing answerer must fail the QUESTION closed, not the caller's
      // tool call open — the seam contains its callbacks.
      () => 'unavailable',
    )
    if (signal === undefined) return answer
    return await new Promise<ApprovalOutcome>((resolve) => {
      const onAbort = () => {
        signal.removeEventListener('abort', onAbort)
        resolve('cancelled')
      }
      signal.addEventListener('abort', onAbort, { once: true })
      void answer.then((outcome) => {
        signal.removeEventListener('abort', onAbort)
        // After an abort won the race this resolve is a settled-promise no-op:
        // the late answer is discarded by construction.
        resolve(outcome)
      })
    })
  }
}

/**
 * In-memory grants table used when no storage domain is mounted (tests and
 * minimal compositions). Grants then live only for the service lifetime.
 * @returns a Map-backed grants table.
 */
function memoryGrantsTable(): KvTable<ApprovalGrantId, ApprovalGrant> {
  const records = new Map<ApprovalGrantId, ApprovalGrant>()
  return {
    get: key => records.get(key),
    entries: () => [...records.entries()][Symbol.iterator](),
    keys: () => [...records.keys()][Symbol.iterator](),
    get size() { return records.size },
    put: (key, value) => { records.set(key, value); return Promise.resolve() },
    delete: key => Promise.resolve(records.delete(key)),
    deleteMany: (keys) => {
      let count = 0
      for (const key of new Set(keys)) if (records.delete(key)) count += 1
      return Promise.resolve(count)
    },
    update: (key, fn) => {
      const current = records.get(key)
      if (current === undefined) return Promise.reject(new Error('missing-key'))
      const next = fn(current)
      records.set(key, next)
      return Promise.resolve(next)
    },
  }
}

export default ApprovalService
