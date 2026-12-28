import { useEffect, useState } from 'react'
import { Activity, Building2, GraduationCap, Users } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { AdminAttentionMetrics } from '@/components/AttentionSharingViews'
import {
  getAdminDashboardActivity,
  getAdminDashboardMetrics,
  type AdminActivityItem,
  type AdminDashboardMetrics,
} from '@/services/adminApi'

type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'loaded'; data: T }

interface AdminDashboardViewProps {
  metrics: LoadState<AdminDashboardMetrics>
  activity: LoadState<AdminActivityItem[]>
}

function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string
  value: string
  detail: string
  icon: typeof Users
}) {
  return (
    <article className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm dark:border-blue-900/70 dark:bg-[#0D2042]">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-600 dark:text-blue-200">{label}</h2>
          <p className="mt-3 text-3xl font-bold tracking-tight text-slate-950 dark:text-white">{value}</p>
        </div>
        <span className="rounded-xl bg-blue-50 p-3 text-blue-700 dark:bg-blue-400/15 dark:text-blue-200">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-300">{detail}</p>
    </article>
  )
}

function TrendChart({
  title,
  points,
  valueLabel,
}: {
  title: string
  points: { label: string; value: number }[]
  valueLabel: string
}) {
  const maxValue = Math.max(1, ...points.map(point => point.value))
  return (
    <section className="rounded-2xl border border-blue-100 bg-white p-5 dark:border-blue-900/70 dark:bg-[#0D2042]">
      <h2 className="font-heading text-lg font-bold text-slate-900 dark:text-white">{title}</h2>
      {points.length === 0 ? (
        <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">No chart data is available.</p>
      ) : (
        <div className="mt-5 flex min-h-40 items-end gap-2" role="img" aria-label={`${title}; ${valueLabel}`}>
          {points.map(point => {
            const height = point.value === 0 ? 2 : Math.max(8, (point.value / maxValue) * 100)
            return (
              <div key={point.label} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{point.value}</span>
                <div
                  className="w-full rounded-t-md bg-blue-600 dark:bg-blue-400"
                  style={{ height: `${height}px` }}
                  title={`${point.label}: ${point.value} ${valueLabel}`}
                />
                <span className="w-full truncate text-center text-[10px] text-slate-500 dark:text-slate-300">{point.label}</span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function formatActivityDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Time unavailable'
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

export function AdminDashboardView({ metrics, activity }: AdminDashboardViewProps) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-8 px-4 py-6 sm:px-6 md:px-8">
      <header className="rounded-3xl bg-gradient-to-br from-blue-700 to-blue-500 px-6 py-7 text-white shadow-lg shadow-blue-900/10 sm:px-8">
        <p className="text-sm font-semibold uppercase tracking-[0.16em] text-blue-100">Platform administration</p>
        <h1 className="mt-2 font-heading text-3xl font-bold sm:text-4xl">Admin dashboard</h1>
        <p className="mt-2 max-w-2xl text-sm text-blue-50 sm:text-base">
          Aggregate platform information only. Student accessibility details, documents, and private learning records are not shown.
        </p>
      </header>

      <section aria-labelledby="platform-overview-heading" className="space-y-4">
        <div>
          <h2 id="platform-overview-heading" className="font-heading text-2xl font-bold text-slate-900 dark:text-white">
            Platform overview
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Live counts from registered profile and teacher-profile records.
          </p>
        </div>

        {metrics.status === 'loading' && (
          <p role="status" className="rounded-xl border border-blue-100 bg-white p-5 text-sm text-slate-600 dark:border-blue-900 dark:bg-[#0D2042] dark:text-slate-200">
            Loading platform statistics…
          </p>
        )}
        {metrics.status === 'error' && (
          <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
            {metrics.message}
          </p>
        )}
        {metrics.status === 'loaded' && (
          <>
            {metrics.data.total_users === 0 && (
              <p role="status" className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
                No registered users are present yet.
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                label="Registered users"
                value={metrics.data.total_users.toLocaleString()}
                detail="Profiles recorded on the platform"
                icon={Users}
              />
              <MetricCard
                label="Students"
                value={metrics.data.students.toLocaleString()}
                detail="Registered student profiles"
                icon={GraduationCap}
              />
              <MetricCard
                label="Teachers"
                value={metrics.data.teachers.toLocaleString()}
                detail="Registered teacher profiles"
                icon={Users}
              />
              <MetricCard
                label="Parents"
                value={metrics.data.parents.toLocaleString()}
                detail="Registered parent profiles"
                icon={Users}
              />
              <MetricCard
                label="Institution administrators"
                value={metrics.data.institution_admins.toLocaleString()}
                detail="Users with an active institution assignment"
                icon={Building2}
              />
              <MetricCard
                label="Pending teacher applications"
                value={metrics.data.teacher_applications_pending.toLocaleString()}
                detail="Awaiting an authorized verification decision"
                icon={GraduationCap}
              />
              <MetricCard
                label="Pending institutions"
                value={metrics.data.institutions_pending.toLocaleString()}
                detail="Awaiting an authorized institution decision"
                icon={Building2}
              />
              <MetricCard
                label="Approved institutions"
                value={metrics.data.institutions_approved.toLocaleString()}
                detail={`${metrics.data.total_institutions.toLocaleString()} total institutions`}
                icon={Building2}
              />
              <MetricCard
                label="Suspended accounts"
                value={metrics.data.suspended_accounts.toLocaleString()}
                detail={`${metrics.data.active_accounts.toLocaleString()} active accounts`}
                icon={Users}
              />
              <MetricCard
                label="Pending admin actions"
                value={metrics.data.pending_admin_actions.toLocaleString()}
                detail="Platform permission changes requiring review"
                icon={Activity}
              />
              <MetricCard
                label="Suspended teachers"
                value={metrics.data.teachers_suspended.toLocaleString()}
                detail={`${metrics.data.teacher_applications_approved.toLocaleString()} approved applications`}
                icon={GraduationCap}
              />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <TrendChart
                title="User registrations · 12 months"
                points={metrics.data.registration_growth.map(point => ({
                  label: point.month.slice(5),
                  value: point.registrations,
                }))}
                valueLabel="registrations"
              />
              <TrendChart
                title="Student focus sessions · 12 weeks"
                points={metrics.data.focus_usage.map(point => ({
                  label: point.week.slice(5),
                  value: point.sessions,
                }))}
                valueLabel="sessions"
              />
            </div>
            <section className="grid gap-4 sm:grid-cols-3">
              {[
                ['Rejected institutions', metrics.data.institutions_rejected],
                ['Suspended institutions', metrics.data.institutions_suspended],
                ['Teacher applications rejected', metrics.data.teacher_applications_rejected],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-xl border border-blue-100 bg-white p-4 dark:border-blue-900/70 dark:bg-[#0D2042]">
                  <p className="text-sm text-slate-600 dark:text-slate-300">{label}</p>
                  <p className="mt-1 text-2xl font-bold text-slate-950 dark:text-white">{Number(value).toLocaleString()}</p>
                </div>
              ))}
            </section>
            <section className="rounded-2xl border border-blue-100 bg-white p-5 dark:border-blue-900/70 dark:bg-[#0D2042]">
              <h2 className="font-heading text-lg font-bold text-slate-900 dark:text-white">Recent registrations</h2>
              {metrics.data.recent_registrations.length === 0 ? (
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">No registrations have been recorded.</p>
              ) : (
                <ul className="mt-3 divide-y divide-blue-100 dark:divide-blue-900/70">
                  {metrics.data.recent_registrations.map(user => (
                    <li key={user.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">{user.full_name || 'Name not provided'}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">{user.email} · {user.role}</p>
                      </div>
                      <time className="text-xs text-slate-500 dark:text-slate-300" dateTime={user.created_at}>
                        {formatActivityDate(user.created_at)}
                      </time>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </section>

      <section aria-labelledby="admin-activity-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
          <h2 id="admin-activity-heading" className="font-heading text-2xl font-bold text-slate-900 dark:text-white">
            Recent administrative activity
          </h2>
        </div>
        <div className="rounded-2xl border border-blue-100 bg-white p-5 dark:border-blue-900/70 dark:bg-[#0D2042]">
          {activity.status === 'loading' && (
            <p role="status" className="text-sm text-slate-600 dark:text-slate-300">Loading recent activity…</p>
          )}
          {activity.status === 'error' && (
            <p role="alert" className="text-sm text-slate-600 dark:text-slate-300">{activity.message}</p>
          )}
          {activity.status === 'loaded' && activity.data.length === 0 && (
            <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
              No administrative activity was recorded in the last 30 days.
            </p>
          )}
          {activity.status === 'loaded' && activity.data.length > 0 && (
            <ul className="divide-y divide-blue-100 dark:divide-blue-900/70">
              {activity.data.map((item, index) => (
                <li key={`${item.created_at}-${item.action}-${index}`} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-semibold capitalize text-slate-900 dark:text-white">
                      {item.action.replaceAll('_', ' ')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-300">
                      {item.permission || item.target_user_id || 'Platform event'}
                      {item.actor_user_id ? ` · by ${item.actor_user_id}` : ''}
                    </p>
                    {item.reason && <p className="text-xs text-slate-600 dark:text-slate-300">{item.reason}</p>}
                  </div>
                  <time className="text-xs text-slate-500 dark:text-slate-300" dateTime={item.created_at}>
                    {formatActivityDate(item.created_at)}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

    </main>
  )
}

export function AdminDashboard() {
  const { session } = useAuth()
  const [metrics, setMetrics] = useState<LoadState<AdminDashboardMetrics>>({ status: 'loading' })
  const [activity, setActivity] = useState<LoadState<AdminActivityItem[]>>({ status: 'loading' })

  useEffect(() => {
    const token = session?.access_token
    if (!token) {
      setMetrics({ status: 'error', message: 'Sign in to view the admin dashboard.' })
      setActivity({ status: 'error', message: 'Sign in to view administrative activity.' })
      return
    }

    const controller = new AbortController()
    setMetrics({ status: 'loading' })
    setActivity({ status: 'loading' })
    void getAdminDashboardMetrics(token, controller.signal).then(data => {
      setMetrics({ status: 'loaded', data })
    }).catch(caught => {
      if (!controller.signal.aborted) {
        setMetrics({
          status: 'error',
          message: caught instanceof Error ? caught.message : 'Platform statistics are unavailable.',
        })
      }
    })
    void getAdminDashboardActivity(token, controller.signal).then(data => {
      setActivity({ status: 'loaded', data })
    }).catch(caught => {
      if (!controller.signal.aborted) {
        setActivity({
          status: 'error',
          message: caught instanceof Error ? caught.message : 'Administrative activity is unavailable.',
        })
      }
    })

    return () => controller.abort()
  }, [session?.access_token])

  return (
    <>
      <AdminDashboardView metrics={metrics} activity={activity} />
      {metrics.status === 'loaded' && <AdminAttentionMetrics />}
    </>
  )
}
