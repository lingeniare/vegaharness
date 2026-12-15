/**
 * Pure session projections for subagent identity (mode/label) and active-turn
 * duration.
 *
 * @module @deepseek-ai/dsh-subagent/projection
 */

import { z } from 'zod'
import { SessionSeq } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type { SessionEvent, TurnEndReason } from '@deepseek-ai/dsh-session'
import { joinAssistantStreamText } from '@deepseek-ai/dsh-llm'
import type { ContentBlock } from '@deepseek-ai/dsh-llm'
import { foldSubagentDescriptor } from './descriptor.ts'
import type { SubagentDescriptorData } from './descriptor.ts'
import type { SubagentIdentityProjection, SubagentOutcomeKind, SubagentOutcomeProjection, SubagentTimingProjection } from './projection-types.ts'

/** Code points of result text exposed beside one catalog row. */
const RESULT_EXCERPT_CODE_POINTS = 240
/** Raw output prefix retained while folding; normalization only shortens it before the display cap. */
const OUTPUT_RAW_CODE_POINTS = 1_024

/** Fold state for a subagent's latest timing snapshot. */
export interface TimingState {
  /** Milliseconds accumulated across completed post-descriptor turns. */
  settledMs: number
  /** Current open interval kept paired inside the fold. */
  active?: { since: number; through: number } | undefined
  /** Latest pre-descriptor turn start, promoted when the child's own descriptor arrives. */
  pendingTurnStart?: number | undefined
  /** Whether the fold has crossed a descriptor in this logical log. */
  descriptorSeen: boolean
  /** Whether the latest closed post-descriptor turn completed normally; absent while a turn is open or before one closes. */
  lastTurnCompleted?: boolean | undefined
  /** Latest closed-turn outcome; absent while a turn is open or before one closes. */
  outcome?: SubagentOutcomeProjection | undefined
  /** Whether a non-empty assistant message has been selected in the open turn. */
  outputMessageSelected?: true | undefined
  /** Bounded text of the selected assistant message; absent when it carries no text. */
  outputMessageText?: string | undefined
  /** Bounded streamed fallback text collected before a non-empty assistant message. */
  outputStreamText?: string | undefined
  /** Epoch ms when the latest closed post-descriptor turn ended; absent while a turn is open or before one closes. */
  lastTurnEndedAt?: number | undefined
}

const activeIntervalSchema = z.object({
  since: z.number().int().nonnegative(),
  through: z.number().int().nonnegative(),
}).strict()

const outcomeSchema = z.object({
  kind: z.enum(['success', 'failure', 'cancelled', 'refusal', 'token-exhaustion']),
  excerpt: z.string().optional(),
}).strict().transform(({ kind, excerpt }): SubagentOutcomeProjection => ({
  kind,
  ...(excerpt === undefined ? {} : { excerpt }),
}))

const projectionSchema: z.ZodType<SubagentTimingProjection> = z.object({
  settledMs: z.number().int().nonnegative(),
  active: activeIntervalSchema.optional(),
  lastTurnCompleted: z.boolean().optional(),
  outcome: outcomeSchema.optional(),
  lastTurnEndedAt: z.number().int().nonnegative().optional(),
}).strict().transform(({ settledMs, active, lastTurnCompleted, outcome, lastTurnEndedAt }) => ({
  settledMs,
  ...active === undefined ? {} : { active },
  ...lastTurnCompleted === undefined ? {} : { lastTurnCompleted },
  ...outcome === undefined ? {} : { outcome },
  ...lastTurnEndedAt === undefined ? {} : { lastTurnEndedAt },
}))

const timingStateSchema: z.ZodType<TimingState> = z.object({
  settledMs: z.number().int().nonnegative(),
  active: activeIntervalSchema.optional(),
  pendingTurnStart: z.number().int().nonnegative().optional(),
  descriptorSeen: z.boolean(),
  lastTurnCompleted: z.boolean().optional(),
  outcome: outcomeSchema.optional(),
  outputMessageSelected: z.literal(true).optional(),
  outputMessageText: z.string().optional(),
  outputStreamText: z.string().optional(),
  lastTurnEndedAt: z.number().int().nonnegative().optional(),
}).strict()

/** Return the longest prefix containing at most `maximum` Unicode code points. */
function unicodePrefix(value: string, maximum: number): string {
  let count = 0
  let end = 0
  for (const codePoint of value) {
    if (count === maximum) return value.slice(0, end)
    count++
    end += codePoint.length
  }
  return value
}

