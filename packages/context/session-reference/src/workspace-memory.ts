/**
 * The `workspaceMemory` projection unit: bounded per-session facts used by
 * automatic same-workspace recall, folded once from durable events rather
 * than re-read when another session starts.
 *
 * @module @deepseek-ai/dsh-session-reference/workspace-memory
 */

import { Buffer } from 'node:buffer'
import { z } from 'zod'
import type { ZodType } from 'zod'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
import type {} from '@deepseek-ai/dsh-tool-present/types'
import type {} from '@deepseek-ai/dsh-message-feedback/types'
import type { WorkspaceMemoryDeliverable, WorkspaceMemoryProjection } from './types.ts'

/** Retained deliverable count per source session; the digest renders at most this many. */
export const WORKSPACE_MEMORY_DELIVERABLE_LIMIT = 8
/** Retained open-question count from one final response. */
export const WORKSPACE_MEMORY_QUESTION_LIMIT = 3
/** Character bound for one retained deliverable path. */
export const WORKSPACE_MEMORY_PATH_CHARS = 240
/** Character bound for one retained deliverable description. */
export const WORKSPACE_MEMORY_DESCRIPTION_CHARS = 120
/** Character bound for one retained question sentence. */
export const WORKSPACE_MEMORY_QUESTION_CHARS = 160

const ratingSchema = z.enum(['positive', 'negative'])
const deliverableSchema = z.object({
  path: z.string().min(1).max(WORKSPACE_MEMORY_PATH_CHARS),
  description: z.string().min(1).max(WORKSPACE_MEMORY_DESCRIPTION_CHARS).optional(),
}).strict()
const workspaceMemoryViewSchema: ZodType<WorkspaceMemoryProjection> = z.object({
  questions: z.array(z.string().min(1).max(WORKSPACE_MEMORY_QUESTION_CHARS)).max(WORKSPACE_MEMORY_QUESTION_LIMIT),
  deliverables: z.array(deliverableSchema).max(WORKSPACE_MEMORY_DELIVERABLE_LIMIT),
  feedback: z.object({
    positive: z.number().int().nonnegative(),
    negative: z.number().int().nonnegative(),
  }).strict(),
}).strict()

/** Host fold state; draft fields and per-message ratings stay out of the wire view. */
export interface WorkspaceMemoryState {
  /** Owning session id as a plain string; inherited feedback for another lifecycle is ignored. */
  readonly owner: string
  /** Whether this session already carries an automatic workspace briefing. */
  readonly briefingInjected: boolean
  /** Questions drafted from the newest text-bearing response in the open turn. */
  readonly draftQuestions: readonly string[]
  /** Whether the open turn has produced a text-bearing assistant response. */
  readonly draftResponse: boolean
  /** Stable compact wire view; reused unchanged when no visible fact changes. */
  readonly memory: WorkspaceMemoryProjection
  /** Current feedback rating per message; exact because feedback entries are sparse user actions. */
  readonly ratings: readonly { readonly messageId: string; readonly rating: 'positive' | 'negative' }[]
}

const workspaceMemoryStateSchema: ZodType<WorkspaceMemoryState> = z.object({
  owner: z.string().min(1),
  briefingInjected: z.boolean(),
  draftQuestions: z.array(z.string().min(1).max(WORKSPACE_MEMORY_QUESTION_CHARS)).max(WORKSPACE_MEMORY_QUESTION_LIMIT),
  draftResponse: z.boolean(),
  memory: workspaceMemoryViewSchema,
  ratings: z.array(z.object({
    messageId: z.string().min(1),
    rating: ratingSchema,
  }).strict()),
}).strict()

const EMPTY_MEMORY: WorkspaceMemoryProjection = {
  questions: [],
  deliverables: [],
  feedback: { positive: 0, negative: 0 },
}

/** Copy one retained excerpt so it cannot keep a larger transient string alive. */
function copied(text: string): string {
  return Buffer.from(text, 'utf16le').toString('utf16le')
}

function clip(text: string, limit: number, normalizeWhitespace = true): string {
  const normalized = normalizeWhitespace ? text.replace(/\s+/g, ' ').trim() : text
  if (normalized.length <= limit) return copied(normalized)
  return copied(`${normalized.slice(0, Math.max(0, limit - 1)).trimEnd()}…`)
}

/** Extract bounded question sentences from assistant-visible text. */
export function extractMemoryQuestions(text: string): readonly string[] {
  const questions: string[] = []
  for (const sentence of text.split(/(?<=[.!?。！？])\s+|\n+/u)) {
    const trimmed = sentence.trim()
    if (!trimmed.endsWith('?') && !trimmed.endsWith('？')) continue
    const question = clip(trimmed, WORKSPACE_MEMORY_QUESTION_CHARS)
    if (question.length > 1 && !questions.includes(question)) questions.push(question)
    if (questions.length === WORKSPACE_MEMORY_QUESTION_LIMIT) break
  }
  return questions
}

