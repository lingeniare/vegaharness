/**
 * ui-notifications browser half on a real SlotRegistry: the plugin occupies the
 * General Settings notifications item seat, binds the shared settings form and
 * permission source, forwards writes, and empties the seat on teardown (HMR safety).
 */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import type { SessionListState } from '@deepseek-ai/dsh-api-session-controller/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { syncedConfig } from '@deepseek-ai/dsh-client-test-runtime'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { ConfigForm, ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { Config } from '../src/index.ts'
import { DEFAULT_NOTIFICATION_SETTINGS, type NotificationSettings } from '../src/notification-settings.ts'
import { apply, inject } from '../src/client/index.ts'
import { NotificationsRow, type NotificationsRowInjected } from '../src/client/NotificationsRow.tsx'

const SLOT = 'settings.general.group.notifications.item'

function formBench(setImpl: (field: string, value: unknown) => Promise<boolean> = () => Promise.resolve(true)) {
  const store = createSnapshotStore<ConfigFormSnapshot<NotificationSettings>>({
    status: 'ready',
    value: { ...DEFAULT_NOTIFICATION_SETTINGS },
    base: undefined,
    user: undefined,
    revision: 1,
    writable: true,
  })
  const set = vi.fn(setImpl)
  const form: ConfigForm<NotificationSettings> = {
    getSnapshot: () => store.getSnapshot(),
    subscribe: listener => store.subscribe(listener),
    mutate: vi.fn(() => Promise.resolve(true)),
    set,
    unset: vi.fn(() => Promise.resolve(true)),
  }
  return { form, set }
}

function bench() {
  const ctx = new Context()
  const { form, set } = formBench()
  const list = createSnapshotStore<SessionListState>({ ids: [], byId: {}, phase: 'ready', projectionsBySession: {} })
  const table = createSnapshotStore<SessionStatusSnapshot>(new Map())
  const readingReady = createSnapshotStore(true)
  const sessionStatus = {
    getSnapshot: () => table.getSnapshot(),
    subscribe: (listener: () => void) => table.subscribe(listener),
    readingReady,
    mark: vi.fn(() => Promise.resolve()),
  }
  ctx.provide('locale', new LocaleRuntime(ctx))
  ctx.provide('configForms', { get: () => form } as never)
  ctx.provide('sessions', { list } as never)
  ctx.provide('remote', { $on: vi.fn(() => () => {}) } as never)
  ctx.provide('uiSession', { sessionStatus } as never)
  ctx.provide('uiSession.sessionStatus', sessionStatus as never)
  return { ctx, form, set }
}

async function boot(ctx: Context) {
  await ctx.plugin(SlotRegistry).await()
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({
    name: 'root',
    children: { [SLOT]: { kind: 'list', scope: 'root' } },
  } as never, () => null)
  return slots
}

async function start(ctx: Context) {
  return ctx.plugin({ inject: [...inject], apply }, syncedConfig<Config>({
    enabled: true,
    requests: true,
    turnCompletions: true,
    backgroundJobs: true,
  }))
}

describe('ui-notifications browser apply', () => {
  it('declares every service it binds', () => {
    expect(inject).toEqual([
      'slots', 'locale', 'remote', 'configForms', 'sessions', 'uiSession', 'uiSession.sessionStatus',
    ])
  })

  it('waits until General Settings declares the notifications item seat', async () => {
    const { ctx } = bench()
    await ctx.plugin(SlotRegistry).await()
    const fiber = await start(ctx)
    await fiber.await()
    expect(ctx.slots.entries(SLOT)).toHaveLength(0)
    ctx.slots.register({
      name: 'root', children: { [SLOT]: { kind: 'list', scope: 'root' } },
    } as never, () => null)
    await Promise.resolve()
    expect(ctx.slots.entries(SLOT)).toHaveLength(1)
    await fiber.dispose()
  })

  it('binds settings and permission hooks, forwards writes, and empties the seat on teardown', async () => {
    const { ctx, form, set } = bench()
    const slots = await boot(ctx)
    const fiber = await start(ctx)
    await fiber.await()
    const entry = slots.entries(SLOT)[0]!
    expect(entry.component).toBe(NotificationsRow)
    expect(entry.locale).toBe('settings.notifications')
    const injected: NotificationsRowInjected = Reflect.apply(entry.inject as (...args: never[]) => never, undefined, [])
    expect(injected.hooks.notificationSettings).toBe(form)
    expect(injected.hooks.notificationPermission.getSnapshot()).toEqual({ state: 'unsupported', requesting: false })
    await expect(injected.setField('requests', false)).resolves.toBe(true)
    expect(set).toHaveBeenCalledExactlyOnceWith('requests', false)
    await expect(injected.requestPermission()).resolves.toBe('unsupported')
    await fiber.dispose()
    expect(slots.entries(SLOT)).toHaveLength(0)
  })
})
