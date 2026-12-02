/** Browser/Desktop system-notification presentation and permission state. */

import { createSnapshotStore, type ObservableSnapshot, type SnapshotStore } from '@deepseek-ai/dsh-client-store'

/** Notification permission shown by the settings row. */
export type NotificationPermissionState = 'default' | 'granted' | 'denied' | 'unsupported'

/** One system notification payload. */
export interface SystemNotificationInput {
  /** Short event title. */
  title: string
  /** Session or job detail. */
  body: string
  /** Replacement identity for equivalent Web notifications. */
  tag: string
}

/** Desktop bridge implemented by the Electron product preload. */
export interface DesktopNotificationBridge {
  /** Present one native notification and focus its owning window on click. */
  show(input: SystemNotificationInput): Promise<void>
}

/** Reactive permission and request state. */
export interface NotificationPermissionSnapshot {
  /** Current platform permission; `unsupported` means no presenter is available. */
  state: NotificationPermissionState
  /** Whether a permission prompt is currently open. */
  requesting: boolean
}

/** Presentation face consumed by the notification center. */
export interface SystemNotificationPresenter {
  /** Current permission snapshot source. */
  readonly permission: ObservableSnapshot<NotificationPermissionSnapshot>
  /** Present one notification; denied or unsupported input is dropped by the platform. */
  present(input: SystemNotificationInput): void
  /** Ask the platform for permission when it is still undecided. */
  requestPermission(): Promise<NotificationPermissionState>
  /** Remove platform listeners. */
  dispose(): void
}

type NotificationConstructor = new (title: string, options?: { body?: string; tag?: string }) => {
  onclick: (() => void) | null
  close(): void
}

interface NotificationGlobal {
  readonly permission: 'default' | 'granted' | 'denied'
  requestPermission?: () => Promise<'default' | 'granted' | 'denied'>
}

/**
 * System presenter using the Electron bridge in the desktop shell and the Web
 * Notifications API elsewhere. Electron renderers receive notification permission
 * by default, so both platforms share the same business triggers.
 */
export class WebSystemNotificationPresenter implements SystemNotificationPresenter {
  private readonly store: SnapshotStore<NotificationPermissionSnapshot>
  readonly permission: ObservableSnapshot<NotificationPermissionSnapshot>
  private readonly desktop: DesktopNotificationBridge | undefined
  private readonly web: (NotificationConstructor & NotificationGlobal) | undefined
  private disposed = false

  constructor() {
    const globals = globalThis as typeof globalThis & {
      dshDesktop?: { notifications?: DesktopNotificationBridge }
      Notification?: NotificationConstructor & NotificationGlobal
    }
    this.desktop = globals.dshDesktop?.notifications
    this.web = typeof globals.Notification === 'function' ? globals.Notification : undefined
    const state = this.currentState()
    this.store = createSnapshotStore<NotificationPermissionSnapshot>({ state, requesting: false })
    this.permission = this.store
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.refresh)
    if (typeof window !== 'undefined') window.addEventListener('focus', this.refresh)
  }

  private readonly refresh = (): void => {
    if (this.disposed) return
    const state = this.currentState()
    if (state !== this.store.getSnapshot().state) this.store.update((draft) => { draft.state = state })
  }

  private currentState(): NotificationPermissionState {
    if (this.desktop !== undefined) return 'granted'
    if (this.web === undefined) return 'unsupported'
    return this.web.permission
  }

  /** @inheritdoc */
  present(input: SystemNotificationInput): void {
    if (this.store.getSnapshot().state !== 'granted') return
    if (this.desktop !== undefined) {
      void this.desktop.show(input).catch((error: unknown) => {
        console.error('[notifications] Desktop notification could not be presented:', error)
      })
      return
    }
    if (this.web === undefined) return
    try {
      const notification = new this.web(input.title, { body: input.body, tag: input.tag })
      notification.onclick = () => {
        if (typeof window !== 'undefined') window.focus()
        notification.close()
      }
    } catch (error) {
      console.error('[notifications] Web notification could not be presented:', error)
    }
  }

  /** @inheritdoc */
  async requestPermission(): Promise<NotificationPermissionState> {
    const current = this.store.getSnapshot()
    if (current.state !== 'default' || current.requesting) return current.state
    if (this.web?.requestPermission === undefined) return current.state
    this.store.update((draft) => { draft.requesting = true })
    try {
      const next = await this.web.requestPermission()
      if (!this.disposed) this.store.update((draft) => { draft.state = next; draft.requesting = false })
      return next
    } catch (error) {
      if (!this.disposed) this.store.update((draft) => { draft.requesting = false })
      throw error
    }
  }

  /** @inheritdoc */
  dispose(): void {
    this.disposed = true
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.refresh)
    if (typeof window !== 'undefined') window.removeEventListener('focus', this.refresh)
  }
}
