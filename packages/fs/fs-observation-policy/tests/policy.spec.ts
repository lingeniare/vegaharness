/** Event-level policy tests; no filesystem provider is needed because the plugin performs no I/O. */

import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import type { FsTargetKey, FsVersion } from '@deepseek-ai/dsh-fs'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { FsObservation, FsTarget, FsWriteIntent } from '@deepseek-ai/dsh-fs'
import SessionStore, { SessionLogOffset } from '@deepseek-ai/dsh-session'
import type { Session } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import * as FsPolicy from '@deepseek-ai/dsh-fs-observation-policy'
import type { FsObservationActor } from '@deepseek-ai/dsh-fs-observation-policy'

function target(path: string): FsTarget {
  return { targetKey: brandString<FsTargetKey>(path), displayPath: path }
}
const ownerExec = (session: Session): FsObservationActor => ({ agent: { session } })
const present = (version: string): FsObservation => ({ kind: 'present', version: brandString<FsVersion>(version) })
const absent: FsObservation = { kind: 'absent' }

/** Dispatch the write-intent waterfall with the bare default thunk. */
function writeIntent(ctx: Context, t: FsTarget, actor: object | undefined): Promise<FsWriteIntent | undefined> {
  return ctx.waterfall('fs/write-intent', t, actor, () => undefined)
}
/** Dispatch the edit-intent waterfall with the bare default thunk. */
function editIntent(ctx: Context, t: FsTarget, actor: object | undefined): Promise<{ version: FsVersion } | undefined> {
  return ctx.waterfall('fs/edit-intent', t, actor, () => undefined)
}

async function setup() {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(SessionStore)
  await ctx.plugin(SessionProjectionRegistry)
  const fiber = await ctx.plugin(FsPolicy)
  return { ctx, fiber }
}

function owner(ctx: Context): FsObservationActor {
  return ownerExec(ctx.sessions.create())
}

describe('registration / disposal', () => {
  it('registers no service API (it is a plugin, not ctx.fsPolicy)', async () => {
    const { ctx } = await setup()
    expect((ctx as Context & { fsPolicy?: unknown }).fsPolicy).toBeUndefined()
  })

  it('requires sessionProjections and mounts once the registry is available', async () => {
    expect(FsPolicy.inject).toEqual(['sessionProjections'])
    const { ctx } = await setup()
    // The listener is live: an unobserved write decides createIfAbsent.
    expect(await writeIntent(ctx, target('a.txt'), undefined)).toEqual({ kind: 'createIfAbsent' })
  })
})

describe('write-intent decision', () => {
  it('an unobserved target decides createIfAbsent', async () => {
    const { ctx } = await setup()
    expect(await writeIntent(ctx, target('a.txt'), owner(ctx))).toEqual({ kind: 'createIfAbsent' })
  })

  it('a no-owner actor decides createIfAbsent', async () => {
    const { ctx } = await setup()
    expect(await writeIntent(ctx, target('a.txt'), undefined)).toEqual({ kind: 'createIfAbsent' })
    expect(await writeIntent(ctx, target('a.txt'), {})).toEqual({ kind: 'createIfAbsent' })
  })

  it('an actor with an agent but no session has no owner (createIfAbsent)', async () => {
    const { ctx } = await setup()
    expect(await writeIntent(ctx, target('a.txt'), { agent: {} })).toEqual({ kind: 'createIfAbsent' })
  })

  it('an observed target decides replaceIfVersion at the observed version', async () => {
    const { ctx } = await setup()
    const exec = owner(ctx)
    ctx.emit('fs/observed', target('a.txt'), present('v7'), exec)
    expect(await writeIntent(ctx, target('a.txt'), exec)).toEqual({ kind: 'replaceIfVersion', version: 'v7' })
  })

  it('a target observed absent decides createIfAbsent', async () => {
    const { ctx } = await setup()
    const exec = owner(ctx)
    ctx.emit('fs/observed', target('a.txt'), absent, exec)
    expect(await writeIntent(ctx, target('a.txt'), exec)).toEqual({ kind: 'createIfAbsent' })
  })
})

