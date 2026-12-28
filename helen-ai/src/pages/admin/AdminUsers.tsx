import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { usePlatformPermission } from '@/hooks/usePlatformPermission'
import {
  getAdminUserHistory,
  getAdminUserRelationships,
  getAdminUsers,
  setAdminUserStatus,
  type AdminUser,
  type AdminUserHistoryEntry,
  type AdminUserRelationship,
} from '@/services/adminApi'

const PAGE_SIZE = 25
const inputClass = 'min-h-11 rounded-xl border border-blue-200 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-blue-900 dark:bg-[#0D2042] dark:text-white'
const buttonClass = 'inline-flex min-h-10 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-500 dark:text-slate-950'

const roleLabels: Record<string, string> = {
  student: 'Student',
  parent: 'Parent',
  teacher: 'Teacher',
  institution_admin: 'Institution administrator',
  admin: 'Legacy admin role',
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString()
}

export function AdminUsers({ initialRole }: { initialRole?: string }) {
  const { session } = useAuth()
  const token = session?.access_token
  const canManageUsers = usePlatformPermission('platform.user.manage')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [total, setTotal] = useState(0)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [role, setRole] = useState(initialRole ?? '')
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest')
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<AdminUser | null>(null)
  const [relationships, setRelationships] = useState<AdminUserRelationship[]>([])
  const [history, setHistory] = useState<AdminUserHistoryEntry[]>([])
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState('')
  const [statusTarget, setStatusTarget] = useState<{ user: AdminUser; suspended: boolean } | null>(null)
  const [reason, setReason] = useState('')
  const [actionError, setActionError] = useState('')
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState('')

  useEffect(() => {
    setRole(initialRole ?? '')
    setOffset(0)
  }, [initialRole])

  const loadUsers = useCallback(async (signal?: AbortSignal) => {
    if (!token) {
      setLoading(false)
      setError('Sign in with an authorized platform account to view users.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const result = await getAdminUsers(token, {
        search,
        role: role || undefined,
        status: status || undefined,
        sort,
        limit: PAGE_SIZE,
        offset,
      }, signal)
      if (!signal?.aborted) {
        setUsers(result.items)
        setTotal(result.total)
      }
    } catch (caught) {
      if (!signal?.aborted) {
        setError(caught instanceof Error ? caught.message : 'Users could not be loaded.')
        setUsers([])
        setTotal(0)
      }
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [offset, role, search, sort, status, token])

  useEffect(() => {
    const controller = new AbortController()
    void loadUsers(controller.signal)
    return () => controller.abort()
  }, [loadUsers])

  useEffect(() => {
    if (!selected || !token) {
      setRelationships([])
      setHistory([])
      return
    }
    let active = true
    setDetailLoading(true)
    setDetailError('')
    void Promise.all([
      getAdminUserRelationships(token, selected.id),
      getAdminUserHistory(token, selected.id),
    ]).then(([relationshipResult, historyResult]) => {
      if (active) {
        setRelationships(relationshipResult.relationships)
        setHistory(historyResult.history)
      }
    }).catch(caught => {
      if (active) {
        setDetailError(caught instanceof Error ? caught.message : 'User details could not be loaded.')
      }
    }).finally(() => {
      if (active) setDetailLoading(false)
    })
    return () => { active = false }
  }, [selected, token])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setOffset(0)
    setSearch(searchInput.trim())
  }

  async function submitStatusChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !statusTarget || !reason.trim()) return
    setBusy(true)
    setActionError('')
    setSuccess('')
    try {
      await setAdminUserStatus(token, statusTarget.user.id, statusTarget.suspended, reason.trim())
      setSuccess(`${statusTarget.user.full_name || statusTarget.user.email} was ${statusTarget.suspended ? 'suspended' : 'reactivated'}.`)
      setStatusTarget(null)
      setReason('')
      await loadUsers()
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : 'The account status could not be changed.')
    } finally {
      setBusy(false)
    }
  }

  const page = Math.floor(offset / PAGE_SIZE) + 1
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 pb-10">
      <header className="rounded-3xl bg-gradient-to-br from-blue-900 to-blue-600 px-6 py-7 text-white shadow-lg sm:px-8">
        <p className="text-sm font-bold uppercase tracking-[.15em] text-blue-100">Permission-controlled account directory</p>
        <h1 className="mt-2 font-heading text-3xl font-bold sm:text-4xl">{initialRole ? `${roleLabels[initialRole] ?? 'User'} management` : 'User management'}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-blue-50">
          Search account details and authorized relationship summaries. Student accessibility and learning records are not included.
        </p>
      </header>

      {success && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">{success}</p>}
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{error}</p>}
      {actionError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{actionError}</p>}

      <form className="grid gap-3 rounded-2xl border border-blue-100 bg-white p-4 dark:border-blue-900/70 dark:bg-[#0D2042] sm:grid-cols-2 xl:grid-cols-[minmax(14rem,2fr)_1fr_1fr_1fr_auto]" onSubmit={submitSearch}>
        <label className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Search users
          <input className={`${inputClass} mt-1 w-full`} type="search" value={searchInput} onChange={event => setSearchInput(event.target.value)} placeholder="Name, email, or account ID" />
        </label>
        <label className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Account category
          <select className={`${inputClass} mt-1 w-full`} value={role} onChange={event => { setRole(event.target.value); setOffset(0) }}>
            <option value="">All users</option>
            <option value="student">Students</option>
            <option value="parent">Parents</option>
            <option value="teacher">Teachers</option>
            <option value="institution_admin">Institution administrators</option>
            <option value="admin">Legacy admin role</option>
          </select>
        </label>
        <label className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Account status
          <select className={`${inputClass} mt-1 w-full`} value={status} onChange={event => { setStatus(event.target.value); setOffset(0) }}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </label>
        <label className="text-sm font-semibold text-slate-700 dark:text-slate-200">
          Registration order
          <select className={`${inputClass} mt-1 w-full`} value={sort} onChange={event => { setSort(event.target.value as 'newest' | 'oldest'); setOffset(0) }}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
        <button className={`${buttonClass} self-end`} type="submit">Search</button>
      </form>

      <section aria-label="User records" className="overflow-hidden rounded-2xl border border-blue-100 bg-white dark:border-blue-900/70 dark:bg-[#0D2042]">
        {loading ? (
          <p role="status" className="p-6 text-sm text-slate-600 dark:text-slate-300">Loading users…</p>
        ) : !error && users.length === 0 ? (
          <p role="status" className="p-6 text-sm text-slate-600 dark:text-slate-300">No users match these filters.</p>
        ) : users.length > 0 ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-blue-50 text-xs uppercase tracking-wide text-slate-600 dark:bg-blue-950/50 dark:text-slate-300">
                  <tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Category</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Registered</th><th className="px-4 py-3">Actions</th></tr>
                </thead>
                <tbody className="divide-y divide-blue-100 dark:divide-blue-900/70">
                  {users.map(user => (
                    <tr key={user.id}>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900 dark:text-white">{user.full_name || 'Name not provided'}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">{user.email}</p>
                      </td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-200">
                        {user.institution_admin && <span className="mb-1 block">Institution administrator</span>}
                        {roleLabels[user.role] ?? user.role}
                        {user.role === 'teacher' && <p className="mt-1 text-xs capitalize text-slate-500 dark:text-slate-400">Verification: {user.verification_status.replaceAll('_', ' ')}</p>}
                      </td>
                      <td className="px-4 py-3"><span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${user.status === 'suspended' ? 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200' : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200'}`}>{user.status}</span></td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{formatDate(user.created_at)}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-2">
                          <button className="min-h-9 rounded-lg border border-blue-300 px-3 text-xs font-semibold text-blue-800 dark:border-blue-800 dark:text-blue-200" type="button" onClick={() => setSelected(user)}>Details</button>
                          {canManageUsers && user.id !== session?.user.id && (
                            <button
                              className="min-h-9 rounded-lg border border-rose-300 px-3 text-xs font-semibold text-rose-800 dark:border-rose-900 dark:text-rose-200"
                              type="button"
                              onClick={() => { setStatusTarget({ user, suspended: user.status !== 'suspended' }); setReason(''); setActionError('') }}
                            >
                              {user.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-blue-100 p-4 text-sm dark:border-blue-900/70">
              <p aria-live="polite" className="text-slate-600 dark:text-slate-300">{total.toLocaleString()} users · Page {page} of {pageCount}</p>
              <div className="flex gap-2">
                <button className="min-h-10 rounded-lg border border-blue-300 px-3 font-semibold disabled:opacity-50 dark:border-blue-800" type="button" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>Previous</button>
                <button className="min-h-10 rounded-lg border border-blue-300 px-3 font-semibold disabled:opacity-50 dark:border-blue-800" type="button" disabled={offset + PAGE_SIZE >= total || loading} onClick={() => setOffset(offset + PAGE_SIZE)}>Next</button>
              </div>
            </div>
          </>
        ) : null}
      </section>

      {initialRole === 'teacher' && (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Teacher application decisions and private document review are in <Link className="font-semibold text-blue-700 underline dark:text-blue-300" to="/admin/verification">Verification Requests</Link>.
        </p>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/60 p-4" onMouseDown={event => { if (event.target === event.currentTarget) setSelected(null) }}>
          <section role="dialog" aria-modal="true" aria-labelledby="admin-user-details-heading" className="my-auto max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#0D2042] sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-blue-300">Account details</p>
                <h2 id="admin-user-details-heading" className="mt-1 text-2xl font-bold text-slate-950 dark:text-white">{selected.full_name || 'Name not provided'}</h2>
                <p className="mt-1 break-all text-sm text-slate-600 dark:text-slate-300">{selected.email}</p>
              </div>
              <button className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-semibold dark:border-slate-600" type="button" onClick={() => setSelected(null)}>Close</button>
            </div>
            <dl className="mt-5 grid gap-3 sm:grid-cols-2">
              <Detail label="Category" value={roleLabels[selected.role] ?? selected.role} />
              <Detail label="Account status" value={selected.status} />
              <Detail label="Registration date" value={formatDate(selected.created_at)} />
              <Detail label="Verification status" value={selected.verification_status.replaceAll('_', ' ')} />
              <Detail label="Account ID" value={selected.id} />
            </dl>
            {detailLoading && <p role="status" className="mt-5 text-sm text-slate-600 dark:text-slate-300">Loading authorized relationships and account history…</p>}
            {detailError && <p role="alert" className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">{detailError}</p>}
            {!detailLoading && !detailError && (
              <>
                <section className="mt-6">
                  <h3 className="font-bold text-slate-900 dark:text-white">Authorized relationships</h3>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Only active parent shares, classroom rosters, and institution assignments are shown. Learning and accessibility records are excluded.</p>
                  {relationships.length ? (
                    <ul className="mt-3 space-y-2">{relationships.map((relation, index) => (
                      <li key={`${relation.relationship_type}-${relation.related_user_id ?? relation.institution_id}-${index}`} className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-900/50">
                        <p className="font-semibold capitalize text-slate-900 dark:text-white">{relation.relationship_type.replaceAll('_', ' ')}</p>
                        <p className="mt-1 break-all text-slate-600 dark:text-slate-300">
                          {relation.institution_name || relation.full_name || relation.email || 'Related account'}
                          {relation.email && relation.full_name ? ` · ${relation.email}` : ''}
                        </p>
                      </li>
                    ))}</ul>
                  ) : <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">No authorized relationships are recorded.</p>}
                </section>
                <section className="mt-6">
                  <h3 className="font-bold text-slate-900 dark:text-white">Account history</h3>
                  {history.length ? (
                    <ol className="mt-3 space-y-2">{history.map((entry, index) => (
                      <li key={`${entry.action}-${entry.created_at}-${index}`} className="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
                        <div className="flex flex-wrap justify-between gap-2">
                          <p className="font-semibold capitalize text-slate-900 dark:text-white">{entry.action.replaceAll('_', ' ')}</p>
                          <time className="text-xs text-slate-500 dark:text-slate-400" dateTime={entry.created_at}>{formatDate(entry.created_at)}</time>
                        </div>
                        {entry.reason && <p className="mt-1 text-slate-700 dark:text-slate-200">{entry.reason}</p>}
                        <p className="mt-1 break-all text-xs text-slate-500 dark:text-slate-400">Actor: {entry.actor_user_id || 'System'}</p>
                      </li>
                    ))}</ol>
                  ) : <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">No account history is recorded.</p>}
                </section>
              </>
            )}
          </section>
        </div>
      )}

      {statusTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4">
          <section role="alertdialog" aria-modal="true" aria-labelledby="account-status-heading" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#0D2042] sm:p-7">
            <h2 id="account-status-heading" className="text-xl font-bold text-slate-950 dark:text-white">
              {statusTarget.suspended ? 'Suspend account?' : 'Reactivate account?'}
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {statusTarget.user.full_name || statusTarget.user.email} · {statusTarget.user.email}
            </p>
            <form className="mt-5 space-y-4" onSubmit={event => void submitStatusChange(event)}>
              <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                Required reason
                <textarea className={`${inputClass} mt-1 min-h-24 w-full py-3`} value={reason} onChange={event => setReason(event.target.value)} required minLength={2} maxLength={500} />
              </label>
              {actionError && <p role="alert" className="text-sm text-red-700 dark:text-red-200">{actionError}</p>}
              <div className="flex flex-wrap justify-end gap-2">
                <button className="min-h-10 rounded-xl border border-slate-300 px-4 text-sm font-semibold dark:border-slate-600" type="button" disabled={busy} onClick={() => setStatusTarget(null)}>Cancel</button>
                <button className={buttonClass} type="submit" disabled={busy || reason.trim().length < 2}>{busy ? 'Saving…' : statusTarget.suspended ? 'Confirm suspension' : 'Confirm reactivation'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/50">
      <dt className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-1 break-all text-sm text-slate-900 dark:text-white">{value}</dd>
    </div>
  )
}
