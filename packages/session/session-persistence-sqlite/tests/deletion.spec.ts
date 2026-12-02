/** SQLite leaf-session deletion lifecycle. @module */
import { createHash } from 'node:crypto'
import { access, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { SESSION_FORMAT_VERSION, SessionId, SessionLogOffset, SessionSeq } from '@deepseek-ai/dsh-session'
import type { SessionEvent, SessionHeader } from '@deepseek-ai/dsh-session'
import { SessionAlreadyOwnedError, SessionPersistenceNotFoundError } from '@deepseek-ai/dsh-session-persistence'
import type { SessionPersistenceCreateOptions } from '@deepseek-ai/dsh-session-persistence'
import { meta, oneTurnLog } from '../../session-persistence/tests/contract.ts'
import { persistenceFixture } from './fixtures/persistence.ts'

const header = (id: string, isSeeded = false): SessionHeader => ({
  version: SESSION_FORMAT_VERSION,
  id: SessionId(id),
  createdAt: 0,
  isSeeded,
  cwd: '/workspace',
})

const seedFor = (prefix: readonly SessionEvent[]): SessionEvent[] => [...prefix, {
  type: 'session/end-seed',
  seq: SessionSeq(prefix.length),
  time: 0,
  data: { inherited: true },
}]

const forkOptions = (source: SessionId, prefix: readonly SessionEvent[]): SessionPersistenceCreateOptions => ({
  inheritedEventCount: SessionLogOffset(prefix.length),
  parentSource: {
    sessionId: source,
    endSeq: SessionLogOffset(prefix.length),
    events: seedFor(prefix),
  },
})

const markerName = (id: SessionId): string => createHash('sha256').update(id).digest('hex') + '.json'

describe('SQLite session deletion', () => {
  it('deletes a stored leaf session, its rows, and its routing record', async () => {
    const fixture = await persistenceFixture()
    const { persistence, context } = await fixture.mount('sqlite')
    const session = meta('delete-leaf', '/workspace')
    const writer = await persistence.create(session)
    await writer.append(oneTurnLog())
    await writer.close()
    expect(await persistence.delete(session.id)).toBe(true)
    expect(await persistence.delete(session.id)).toBe(false)
    expect(await persistence.stat(session.id)).toBeUndefined()
    expect((await persistence.list()).map(snapshot => snapshot.header.id)).not.toContain(session.id)
    await expect(persistence.open(session.id, 'read')).rejects.toBeInstanceOf(SessionPersistenceNotFoundError)
    expect(await readdir(join(fixture.root, '.segments'))).not.toContain(markerName(session.id))
    const db = new DatabaseSync(join(fixture.root, '.segments', 'sessions.sqlite'))
    try {
      expect(db.prepare('SELECT count(*) AS count FROM sessions').get()).toEqual({ count: 0 })
      expect(db.prepare('SELECT count(*) AS count FROM events').get()).toEqual({ count: 0 })
      expect(db.prepare('SELECT count(*) AS count FROM segments').get()).toEqual({ count: 0 })
      expect(db.prepare('SELECT count(*) AS count FROM segment_paths').get()).toEqual({ count: 0 })
    } finally {
      db.close()
    }
    await context.fiber.dispose()
  })

  it('refuses deletion while any handle is open and accepts it after close', async () => {
    const fixture = await persistenceFixture()
    const { persistence } = await fixture.mount('sqlite')
    const session = meta('delete-owned', '/workspace')
    const writer = await persistence.create(session)
    await writer.append(oneTurnLog())
    await expect(persistence.delete(session.id)).rejects.toBeInstanceOf(SessionAlreadyOwnedError)
    await writer.close()
    const reader = await persistence.open(session.id, 'read')
    await expect(persistence.delete(session.id)).rejects.toBeInstanceOf(SessionAlreadyOwnedError)
    await reader.close()
    expect(await persistence.delete(session.id)).toBe(true)
  })

  it('refuses a fork parent but deletes the leaf child without touching shared history', async () => {
    const fixture = await persistenceFixture()
    const { persistence } = await fixture.mount('sqlite')
    const parent = header('delete-parent')
    const child = header('delete-child', true)
    const history = oneTurnLog()
    const parentWriter = await persistence.create(parent)
    await parentWriter.append(history)
    await parentWriter.close()
    const childWriter = await persistence.create(child, forkOptions(parent.id, history))
    await childWriter.close()

    await expect(persistence.delete(parent.id)).rejects.toMatchObject({ code: 'SESSION_DELETE_NOT_LEAF' })
    expect(await persistence.delete(child.id)).toBe(true)
    const reader = await persistence.open(parent.id, 'read')
    expect((await reader.read()).events).toEqual(history)
    await reader.close()
    expect((await persistence.list()).map(snapshot => snapshot.header.id)).toEqual([parent.id])
  })

  it('removes cold archive files owned by deleted segments', async () => {
    const fixture = await persistenceFixture()
    const { persistence, context } = await fixture.mount('sqlite')
    const session = meta('delete-cold', '/workspace')
    const writer = await persistence.create(session)
    await writer.append(oneTurnLog())
    await writer.close()
    await context.fiber.dispose()

    const database = join(fixture.root, '.segments', 'sessions.sqlite')
    const db = new DatabaseSync(database)
    const archiveDirectory = `${database}.cold`
    const archive = 'delete-cold.archive'
    try {
      const head = db.prepare('SELECT head_segment_id AS head FROM sessions WHERE session_id = ?').get(session.id)
      if (head === undefined || typeof head !== 'object' || !('head' in head)) throw new Error('missing fixture head')
      db.prepare('INSERT INTO cold_segments (segment_id, archive, sha256, bytes) VALUES (?, ?, ?, ?)')
        .run(head.head, archive, '0'.repeat(64), 1)
    } finally {
      db.close()
    }
    await writeFile(join(archiveDirectory, archive), 'x').catch(async () => {
      const { mkdir } = await import('node:fs/promises')
      await mkdir(archiveDirectory, { recursive: true })
      await writeFile(join(archiveDirectory, archive), 'x')
    })

    const reopened = await fixture.mount('sqlite')
    expect(await reopened.persistence.delete(session.id)).toBe(true)
    await expect(access(join(archiveDirectory, archive))).rejects.toMatchObject({ code: 'ENOENT' })
  })
})
