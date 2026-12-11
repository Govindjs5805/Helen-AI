import { localDb, type LocalStudentActivity } from '@/db/localDb'
import { enqueueWrite } from './outboxRepo'

function clientId(): string {
  return crypto.randomUUID()
}

export const activityRepo = {
  async create(ownerId: string, input: Omit<LocalStudentActivity, 'id' | 'ownerId' | 'updated_at' | 'deleted_at'> & { id?: string }) {
    if (!ownerId) throw new Error('Cannot create activity without an authenticated owner.')
    const existing = await localDb.student_activity.where('student_id').equals(input.student_id).first()
    const row: LocalStudentActivity = {
      ...input,
      id: input.id ?? existing?.id ?? clientId(),
      ownerId,
      updated_at: new Date().toISOString(),
      deleted_at: null,
    }
    await localDb.transaction('rw', localDb.student_activity, localDb.outbox, async () => {
      await localDb.student_activity.put(row)
      await enqueueWrite(ownerId, 'student_activity', row.student_id, row)
    })
    return row
  },

  async update(ownerId: string, studentId: string, changes: Partial<Omit<LocalStudentActivity, 'id' | 'ownerId' | 'student_id'>>) {
    return localDb.transaction('rw', localDb.student_activity, localDb.outbox, async () => {
      const current = await localDb.student_activity.where('student_id').equals(studentId).first()
      if (current && current.ownerId !== ownerId) throw new Error('Activity not found for this account.')
      const row: LocalStudentActivity = {
        id: current?.id ?? clientId(),
        ownerId,
        student_id: studentId,
        xp_total: current?.xp_total ?? 0,
        current_streak: current?.current_streak ?? 0,
        last_active_date: current?.last_active_date ?? new Date().toISOString().slice(0, 10),
        updated_at: new Date().toISOString(),
        deleted_at: current?.deleted_at ?? null,
        ...current,
        ...changes,
      }
      await localDb.student_activity.put(row)
      await enqueueWrite(ownerId, 'student_activity', studentId, row)
      return row
    })
  },

  async softDelete(ownerId: string, studentId: string) {
    return this.update(ownerId, studentId, { deleted_at: new Date().toISOString() })
  },

  async list(ownerId: string) {
    if (!ownerId) throw new Error('Cannot list activity without an authenticated owner.')
    const rows = await localDb.student_activity.where('ownerId').equals(ownerId).toArray()
    return rows.filter(row => !row.deleted_at)
  },

  async saveRemote(ownerId: string, rows: LocalStudentActivity[]) {
    if (!ownerId) throw new Error('Cannot cache remote activity without an authenticated owner.')
    for (const remote of rows) {
      const local = await localDb.student_activity.where('student_id').equals(remote.student_id).first()
      await localDb.student_activity.put({ ...remote, ownerId, id: local?.ownerId === ownerId ? local.id : remote.id })
    }
  },
}
