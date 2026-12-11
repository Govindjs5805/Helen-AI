import { localDb, type OutboxEntry } from '@/db/localDb'

export async function enqueueWrite(
  ownerId: string,
  table: OutboxEntry['table'],
  rowId: string,
  payload: object,
  op: OutboxEntry['op'] = 'upsert'
): Promise<void> {
  if (!ownerId) throw new Error('Cannot queue a write without an authenticated owner.')
  await localDb.transaction('rw', localDb.outbox, async () => {
    const existing = await localDb.outbox
      .where('[ownerId+table+rowId]')
      .equals([ownerId, table, rowId])
      .first()
    const entry: OutboxEntry = {
      operationId: existing?.operationId ?? crypto.randomUUID(),
      ownerId,
      status: existing?.status === 'failed' ? 'failed' : 'queued',
      table,
      rowId,
      op,
      payload: payload as Record<string, unknown>,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      attempts: existing?.attempts ?? 0,
      lastError: existing?.lastError ?? null,
      retryAt: existing?.retryAt,
    }
    if (existing?.id !== undefined) await localDb.outbox.put({ ...entry, id: existing.id })
    else await localDb.outbox.add(entry)
  })
  window.dispatchEvent(new CustomEvent('helen:outbox-changed'))
}

export async function pendingOutboxCount(ownerId?: string): Promise<number> {
  if (ownerId) return localDb.outbox.where('ownerId').equals(ownerId).count()
  return localDb.outbox.count()
}

export async function getOwnerOutboxSummary(ownerId: string) {
  const entries = await localDb.outbox.where('ownerId').equals(ownerId).toArray()
  return {
    total: entries.length,
    queued: entries.filter(entry => entry.status === 'queued').length,
    syncing: entries.filter(entry => entry.status === 'syncing').length,
    failed: entries.filter(entry => entry.status === 'failed').length,
  }
}
