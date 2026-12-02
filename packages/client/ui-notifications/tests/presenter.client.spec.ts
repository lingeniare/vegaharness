// @vitest-environment jsdom
/** System notification presenter platform selection, permission state, and click focus. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebSystemNotificationPresenter } from '../src/client/presenter.ts'

type Permission = 'default' | 'granted' | 'denied'

class FakeNotification {
  static permission: Permission = 'granted'
  static requestPermission: (() => Promise<Permission>) | undefined
  static instances: FakeNotification[] = []
  onclick: (() => void) | null = null
  readonly close = vi.fn()
  readonly title: string
  readonly options: { body?: string; tag?: string } | undefined

  constructor(title: string, options?: { body?: string; tag?: string }) {
    this.title = title
    this.options = options
    FakeNotification.instances.push(this)
  }

  static reset(permission: Permission): void {
    FakeNotification.permission = permission
    FakeNotification.requestPermission = undefined
    FakeNotification.instances = []
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('WebSystemNotificationPresenter', () => {
  it('reports unsupported and drops presentation without a Web or Desktop presenter', async () => {
    const presenter = new WebSystemNotificationPresenter()
    expect(presenter.permission.getSnapshot()).toEqual({ state: 'unsupported', requesting: false })
    presenter.present({ title: 'Title', body: 'Body', tag: 'tag' })
    await expect(presenter.requestPermission()).resolves.toBe('unsupported')
    presenter.dispose()
  })

  it('presents granted Web notifications and focuses the window on click', () => {
    FakeNotification.reset('granted')
    vi.stubGlobal('Notification', FakeNotification)
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => {})
    const presenter = new WebSystemNotificationPresenter()
    expect(presenter.permission.getSnapshot().state).toBe('granted')

    presenter.present({ title: 'Turn completed', body: 'Build finished', tag: 'turn:s:2' })
    expect(FakeNotification.instances).toHaveLength(1)
    expect(FakeNotification.instances[0]).toMatchObject({
      title: 'Turn completed', options: { body: 'Build finished', tag: 'turn:s:2' },
    })
    FakeNotification.instances[0]?.onclick?.()
    expect(focus).toHaveBeenCalledOnce()
    expect(FakeNotification.instances[0]?.close).toHaveBeenCalledOnce()
    presenter.dispose()
  })

  it('suppresses Web presentation while permission is default or denied', () => {
    for (const permission of ['default', 'denied'] as const) {
      FakeNotification.reset(permission)
      vi.stubGlobal('Notification', FakeNotification)
      const presenter = new WebSystemNotificationPresenter()
      presenter.present({ title: 'Title', body: 'Body', tag: permission })
      expect(FakeNotification.instances).toHaveLength(0)
      presenter.dispose()
      vi.unstubAllGlobals()
    }
  })

  it('requests Web permission once and publishes the result', async () => {
    FakeNotification.reset('default')
    vi.stubGlobal('Notification', FakeNotification)
    let resolvePermission!: (permission: Permission) => void
    const request = vi.fn(() => new Promise<Permission>((resolve) => { resolvePermission = resolve }))
    FakeNotification.requestPermission = request
    const presenter = new WebSystemNotificationPresenter()

    const first = presenter.requestPermission()
    expect(presenter.permission.getSnapshot()).toEqual({ state: 'default', requesting: true })
    await expect(presenter.requestPermission()).resolves.toBe('default')
    resolvePermission('granted')
    await expect(first).resolves.toBe('granted')
    expect(presenter.permission.getSnapshot()).toEqual({ state: 'granted', requesting: false })
    expect(request).toHaveBeenCalledOnce()
    presenter.dispose()
  })

  it('clears the requesting flag when a permission prompt fails', async () => {
    FakeNotification.reset('default')
    vi.stubGlobal('Notification', FakeNotification)
    FakeNotification.requestPermission = vi.fn(() => Promise.reject(new Error('dismissed')))
    const presenter = new WebSystemNotificationPresenter()
    await expect(presenter.requestPermission()).rejects.toThrow('dismissed')
    expect(presenter.permission.getSnapshot()).toEqual({ state: 'default', requesting: false })
    presenter.dispose()
  })

  it('prefers the Desktop bridge and reports bridge presentation failures', async () => {
    const show = vi.fn(() => Promise.reject(new Error('native unavailable')))
    vi.stubGlobal('dshDesktop', { notifications: { show } })
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    const presenter = new WebSystemNotificationPresenter()
    expect(presenter.permission.getSnapshot().state).toBe('granted')
    presenter.present({ title: 'Job', body: 'build', tag: 'job:1' })
    expect(show).toHaveBeenCalledExactlyOnceWith({ title: 'Job', body: 'build', tag: 'job:1' })
    await vi.waitFor(() => {
      expect(report).toHaveBeenCalledWith('[notifications] Desktop notification could not be presented:', expect.any(Error))
    })
    await expect(presenter.requestPermission()).resolves.toBe('granted')
    presenter.dispose()
  })

  it('refreshes Web permission on focus and visibility changes and stops after disposal', () => {
    FakeNotification.reset('default')
    vi.stubGlobal('Notification', FakeNotification)
    const presenter = new WebSystemNotificationPresenter()
    FakeNotification.permission = 'denied'
    window.dispatchEvent(new Event('focus'))
    expect(presenter.permission.getSnapshot().state).toBe('denied')
    FakeNotification.permission = 'granted'
    presenter.dispose()
    window.dispatchEvent(new Event('focus'))
    expect(presenter.permission.getSnapshot().state).toBe('denied')
  })
})
