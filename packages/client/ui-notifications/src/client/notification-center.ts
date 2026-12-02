/** React-free notification trigger engine over Session status and job-settlement events. */

import type { JobView } from '@deepseek-ai/dsh-api-job-controller/types'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type { SyncedConfig } from '@deepseek-ai/dsh-client-config/types'
import type { SessionPendingInteraction } from '@deepseek-ai/dsh-client-ui-session/client'
import type { UiSessionStatus } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { Config } from '../index.ts'
import { DEFAULT_NOTIFICATION_SETTINGS } from '../notification-settings.ts'
import type { NotificationsKey } from './locales.ts'
import type { SystemNotificationPresenter } from './presenter.ts'

/** Translate function owned by the notifications locale namespace. */
export type NotificationTranslate = (key: NotificationsKey, params?: Record<string, unknown>) => string

/** Browser focus fact needed by the trigger policy. */
export interface NotificationCenterEnvironment {
  /** Whether the application document is visible and focused. */
  viewFocused(): boolean
}

/** Inputs of one notification center. */
export interface NotificationCenterOptions {
  /** Host-synced live notification preferences. */
  readonly config: SyncedConfig<Config>
  /** Controller-owned Session catalog used for titles and the visible main view. */
  readonly sessions: Pick<ISessions, 'list'>
  /** Unified Session status table and reading readiness. */
  readonly status: Pick<UiSessionStatus, 'getSnapshot' | 'subscribe' | 'readingReady'>
  /** Platform notification presentation. */
  readonly presenter: Pick<SystemNotificationPresenter, 'present'>
  /** Locale-resolving copy lookup. */
  readonly t: NotificationTranslate
  /** Focus environment; browser defaults use document visibility and window focus. */
  readonly environment?: NotificationCenterEnvironment
}

/**
 * Derives notification triggers without owning business state: pending-interaction
 * key appearance means a request needs input, a completed-turn advance means a
 * turn ended, and the forwarded terminal job projection means a job settled.
 */
/** Defensive duplicate memory; the Host emits one settlement exactly once. */
const SETTLED_JOB_MEMORY = 1024

export class NotificationCenter {
  private readonly pendingKeys = new Set<string>()
  private readonly completedTurns = new Map<SessionId, number>()
  private readonly settledJobs = new Set<string>()
  private readonly environment: NotificationCenterEnvironment

  constructor(private readonly options: NotificationCenterOptions) {
    this.environment = options.environment ?? browserNotificationEnvironment
  }

  /**
   * Start observing status changes.
   * @returns disposer ending every subscription owned by the center.
   */
  start(): () => void {
    let wasReady = this.options.status.readingReady.getSnapshot()
    const disposeStatus = this.options.status.subscribe(() => { this.scan() })
    const disposeReady = this.options.status.readingReady.subscribe(() => {
      const ready = this.options.status.readingReady.getSnapshot()
      if (!ready) {
        if (wasReady) this.completedTurns.clear()
        wasReady = false
        return
      }
      // ui-session-status publishes the table its reading update produces before
      // dependent listeners observe readiness, so this seeds the replacement baseline.
      if (!wasReady) this.scan()
      wasReady = true
    })
    if (!wasReady) this.completedTurns.clear()
    this.scan()
    return () => {
      disposeStatus()
      disposeReady()
    }
  }

  /** Observe one forwarded terminal job projection. */
  observeJob(job: JobView): void {
    if (this.settledJobs.has(job.id)) return
    if (this.settledJobs.size >= SETTLED_JOB_MEMORY) {
      const oldest = this.settledJobs.keys().next()
      if (!oldest.done) this.settledJobs.delete(oldest.value)
    }
    this.settledJobs.add(job.id)
    if (!this.enabled('backgroundJobs')) return
    if (job.owner !== undefined ? this.userViewingSession(job.owner) : this.environment.viewFocused()) return
    const titleKey: NotificationsKey = job.status === 'completed'
      ? 'notification.jobCompleted.title'
      : job.status === 'failed' ? 'notification.jobFailed.title' : 'notification.jobKilled.title'
    const session = job.owner === undefined ? undefined : this.sessionTitle(job.owner)
    const body = session === undefined
      ? this.options.t('notification.job.body', { label: job.label })
      : this.options.t('notification.job.bodyWithSession', { label: job.label, session })
    this.present(titleKey, body, `job:${job.id}`)
  }

