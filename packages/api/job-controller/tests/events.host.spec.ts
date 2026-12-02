/** Host settlement notification emission over the live job registry. */
import { describe, expect, it } from 'vitest'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import type { JobView } from '../src/types.ts'
import { JobController } from '../src/index.ts'
import { harness, registerAgent, startJob } from './host-harness.ts'

describe('JobController settlement events', () => {
  it('emits api-job/settled with the committed terminal projection', async () => {
    const ctx = await harness()
    await ctx.plugin(TypertRegistry)
    await ctx.plugin(JobController, {})
    const owner = await registerAgent(ctx, 'notification-owner')
    const seen: JobView[] = []
    const dispose = ctx.on('api-job/settled', (job) => { seen.push(job) })
    const job = startJob(ctx, { label: 'notify me', owner: owner.id })

    await job.settle({ status: 'completed', detail: 'exit code: 0' })
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({
      id: job.id,
      label: 'notify me',
      owner: owner.id,
      status: 'completed',
      detail: 'exit code: 0',
    })
    dispose()
    await ctx.fiber.dispose()
  })

  it('does not emit a settlement a live wait already delivered', async () => {
    const ctx = await harness()
    await ctx.plugin(TypertRegistry)
    await ctx.plugin(JobController, {})
    const owner = await registerAgent(ctx, 'awaited-owner')
    const seen: JobView[] = []
    const dispose = ctx.on('api-job/settled', (job) => { seen.push(job) })
    const job = startJob(ctx, { label: 'awaited', owner: owner.id })
    const waiting = ctx.jobs.wait(job.id, 1000, owner.id)

    await job.settle({ status: 'completed' })
    await expect(waiting).resolves.toMatchObject({ id: job.id, status: 'completed' })
    expect(seen).toHaveLength(0)
    dispose()
    await ctx.fiber.dispose()
  })
})
