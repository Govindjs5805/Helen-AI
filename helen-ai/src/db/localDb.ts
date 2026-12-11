import Dexie, { type Table } from 'dexie'

export interface SyncedRow {
  id: string
  ownerId: string
  updated_at: string
  deleted_at: string | null
}

export interface LocalDocument extends SyncedRow {
  student_id: string
  title: string
  original_text: string
  simplified_text: string | null
  source_type: 'pdf' | 'image' | 'text'
  status: 'processing' | 'done' | 'failed'
  error_message?: string | null
  created_at: string
  simplification_metadata?: Record<string, unknown> | null
  ocr_confidence?: number | null
}

export interface LocalStudentActivity extends SyncedRow {
  student_id: string
  xp_total: number
  current_streak: number
  last_active_date: string
}

export interface SnapshotRecord {
  key: string
  ownerId: string
  json: unknown
  savedAt: string
}

export interface MetaRecord {
  key: string
  ownerId: string
  value: unknown
}

export interface AccountRecord {
  ownerId: string
  state: 'active' | 'logged-out-preserved'
  updatedAt: string
}

export interface OutboxEntry {
  id?: number
  operationId: string
  ownerId: string
  table: 'documents' | 'student_activity'
  rowId: string
  op: 'upsert' | 'delete'
  payload: Record<string, unknown>
  createdAt: string
  attempts: number
  lastError: string | null
  status: 'queued' | 'syncing' | 'failed'
  retryAt?: number
}

class HelenLocalDb extends Dexie {
  documents!: Table<LocalDocument, string>
  student_activity!: Table<LocalStudentActivity, string>
  snapshots!: Table<SnapshotRecord, string>
  meta!: Table<MetaRecord, string>
  accounts!: Table<AccountRecord, string>
  outbox!: Table<OutboxEntry, number>

  constructor() {
    super('helen-ai-local')
    this.version(1).stores({
      documents: 'id, student_id, updated_at, deleted_at',
      student_activity: 'id, &student_id, updated_at, deleted_at',
      snapshots: 'key, savedAt',
      meta: 'key',
      outbox: '++id, table, rowId, createdAt, retryAt, [table+rowId]',
    })

    this.version(2).stores({
      documents: 'id, ownerId, student_id, updated_at, deleted_at, [ownerId+updated_at]',
      student_activity: 'id, ownerId, &student_id, updated_at, deleted_at',
      snapshots: 'key, ownerId, savedAt, [ownerId+key]',
      meta: 'key, ownerId, [ownerId+key]',
      accounts: 'ownerId, state, updatedAt',
      outbox: '++id, operationId, ownerId, table, rowId, status, retryAt, createdAt, [ownerId+table+rowId], [ownerId+status]',
    }).upgrade(async transaction => {
      const documents = transaction.table<LocalDocument>('documents')
      await documents.toCollection().modify(row => {
        row.ownerId = row.ownerId ?? row.student_id
      })

      const activity = transaction.table<LocalStudentActivity>('student_activity')
      await activity.toCollection().modify(row => {
        row.ownerId = row.ownerId ?? row.student_id
      })

      const snapshots = transaction.table<SnapshotRecord>('snapshots')
      await snapshots.toCollection().modify(row => {
        if (!row.ownerId) {
          const profileMatch = row.key.match(/^profile:([^:]+)$/)
          const teacherMatch = row.key.match(/^teacher:([^:]+):/) 
          row.ownerId = profileMatch?.[1] ?? teacherMatch?.[1] ?? ''
        }
      })

      const meta = transaction.table<MetaRecord>('meta')
      await meta.toCollection().modify(row => {
        if (!row.ownerId) {
          const profileMatch = row.key.match(/^profile:([^:]+)$/)
          const cursorMatch = row.key.match(/^sync-cursor:([^:]+):/)
          row.ownerId = profileMatch?.[1] ?? cursorMatch?.[1] ?? ''
        }
      })

      const outbox = transaction.table<OutboxEntry>('outbox')
      await outbox.toCollection().modify(row => {
        row.ownerId = row.ownerId ?? String(row.payload?.student_id ?? '')
        row.operationId = row.operationId ?? crypto.randomUUID()
        row.status = row.status ?? (row.lastError ? 'failed' : 'queued')
      })
    })
  }
}

export const localDb = new HelenLocalDb()

export async function wipeLocalData(): Promise<void> {
  await localDb.transaction('rw', localDb.tables, async () => {
    await Promise.all(localDb.tables.map(table => table.clear()))
  })
}

export async function setActiveAccount(ownerId: string): Promise<void> {
  await localDb.accounts.put({
    ownerId,
    state: 'active',
    updatedAt: new Date().toISOString(),
  })
}

export async function clearActiveAccount(ownerId: string): Promise<void> {
  const account = await localDb.accounts.get(ownerId)
  if (account) {
    await localDb.accounts.put({
      ...account,
      state: 'logged-out-preserved',
      updatedAt: new Date().toISOString(),
    })
  }
}

export async function getOutboxSummary(ownerId: string) {
  const entries = await localDb.outbox.where('ownerId').equals(ownerId).toArray()
  const syncing = entries.filter(entry => entry.status === 'syncing').length
  const failed = entries.filter(entry => entry.status === 'failed' || entry.lastError !== null).length
  const queued = entries.filter(entry => entry.status === 'queued' || (!entry.status && entry.lastError === null)).length
  return {
    total: entries.length,
    queued,
    syncing,
    failed,
    entries,
  }
}

export async function clearOwnerData(ownerId: string): Promise<void> {
  await localDb.transaction(
    'rw',
    [localDb.documents, localDb.student_activity, localDb.snapshots, localDb.meta, localDb.accounts, localDb.outbox],
    async () => {
      await localDb.documents.where('ownerId').equals(ownerId).delete()
      await localDb.student_activity.where('ownerId').equals(ownerId).delete()
      await localDb.snapshots.where('ownerId').equals(ownerId).delete()
      await localDb.meta.where('ownerId').equals(ownerId).delete()
      await localDb.outbox.where('ownerId').equals(ownerId).delete()
      await localDb.accounts.delete(ownerId)
    }
  )
}

export async function resetInterruptedSyncEntries(): Promise<void> {
  await localDb.outbox.where('status').equals('syncing').modify({
    status: 'queued',
  })
}