describe('edit-intent decision', () => {
  it('rejects an unread edit with FS_NOT_OBSERVED', async () => {
    const { ctx } = await setup()
    await expect(editIntent(ctx, target('a.txt'), owner(ctx))).rejects.toMatchObject({
      code: 'FS_NOT_OBSERVED',
      message: 'edit requires reading "a.txt" first',
    })
  })

  it('rejects an edit with no owner (cannot prove prior observation)', async () => {
    const { ctx } = await setup()
    await expect(editIntent(ctx, target('a.txt'), undefined)).rejects.toMatchObject({ code: 'FS_NOT_OBSERVED' })
  })

  it('rejects an edit whose actor has an agent but no session (no owner)', async () => {
    const { ctx } = await setup()
    await expect(editIntent(ctx, target('a.txt'), { agent: {} })).rejects.toMatchObject({ code: 'FS_NOT_OBSERVED' })
  })

  it('returns the observed version as the CAS basis after an observation', async () => {
    const { ctx } = await setup()
    const exec = owner(ctx)
    ctx.emit('fs/observed', target('a.txt'), present('v3'), exec)
    expect(await editIntent(ctx, target('a.txt'), exec)).toEqual({ version: 'v3' })
  })

  it('rejects editing a target observed absent with FS_NOT_FOUND', async () => {
    const { ctx } = await setup()
    const exec = owner(ctx)
    ctx.emit('fs/observed', target('a.txt'), absent, exec)
    await expect(editIntent(ctx, target('a.txt'), exec)).rejects.toMatchObject({ code: 'FS_NOT_FOUND' })
  })
})

