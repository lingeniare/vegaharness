/**
 * Event-only filesystem observation policy; it registers no service. Durable
 * `fs/observation` session records feed a host-only projection, single-slot
 * intent listeners derive guards from that state, and the provider performs the
 * atomic freshness/no-clobber check. Without this plugin, tools retain the bare
 * provider's unconditional mutation behavior. See the package README for
 * composition rules.
 * @module @deepseek-ai/dsh-fs-observation-policy
 */

import type { Context } from '@deepseek-ai/cordis'
import { z as zod } from 'zod'
import { brandString } from '@deepseek-ai/dsh-brand'
import { FsError } from '@deepseek-ai/dsh-fs'
import type { FsObservation, FsTarget, FsTargetKey, FsVersion, FsWriteIntent } from '@deepseek-ai/dsh-fs'
import { Session } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition, ProjectionHandle } from '@deepseek-ai/dsh-session-projection'
import type { FsObservationActor } from './types.ts'

export type { FsObservationActor } from './types.ts'

/** Host-only projection state: the latest authoritative observation for each target key. */
interface FsObservationProjectionState {
  readonly observations: Readonly<Record<string, FsObservation>>
}

const fsVersionSchema = zod.string().min(1).transform(brandString<FsVersion>)
const observationSchema = zod.discriminatedUnion('kind', [
  zod.object({ kind: zod.literal('present'), version: fsVersionSchema }),
  zod.object({ kind: zod.literal('absent') }),
])
const observationStateSchema: zod.ZodType<FsObservationProjectionState> = zod.object({
  observations: zod.record(zod.string(), observationSchema),
})

/** Whether two observations authorize exactly the same next mutation. */
function sameObservation(left: FsObservation | undefined, right: FsObservation): boolean {
  if (left === undefined || left.kind !== right.kind) return false
  if (left.kind === 'absent') return true
  return right.kind === 'present' && left.version === right.version
}

/** Read one own-data observation key without consulting object prototype members. */
function observationAt(observations: Readonly<Record<string, FsObservation>>, targetKey: string): FsObservation | undefined {
  return Object.hasOwn(observations, targetKey) ? observations[targetKey] : undefined
}

const observationProjection = {
  key: 'fsObservations',
  stateVersion: 1,
  stateSchema: observationStateSchema,
  init: (): FsObservationProjectionState => ({ observations: {} }),
  apply(state: FsObservationProjectionState, event: SessionEvent): FsObservationProjectionState {
    if (event.type !== 'fs/observation') return state
    const targetKey: string = event.data.targetKey
    const prior = observationAt(state.observations, targetKey)
    if (sameObservation(prior, event.data.observation)) return state
    return {
      observations: {
        ...state.observations,
        [targetKey]: event.data.observation,
      },
    }
  },
} satisfies ProjectionDefinition<'fsObservations', FsObservationProjectionState>

/**
 * Per-context `fs/*` decisions over the projected observation state. The
 * projection handle is private; no service or public reader exposes it.
 */
class ObservedStateGate {
  /** Process-local compatibility state for opaque owners that are not Sessions. */
  private readonly localObservations = new WeakMap<object, Map<FsTargetKey, FsObservation>>()

  constructor(
    private readonly projection: ProjectionHandle<FsObservationProjectionState>,
    private readonly logger: Context['logger'],
  ) {}

  /** Derive the opaque owner from the event actor; ownerless actors cannot satisfy the policy. */
  private owner(actor: object | undefined): object | undefined {
    // tsgolint treats object as assignable to weak FsObservationActor, while tsc still requires the structural cast for property access.
    // See the analyzer-divergence consequence in .agents/notes/archived/process/2026-07-29-oxlint-linter.md.
    // oxlint-disable-next-line typescript/no-unnecessary-type-assertion -- The analyzers disagree on this weak type.
    return (actor as FsObservationActor | undefined)?.agent?.session
  }

  private get(owner: object, targetKey: FsTargetKey): FsObservation | undefined {
    if (owner instanceof Session) return observationAt(this.projection.stateOf(owner).observations, targetKey)
    return this.localObservations.get(owner)?.get(targetKey)
  }

