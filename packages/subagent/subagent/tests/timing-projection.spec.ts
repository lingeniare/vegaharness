import { mountWorkingDirectoryFixture } from './working-directory-fixture.ts'
import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import SessionStore from '@deepseek-ai/dsh-session'
import type { SessionEvent, TurnEndReason } from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SubagentRuntime from '../src/index.ts'
import { SUBAGENT_DESCRIPTOR_VERSION } from '../src/descriptor.ts'
import { subagentIdentityProjectionDefinition, subagentTimingProjectionDefinition, type TimingState } from '../src/projection.ts'

function event(
  type: SessionEvent['type'],
  seq: number,
  time: number,
  reason: TurnEndReason = { kind: 'completed' },
): SessionEvent {
  return {
    type,
    seq,
    time,
    data: type === 'turn/end' ? { turn: 1, reason } : {},
  } as unknown as SessionEvent
}

function assistantMessage(seq: number, time: number, text: string | undefined): SessionEvent {
  return {
    type: 'assistant/message',
    seq,
    time,
    data: {
      turn: 1, step: 1,
      stream: [],
      message: { content: text === undefined ? [] : [{ type: 'text', text }] },
    },
  } as unknown as SessionEvent
}

function assistantAttempt(seq: number, time: number, text: string): SessionEvent {
  return {
    type: 'assistant/attempt',
    seq,
    time,
    data: { turn: 1, step: 1, stream: [{ type: 'text-chunks', time0: 0, index: 0, dt: [], texts: [text] }] },
  } as unknown as SessionEvent
}

function fold(events: SessionEvent[]) {
  let state: TimingState = subagentTimingProjectionDefinition.init()
  for (const item of events) state = subagentTimingProjectionDefinition.apply(state, item)
  return subagentTimingProjectionDefinition.wire.view(state)
}

