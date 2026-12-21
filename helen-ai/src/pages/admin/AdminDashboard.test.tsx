import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { AdminDashboardMetrics } from '@/services/adminApi'

const emptyMetrics: AdminDashboardMetrics = {
  total_users: 0,
  students: 0,
  teachers: 0,
  parents: 0,
  verified_teachers: null,
  pending_teachers: null,
  teacher_verification_supported: false,
  institutions_represented: 0,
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

  it('renders empty states and marks unsupported teacher verification explicitly', () => {
    const markup = renderToStaticMarkup(
      <AdminDashboardView
        metrics={{ status: 'loaded', data: emptyMetrics }}
        activity={{ status: 'loaded', data: [] }}
      />,
    )

    expect(markup).toContain('No registered users are present yet.')
    expect(markup).toContain('No administrative activity was recorded')
    expect(markup.match(/Not tracked/g)).toHaveLength(2)
    expect(markup).toContain('Verification status is not stored in the current schema')
  })
})