describe('observed-state is the durable prior-observation record', () => {
  it('a read observation authorizes an in-place write at that version', async () => {
    const { ctx } = await setup()
    const exec = owner(ctx)
    ctx.emit('fs/observed', target('a.txt'), present('v0'), exec) // a read
    expect(await writeIntent(ctx, target('a.txt'), exec)).toEqual({ kind: 'replaceIfVersion', version: 'v0' })
  })

  it('a write/edit observation refreshes the basis, so the next edit needs no re-read', async () => {
    const { ctx } = await setup()
    const exec = owner(ctx)
    ctx.emit('fs/observed', target('a.txt'), present('v1'), exec)
    expect(await editIntent(ctx, target('a.txt'), exec)).toEqual({ version: 'v1' })
    ctx.emit('fs/observed', target('a.txt'), present('v2'), exec)
    expect(await editIntent(ctx, target('a.txt'), exec)).toEqual({ version: 'v2' })
  })

  it('appends one log-only fs/observation record and suppresses exact duplicates', async () => {
    const { ctx } = await setup()
    const session = ctx.sessions.create()
    const exec = ownerExec(session)
    ctx.emit('fs/observed', target('a.txt'), present('v1'), exec)
    ctx.emit('fs/observed', target('a.txt'), present('v1'), exec)
    const observations = session.snapshotEvents().filter(event => event.type === 'fs/observation')
    expect(observations).toHaveLength(1)
    expect(observations[0]).toMatchObject({
      data: { targetKey: 'a.txt', observation: { kind: 'present', version: 'v1' } },
    })
    expect(observations[0]).not.toHaveProperty('surfaceOp')
  })

  it('contains a Session append failure: the emission does not throw and no authority is granted', async () => {
    const { ctx } = await setup()
    const session = ctx.sessions.create()
    const exec = ownerExec(session)
    vi.spyOn(session, 'append').mockImplementation(() => { throw new Error('append failed') })
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    expect(() => { ctx.emit('fs/observed', target('a.txt'), present('v1'), exec) }).not.toThrow()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('could not persist the observation of "a.txt": append failed'))
    await expect(editIntent(ctx, target('a.txt'), exec)).rejects.toMatchObject({ code: 'FS_NOT_OBSERVED' })
  })

  it('a no-owner observation records nothing', async () => {
    const { ctx } = await setup()
    ctx.emit('fs/observed', target('a.txt'), present('v0'), undefined)
    await expect(editIntent(ctx, target('a.txt'), owner(ctx))).rejects.toMatchObject({ code: 'FS_NOT_OBSERVED' })
  })

  it('keeps process-local observations for an opaque non-Session owner object', async () => {
    const { ctx } = await setup()
    const exec: FsObservationActor = { agent: { session: {} } }
    ctx.emit('fs/observed', target('a.txt'), present('v4'), exec)
    expect(await editIntent(ctx, target('a.txt'), exec)).toEqual({ version: 'v4' })
    await expect(editIntent(ctx, target('a.txt'), { agent: { session: {} } })).rejects.toMatchObject({ code: 'FS_NOT_OBSERVED' })
  })

  it('supports present → absent → present transitions for one owner', async () => {
    const { ctx } = await setup()
    const exec = owner(ctx)
    const a = target('a.txt')
    ctx.emit('fs/observed', a, present('v1'), exec)
    expect(await writeIntent(ctx, a, exec)).toEqual({ kind: 'replaceIfVersion', version: 'v1' })

    ctx.emit('fs/observed', a, absent, exec)
    expect(await writeIntent(ctx, a, exec)).toEqual({ kind: 'createIfAbsent' })
    await expect(editIntent(ctx, a, exec)).rejects.toMatchObject({ code: 'FS_NOT_FOUND' })

    ctx.emit('fs/observed', a, present('v2'), exec)
    expect(await editIntent(ctx, a, exec)).toEqual({ version: 'v2' })
  })

  it('restores present and absent observations from a replayed session log', async () => {
    const first = await setup()
    const original = first.ctx.sessions.create()
    const originalExec = ownerExec(original)
    first.ctx.emit('fs/observed', target('present.txt'), present('v9'), originalExec)
    first.ctx.emit('fs/observed', target('absent.txt'), absent, originalExec)
    const seed = original.snapshotEvents()

    const second = await setup()
    const restored = second.ctx.sessions.create(original.id, {
      seed,
      meta: { createdAt: original.header.createdAt },
    })
    const restoredExec = ownerExec(restored)
    expect(await editIntent(second.ctx, target('present.txt'), restoredExec)).toEqual({ version: 'v9' })
    await expect(editIntent(second.ctx, target('absent.txt'), restoredExec)).rejects.toMatchObject({ code: 'FS_NOT_FOUND' })
  })

  it('validates and reuses a persisted projection checkpoint on cold restore', async () => {
    const { ctx } = await setup()
    const original = ctx.sessions.create()
    const exec = ownerExec(original)
    ctx.emit('fs/observed', target('present.txt'), present('v9'), exec)
    ctx.emit('fs/observed', target('absent.txt'), absent, exec)
    const seed = original.snapshotEvents()
    const checkpoint = JSON.parse(
      JSON.stringify(ctx.sessionProjections.checkpoint(original)),
    ) as ReturnType<typeof ctx.sessionProjections.checkpoint>

    const restored = ctx.sessionProjections.restore(
      checkpoint,
      seed,
      SessionLogOffset(0),
      original.header,
      original.inheritedEventCount,
    )
    expect(restored.checkpoint['fsObservations']).toMatchObject({
      ver: 1,
      val: {
        observations: {
          'present.txt': { kind: 'present', version: 'v9' },
          'absent.txt': { kind: 'absent' },
        },
      },
    })
  })
})

