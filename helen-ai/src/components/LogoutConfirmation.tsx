import { useEffect, useState } from 'react'
import { AlertTriangle, CloudOff, RefreshCw, X } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'

interface LogoutConfirmationProps {
  open: boolean
  onClose: () => void
}

export function LogoutConfirmation({ open, onClose }: LogoutConfirmationProps) {
  const { logout, getLogoutSummary } = useAuth()
  const [summary, setSummary] = useState({ total: 0, queued: 0, syncing: 0, failed: 0 })
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)

  useEffect(() => {
    if (!open) return
    setConfirmDiscard(false)
    setMessage('')
    void getLogoutSummary().then(setSummary)
  }, [open, getLogoutSummary])

  async function runDecision(decision: 'sync' | 'keep' | 'discard') {
    setWorking(true)
    setMessage('')
    const result = await logout(decision)
    setWorking(false)
    if (result.pending) {
      setMessage(result.error ?? 'Synchronization is incomplete. Pending work was kept on this device.')
      await getLogoutSummary().then(setSummary)
      return
    }
    if (result.error) {
      setMessage(result.error)
      return
    }
    onClose()
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" role="presentation">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="logout-title"
        className="w-full max-w-md rounded-lg border border-text/20 bg-surface p-5 text-text shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="logout-title" className="font-heading text-xl font-bold">Log out of Helen AI?</h2>
            <p className="mt-1 text-sm text-text/70">Choose what happens to work saved on this device.</p>
          </div>
          <button type="button" onClick={onClose} disabled={working} aria-label="Cancel logout" className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-text/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            <X aria-hidden="true" size={18} />
          </button>
        </div>

        {summary.total > 0 ? (
          <div className="mt-4 rounded-md border border-amber-700/30 bg-background p-4" role="status">
            <div className="flex items-start gap-3">
              <CloudOff aria-hidden="true" className="mt-0.5 shrink-0" size={19} />
              <div className="text-sm">
                <p className="font-semibold">Unsynchronized work is waiting.</p>
                <p className="mt-1 text-text/70">
                  {summary.total} {summary.total === 1 ? 'change' : 'changes'}: {summary.queued} queued, {summary.syncing} syncing, {summary.failed} failed.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-4 rounded-md border border-text/15 bg-background p-3 text-sm text-text/70">Your synchronized local data can remain isolated on this device until you choose to discard it.</p>
        )}

        {message && <p role="alert" className="mt-4 rounded-md border border-red-700/30 bg-background p-3 text-sm">{message}</p>}

        {confirmDiscard ? (
          <div className="mt-5 space-y-3">
            <div className="flex items-start gap-3 rounded-md border border-red-700/40 bg-red-700/10 p-3 text-sm">
              <AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0" size={18} />
              <p>This permanently removes this account’s documents and pending work from this browser. It does not delete another account’s data.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => void runDecision('discard')} disabled={working} className="min-h-11 rounded-md bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">Yes, discard this account’s local data</button>
              <button type="button" onClick={() => setConfirmDiscard(false)} disabled={working} className="min-h-11 rounded-md border border-text/25 px-4 py-2 text-sm font-semibold">Go back</button>
            </div>
          </div>
        ) : (
          <div className="mt-5 flex flex-col gap-2">
            {summary.total > 0 && (
              <button type="button" onClick={() => void runDecision('sync')} disabled={working} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                <RefreshCw aria-hidden="true" size={16} />
                Synchronize and log out
              </button>
            )}
            <button type="button" onClick={() => void runDecision('keep')} disabled={working} className="min-h-11 rounded-md border border-primary px-4 py-2 text-sm font-semibold text-primary disabled:opacity-60">
              Keep local work and log out
            </button>
            <button type="button" onClick={() => setConfirmDiscard(true)} disabled={working} className="min-h-11 rounded-md px-4 py-2 text-sm font-semibold text-red-700 underline underline-offset-4 disabled:opacity-60">
              Explicitly discard local work
            </button>
            <button type="button" onClick={onClose} disabled={working} className="min-h-11 rounded-md px-4 py-2 text-sm font-semibold">Cancel</button>
          </div>
        )}
      </section>
    </div>
  )
}
