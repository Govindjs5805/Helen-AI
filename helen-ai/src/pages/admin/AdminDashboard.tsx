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
                label="Verified teachers"
                value={metrics.data.verified_teachers?.toLocaleString() ?? 'Not tracked'}
                detail={metrics.data.teacher_verification_supported
                  ? 'Teacher verification status'
                  : 'Verification status is not stored in the current schema'}
                icon={GraduationCap}
              />
              <MetricCard
                label="Pending teachers"
                value={metrics.data.pending_teachers?.toLocaleString() ?? 'Not tracked'}
                detail={metrics.data.teacher_verification_supported
                  ? 'Teacher verification status'
                  : 'Verification status is not stored in the current schema'}
                icon={GraduationCap}
              />
              <MetricCard
                label="Institutions represented"
                value={metrics.data.institutions_represented.toLocaleString()}
                detail="Distinct institute names in teacher profiles"
                icon={Building2}
              />
            </div>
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
                    {item.permission && (
                      <p className="text-xs text-slate-500 dark:text-slate-300">{item.permission}</p>
                    )}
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
