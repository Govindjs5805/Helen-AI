import { localDb, type LocalDocument } from '@/db/localDb'
import { enqueueWrite } from './outboxRepo'

function clientId(): string {
  return crypto.randomUUID()
}

export const documentsRepo = {
  async create(ownerId: string, input: Omit<LocalDocument, 'id' | 'ownerId' | 'updated_at' | 'deleted_at'> & { id?: string }) {
    if (!ownerId) throw new Error('Cannot create a document without an authenticated owner.')
    const now = new Date().toISOString()
    const row: LocalDocument = {
      ...input,
      id: input.id ?? clientId(),
      ownerId,
      updated_at: now,
      deleted_at: null,
    }
    await localDb.transaction('rw', localDb.documents, localDb.outbox, async () => {
      await localDb.documents.put(row)
      await enqueueWrite(ownerId, 'documents', row.id, row)
    })
    return row
  },

  async update(ownerId: string, id: string, changes: Partial<Omit<LocalDocument, 'id' | 'ownerId' | 'student_id'>>) {
    return localDb.transaction('rw', localDb.documents, localDb.outbox, async () => {
      const current = await localDb.documents.get(id)
      if (!current || current.ownerId !== ownerId) throw new Error('Document not found for this account.')
      const row = { ...current, ...changes, updated_at: new Date().toISOString() }
      await localDb.documents.put(row)
      await enqueueWrite(ownerId, 'documents', row.id, row)
      return row
    })
  },

  async softDelete(ownerId: string, id: string) {
    const row = await this.update(ownerId, id, { deleted_at: new Date().toISOString() })
    await enqueueWrite(ownerId, 'documents', row.id, row, 'delete')
    return row
  },

  async list(ownerId: string) {
    if (!ownerId) throw new Error('Cannot list documents without an authenticated owner.')
    const rows = await localDb.documents.where('ownerId').equals(ownerId).toArray()
    return rows.filter(row => !row.deleted_at).sort((a, b) => b.created_at.localeCompare(a.created_at))
  },

  async get(ownerId: string, id: string) {
    const row = await localDb.documents.get(id)
    if (row?.ownerId !== ownerId) return undefined
    return row && !row.deleted_at ? row : undefined
  },

  async saveRemote(ownerId: string, rows: LocalDocument[]) {
    if (!ownerId) throw new Error('Cannot cache remote documents without an authenticated owner.')
    const ownedRows = rows.map(row => ({ ...row, ownerId }))
    if (ownedRows.length) await localDb.documents.bulkPut(ownedRows)
  },
}