function textOf(content: readonly { readonly type: string; readonly text?: string }[]): string {
  return content.filter(block => block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
}

function sameStrings(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index])
}

function sameDeliverables(
  left: readonly WorkspaceMemoryDeliverable[],
  right: readonly WorkspaceMemoryDeliverable[],
): boolean {
  return left.length === right.length && left.every((item, index) => {
    const other = right[index]
    return other !== undefined && item.path === other.path && item.description === other.description
  })
}

function feedbackCounts(ratings: WorkspaceMemoryState['ratings']): WorkspaceMemoryProjection['feedback'] {
  return {
    positive: ratings.filter(item => item.rating === 'positive').length,
    negative: ratings.filter(item => item.rating === 'negative').length,
  }
}

function withQuestions(state: WorkspaceMemoryState, questions: readonly string[]): WorkspaceMemoryState {
  if (sameStrings(state.memory.questions, questions)) {
    return { ...state, draftQuestions: [], draftResponse: false }
  }
  return {
    ...state,
    memory: { ...state.memory, questions },
    draftQuestions: [],
    draftResponse: false,
  }
}

function appendDeliverables(
  current: readonly WorkspaceMemoryDeliverable[],
  files: readonly { readonly path: string; readonly description?: string }[],
): readonly WorkspaceMemoryDeliverable[] {
  const additions = files.map(file => ({
    path: clip(file.path, WORKSPACE_MEMORY_PATH_CHARS, false),
    ...file.description === undefined ? {} : { description: clip(file.description, WORKSPACE_MEMORY_DESCRIPTION_CHARS) },
  }))
  const paths = new Set(additions.map(file => file.path))
  return [
    ...current.filter(file => !paths.has(file.path)),
    ...additions,
  ].slice(-WORKSPACE_MEMORY_DELIVERABLE_LIMIT)
}

function withRating(
  state: WorkspaceMemoryState,
  ratings: WorkspaceMemoryState['ratings'],
): WorkspaceMemoryState {
  return {
    ...state,
    ratings,
    memory: { ...state.memory, feedback: feedbackCounts(ratings) },
  }
}

/** The `workspaceMemory` unit registered by the session-reference service. */
export const workspaceMemoryProjectionDefinition = {
  key: 'workspaceMemory',
  stateVersion: 1,
  stateSchema: workspaceMemoryStateSchema,
  init: header => ({
    owner: header.id,
    briefingInjected: false,
    draftQuestions: [],
    draftResponse: false,
    memory: EMPTY_MEMORY,
    ratings: [],
  }),
  apply: (state, event) => {
    switch (event.type) {
      case 'turn/start':
        return state.draftResponse || state.draftQuestions.length > 0
          ? { ...state, draftQuestions: [], draftResponse: false }
          : state
      case 'user/message':
        return event.data.source.kind === 'workspace-briefing' && !state.briefingInjected
          ? { ...state, briefingInjected: true }
          : state
      case 'assistant/message': {
        const text = textOf(event.data.message.content)
        if (text.trim() === '') return state
        return { ...state, draftQuestions: extractMemoryQuestions(text), draftResponse: true }
      }
      case 'turn/end':
        if (!state.draftResponse) {
          return state.draftQuestions.length === 0 ? state : { ...state, draftQuestions: [] }
        }
        return withQuestions(state, state.draftQuestions)
      case 'deliverables/presented': {
        const deliverables = appendDeliverables(state.memory.deliverables, event.data.files)
        if (sameDeliverables(deliverables, state.memory.deliverables)) return state
        return { ...state, memory: { ...state.memory, deliverables } }
      }
      case 'feedback/message-put': {
        if (event.data.sessionId !== state.owner) return state
        return withRating(state, [
          ...state.ratings.filter(item => item.messageId !== event.data.item.messageId),
          { messageId: event.data.item.messageId, rating: event.data.item.rating },
        ])
      }
      case 'feedback/message-delete': {
        if (event.data.sessionId !== state.owner) return state
        if (!state.ratings.some(item => item.messageId === event.data.messageId)) return state
        return withRating(state, state.ratings.filter(item => item.messageId !== event.data.messageId))
      }
      default:
        return state
    }
  },
  wire: {
    viewSchema: workspaceMemoryViewSchema,
    view: state => state.memory,
    summary: false,
  },
} satisfies ProjectionDefinition<'workspaceMemory', WorkspaceMemoryState>
