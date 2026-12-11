import { clearActiveAccount, clearOwnerData, getOutboxSummary } from '@/db/localDb'

export type LogoutDecision = 'sync' | 'keep' | 'discard'

export interface SafeLogoutCallbacks {
  syncAndRetry: () => Promise<boolean>
  stopSync: () => void
  signOutLocal: () => Promise<unknown>
}

export async function performSafeLogout(
  ownerId: string,
  decision: LogoutDecision,
  callbacks: SafeLogoutCallbacks
): Promise<{ error: string | null; pending: boolean }> {
  if (!ownerId) return { error: null, pending: false }

  if (decision === 'sync') {
    const synced = await callbacks.syncAndRetry()
    const summary = await getOutboxSummary(ownerId)
    if (!synced || summary.total > 0) {
      return {
        error: 'Synchronization is incomplete. Pending work was kept on this device.',
        pending: true,
      }
    }
  }

  callbacks.stopSync()

  try {
    await callbacks.signOutLocal()
  } catch {
    // Local UI/session cleanup continues even if remote sign-out cannot complete.
  }

  await clearActiveAccount(ownerId)
  if (decision === 'discard') await clearOwnerData(ownerId)
  return { error: null, pending: false }
}