/** Extract displayable text from assistant content; non-text blocks have no excerpt characters. */
function assistantContentText(content: readonly ContentBlock[]): string {
  let text = ''
  for (const block of content) if (block.type === 'text') text += block.text
  return text
}

/** Keep only the prefix a terminal excerpt can ever consume. */
function boundedOutputText(text: string): string | undefined {
  if (text.length === 0) return undefined
  return unicodePrefix(text, OUTPUT_RAW_CODE_POINTS)
}

/** Fold assistant output for the currently open turn, mirroring the canonical final-output selection. */
function foldOutput(state: TimingState, event: SessionEvent): TimingState {
  if (event.type !== 'assistant/message' && event.type !== 'assistant/attempt') return state
  if (event.type === 'assistant/message' && event.data.message?.content?.length > 0) {
    const text = boundedOutputText(assistantContentText(event.data.message.content))
    const { outputMessageText: _messageText, outputStreamText: _streamText, ...rest } = state
    return {
      ...rest,
      outputMessageSelected: true,
      ...(text === undefined ? {} : { outputMessageText: text }),
    }
  }
  if (state.outputMessageSelected === true) return state
  if (!Array.isArray(event.data.stream)) return state
  const text = joinAssistantStreamText(event.data.stream)
  if (text.length === 0) return state
  const merged = boundedOutputText((state.outputStreamText ?? '') + text)
  return {
    ...state,
    ...merged === undefined ? {} : { outputStreamText: merged },
  }
}

/** Normalize and cap the folded output as the row excerpt. */
function outputExcerpt(state: TimingState): string | undefined {
  const raw = state.outputMessageSelected === true ? state.outputMessageText : state.outputStreamText
  if (raw === undefined) return undefined
  const normalized = raw.replace(/\s+/gu, ' ').trim()
  if (normalized.length === 0) return undefined
  if (Array.from(normalized).length <= RESULT_EXCERPT_CODE_POINTS) return normalized
  return `${unicodePrefix(normalized, RESULT_EXCERPT_CODE_POINTS - 1)}…`
}

/** Classify a durable turn end for compact catalog presentation. */
function outcomeKind(reason: TurnEndReason): SubagentOutcomeKind {
  switch (reason.kind) {
    case 'completed': return 'success'
    case 'aborted':
    case 'interrupted': return 'cancelled'
    case 'blocked': return 'refusal'
    case 'max-tokens': return 'token-exhaustion'
    case 'error': return 'failure'
    default:
      // TurnEndReason is merge-extensible; an unknown terminal reason is not a success.
      return 'failure'
  }
}

/** Remove the open turn's output fold and any closed outcome before a new turn or descriptor epoch. */
function withoutOutcome(state: TimingState): Omit<TimingState, 'lastTurnCompleted' | 'outcome' | 'outputMessageSelected' | 'outputMessageText' | 'outputStreamText' | 'lastTurnEndedAt'> {
  const {
    lastTurnCompleted: _lastTurnCompleted,
    outcome: _outcome,
    outputMessageSelected: _outputMessageSelected,
    outputMessageText: _outputMessageText,
    outputStreamText: _outputStreamText,
    lastTurnEndedAt: _lastTurnEndedAt,
    ...rest
  } = state
  return rest
}

/**
 * Fold turn boundaries around the child's own durable descriptor.
 *
 * A fork seed may contain an ancestor descriptor and parent turns. Every
 * descriptor therefore resets the accumulated state; the healthy catalog
 * admits only a child with exactly one descriptor in its own suffix, making
 * the final reset the child's authoritative timing origin.
 */
