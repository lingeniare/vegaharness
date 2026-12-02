/**
 * NotificationCenter trigger policy: pending-interaction rising edges, completed-turn
 * advances after the reading baseline, terminal job events, focus suppression,
 * category switches, and per-request/per-job deduplication.
 */
import { describe, expect, it } from 'vitest'
import type { JobView } from '@deepseek-ai/dsh-api-job-controller/types'
import type { SessionListState, SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { syncedConfig } from '@deepseek-ai/dsh-client-test-runtime'
import type { SessionPendingInteraction } from '@deepseek-ai/dsh-client-ui-session/client'
import type { SessionStatus, SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { JobId } from '@deepseek-ai/dsh-jobs/types'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { Config } from '../src/index.ts'
import { en, type NotificationsKey } from '../src/client/locales.ts'
import { NotificationCenter, type NotificationTranslate } from '../src/client/notification-center.ts'
import type { SystemNotificationInput } from '../src/client/presenter.ts'

const sid = (value: string): SessionId => value as SessionId
const jid = (value: string): JobId => value as JobId

const translate: NotificationTranslate = (key: NotificationsKey, params) => {
  const template = en[key]
  if (params === undefined) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => name in params ? String(params[name]) : match)
}

function session(id: SessionId, displayTitle: string, mainView = 0): SessionSummary {
  return {
    id,
    displayTitle,
    running: false,
    retainedBy: mainView === 0 ? {} : { mainView },
    blank: false,
    updatedAt: 1,
  }
}

function status(over: Partial<SessionStatus> = {}): SessionStatus {
  return {
    running: false,
    pendingInteraction: undefined,
    completedTurn: 0,
    completionUnread: false,
    completionFailed: false,
    ...over,
  }
}

function interaction(sessionId: SessionId, key: string, kind: string): SessionPendingInteraction {
  return { key, kind, sessionId } as SessionPendingInteraction
}

function job(id: string, statusValue: JobView['status'], owner?: SessionId): JobView {
  return {
    id: jid(id),
    kind: 'shell',
    label: 'pnpm test',
    ...owner === undefined ? {} : { owner },
    status: statusValue,
    startedAt: 1,
    finishedAt: 2,
    output: { total: 0, earliest: 0 },
  }
}

function bench(options: {
  focused?: boolean
  ready?: boolean
  config?: Partial<Record<'enabled' | 'requests' | 'turnCompletions' | 'backgroundJobs', boolean>>
} = {}) {
  const list = createSnapshotStore<SessionListState>({ ids: [], byId: {}, phase: 'ready', projectionsBySession: {} })
  const statusStore = createSnapshotStore<SessionStatusSnapshot>(new Map())
  const readingReady = createSnapshotStore(options.ready ?? true)
  const presented: SystemNotificationInput[] = []
  const center = new NotificationCenter({
    config: syncedConfig<Config>({
      enabled: options.config?.enabled ?? true,
      requests: options.config?.requests ?? true,
      turnCompletions: options.config?.turnCompletions ?? true,
      backgroundJobs: options.config?.backgroundJobs ?? true,
    }),
    sessions: { list },
    status: {
      getSnapshot: () => statusStore.getSnapshot(),
      subscribe: listener => statusStore.subscribe(listener),
      readingReady,
    },
    presenter: { present: (input) => { presented.push(input) } },
    t: translate,
    environment: { viewFocused: () => options.focused ?? false },
  })
  const stop = center.start()
  const publish = (rows: Readonly<Record<string, SessionStatus>>): void => {
    statusStore.set(new Map(Object.entries(rows) as [SessionId, SessionStatus][]))
  }
  const addSession = (id: SessionId, title: string, mainView = 0): void => {
    list.update((draft) => {
      if (!draft.ids.includes(id)) draft.ids.push(id)
      draft.byId[id] = session(id, title, mainView)
    })
  }
  return { center, stop, presented, publish, addSession, list, readingReady }
}

describe('NotificationCenter', () => {
  it('notifies a new approval once and suppresses the pending interaction the user is already viewing', () => {
    const a = sid('a')
    const b = sid('b')
    const viewed = bench({ focused: true })
    viewed.addSession(a, 'Alpha', 1)
    viewed.addSession(b, 'Beta', 0)
    viewed.publish({
      [a]: status({ pendingInteraction: interaction(a, 'approval:a', 'approval') }),
      [b]: status({ pendingInteraction: interaction(b, 'approval:b', 'approval') }),
    })
    expect(viewed.presented).toHaveLength(1)
    expect(viewed.presented[0]).toMatchObject({
      title: 'Approval required',
      body: 'Beta is waiting for approval',
      tag: 'request:approval:b',
    })
    viewed.publish({ [b]: status({ pendingInteraction: interaction(b, 'approval:b', 'approval') }) })
    expect(viewed.presented).toHaveLength(1)
    viewed.stop()
  })

  it('selects question, plan-review, and generic request copy', () => {
    const s = sid('s')
    const b = bench()
    b.addSession(s, 'Questions')
    b.publish({ [s]: status({ pendingInteraction: interaction(s, 'q', 'question') }) })
    b.publish({ [s]: status({ pendingInteraction: interaction(s, 'plan', 'plan-review') }) })
    b.publish({ [s]: status({ pendingInteraction: interaction(s, 'other', 'other') }) })
    expect(b.presented.map(item => item.title)).toEqual([
      'Question needs an answer', 'Plan review requested', 'Input required',
    ])
    b.stop()
  })

  it('suppresses the initial reading baseline and reports only later completed-turn advances while unfocused', () => {
    const s = sid('completion')
    const b = bench({ focused: false })
    b.addSession(s, 'Long task')
    b.publish({ [s]: status({ completedTurn: 4, completionUnread: true }) })
    expect(b.presented).toHaveLength(0)

    b.publish({ [s]: status({ completedTurn: 5, completionUnread: true }) })
    expect(b.presented).toHaveLength(1)
    expect(b.presented[0]).toMatchObject({
      title: 'Turn completed', body: 'Long task finished a turn', tag: `turn:${s}:5`,
    })

    b.publish({ [s]: status({ completedTurn: 6, completionUnread: true, completionFailed: true }) })
    expect(b.presented[1]).toMatchObject({ title: 'Turn failed', body: 'Long task ended with an error' })
    b.stop()
  })

  it('does not report turn completion while the application is focused', () => {
    const s = sid('focused-completion')
    const b = bench({ focused: true })
    b.addSession(s, 'Focused task')
    b.publish({ [s]: status() })
    b.publish({ [s]: status({ completedTurn: 1, completionUnread: true }) })
    expect(b.presented).toHaveLength(0)
    b.stop()
  })

  it('waits for the reading baseline before seeding completion positions', () => {
    const s = sid('late-baseline')
    const b = bench({ focused: false, ready: false })
    b.addSession(s, 'Late baseline')
    b.publish({ [s]: status() })
    b.publish({ [s]: status({ completedTurn: 8, completionUnread: true }) })
    b.readingReady.set(true)
    expect(b.presented).toHaveLength(0)
    b.publish({ [s]: status({ completedTurn: 9, completionUnread: true }) })
    expect(b.presented).toHaveLength(1)
    b.stop()
  })

  it('reseeds completion positions when a reading reconnect baseline replaces records', () => {
    const s = sid('reconnect-baseline')
    const b = bench({ focused: false })
    b.addSession(s, 'Reconnect baseline')
    b.publish({ [s]: status({ completedTurn: 1, completionUnread: true }) })
    b.publish({ [s]: status({ completedTurn: 2, completionUnread: true }) })
    expect(b.presented).toHaveLength(1)

    b.readingReady.set(false)
    b.publish({ [s]: status({ completedTurn: 3, completionUnread: true }) })
    b.readingReady.set(true)
    expect(b.presented).toHaveLength(1)
    b.publish({ [s]: status({ completedTurn: 4, completionUnread: true }) })
    expect(b.presented).toHaveLength(2)
    expect(b.presented[1]?.tag).toBe(`turn:${s}:4`)
    b.stop()
  })

  it('reports terminal background jobs once and chooses completed, failed, and stopped copy', () => {
    const s = sid('job-owner')
    const b = bench({ focused: true })
    b.addSession(s, 'Jobs')
    b.center.observeJob(job('job-1', 'completed', s))
    b.center.observeJob(job('job-1', 'completed', s))
    b.center.observeJob(job('job-2', 'failed', s))
    b.center.observeJob(job('job-3', 'killed', s))
    expect(b.presented.map(item => item.title)).toEqual([
      'Background job completed', 'Background job failed', 'Background job stopped',
    ])
    expect(b.presented[0]?.body).toBe('pnpm test in Jobs')
    b.stop()
  })

  it('suppresses a job whose owning session the user is viewing and honors category switches', () => {
    const s = sid('visible-job-owner')
    const visible = bench({ focused: true })
    visible.addSession(s, 'Visible jobs', 1)
    visible.center.observeJob(job('visible-job', 'completed', s))
    expect(visible.presented).toHaveLength(0)
    visible.stop()

    const disabled = bench({ config: { backgroundJobs: false } })
    disabled.center.observeJob(job('disabled-job', 'failed', s))
    expect(disabled.presented).toHaveLength(0)
    disabled.stop()
  })

  it('honors the master and trigger-category switches', () => {
    const s = sid('switches')
    const masterOff = bench({ config: { enabled: false } })
    masterOff.addSession(s, 'Switches')
    masterOff.publish({ [s]: status({ pendingInteraction: interaction(s, 'master', 'approval') }) })
    expect(masterOff.presented).toHaveLength(0)
    masterOff.stop()

    const requestsOff = bench({ config: { requests: false } })
    requestsOff.addSession(s, 'Switches')
    requestsOff.publish({ [s]: status({ pendingInteraction: interaction(s, 'requests', 'approval') }) })
    expect(requestsOff.presented).toHaveLength(0)
    requestsOff.stop()

    const completionsOff = bench({ focused: false, config: { turnCompletions: false } })
    completionsOff.addSession(s, 'Switches')
    completionsOff.publish({ [s]: status() })
    completionsOff.publish({ [s]: status({ completedTurn: 1, completionUnread: true }) })
    expect(completionsOff.presented).toHaveLength(0)
    completionsOff.stop()
  })

  it('stops observing status updates after disposal', () => {
    const s = sid('disposed')
    const b = bench()
    b.addSession(s, 'Disposed')
    b.stop()
    b.publish({ [s]: status({ pendingInteraction: interaction(s, 'late', 'approval') }) })
    expect(b.presented).toHaveLength(0)
  })
})
