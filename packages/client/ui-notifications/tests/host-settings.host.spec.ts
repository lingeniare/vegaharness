/** Host notification settings presentation registration. */
import { Context } from '@deepseek-ai/cordis'
import { expect, it, vi } from 'vitest'
import { apply } from '../src/index.ts'

it('registers the notification namespace as a hidden settings presentation and withdraws it on disposal', async () => {
  const ctx = new Context()
  const fiber = ctx.plugin({ apply })
  const dispose = vi.fn()
  const configure = vi.fn(() => dispose)
  ctx.provide('settings', { configure } as never)

  await vi.waitFor(() => { expect(configure).toHaveBeenCalledWith({ auto: false }, fiber.ctx.fiber) })
  await fiber.dispose()
  expect(dispose).toHaveBeenCalledOnce()
  await ctx.fiber.dispose()
})
