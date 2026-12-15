/** General Settings notification preferences and system-permission flow. */

import { useCallback, useState } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { DEFAULT_NOTIFICATION_SETTINGS, type NotificationSettings } from '../notification-settings.ts'
import type { NotificationsKey } from './locales.ts'
import type { NotificationPermissionSnapshot, NotificationPermissionState } from './presenter.ts'
import css from './NotificationsRow.module.css'

/** Boolean settings fields exposed as independent categories. */
export type NotificationCategoryField = 'requests' | 'turnCompletions' | 'backgroundJobs'

/** Injected business face: the shared settings form and platform permission presenter. */
export interface NotificationsRowInjected {
  hooks: {
    /** Host-synced notification section. */
    notificationSettings: ConfigForm<NotificationSettings>
    /** Browser/Desktop permission state. */
    notificationPermission: ObservableSnapshot<NotificationPermissionSnapshot>
  }
  /** Write one boolean preference. */
  setField(field: 'enabled' | NotificationCategoryField, value: boolean): Promise<boolean>
  /** Open the platform permission prompt when it is undecided. */
  requestPermission(): Promise<NotificationPermissionState>
}

/** Full component props: runtime share + locale seat + injected face. */
export type NotificationsRowProps =
  PropsRuntime<'settings.general.group.notifications.item'>
  & PropsLocale<'settings.notifications'>
  & InjectFace<NotificationsRowInjected>

interface CategorySpec {
  readonly field: NotificationCategoryField
  readonly title: NotificationsKey
  readonly description: NotificationsKey
}

const CATEGORIES: readonly CategorySpec[] = [
  { field: 'requests', title: 'settings.requests.title', description: 'settings.requests.description' },
  { field: 'turnCompletions', title: 'settings.turnCompletions.title', description: 'settings.turnCompletions.description' },
  { field: 'backgroundJobs', title: 'settings.backgroundJobs.title', description: 'settings.backgroundJobs.description' },
]

/**
 * Render notification preferences.
 * @param props - composed slot props.
 * @returns the Notifications settings group content.
 */
export function NotificationsRow({
  t, useNotificationSettings, useNotificationPermission, setField, requestPermission,
}: NotificationsRowProps) {
  const form = useNotificationSettings(value => value)
  const permission = useNotificationPermission(value => value)
  const [busyField, setBusyField] = useState<'enabled' | NotificationCategoryField | undefined>()
  const [permissionBusy, setPermissionBusy] = useState(false)
  const [writeFailed, setWriteFailed] = useState(false)
  const [permissionFailed, setPermissionFailed] = useState(false)
  const values = form.value ?? DEFAULT_NOTIFICATION_SETTINGS
  const ready = form.status === 'ready'
  const unavailable = !ready || !form.writable
  const save = useCallback((field: 'enabled' | NotificationCategoryField, value: boolean): void => {
    setWriteFailed(false)
    setBusyField(field)
    void setField(field, value)
      .then((accepted) => { if (!accepted) setWriteFailed(true) })
      .catch(() => { setWriteFailed(true) })
      .finally(() => { setBusyField(current => current === field ? undefined : current) })
  }, [setField])
  const allow = useCallback((): void => {
    setPermissionFailed(false)
    setPermissionBusy(true)
    void requestPermission()
      .catch(() => { setPermissionFailed(true) })
      .finally(() => { setPermissionBusy(false) })
  }, [requestPermission])
  const onEnabledChange = useCallback((next: boolean) => { save('enabled', next) }, [save])
  return <div className={css.group}>
    <div className={css.row}>
      <div>
        <div className={css.title}>{t('settings.title')}</div>
        <div className={css.description}>{t('settings.description')}</div>
        {form.status === 'unavailable' && <div className={css.warning}>{t('settings.unavailable')}</div>}
        {permission.state === 'default' && <>
          <div className={css.description}>{t('settings.permissionDefault')}</div>
          <button type="button" className={css.allow} disabled={permissionBusy || permission.requesting} onClick={allow}>
            {t('settings.permissionAllow')}
          </button>
        </>}
        {permission.state === 'denied' && <div className={css.warning}>{t('settings.permissionDenied')}</div>}
        {permission.state === 'unsupported' && <div className={css.warning}>{t('settings.permissionUnsupported')}</div>}
        {permissionFailed && <div role="alert" className={css.error}>{t('settings.permissionError')}</div>}
        {writeFailed && <div role="alert" className={css.error}>{t('settings.writeError')}</div>}
      </div>
      <Switch checked={values.enabled} disabled={unavailable || busyField === 'enabled'} label={t('settings.enabled')}
        onChange={onEnabledChange} />
    </div>
    {CATEGORIES.map(({ field, title, description }) => (
      <CategoryRow
        key={field}
        field={field}
        title={title}
        description={description}
        checked={values[field]}
        disabled={unavailable || busyField === field || !values.enabled}
        onSave={save}
        t={t}
      />
    ))}
  </div>
}

/** One notification category row with its own stable change handler. */
function CategoryRow({ field, title, description, checked, disabled, onSave, t }: {
  field: NotificationCategoryField
  title: NotificationsKey
  description: NotificationsKey
  checked: boolean
  disabled: boolean
  onSave: (field: 'enabled' | NotificationCategoryField, value: boolean) => void
  t: NotificationsRowProps['t']
}) {
  const onChange = useCallback((next: boolean) => { onSave(field, next) }, [field, onSave])
  return <div className={`${css.row} ${css.category}`}>
    <div>
      <div className={css.title}>{t(title)}</div>
      <div className={css.description}>{t(description)}</div>
    </div>
    <Switch checked={checked} disabled={disabled} label={t(title)} onChange={onChange} />
  </div>
}
