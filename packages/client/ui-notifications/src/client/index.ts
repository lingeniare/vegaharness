/** Browser notification plugin: system-notification triggers and their General Settings rows. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-job-controller/types'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-remotes/types'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SyncedConfig } from '@deepseek-ai/dsh-client-config/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-session-status/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { Config } from '../index.ts'
import { NOTIFICATION_SETTINGS_NAMESPACE, type NotificationSettings } from '../notification-settings.ts'
import { NotificationCenter } from './notification-center.ts'
import { NotificationsRow, type NotificationsRowInjected } from './NotificationsRow.tsx'
import { en, ru, type NotificationsKey } from './locales.ts'
import { WebSystemNotificationPresenter } from './presenter.ts'

export type { NotificationSettings } from '../notification-settings.ts'
export type { NotificationCategoryField, NotificationsRowInjected, NotificationsRowProps } from './NotificationsRow.tsx'
export type { NotificationsKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Notification settings and system-notification copy. */
    'settings.notifications': NotificationsKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'settings.notifications'

/** Required settings, Session status, Remote event, slot, and locale services. */
export const inject = [
  'slots', 'locale', 'remote', 'configForms', 'sessions', 'uiSession', 'uiSession.sessionStatus',
]

/**
 * Install the notification trigger engine and register its settings rows.
 * @param ctx - client root context.
 * @param config - Host-synced live notification preferences.
 */
export function apply(ctx: ClientContext, config: SyncedConfig<Config>): void {
  ctx.effect(() => ctx.locale.register(NS, { en, ru }), 'ui-notifications: dictionaries')
  const presenter = new WebSystemNotificationPresenter()
  ctx.effect(() => () => { presenter.dispose() }, 'ui-notifications: system presenter')
  const center = new NotificationCenter({
    config,
    sessions: ctx.sessions,
    status: ctx.uiSession.sessionStatus,
    presenter,
    t: ctx.locale.bind(NS),
  })
  ctx.effect(() => center.start(), 'ui-notifications: Session status triggers')
  ctx.effect(() => ctx.remote.$on('api-job/settled', (job) => { center.observeJob(job) }), 'ui-notifications: job settlements')
  const form = ctx.configForms.get<NotificationSettings>(NOTIFICATION_SETTINGS_NAMESPACE)
  ctx.slots.inject('settings.general.group.notifications.item', () => ctx.slots.register({
    name: 'settings.general.group.notifications.item',
    id: 'system-notifications',
    order: 10,
    locale: NS,
    inject: (): NotificationsRowInjected => ({
      hooks: { notificationSettings: form, notificationPermission: presenter.permission },
      setField: (field, value) => form.set(field, value),
      requestPermission: () => presenter.requestPermission(),
    }),
  }, NotificationsRow))
}
