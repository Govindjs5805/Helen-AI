import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { localDb } from '@/db/localDb'
import { enqueueWrite } from '@/db/repositories/outboxRepo'
import { activityMerge, advancePullCursor, processOutboxInOrder } from './syncEngine'

class TestCustomEvent extends Event {
  detail: unknown
  constructor(type: string, init?: { detail?: unknown }) {
    super(type)
    this.detail = init?.detail
  }
}

beforeEach(async () => {
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('CustomEvent', TestCustomEvent)
  await localDb.delete()
  await localDb.open()
})

afterEach(async () => {
  await localDb.delete()
  vi.unstubAllGlobals()
})

describe('offline sync infrastructure', () => {
  it('coalesces repeated edits into one latest outbox payload', async () => {
    await enqueueWrite('student-1', 'documents', 'doc-1', { id: 'doc-1', title: 'First' })
    const first = await localDb.outbox.toArray()
    await enqueueWrite('student-1', 'documents', 'doc-1', { id: 'doc-1', title: 'Latest' })

    const entries = await localDb.outbox.toArray()
    expect(entries).toHaveLength(1)
    expect(entries[0].payload.title).toBe('Latest')
    expect(entries[0].createdAt).toBe(first[0].createdAt)
  })

  it('stops outbox processing at the first failure and keeps FIFO order', async () => {
    const sent: number[] = []
    const result = await processOutboxInOrder([1, 2, 3], async value => {
      sent.push(value)
      if (value === 2) throw new Error('offline')
    })

    expect(sent).toEqual([1, 2])
    expect(result.completed).toEqual([1])
    expect(result.failed?.entry).toBe(2)
  })

  it('merges activity by retaining the higher XP and streak independently', () => {
    const merged = activityMerge(
      { id: 'local', ownerId: 'student', student_id: 'student', xp_total: 90, current_streak: 2, last_active_date: '2026-12-09', updated_at: '2026-12-09', deleted_at: null },
      { id: 'remote', ownerId: 'student', student_id: 'student', xp_total: 75, current_streak: 5, last_active_date: '2026-12-10', updated_at: '2026-12-10', deleted_at: null }
    )

    expect(merged.xp_total).toBe(90)
    expect(merged.current_streak).toBe(5)
    expect(merged.id).toBe('local')
  })

  it('advances the pull cursor from server row timestamps only', () => {
    const cursor = advancePullCursor([
      { updated_at: '2026-12-10T12:00:02.000Z' },
      { updated_at: '2026-12-10T12:00:01.000Z' },
    ], '2026-12-10T12:00:00.000Z')

    expect(cursor).toBe('2026-12-10T12:00:02.000Z')
    expect(advancePullCursor([], cursor)).toBe(cursor)
  })
})