  private scan(): void {
    const snapshot = this.options.status.getSnapshot()
    this.scanPending(snapshot)
    this.scanCompletions(snapshot)
  }

  private scanPending(snapshot: ReturnType<UiSessionStatus['getSnapshot']>): void {
    const current = new Set<string>()
    for (const [sessionId, row] of snapshot) {
      const interaction = row.pendingInteraction
      if (interaction === undefined) continue
      current.add(interaction.key)
      if (this.pendingKeys.has(interaction.key)) continue
      if (!this.enabled('requests') || this.userViewingSession(sessionId)) continue
      this.notifyRequest(interaction)
    }
    this.pendingKeys.clear()
    for (const key of current) this.pendingKeys.add(key)
  }

  private scanCompletions(snapshot: ReturnType<UiSessionStatus['getSnapshot']>): void {
    if (!this.options.status.readingReady.getSnapshot()) return
    const current = new Set<SessionId>()
    for (const [sessionId, row] of snapshot) {
      current.add(sessionId)
      const previous = this.completedTurns.get(sessionId)
      this.completedTurns.set(sessionId, row.completedTurn)
      // The first observed position is the reading-restoration baseline for that
      // Session, even when the row appears after the center has started.
      if (previous === undefined || row.completedTurn <= previous || row.completedTurn === 0) continue
      if (!this.enabled('turnCompletions') || this.environment.viewFocused() || !row.completionUnread) continue
      const key: NotificationsKey = row.completionFailed ? 'notification.turnFailed.title' : 'notification.turnComplete.title'
      const bodyKey: NotificationsKey = row.completionFailed ? 'notification.turnFailed.body' : 'notification.turnComplete.body'
      this.present(key, this.options.t(bodyKey, { session: this.sessionTitle(sessionId) }), `turn:${sessionId}:${row.completedTurn}`)
    }
    for (const sessionId of [...this.completedTurns.keys()]) {
      if (!current.has(sessionId)) this.completedTurns.delete(sessionId)
    }
  }

  private notifyRequest(interaction: SessionPendingInteraction): void {
    const session = this.sessionTitle(interaction.sessionId)
    let titleKey: NotificationsKey = 'notification.request.title'
    let bodyKey: NotificationsKey = 'notification.request.body'
    if (interaction.kind === 'approval') {
      titleKey = 'notification.approval.title'
      bodyKey = 'notification.approval.body'
    } else if (interaction.kind === 'question') {
      titleKey = 'notification.question.title'
      bodyKey = 'notification.question.body'
    } else if (interaction.kind === 'plan-review') {
      titleKey = 'notification.planReview.title'
      bodyKey = 'notification.planReview.body'
    }
    this.present(titleKey, this.options.t(bodyKey, { session }), `request:${interaction.key}`)
  }

  private present(titleKey: NotificationsKey, body: string, tag: string): void {
    this.options.presenter.present({ title: this.options.t(titleKey), body, tag })
  }

  private enabled(field: keyof typeof DEFAULT_NOTIFICATION_SETTINGS): boolean {
    const master = this.options.config.enabled.get() ?? DEFAULT_NOTIFICATION_SETTINGS.enabled
    if (!master) return false
    if (field === 'enabled') return true
    const value = this.options.config[field].get()
    return value ?? DEFAULT_NOTIFICATION_SETTINGS[field]
  }

  private userViewingSession(sessionId: SessionId): boolean {
    if (!this.environment.viewFocused()) return false
    const row = this.options.sessions.list.getSnapshot().byId[sessionId]
    return (row?.retainedBy.mainView ?? 0) > 0
  }

  private sessionTitle(sessionId: SessionId): string {
    const row = this.options.sessions.list.getSnapshot().byId[sessionId]
    return row?.displayTitle ?? row?.title ?? this.options.t('notification.unknownSession')
  }
}

/** Default browser visibility/focus policy shared with Session reading acknowledgements. */
export const browserNotificationEnvironment: NotificationCenterEnvironment = {
  viewFocused: () => typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus(),
}
