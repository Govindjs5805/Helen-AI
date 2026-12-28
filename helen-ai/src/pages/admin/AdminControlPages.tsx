import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ThemeToggle } from '@/components/ThemeToggle'
import { useAuth } from '@/context/AuthContext'
import { usePlatformPermission } from '@/hooks/usePlatformPermission'
import {
  decideAdminPlatformPermissionRequest,
  getAdminActivity,
  getAdminPlatformControlSnapshot,
  requestAdminPlatformPermission,
  type AdminActivityItem,
  type AdminPermissionRequest,
  type AdminPlatformControlSnapshot,
} from '@/services/adminApi'

const fieldClass = 'mt-1 min-h-11 w-full rounded-xl border border-blue-200 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-blue-900 dark:bg-[#0D2042] dark:text-white'
const buttonClass = 'inline-flex min-h-10 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-500 dark:text-slate-950'
const permissions = [
  'platform.audit.read',
  'platform.metrics.read',
  'platform.dashboard.read',
  'platform.teacher_verification.review',
  'platform.institution.review',
  'platform.user.read',
  'platform.user.manage',
  'platform.control.grant',
  'platform.control.revoke',
  'platform.control.approve',
]

function dateLabel(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString()
}

export function AdminActivity() {
  const { session } = useAuth()
  const [items, setItems] = useState<AdminActivityItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)

  useEffect(() => {
    const token = session?.access_token
    if (!token) {
      setLoading(false)
      setError('Sign in with an authorized platform account to view audit history.')
      return
    }
    const controller = new AbortController()
    setLoading(true)
    void getAdminActivity(token, 100, controller.signal).then(result => {
      setItems(result.activities)
      setError('')
    }).catch(caught => {
      if (!controller.signal.aborted) {
        setItems([])
        setError(caught instanceof Error ? caught.message : 'Administrative activity is unavailable.')
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [session?.access_token])

  const filtered = useMemo(() => {
    const needle = filter.trim().toLocaleLowerCase()
    return needle ? items.filter(item => [
      item.action,
      item.actor_user_id,
      item.target_user_id,
      item.permission,
      item.reason,
    ].some(value => value?.toLocaleLowerCase().includes(needle))) : items
  }, [filter, items])
  const pageSize = 20
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize))
  const visible = filtered.slice(page * pageSize, (page + 1) * pageSize)

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 pb-10">
      <header className="rounded-3xl bg-gradient-to-br from-blue-900 to-blue-600 px-6 py-7 text-white shadow-lg sm:px-8">
        <p className="text-sm font-bold uppercase tracking-[.15em] text-blue-100">Immutable administrative history</p>
        <h1 className="mt-2 font-heading text-3xl font-bold sm:text-4xl">Admin activity</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-blue-50">Account status changes, verification decisions, institution actions, and platform permission events.</p>
      </header>
      <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
        Filter loaded activity
        <input className={fieldClass} type="search" value={filter} onChange={event => { setFilter(event.target.value); setPage(0) }} placeholder="Action, actor, target, permission, or reason" />
      </label>
      {loading && <p role="status" className="rounded-xl border border-blue-100 bg-white p-5 text-sm dark:border-blue-900 dark:bg-[#0D2042]">Loading audit history…</p>}
      {error && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">{error}</p>}
      {!loading && !error && !visible.length && <p role="status" className="rounded-xl border border-dashed border-blue-200 p-5 text-sm text-slate-600 dark:border-blue-900 dark:text-slate-300">No activity matches this filter.</p>}
      {!loading && !error && visible.length > 0 && (
        <section aria-label="Administrative activity records" className="overflow-hidden rounded-2xl border border-blue-100 bg-white dark:border-blue-900/70 dark:bg-[#0D2042]">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-blue-50 text-xs uppercase tracking-wide text-slate-600 dark:bg-blue-950/50 dark:text-slate-300">
                <tr><th className="px-4 py-3">Action</th><th className="px-4 py-3">Actor</th><th className="px-4 py-3">Target</th><th className="px-4 py-3">Reason</th><th className="px-4 py-3">Timestamp</th></tr>
              </thead>
              <tbody className="divide-y divide-blue-100 dark:divide-blue-900/70">
                {visible.map((item, index) => (
                  <tr key={`${item.action}-${item.created_at}-${index}`}>
                    <td className="px-4 py-3">
                      <p className="font-semibold capitalize text-slate-900 dark:text-white">{item.action.replaceAll('_', ' ')}</p>
                      {item.permission && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{item.permission}</p>}
                    </td>
                    <td className="max-w-40 break-all px-4 py-3 text-slate-700 dark:text-slate-200">{item.actor_user_id || 'System'}</td>
                    <td className="max-w-40 break-all px-4 py-3 text-slate-700 dark:text-slate-200">{item.target_user_id || '—'}</td>
                    <td className="max-w-sm whitespace-pre-wrap px-4 py-3 text-slate-700 dark:text-slate-200">{item.reason || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">{dateLabel(item.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-blue-100 p-4 text-sm dark:border-blue-900/70">
            <span className="text-slate-600 dark:text-slate-300">{filtered.length} matching records</span>
            <div className="flex gap-2">
              <button className="min-h-9 rounded-lg border border-blue-300 px-3 font-semibold disabled:opacity-50 dark:border-blue-800" type="button" disabled={page === 0} onClick={() => setPage(current => Math.max(0, current - 1))}>Previous</button>
              <span className="self-center text-slate-600 dark:text-slate-300">Page {page + 1} of {pageCount}</span>
              <button className="min-h-9 rounded-lg border border-blue-300 px-3 font-semibold disabled:opacity-50 dark:border-blue-800" type="button" disabled={page + 1 >= pageCount} onClick={() => setPage(current => current + 1)}>Next</button>
            </div>
          </div>
        </section>
      )}
    </main>
  )
}

export function AdminPermissions() {
  const { session } = useAuth()
  const token = session?.access_token
  const canApprove = usePlatformPermission('platform.control.approve')
  const canGrant = usePlatformPermission('platform.control.grant')
  const canRevoke = usePlatformPermission('platform.control.revoke')
  const [snapshot, setSnapshot] = useState<AdminPlatformControlSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState('')
  const [targetUserId, setTargetUserId] = useState('')
  const [permission, setPermission] = useState('platform.user.read')
  const [changeType, setChangeType] = useState<'grant_permission' | 'revoke_permission'>('grant_permission')
  const [requestReason, setRequestReason] = useState('')
  const [decisionReason, setDecisionReason] = useState<Record<string, string>>({})

  useEffect(() => {
    if (canGrant) setChangeType('grant_permission')
    else if (canRevoke) setChangeType('revoke_permission')
  }, [canGrant, canRevoke])

  const loadSnapshot = useCallback(async (signal?: AbortSignal) => {
    if (!token || !canApprove) {
      setSnapshot(null)
      setLoading(false)
      if (!canApprove) setError('A fresh platform approval permission is required to view active grants and review requests.')
      return
    }
    setLoading(true)
    try {
      const result = await getAdminPlatformControlSnapshot(token, signal)
      if (!signal?.aborted) {
        setSnapshot(result)
        setError('')
      }
    } catch (caught) {
      if (!signal?.aborted) {
        setSnapshot(null)
        setError(caught instanceof Error ? caught.message : 'Platform permission data is unavailable.')
      }
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [canApprove, token])

  useEffect(() => {
    const controller = new AbortController()
    void loadSnapshot(controller.signal)
    return () => controller.abort()
  }, [loadSnapshot])

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !requestReason.trim()) return
    setBusy('request')
    setError('')
    setMessage('')
    try {
      await requestAdminPlatformPermission(token, targetUserId.trim(), permission, changeType, requestReason.trim())
      setMessage('Permission change requested. It must receive two distinct approvals before it takes effect.')
      setTargetUserId('')
      setRequestReason('')
      await loadSnapshot()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The permission request could not be created.')
    } finally {
      setBusy('')
    }
  }

  async function decide(request: AdminPermissionRequest, decision: 'approved' | 'rejected') {
    const reason = decisionReason[request.request_id]?.trim()
    if (!token || !reason) return
    setBusy(request.request_id)
    setError('')
    setMessage('')
    try {
      await decideAdminPlatformPermissionRequest(token, request.request_id, decision, reason)
      setMessage(decision === 'approved'
        ? request.approval_count + 1 >= 2
          ? 'Two-person approval completed; the permission change has been applied.'
          : `Approval recorded (${request.approval_count + 1} of 2); another distinct approver must act before it takes effect.`
        : 'Permission change request rejected.')
      setDecisionReason(current => ({ ...current, [request.request_id]: '' }))
      await loadSnapshot()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The permission decision could not be recorded.')
    } finally {
      setBusy('')
    }
  }

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 pb-10">
      <header className="rounded-3xl bg-gradient-to-br from-blue-900 to-blue-600 px-6 py-7 text-white shadow-lg sm:px-8">
        <p className="text-sm font-bold uppercase tracking-[.15em] text-blue-100">Phase 4 permission controls</p>
        <h1 className="mt-2 font-heading text-3xl font-bold sm:text-4xl">Permissions</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-blue-50">Requests follow the existing independent two-person approval workflow. This screen cannot directly grant or revoke access.</p>
      </header>
      {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">{message}</p>}
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{error}</p>}

      {(canGrant || canRevoke) && (
        <section className="rounded-2xl border border-blue-100 bg-white p-5 dark:border-blue-900/70 dark:bg-[#0D2042]">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Request a permission change</h2>
          <form className="mt-4 grid gap-3 md:grid-cols-2" onSubmit={event => void submitRequest(event)}>
            <label className="text-sm font-semibold text-slate-800 dark:text-slate-100">Target user UUID
              <input className={fieldClass} value={targetUserId} onChange={event => setTargetUserId(event.target.value)} required />
            </label>
            <label className="text-sm font-semibold text-slate-800 dark:text-slate-100">Permission
              <select className={fieldClass} value={permission} onChange={event => setPermission(event.target.value)}>
                {permissions.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-800 dark:text-slate-100">Change
              <select className={fieldClass} value={changeType} onChange={event => setChangeType(event.target.value as 'grant_permission' | 'revoke_permission')}>
                {canGrant && <option value="grant_permission">Request grant</option>}
                {canRevoke && <option value="revoke_permission">Request revocation</option>}
              </select>
            </label>
            <label className="text-sm font-semibold text-slate-800 dark:text-slate-100">Reason
              <textarea className={`${fieldClass} min-h-20 py-3`} value={requestReason} onChange={event => setRequestReason(event.target.value)} required minLength={2} maxLength={500} />
            </label>
            <button className={`${buttonClass} md:col-span-2 md:justify-self-start`} type="submit" disabled={busy !== '' || requestReason.trim().length < 2}>{busy === 'request' ? 'Submitting…' : 'Submit for approval'}</button>
          </form>
        </section>
      )}

      {loading && <p role="status" className="rounded-xl border border-blue-100 bg-white p-5 text-sm dark:border-blue-900 dark:bg-[#0D2042]">Loading permission records…</p>}
      {snapshot && (
        <>
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Active platform grants</h2>
            {snapshot.grants.length === 0 ? <p role="status" className="rounded-xl border border-dashed border-blue-200 p-4 text-sm dark:border-blue-900">No active grants.</p> : (
              <ul className="grid gap-3 lg:grid-cols-2">{snapshot.grants.map(grant => (
                <li key={grant.grant_id} className="rounded-xl border border-blue-100 bg-white p-4 dark:border-blue-900/70 dark:bg-[#0D2042]">
                  <p className="font-bold text-slate-900 dark:text-white">{grant.permission}</p>
                  <p className="mt-1 break-all text-sm text-slate-600 dark:text-slate-300">{grant.full_name || grant.user_id}{grant.email ? ` · ${grant.email}` : ''}</p>
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Granted {dateLabel(grant.granted_at)} · {grant.grant_reason}</p>
                </li>
              ))}</ul>
            )}
          </section>
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Requests awaiting your independent approval</h2>
            {snapshot.requests.length === 0 ? <p role="status" className="rounded-xl border border-dashed border-blue-200 p-4 text-sm dark:border-blue-900">No permission requests are awaiting your approval.</p> : (
              snapshot.requests.map(request => (
                <PermissionRequestCard
                  key={request.request_id}
                  request={request}
                  reason={decisionReason[request.request_id] ?? ''}
                  busy={busy === request.request_id}
                  onReason={value => setDecisionReason(current => ({ ...current, [request.request_id]: value }))}
                  onDecision={decision => void decide(request, decision)}
                />
              ))
            )}
          </section>
        </>
      )}
    </main>
  )
}

function PermissionRequestCard({
  request,
  reason,
  busy,
  onReason,
  onDecision,
}: {
  request: AdminPermissionRequest
  reason: string
  busy: boolean
  onReason: (value: string) => void
  onDecision: (decision: 'approved' | 'rejected') => void
}) {
  return (
    <article className="rounded-2xl border border-blue-100 bg-white p-5 dark:border-blue-900/70 dark:bg-[#0D2042]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-900 dark:text-white">{request.change_type.replaceAll('_', ' ')} · {request.permission}</h3>
          <p className="mt-1 break-all text-sm text-slate-600 dark:text-slate-300">Target: {request.target_name || request.target_user_id}{request.target_email ? ` · ${request.target_email}` : ''}</p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Requester {request.requester_user_id} · {request.approval_count} of 2 approvals</p>
        </div>
        <time className="text-xs text-slate-500 dark:text-slate-400" dateTime={request.created_at}>{dateLabel(request.created_at)}</time>
      </div>
      <p className="mt-3 whitespace-pre-wrap text-sm text-slate-800 dark:text-slate-200">{request.request_reason}</p>
      <label className="mt-4 block text-sm font-semibold text-slate-800 dark:text-slate-100">Decision reason
        <textarea className={`${fieldClass} min-h-20 py-3`} value={reason} onChange={event => onReason(event.target.value)} required minLength={2} maxLength={500} />
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={buttonClass} type="button" disabled={busy || reason.trim().length < 2} onClick={() => onDecision('approved')}>Approve (two-person)</button>
        <button className="min-h-10 rounded-xl border border-rose-300 px-4 text-sm font-semibold text-rose-800 disabled:opacity-50 dark:border-rose-900 dark:text-rose-200" type="button" disabled={busy || reason.trim().length < 2} onClick={() => onDecision('rejected')}>Reject</button>
      </div>
    </article>
  )
}

export function AdminSettings() {
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 pb-10">
      <header className="rounded-3xl bg-gradient-to-br from-blue-900 to-blue-600 px-6 py-7 text-white shadow-lg sm:px-8">
        <p className="text-sm font-bold uppercase tracking-[.15em] text-blue-100">Helen AI preferences</p>
        <h1 className="mt-2 font-heading text-3xl font-bold sm:text-4xl">Admin settings</h1>
        <p className="mt-2 text-sm leading-6 text-blue-50">The admin panel uses the application’s existing appearance and account settings. It does not introduce global settings that could change learner privacy or accessibility behavior.</p>
      </header>
      <section className="flex flex-col gap-4 rounded-2xl border border-blue-100 bg-white p-5 dark:border-blue-900/70 dark:bg-[#0D2042] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-bold text-slate-900 dark:text-white">Appearance</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Change the existing application theme for this browser.</p>
        </div>
        <ThemeToggle size="sm" />
      </section>
      <p className="text-sm text-slate-600 dark:text-slate-300">For verification and access controls, use <Link className="font-semibold text-blue-700 underline dark:text-blue-300" to="/admin/verification">Verification Requests</Link> and <Link className="font-semibold text-blue-700 underline dark:text-blue-300" to="/admin/permissions">Permissions</Link>.</p>
    </main>
  )
}
