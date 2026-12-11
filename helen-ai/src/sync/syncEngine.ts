import { localDb, resetInterruptedSyncEntries, type LocalDocument, type LocalStudentActivity, type OutboxEntry } from '@/db/localDb'
import { cacheRepo } from '@/db/repositories/cacheRepo'
import { activityRepo } from '@/db/repositories/activityRepo'
import { documentsRepo } from '@/db/repositories/documentsRepo'
import { supabase } from '@/services/supabase'

const PAGE_SIZE = 200
const BACKOFF_BASE_MS = 1000
const BACKOFF_MAX_MS = 5 * 60 * 1000
let activeUserId: string | null = null
let intervalId: number | undefined
let syncing = false

export function activityMerge<T extends LocalStudentActivity>(local: T | undefined, remote: T): T {
  if (!local) return remote
  return {
    ...remote,
    id: local.id || remote.id,
    xp_total: Math.max(local.xp_total, remote.xp_total),
    current_streak: Math.max(local.current_streak, remote.current_streak),
  }
}

export function retryDelay(attempts: number): number {
  return Math.min(BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1), BACKOFF_MAX_MS)
}

function publish(state: 'idle' | 'syncing' | 'online' | 'offline' | 'failed', error?: string) {
  window.dispatchEvent(new CustomEvent('helen:sync-state', { detail: { state, error } }))
}

export async function processOutboxInOrder<T>(
  entries: T[],
  send: (entry: T) => Promise<void>
): Promise<{ completed: T[]; failed?: { entry: T; error: unknown } }> {
  const completed: T[] = []
  for (const entry of entries) {
    try {
      await send(entry)
      completed.push(entry)
    } catch (error) {
      return { completed, failed: { entry, error } }
    }
  }
  return { completed }
}

async function pushOutbox(ownerId: string, forceRetry = false): Promise<boolean> {
  const entries = await localDb.outbox.where('ownerId').equals(ownerId).sortBy('id')
  const ready: OutboxEntry[] = []
  for (const entry of entries) {
    if (!forceRetry && entry.retryAt && entry.retryAt > Date.now()) break
    ready.push(entry)
  }
  await localDb.outbox.bulkUpdate(ready.map(entry => ({
    key: entry.id!,
    changes: { status: 'syncing' as const },
  })))
  const result = await processOutboxInOrder(ready, async entry => {
    const response = entry.table === 'documents'
      ? await supabase.from('documents').upsert(entry.payload, { onConflict: 'id' })
      : await supabase.from('student_activity').upsert(entry.payload, { onConflict: 'student_id' })
    if (response.error) throw response.error
  })
  for (const completed of result.completed) {
    await localDb.outbox.delete((completed as OutboxEntry).id!)
    window.dispatchEvent(new CustomEvent('helen:outbox-changed'))
  }
  if (result.failed) {
    const entry = result.failed.entry as OutboxEntry
    const attempts = entry.attempts + 1
    const message = result.failed.error instanceof Error
      ? result.failed.error.message
      : String(result.failed.error)
    await localDb.outbox.update(entry.id!, {
      attempts,
      status: 'failed',
      lastError: message,
      retryAt: Date.now() + retryDelay(attempts),
    })
    window.dispatchEvent(new CustomEvent('helen:outbox-changed'))
    publish('failed', message)
    return false
  }
  return ready.length === entries.length
}

export function advancePullCursor(rows: Array<{ updated_at: string }>, cursor: string): string {
  return rows.reduce((latest, row) => row.updated_at > latest ? row.updated_at : latest, cursor)
}

async function pullTable(ownerId: string, table: 'documents' | 'student_activity'): Promise<void> {
  const cursorKey = `sync-cursor:${ownerId}:${table}`
  let cursor = (await cacheRepo.getMeta<string>(ownerId, cursorKey)) ?? '1970-01-01T00:00:00.000Z'
  for (;;) {
    const batch: Array<LocalDocument | LocalStudentActivity> = []
    let offset = 0
    let pageLength = PAGE_SIZE
    while (pageLength === PAGE_SIZE) {
      const response = table === 'documents'
        ? await supabase.from('documents').select('*').gt('updated_at', cursor).order('updated_at').order('id').range(offset, offset + PAGE_SIZE - 1)
        : await supabase.from('student_activity').select('*').gt('updated_at', cursor).order('updated_at').order('id').range(offset, offset + PAGE_SIZE - 1)
      if (response.error) throw response.error
      const rows = response.data ?? []
      pageLength = rows.length
      batch.push(...rows as Array<LocalDocument | LocalStudentActivity>)
      offset += PAGE_SIZE
    }
    if (!batch.length) break
    const rows = batch
    const pending = new Set((await localDb.outbox.where('ownerId').equals(ownerId).filter(entry => entry.table === table).toArray()).map(entry => entry.rowId))
    if (table === 'documents') {
      const incoming = rows as LocalDocument[]
      for (const row of incoming) {
        if (pending.has(row.id)) continue
        await documentsRepo.saveRemote(ownerId, [row])
      }
    } else {
      const incoming = rows as LocalStudentActivity[]
      for (const row of incoming) {
        const local = await localDb.student_activity.where('student_id').equals(row.student_id).first()
        const merged = activityMerge(local, row)
        if (pending.has(row.student_id)) {
          await activityRepo.update(ownerId, row.student_id, {
            xp_total: merged.xp_total,
            current_streak: merged.current_streak,
          })
        } else {
          await activityRepo.saveRemote(ownerId, [merged])
        }
      }
    }
    cursor = advancePullCursor(rows as Array<{ updated_at: string }>, cursor)
    await cacheRepo.setMeta(ownerId, cursorKey, cursor)
    if (rows.length < PAGE_SIZE) break
  }
}

export async function syncNow(options: { forceRetry?: boolean } = {}): Promise<boolean> {
  if (!activeUserId) return false
  if (syncing) return false
  if (!navigator.onLine) {
    publish('offline')
    return false
  }
  syncing = true
  publish('syncing')
  try {
    const pushed = await pushOutbox(activeUserId, options.forceRetry)
    if (!pushed) return false
    await pullTable(activeUserId, 'documents')
    await pullTable(activeUserId, 'student_activity')
    publish('online')
    return true
  } catch (error) {
    publish('failed', error instanceof Error ? error.message : 'Sync failed')
    return false
  } finally {
    syncing = false
  }
}

function handleOnline() { void syncNow() }
function handleVisibility() {
  if (document.visibilityState === 'visible' && navigator.onLine) void syncNow()
}

export function startSyncEngine(userId: string): () => void {
  stopSyncEngine()
  activeUserId = userId
  void resetInterruptedSyncEntries()
  window.addEventListener('online', handleOnline)
  document.addEventListener('visibilitychange', handleVisibility)
  intervalId = window.setInterval(() => {
    if (navigator.onLine && document.visibilityState === 'visible') void syncNow()
  }, 30_000)
  void syncNow()
  return stopSyncEngine
}

export function stopSyncEngine(): void {
  activeUserId = null
  if (intervalId !== undefined) window.clearInterval(intervalId)
  intervalId = undefined
  window.removeEventListener('online', handleOnline)
  document.removeEventListener('visibilitychange', handleVisibility)
}

export function backoffForEntry(entry: Pick<OutboxEntry, 'attempts'>): number {
  return retryDelay(entry.attempts)
}
