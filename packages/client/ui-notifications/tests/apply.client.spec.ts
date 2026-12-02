// @vitest-environment jsdom
/**
 * ui-notifications in the shipped web-client composition: the Host row is in the
 * web roster and its browser half fills the General Settings notifications seat.
 */
import { beforeEach, afterEach, expect, vi } from 'vitest'
import { createClientTest, webApp } from '@deepseek-ai/dsh-client-test-runtime/src/assembly/index.ts'
import { NotificationsRow } from '../src/client/NotificationsRow.tsx'

const it = createClientTest({ roster: webApp })

beforeEach(() => {
  vi.stubEnv('DSH_CLIENT_VERSION', '0.0.0-test')
  vi.stubGlobal('screen', { width: 1512, height: 982 })
  vi.stubGlobal('devicePixelRatio', 2)
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

it('registers the system-notification settings rows in the shipped composition', async ({ start }) => {
  const c = await start()
  const mine = c.ctx.slots.entries('settings.general.group.notifications.item')
    .find(entry => entry.component === NotificationsRow)
  expect(mine).toBeDefined()
  expect(mine?.locale).toBe('settings.notifications')
}, 120_000)
