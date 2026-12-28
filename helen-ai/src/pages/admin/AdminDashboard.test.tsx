import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AdminDashboardMetrics } from '@/services/adminApi'

const emptyMetrics: AdminDashboardMetrics = {
  total_users: 0,
  students: 0,
  teachers: 0,
  parents: 0,
  institution_admins: 0,
  active_accounts: 0,
  suspended_accounts: 0,
  total_institutions: 0,
  institutions_pending: 0,
  institutions_approved: 0,
  institutions_rejected: 0,
  institutions_suspended: 0,
  teacher_applications_pending: 0,
  teacher_applications_approved: 0,
  teacher_applications_rejected: 0,
  teachers_suspended: 0,
  pending_admin_actions: 0,
  active_students_7d: 0,
  active_students_30d: 0,
  focus_sessions_30d: 0,
  registration_growth: [],
  focus_usage: [],
  recent_registrations: [],
}

let AdminDashboardView: typeof import('./AdminDashboard').AdminDashboardView

beforeAll(async () => {
  vi.stubGlobal('window', {
    location: {
      protocol: 'http:',
      hostname: 'localhost',
    },
  })
  ;({ AdminDashboardView } = await import('./AdminDashboard'))
})

afterAll(() => {
  vi.unstubAllGlobals()
})

describe('AdminDashboardView', () => {
  it('renders loading states for metrics and activity', () => {
    const markup = renderToStaticMarkup(
      <AdminDashboardView
        metrics={{ status: 'loading' }}
        activity={{ status: 'loading' }}
      />,
    )

    expect(markup).toContain('Loading platform statistics')
    expect(markup).toContain('Loading recent activity')
    expect(markup).toContain('role="status"')
  })

  it('renders error states without fabricating dashboard data', () => {
    const markup = renderToStaticMarkup(
      <AdminDashboardView
        metrics={{ status: 'error', message: 'Metrics permission is required.' }}
        activity={{ status: 'error', message: 'Audit permission is required.' }}
      />,
    )

    expect(markup).toContain('Metrics permission is required.')
    expect(markup).toContain('Audit permission is required.')
    expect(markup).toContain('role="alert"')
    expect(markup).not.toContain('Registered users</h2>')
  })

  it('renders empty states and real summary sections without inventing chart data', () => {
    const markup = renderToStaticMarkup(
      <AdminDashboardView
        metrics={{ status: 'loaded', data: emptyMetrics }}
        activity={{ status: 'loaded', data: [] }}
      />,
    )

    expect(markup).toContain('No registered users are present yet.')
    expect(markup).toContain('No administrative activity was recorded')
    expect(markup).toContain('Institution administrators')
    expect(markup).toContain('Pending teacher applications')
    expect(markup).toContain('User registrations · 12 months')
    expect(markup).toContain('Student focus sessions · 12 weeks')
    expect(markup.match(/No chart data is available/g)).toHaveLength(2)
  })
})