export const subagentTimingProjectionDefinition = {
  key: 'subagentTiming',
  stateSchema: timingStateSchema,
  init: () => ({ descriptorSeen: false, settledMs: 0 }),
  apply: (state, event) => {
    if (event.type === 'turn/start') {
      const openState = withoutOutcome(state)
      return state.descriptorSeen
        ? { ...openState, active: { since: event.time, through: event.time } }
        : { ...openState, pendingTurnStart: event.time }
    }
    if (event.type === 'subagent/descriptor') {
      const activeSince = state.active?.since ?? state.pendingTurnStart
      return {
        descriptorSeen: true,
        settledMs: 0,
        ...(activeSince === undefined
          ? {}
          : { active: { since: activeSince, through: event.time } }),
      }
    }
    if (event.type === 'turn/end') {
      if (!state.descriptorSeen) {
        if (state.pendingTurnStart === undefined) return state
        const { pendingTurnStart: _closed, ...next } = state
        return next
      }
      if (state.active === undefined) return state
      const excerpt = outputExcerpt(state)
      const { active, outputMessageSelected: _selected, outputMessageText: _messageText, outputStreamText: _streamText, ...rest } = state
      return {
        ...rest,
        settledMs: state.settledMs + Math.max(0, event.time - active.since),
        lastTurnCompleted: event.data.reason.kind === 'completed',
        outcome: {
          kind: outcomeKind(event.data.reason),
          ...excerpt === undefined ? {} : { excerpt },
        },
        lastTurnEndedAt: event.time,
      }
    }
    const withOutput = state.descriptorSeen && state.active !== undefined ? foldOutput(state, event) : state
    if (withOutput.active === undefined) return withOutput
    return { ...withOutput, active: { ...withOutput.active, through: event.time } }
  },
  wire: {
    viewSchema: projectionSchema,
    view: state => ({
      settledMs: state.settledMs,
      ...(state.active === undefined ? {} : { active: state.active }),
      ...(state.lastTurnCompleted === undefined ? {} : { lastTurnCompleted: state.lastTurnCompleted }),
      ...(state.outcome === undefined ? {} : { outcome: state.outcome }),
      ...(state.lastTurnEndedAt === undefined ? {} : { lastTurnEndedAt: state.lastTurnEndedAt }),
    }),
  },
  // Keep stateVersion 4: the fork outcome fields are optional, so pre-existing
  // v4 cold caches keep serving without replay; `lastTurnEndedAt` is optional too.
  stateVersion: 4,
} satisfies ProjectionDefinition<'subagentTiming', TimingState>

/** Descriptor identity retained by the subagent projection. */
export interface IdentityState {
  /** Identity from the last valid descriptor; absent before one, and after an invalid one. */
  identity?: SubagentIdentityProjection | undefined
}

// The cast bridges only the optional-label arm: Zod's optional output
// includes explicit `undefined`, which exactOptionalPropertyTypes excludes
// from the public interface. The no-value state itself is the serializable
// `null` arm — never `undefined` — so every registry read and push frame
// survives JSON.stringify losslessly.
const identityValueSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('one-shot'),
    label: z.string().optional(),
    seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).transform(SessionSeq),
  }).strict(),
  z.object({
    mode: z.literal('continuable'),
    label: z.string(),
    seq: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).transform(SessionSeq),
  }).strict(),
]) as unknown as z.ZodType<SubagentIdentityProjection>

const identitySchema = identityValueSchema.nullable()

const identityStateSchema: z.ZodType<IdentityState> = z.object({
  identity: identityValueSchema.optional(),
}).strict()

/** Interpret one `subagent/descriptor` event's identity; no value when the payload cannot be trusted. */
function descriptorIdentity(event: SessionEvent): SubagentIdentityProjection | undefined {
  let descriptor: SubagentDescriptorData | undefined
  try {
    descriptor = foldSubagentDescriptor([event])
  } catch {
    // Only a malformed current-version payload throws in descriptor parsing;
    // a projection fold must never throw, so damage folds to no value.
    descriptor = undefined
  }
  if (descriptor === undefined) return undefined
  return descriptor.mode === 'one-shot'
    ? {
      mode: 'one-shot',
      ...descriptor.label !== undefined ? { label: descriptor.label } : {},
      seq: event.seq,
    }
    : { mode: 'continuable', label: descriptor.label, seq: event.seq }
}

/**
 * Fold the durable mode/label identity from `subagent/descriptor` events,
 * last-wins: a fork seed may replay an ancestor's descriptor, and the child's
 * own descriptor must override it — the same reset discipline as
 * {@link subagentTimingProjectionDefinition}. A malformed or unknown-version
 * payload resets to the `null` sentinel instead of throwing, so a fork of a
 * healthy ancestor never inherits an identity its own descriptor failed to
 * establish — and the reset survives every JSON push frame, so a consumer
 * holding the earlier identity replaces it instead of keeping it stale;
 * `null` ⟺ no valid descriptor, with the causes deliberately undistinguished.
 */
export const subagentIdentityProjectionDefinition = {
  key: 'subagent',
  stateSchema: identityStateSchema,
  init: () => ({}),
  apply: (state, event) => {
    if (event.type !== 'subagent/descriptor') return state
    const identity = descriptorIdentity(event)
    return identity === undefined ? {} : { identity }
  },
  wire: { viewSchema: identitySchema, view: state => state.identity ?? null },
  // Bumped when the identity gained its `seq` field: an older checkpoint row
  // would replay into a value the schema rejects, so it must refold instead.
  stateVersion: 2,
} satisfies ProjectionDefinition<'subagent', IdentityState>
