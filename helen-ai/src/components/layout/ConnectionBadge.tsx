import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, Cloud, LoaderCircle, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import { localDb } from '@/db/localDb'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import { syncNow } from '@/sync/syncEngine'
import { useAuth } from '@/context/AuthContext'

export function ConnectionBadge() {
  const { online, syncing, failed } = useOnlineStatus()
  const { session } = useAuth()
  const ownerId = session?.user.id
  const waiting = useLiveQuery(
    () => ownerId ? localDb.outbox.where('ownerId').equals(ownerId).count() : 0,
    [ownerId],
    0
  ) ?? 0

  let label = 'Online'
  let Icon = Wifi
  let action: (() => void) | undefined
  if (syncing) {
    label = 'Syncing'
    Icon = LoaderCircle
  } else if (failed) {
    label = 'Sync failed, tap to retry'
    Icon = AlertTriangle
    action = () => void syncNow({ forceRetry: true })
  } else if (!online) {
    label = waiting > 0 ? `Offline · ${waiting} ${waiting === 1 ? 'change' : 'changes'} waiting to sync` : 'Offline'
    Icon = WifiOff
  } else if (waiting > 0) {
    label = `${waiting} ${waiting === 1 ? 'change' : 'changes'} waiting to sync`
    Icon = Cloud
    action = () => void syncNow({ forceRetry: true })
  }

  const retry = () => {
    window.dispatchEvent(new CustomEvent('helen:retry-connection'))
    void syncNow({ forceRetry: true })
  }
  const content = <><Icon aria-hidden="true" size={16} /><span>{label}</span></>
  return (
    <div className="flex justify-end px-4 pt-3 sm:px-6 md:px-8">
      <div className="inline-flex items-center gap-2">
      {action ? (
        <button type="button" onClick={retry} aria-live="polite" className="inline-flex min-h-9 items-center gap-2 rounded-md border border-text/25 bg-surface px-3 text-xs font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {content}
        </button>
      ) : (
        <span role="status" aria-live="polite" className="inline-flex min-h-9 items-center gap-2 rounded-md border border-text/20 bg-surface px-3 text-xs font-semibold text-text">
          {content}
        </span>
      )}
      {online && <button type="button" onClick={retry} aria-label="Sync now" title="Sync now" className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-text/25 bg-surface text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"><RefreshCw aria-hidden="true" size={15}/></button>}
      </div>
    </div>
  )
}
