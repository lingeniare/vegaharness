/** Browser-side durable approval-grant list controller. */
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { TypertClientRemote } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-user-approval/remote'
import type { ApprovalGrant, ApprovalGrantId } from '@deepseek-ai/dsh-user-approval/types'

/** Generated approval namespace consumed by this controller. */
type ApprovalRemote = Pick<TypertClientRemote['approval'], 'listGrants' | 'revokeGrant'>

/** Settings-panel state for durable grants. */
export interface ApprovalGrantState {
  /** Current durable records, newest first after a successful load. */
  grants: readonly ApprovalGrant[]
  /** Whether the initial or refreshing read is in flight. */
  loading: boolean
  /** Grant currently being revoked. */
  revoking: ApprovalGrantId | null
  /** Last operation failure category, cleared by the next attempt. */
  error: 'load' | 'revoke' | null
}

/** Registration-side grant state and actions. */
export interface ApprovalGrantFace {
  /** Refresh the durable grant list. */
  reload: () => void
  /** Revoke one grant by its opaque durable identifier. */
  revoke: (id: ApprovalGrantId) => void
  /** Shared state source bound by the renderer to useApprovalGrants. */
  hooks: { approvalGrants: SnapshotStore<ApprovalGrantState> }
}

/** Serializes grant reads and revocations for the settings panel. */
export class ApprovalGrantController {
  /** Snapshot consumed by the settings section. */
  readonly store = createSnapshotStore<ApprovalGrantState>({
    grants: [], loading: true, revoking: null, error: null,
  })
  private queue = Promise.resolve()
  private live = true

  /** @param remote - generated owner-authenticated approval methods. */
  constructor(private readonly remote: ApprovalRemote) {}

  /**
   * Bind stable actions and the private snapshot to the slot renderer.
   * @returns the settings section injection values.
   */
  inject(): ApprovalGrantFace {
    return {
      reload: () => { void this.load() },
      revoke: (id) => { void this.revoke(id) },
      hooks: { approvalGrants: this.store },
    }
  }

  /** Stop publication and wait for the queued operation to settle. */
  async dispose(): Promise<void> {
    this.live = false
    await this.queue
  }

  /** Refresh the durable grant list. */
  load(): Promise<void> {
    return this.enqueue(() => this.read())
  }

  private async read(): Promise<void> {
    this.store.update((state) => { state.loading = true; state.error = null })
    try {
      const result = await this.remote.listGrants()
      if (!result.ok) throw result.error
      if (!this.live) return
      this.store.update((state) => { state.grants = result.value; state.loading = false })
    } catch {
      if (!this.live) return
      this.store.update((state) => { state.loading = false; state.error = 'load' })
    }
  }

  /**
   * Revoke one grant, then reconcile from the Host instead of trusting local removal.
   * @param id - opaque durable grant identifier.
   */
  revoke(id: ApprovalGrantId): Promise<void> {
    return this.enqueue(async () => {
      this.store.update((state) => { state.revoking = id; state.error = null })
      try {
        const result = await this.remote.revokeGrant(id)
        if (!result.ok) throw result.error
        await this.read()
      } catch {
        if (!this.live) return
        this.store.update((state) => { state.error = 'revoke' })
      } finally {
        if (this.live) this.store.update((state) => { state.revoking = null })
      }
    })
  }

  private enqueue(operation: () => Promise<void>): Promise<void> {
    const run = this.queue.then(operation, operation)
    this.queue = run.then(() => undefined, () => undefined)
    return run
  }
}