describe('subagent timing projection', () => {
  it('preserves historical one-shot identity without inventing a label', () => {
    const descriptor = {
      ...event('subagent/descriptor', 1, 110),
      data: { version: SUBAGENT_DESCRIPTOR_VERSION, mode: 'one-shot', provider: 'spawn' },
    } as SessionEvent
    const state = subagentIdentityProjectionDefinition.apply(subagentIdentityProjectionDefinition.init(), descriptor)
    expect(subagentIdentityProjectionDefinition.wire.view(state)).toEqual({ mode: 'one-shot', seq: 1 })
  })

  it('waits for the session projection registry and releases its projections on unload', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await mountWorkingDirectoryFixture(ctx)
    const pending = ctx.plugin(SubagentRuntime)
    expect(ctx.get('subagents')).toBeUndefined()
    await ctx.plugin(SessionProjectionRegistry)
    const serviceFiber = await pending

    const before = ctx.sessionProjections.snapshot(ctx.sessions.create()).values
    expect(before.subagentTiming).toEqual({ settledMs: 0 })
    // The identity unit registers alongside timing; an empty log serves its
    // serializable null sentinel.
    expect(before.subagent).toBeNull()
    await serviceFiber.dispose()
    const after = ctx.sessionProjections.snapshot(ctx.sessions.create()).values
    expect(after.subagentTiming).toBeUndefined()
    expect(after.subagent).toBeUndefined()
  })

  it('resets inherited seed timing at the child descriptor and sums later completed turns', () => {
    expect(fold([
      event('turn/start', 0, 100),
      event('subagent/descriptor', 1, 110),
      event('turn/end', 2, 300),
      event('turn/start', 3, 1_000),
      event('subagent/descriptor', 4, 1_100),
      event('turn/end', 5, 4_100),
      event('turn/start', 6, 10_000),
      event('turn/end', 7, 12_000),
    ])).toEqual({ settledMs: 5_100, lastTurnCompleted: true, outcome: { kind: 'success' } })
  })

  it('exposes an open turn start and never subtracts time for reversed boundaries', () => {
    expect(fold([
      event('turn/start', 0, 1_000),
      event('subagent/descriptor', 1, 1_100),
      event('turn/end', 2, 900),
      event('turn/start', 3, 2_000),
      assistantAttempt(4, 2_500, ''),
    ])).toEqual({ settledMs: 0, active: { since: 2_000, through: 2_500 } })
  })

  it('publishes only the latest closed turn completion and clears it when another turn opens', () => {
    expect(fold([
      event('turn/start', 0, 100),
      event('subagent/descriptor', 1, 110),
      event('turn/end', 2, 200),
      event('turn/start', 3, 300),
      event('turn/end', 4, 400, { kind: 'interrupted' }),
    ])).toEqual({ settledMs: 200, lastTurnCompleted: false, outcome: { kind: 'cancelled' } })

    expect(fold([
      event('turn/start', 0, 100),
      event('subagent/descriptor', 1, 110),
      event('turn/end', 2, 200),
      event('turn/start', 3, 300),
    ])).toEqual({ settledMs: 100, active: { since: 300, through: 300 } })
  })

  it('ignores completed pre-descriptor turns and unrelated events', () => {
    const initial = subagentTimingProjectionDefinition.init()
    expect(subagentTimingProjectionDefinition.apply(
      initial,
      assistantAttempt(0, 1, 'inherited output'),
    )).toBe(initial)
    expect(subagentTimingProjectionDefinition.apply(
      initial,
      event('turn/end', 1, 2),
    )).toBe(initial)
    const descriptor = subagentTimingProjectionDefinition.apply(
      initial,
      event('subagent/descriptor', 2, 3),
    )
    expect(subagentTimingProjectionDefinition.apply(
      descriptor,
      event('turn/end', 3, 4),
    )).toBe(descriptor)
    expect(fold([
      event('turn/start', 0, 100),
      event('turn/end', 1, 200),
      event('subagent/descriptor', 2, 300),
    ])).toEqual({ settledMs: 0 })
  })

  it.each([
    [{ kind: 'completed' }, 'success'],
    [{ kind: 'error', error: { code: 'PROVIDER', message: 'failed' } }, 'failure'],
    [{ kind: 'aborted', reason: { kind: 'user' } }, 'cancelled'],
    [{ kind: 'interrupted' }, 'cancelled'],
    [{ kind: 'blocked' }, 'refusal'],
    [{ kind: 'max-tokens' }, 'token-exhaustion'],
  ] as const)('classifies the latest terminal outcome as %s', (reason, kind) => {
    const projected = fold([
      event('turn/start', 0, 100),
      event('subagent/descriptor', 1, 110),
      assistantMessage(2, 120, ' inspected the diff \n and fixed it '),
      event('turn/end', 3, 200, reason),
    ])
    expect(projected).toEqual({
      settledMs: 100,
      lastTurnCompleted: kind === 'success',
      outcome: { kind, excerpt: 'inspected the diff and fixed it' },
    })
  })

  it('selects the latest non-empty assistant message and otherwise falls back to streamed text', () => {
    expect(fold([
      event('turn/start', 0, 100),
      event('subagent/descriptor', 1, 110),
      assistantAttempt(2, 120, 'partial '),
      assistantMessage(3, 130, 'first answer'),
      assistantMessage(4, 140, 'final answer'),
      event('turn/end', 5, 200, { kind: 'completed' }),
    ]).outcome).toEqual({ kind: 'success', excerpt: 'final answer' })

    expect(fold([
      event('turn/start', 0, 100),
      event('subagent/descriptor', 1, 110),
      assistantAttempt(2, 120, 'partial '),
      assistantAttempt(3, 130, 'answer'),
      assistantMessage(4, 140, undefined),
      event('turn/end', 5, 200, { kind: 'max-tokens' }),
    ]).outcome).toEqual({ kind: 'token-exhaustion', excerpt: 'partial answer' })
  })

  it('caps the result excerpt and clears the outcome when another turn opens', () => {
    const long = ` ${'x'.repeat(260)} `
    const closed = fold([
      event('turn/start', 0, 100),
      event('subagent/descriptor', 1, 110),
      assistantMessage(2, 120, long),
      event('turn/end', 3, 200, { kind: 'completed' }),
    ])
    expect(closed.outcome?.excerpt).toHaveLength(240)
    expect(closed.outcome?.excerpt?.endsWith('…')).toBe(true)

    expect(fold([
      event('turn/start', 0, 100),
      event('subagent/descriptor', 1, 110),
      assistantMessage(2, 120, 'answer'),
      event('turn/end', 3, 200, { kind: 'completed' }),
      event('turn/start', 4, 300),
    ]).outcome).toBeUndefined()
  })
})
