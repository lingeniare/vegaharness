/**
 * Vocabulary for the fs-observation-policy plugin: the minimal execution-context
 * fields used to derive the opaque observed-state owner from the `object` actor
 * the `fs/*` events carry, plus the durable observation record folded by the
 * plugin's session projection when that owner is a real Session.
 *
 * The provider vocabulary (`FsTarget`, `FsVersion`, write/edit request types) is
 * re-used from `@deepseek-ai/dsh-fs`; this package owns only the observed-state
 * owner structure and log event on top of it.
 *
 * @module @deepseek-ai/dsh-fs-observation-policy/types
 */

import type { FsObservation, FsTargetKey } from '@deepseek-ai/dsh-fs'

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * One authoritative presence or absence observation of a filesystem target,
     * keyed by the backend-owned target identity. Log-only: it never enters the
     * model transcript. Later records for the same target supersede earlier ones
     * when the observation projection rebuilds guarded-mutation state.
     */
    'fs/observation': {
      /** Opaque backend-owned target identity; consumers must not parse it. */
      targetKey: FsTargetKey
      /** Present at the observed version, or confirmed absent. */
      observation: FsObservation
    }
  }
}

/**
 * Minimal structural view of a tool execution the policy plugin needs to derive
 * an observed-state owner. `@deepseek-ai/dsh-tools`' `ToolExecution` contains
 * these fields, so the tool passes its `exec` straight through as the opaque
 * `object` actor on the `fs/*` events; this plugin narrows that actor to
 * `FsObservationActor` without importing `dsh-tools` or `dsh-agent`.
 */
export interface FsObservationActor {
  /** The agent on whose behalf the call runs, when there is one. */
  agent?: {
    /**
     * The opaque owner of observed-file state. A real Session receives durable
     * records; any other owner object retains only process-local state,
     * preserving the event contract for non-session test doubles and embedders.
     */
    session?: object
  }
}