  /**
   * Decide the write intent: unseen or confirmed absent ⇒ `createIfAbsent`;
   * confirmed present ⇒ `replaceIfVersion` at the observed version.
   */
  writeIntent(target: FsTarget, actor: object | undefined): FsWriteIntent {
    const owner = this.owner(actor)
    const prior = owner ? this.get(owner, target.targetKey) : undefined
    return prior?.kind === 'present'
      ? { kind: 'replaceIfVersion', version: prior.version }
      : { kind: 'createIfAbsent' }
  }

  /**
   * Decide the edit version guard: unseen rejects with `FS_NOT_OBSERVED`,
   * confirmed absence rejects with `FS_NOT_FOUND`, and presence supplies the
   * observed version as the CAS basis.
   */
  editIntent(target: FsTarget, actor: object | undefined): { version: FsVersion } {
    return this.requirePresent(target, actor, 'edit')
  }

  /** Deletion requires the same authoritative present observation as editing. */
  deleteIntent(target: FsTarget, actor: object | undefined): { version: FsVersion } {
    return this.requirePresent(target, actor, 'delete')
  }

  private requirePresent(target: FsTarget, actor: object | undefined, verb: 'edit' | 'delete'): { version: FsVersion } {
    const owner = this.owner(actor)
    const prior = owner ? this.get(owner, target.targetKey) : undefined
    if (!owner || prior === undefined) {
      throw new FsError(`${verb} requires reading "${target.displayPath}" first`, 'FS_NOT_OBSERVED')
    }
    if (prior.kind === 'absent') {
      throw new FsError(`cannot ${verb} "${target.displayPath}": not found`, 'FS_NOT_FOUND')
    }
    return { version: prior.version }
  }

  /**
   * Record an authoritative observation. For a real Session the append is the
   * commit point for both live projection state and restart recovery; other
   * opaque owner objects keep the pre-persistence process-local behavior. A
   * duplicate observation is not written again. Because `fs/observed` can fire
   * only after a read or mutation has already succeeded, a Session append
   * failure is contained and the next mutation conservatively requires a fresh read.
   */
  observe(target: FsTarget, observation: FsObservation, actor: object | undefined): void {
    const owner = this.owner(actor)
    if (!owner) return
    try {
      if (sameObservation(this.get(owner, target.targetKey), observation)) return
      if (!(owner instanceof Session)) {
        let observations = this.localObservations.get(owner)
        if (observations === undefined) {
          observations = new Map()
          this.localObservations.set(owner, observations)
        }
        observations.set(target.targetKey, observation)
        return
      }
      owner.append('fs/observation', { targetKey: target.targetKey, observation })
    } catch (error: unknown) {
      const detail = error instanceof Error ? error.message : String(error)
      this.logger.warn(`fs-observation-policy: could not persist the observation of "${target.displayPath}": ${detail}`)
    }
  }
}

/** Cordis plugin name used by loader diagnostics. */
export const name = 'fs-observation-policy'

/** Services required by the observation projection. */
export const inject = ['sessionProjections']

/**
 * Register the projection and four `fs/*` listeners. The waterfalls are
 * unbound (the tool dispatches them with no `this`), so the listeners take the
 * raw `(target, actor, next)` arguments.
 * @param ctx - plugin context carrying the session-projection registry.
 * @returns when registration is ready and mutation decisions can read it.
 */
export async function apply(ctx: Context): Promise<void> {
  const projection = await ctx.sessionProjections.register(observationProjection)
  // Registration can finish after an unload has started. Do not add listeners then.
  if (ctx.fiber.uid === null) return
  const gate = new ObservedStateGate(projection, ctx.logger)

  // fs/write-intent: occupy the single decision slot — do NOT call next().
  // Deferred through Promise.resolve().then so the declared Promise return type
  // holds (a throw rejects, never escapes synchronously through the waterfall).
  ctx.on('fs/write-intent', (target, actor) => Promise.resolve().then(() => gate.writeIntent(target, actor)))

  // fs/edit-intent: occupy the single decision slot — do not call next().
  ctx.on('fs/edit-intent', (target, actor) => Promise.resolve().then(() => gate.editIntent(target, actor)))

  ctx.on('fs/delete-intent', (target, actor) => Promise.resolve().then(() => gate.deleteIntent(target, actor)))

  // fs/observed must remain synchronous and non-throwing: emit does not await
  // promises, and successful mutations have already committed. Session.append
  // is synchronous; failures are logged inside the gate rather than escaping.
  ctx.on('fs/observed', (target, observation, actor) => {
    gate.observe(target, observation, actor)
  })
}
