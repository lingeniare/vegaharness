// @vitest-environment jsdom
/**
 * NotificationsRow settings presentation: Host-synced values drive every switch,
 * writes go through the injected form callbacks, and the platform permission
 * prompt is explicit user action.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { bindSnapshotSelector, makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { en as commonEn } from '@deepseek-ai/dsh-client-locale/src/locales/en.ts'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import { DEFAULT_NOTIFICATION_SETTINGS, type NotificationSettings } from '../src/notification-settings.ts'
import { NotificationsRow, type NotificationsRowProps } from '../src/client/NotificationsRow.tsx'
import { en } from '../src/client/locales.ts'
import type { NotificationPermissionSnapshot } from '../src/client/presenter.ts'

afterEach(cleanup)

const t: NotificationsRowProps['t'] = makeTranslate(en, commonEn)

const formSnapshot = (over: Partial<ConfigFormSnapshot<NotificationSettings>> = {}): ConfigFormSnapshot<NotificationSettings> => ({
  status: 'ready',
  value: { ...DEFAULT_NOTIFICATION_SETTINGS },
  base: undefined,
  user: undefined,
  revision: 1,
  writable: true,
  ...over,
})

const permissionSnapshot = (over: Partial<NotificationPermissionSnapshot> = {}): NotificationPermissionSnapshot => ({
  state: 'granted',
  requesting: false,
  ...over,
})

function setup(options: {
  form?: ConfigFormSnapshot<NotificationSettings>
  permission?: NotificationPermissionSnapshot
  setField?: NotificationsRowProps['setField']
  requestPermission?: NotificationsRowProps['requestPermission']
} = {}) {
  const form = createSnapshotStore(options.form ?? formSnapshot())
  const permission = createSnapshotStore(options.permission ?? permissionSnapshot())
  const setField = options.setField ?? vi.fn(() => Promise.resolve(true))
  const requestPermission = options.requestPermission ?? vi.fn(() => Promise.resolve('granted' as const))
  const props = {
    t,
    useNotificationSettings: bindSnapshotSelector(form),
    useNotificationPermission: bindSnapshotSelector(permission),
    setField,
    requestPermission,
  } as NotificationsRowProps
  return { form, permission, setField, requestPermission, view: render(<NotificationsRow {...props} />) }
}

describe('NotificationsRow', () => {
  it('renders the master and category switches from the Host-synced section', () => {
    setup({ form: formSnapshot({ value: { enabled: true, requests: false, turnCompletions: true, backgroundJobs: false } }) })
    expect(screen.getByRole('switch', { name: 'Enable notifications' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('switch', { name: 'Approvals and questions' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByRole('switch', { name: 'Turn completion' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('switch', { name: 'Background jobs' }).getAttribute('aria-checked')).toBe('false')
  })

  it('writes the master and category fields through the injected callback', () => {
    const { setField } = setup()
    fireEvent.click(screen.getByRole('switch', { name: 'Enable notifications' }))
    expect(setField).toHaveBeenCalledWith('enabled', false)
    fireEvent.click(screen.getByRole('switch', { name: 'Background jobs' }))
    expect(setField).toHaveBeenCalledWith('backgroundJobs', false)
  })

  it('disables category switches while the master switch is off and all switches while writes are unavailable', () => {
    setup({
      form: formSnapshot({
        value: { enabled: false, requests: true, turnCompletions: true, backgroundJobs: true },
        writable: false,
      }),
    })
    for (const name of ['Enable notifications', 'Approvals and questions', 'Turn completion', 'Background jobs']) {
      expect(screen.getByRole('switch', { name }).hasAttribute('disabled')).toBe(true)
    }
  })

  it('requests permission only from the explicit allow action', async () => {
    const requestPermission = vi.fn(() => Promise.resolve('granted' as const))
    setup({ permission: permissionSnapshot({ state: 'default' }), requestPermission })
    const allow = screen.getByRole('button', { name: 'Allow notifications' })
    expect(requestPermission).not.toHaveBeenCalled()
    fireEvent.click(allow)
    expect(requestPermission).toHaveBeenCalledOnce()
    expect(await screen.findByText('Allow system notifications to receive alerts outside the app.')).toBeDefined()
  })

  it('shows denied and unsupported platform states without an allow action', () => {
    const denied = setup({ permission: permissionSnapshot({ state: 'denied' }) })
    expect(denied.view.getByText('Notifications are blocked in the browser or operating system. Enable them there.')).toBeDefined()
    expect(denied.view.queryByRole('button', { name: 'Allow notifications' })).toBeNull()
    cleanup()
    const unsupported = setup({ permission: permissionSnapshot({ state: 'unsupported' }) })
    expect(unsupported.view.getByText('System notifications are not available in this environment.')).toBeDefined()
  })

  it('shows a write error only after a refused or failed write', async () => {
    setup({ setField: vi.fn(() => Promise.resolve(false)) })
    fireEvent.click(screen.getByRole('switch', { name: 'Enable notifications' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'The setting could not be saved')
    cleanup()
    setup({ setField: vi.fn(() => Promise.reject(new Error('transport down'))) })
    fireEvent.click(screen.getByRole('switch', { name: 'Enable notifications' }))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'The setting could not be saved')
  })
})