describe('multi-owner isolation', () => {
  it('owner A observing does not grant owner B edit authority', async () => {
    const { ctx } = await setup()
    const a = owner(ctx)
    const b = owner(ctx)
    ctx.emit('fs/observed', target('a.txt'), present('v0'), a)
    await expect(editIntent(ctx, target('a.txt'), b)).rejects.toMatchObject({ code: 'FS_NOT_OBSERVED' })
    expect(await editIntent(ctx, target('a.txt'), a)).toEqual({ version: 'v0' })
  })

  it('each owner records its own observed version independently', async () => {
    const { ctx } = await setup()
    const a = owner(ctx)
    const b = owner(ctx)
    ctx.emit('fs/observed', target('a.txt'), present('v0'), a)
    expect(await writeIntent(ctx, target('a.txt'), b)).toEqual({ kind: 'createIfAbsent' })
    expect(await writeIntent(ctx, target('a.txt'), a)).toEqual({ kind: 'replaceIfVersion', version: 'v0' })
  })
})

describe('single-slot, first-wins', () => {
  it('fully decides the slot without calling next() (the bare default is unreached)', async () => {
    const { ctx } = await setup()
    let defaultRan = false
    const intent = await ctx.waterfall('fs/write-intent', target('a.txt'), owner(ctx), () => {
      defaultRan = true
      return undefined
    })
    expect(intent).toEqual({ kind: 'createIfAbsent' })
    expect(defaultRan).toBe(false)
  })

  it('a SECOND decider registered AFTER fs-observation-policy is not reached (first-wins short-circuit)', async () => {
    const { ctx } = await setup()
    let secondRan = false
    ctx.on('fs/edit-intent', () => {
      secondRan = true
      return Promise.resolve(undefined)
    })
    const exec = owner(ctx)
    ctx.emit('fs/observed', target('a.txt'), present('v0'), exec)
    await editIntent(ctx, target('a.txt'), exec)
    expect(secondRan).toBe(false)
  })

  it('a SECOND write-intent decider registered AFTER fs-observation-policy is not reached', async () => {
    const { ctx } = await setup()
    let secondRan = false
    ctx.on('fs/write-intent', () => {
      secondRan = true
      return Promise.resolve(undefined)
    })
    await writeIntent(ctx, target('a.txt'), owner(ctx))
    expect(secondRan).toBe(false)
  })
})

describe('disposal releases listeners and registration (HMR safety)', () => {
  it('a remounted plugin rebuilds the durable state instead of retaining process state', async () => {
    const ctx = new Context()
    onTestFinished(async () => { await ctx.fiber.dispose() })
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    const exec = owner(ctx)
    const fiber = await ctx.plugin(FsPolicy)
    ctx.emit('fs/observed', target('a.txt'), present('v0'), exec)
    expect(await editIntent(ctx, target('a.txt'), exec)).toEqual({ version: 'v0' })
    await fiber.dispose()

    await ctx.plugin(FsPolicy)
    // The same log, not process-local memory, authorizes the resumed owner.
    expect(await editIntent(ctx, target('a.txt'), exec)).toEqual({ version: 'v0' })
  })

  it('no listeners remain after disposal (the gate no longer decides)', async () => {
    const { ctx, fiber } = await setup()
    await fiber.dispose()
    expect(await writeIntent(ctx, target('a.txt'), owner(ctx))).toBeUndefined()
  })
})

describe('delete-intent decision', () => {
  it('rejects unseen and absent sources, returns a present version, and releases its listener on disposal', async () => {
    const { ctx, fiber } = await setup()
    const actor = owner(ctx)
    const t = target('a')
    const intent = () => ctx.waterfall('fs/delete-intent', t, actor, () => undefined)
    try {
      await expect(intent()).rejects.toMatchObject({ code: 'FS_NOT_OBSERVED', message: 'delete requires reading "a" first' })
      ctx.emit('fs/observed', t, absent, actor)
      await expect(intent()).rejects.toMatchObject({ code: 'FS_NOT_FOUND', message: 'cannot delete "a": not found' })
      ctx.emit('fs/observed', t, present('v7'), actor)
      expect(await intent()).toEqual({ version: 'v7' })
    } finally { await fiber.dispose() }
    expect(await intent()).toBeUndefined()
  })
})
