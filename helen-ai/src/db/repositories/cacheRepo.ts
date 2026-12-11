import { localDb, type MetaRecord, type SnapshotRecord } from '@/db/localDb'

export const cacheRepo = {
  async setMeta(ownerId: string, key: string, value: unknown): Promise<void> {
    const scopedKey = `${ownerId}:${key}`
    await localDb.meta.put({ key: scopedKey, ownerId, value })
  },
  async getMeta<T>(ownerId: string, key: string): Promise<T | undefined> {
    const scoped = await localDb.meta.get(`${ownerId}:${key}`)
    if (scoped) return scoped.value as T | undefined
    const legacy = await localDb.meta.get(key)
    if (legacy && (!legacy.ownerId || legacy.ownerId === ownerId)) {
      await localDb.meta.put({ key: `${ownerId}:${key}`, ownerId, value: legacy.value })
      return legacy.value as T | undefined
    }
    return undefined
  },
  async saveSnapshot(ownerId: string, key: string, json: unknown): Promise<SnapshotRecord> {
    const scopedKey = `${ownerId}:${key}`
    const record = { key: scopedKey, ownerId, json, savedAt: new Date().toISOString() }
    await localDb.snapshots.put(record)
    return record
  },
  async getSnapshot<T>(ownerId: string, key: string): Promise<SnapshotRecord & { json: T } | undefined> {
    const scoped = await localDb.snapshots.get(`${ownerId}:${key}`) as (SnapshotRecord & { json: T }) | undefined
    if (scoped) return scoped
    const legacy = await localDb.snapshots.get(key) as (SnapshotRecord & { json: T }) | undefined
    if (legacy && (!legacy.ownerId || legacy.ownerId === ownerId)) {
      const migrated = { ...legacy, key: `${ownerId}:${key}`, ownerId, savedAt: legacy.savedAt }
      await localDb.snapshots.put(migrated)
      return migrated
    }
    return undefined
  },
  async clearUserCache(ownerId: string): Promise<void> {
    await localDb.transaction('rw', localDb.meta, localDb.snapshots, async () => {
      await localDb.meta.where('ownerId').equals(ownerId).delete()
      await localDb.snapshots.where('ownerId').equals(ownerId).delete()
    })
  },
}

export type { MetaRecord }
