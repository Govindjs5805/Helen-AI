import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getOutboxSummary, localDb, setActiveAccount } from './localDb'
import { enqueueWrite } from './repositories/outboxRepo'
import { documentsRepo } from './repositories/documentsRepo'
import { cacheRepo } from './repositories/cacheRepo'
import { performSafeLogout } from './logoutProtection'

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
  vi.stubGlobal('crypto', globalThis.crypto ?? { randomUUID: () => 'test-operation-id' })
  await localDb.delete()
  await localDb.open()
})

afterEach(async () => {
  await localDb.delete()
  vi.unstubAllGlobals()
})

describe('Phase 2A safe logout and account isolation', () => {
  it('counts pending operations for only the requested owner', async () => {
    await enqueueWrite('student-a', 'documents', 'doc-a', { id: 'doc-a', title: 'A' })
    await enqueueWrite('student-b', 'documents', 'doc-b', { id: 'doc-b', title: 'B' })

    expect(await getOutboxSummary('student-a')).toEqual({
      total: 1,
      queued: 1,
      syncing: 0,
      failed: 0,
      entries: expect.any(Array),
    })
  })

  it('scopes document reads and writes to the authenticated owner', async () => {
    await documentsRepo.create('student-a', {
      student_id: 'HAI-A',
      title: 'Private A',
      original_text: 'A',
      simplified_text: null,
      source_type: 'text',
      status: 'done',
      error_message: null,
      created_at: '2026-12-11T00:00:00.000Z',
    })
    await documentsRepo.create('student-b', {
      student_id: 'HAI-B',
      title: 'Private B',
      original_text: 'B',
      simplified_text: null,
      source_type: 'text',
      status: 'done',
      error_message: null,
      created_at: '2026-12-11T00:00:00.000Z',
    })

    const a = await documentsRepo.list('student-a')
    const b = await documentsRepo.list('student-b')
    expect(a.map(row => row.title)).toEqual(['Private A'])
    expect(b.map(row => row.title)).toEqual(['Private B'])
  })

  it('preserves pending work when keep logout is chosen', async () => {
    await setActiveAccount('student-a')
    await enqueueWrite('student-a', 'documents', 'doc-a', { id: 'doc-a', title: 'Unsynced' })

    const result = await performSafeLogout('student-a', 'keep', {
      syncAndRetry: async () => false,
      stopSync: () => undefined,
      signOutLocal: async () => undefined,
    })

    expect(result).toEqual({ error: null, pending: false })
    expect(await getOutboxSummary('student-a')).toMatchObject({ total: 1, queued: 1 })
  })

  it('keeps pending work and stays logged in when synchronize-and-logout fails', async () => {
    await enqueueWrite('student-a', 'documents', 'doc-a', { id: 'doc-a', title: 'Unsynced' })

    const result = await performSafeLogout('student-a', 'sync', {
      syncAndRetry: async () => false,
      stopSync: () => undefined,
      signOutLocal: async () => undefined,
    })

    expect(result.pending).toBe(true)
    expect(await getOutboxSummary('student-a')).toMatchObject({ total: 1 })
  })

  it('does not let a failed remote sign-out cause data deletion', async () => {
    await documentsRepo.create('student-a', {
      student_id: 'HAI-A',
      title: 'Keep me',
      original_text: 'data',
      simplified_text: null,
      source_type: 'text',
      status: 'done',
      error_message: null,
      created_at: '2026-12-11T00:00:00.000Z',
    })

    const result = await performSafeLogout('student-a', 'keep', {
      syncAndRetry: async () => true,
      stopSync: () => undefined,
      signOutLocal: async () => { throw new Error('network unavailable') },
    })

    expect(result.pending).toBe(false)
    expect(await documentsRepo.list('student-a')).toHaveLength(1)
  })

  it('explicit discard removes only the selected owner’s data', async () => {
    await documentsRepo.create('student-a', {
      student_id: 'HAI-A',
      title: 'A',
      original_text: 'A',
      simplified_text: null,
      source_type: 'text',
      status: 'done',
      error_message: null,
      created_at: '2026-12-11T00:00:00.000Z',
    })
    await documentsRepo.create('student-b', {
      student_id: 'HAI-B',
      title: 'B',
      original_text: 'B',
      simplified_text: null,
      source_type: 'text',
      status: 'done',
      error_message: null,
      created_at: '2026-12-11T00:00:00.000Z',
    })
    await cacheRepo.saveSnapshot('student-a', 'teacher:a', { private: 'A' })
    await cacheRepo.saveSnapshot('student-b', 'teacher:b', { private: 'B' })

    await performSafeLogout('student-a', 'discard', {
      syncAndRetry: async () => true,
      stopSync: () => undefined,
      signOutLocal: async () => undefined,
    })

    expect(await documentsRepo.list('student-a')).toEqual([])
    expect(await documentsRepo.list('student-b')).toHaveLength(1)
    expect(await cacheRepo.getSnapshot('student-a', 'teacher:a')).toBeUndefined()
    expect(await cacheRepo.getSnapshot('student-b', 'teacher:b')).toBeDefined()
  })

  it('recovers pending work after re-login for the same owner', async () => {
    await enqueueWrite('student-a', 'documents', 'doc-a', { id: 'doc-a', title: 'Unsynced' })
    await performSafeLogout('student-a', 'keep', {
      syncAndRetry: async () => true,
      stopSync: () => undefined,
      signOutLocal: async () => undefined,
    })

    await setActiveAccount('student-a')
    expect(await getOutboxSummary('student-a')).toMatchObject({ total: 1, queued: 1 })
  })
})
