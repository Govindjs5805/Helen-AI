import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { MobileBottomNav } from './MobileBottomNav'
import { ThemeToggle } from '@/components/ThemeToggle'
import { useReadingTheme } from '@/context/ReadingThemeContext'
import { QuickThoughtCapture } from '@/components/QuickThoughtCapture'
import { ServiceWorkerUpdatePrompt } from '@/components/ServiceWorkerUpdatePrompt'
import { useAuth } from '@/context/AuthContext'
import { usePlatformDashboardPermission } from '@/hooks/usePlatformDashboardPermission'
import { usePlatformVerificationAccess } from '@/hooks/usePlatformVerificationAccess'
import { usePlatformPermission } from '@/hooks/usePlatformPermission'
import { startSyncEngine, stopSyncEngine } from '@/sync/syncEngine'

export function AppShell({ children }: { children: React.ReactNode }) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
    window.matchMedia('(min-width: 768px)').matches
  )
  const location = useLocation()
  const { session, profile } = useAuth()
  const canAccessAdminDashboard = usePlatformDashboardPermission()
  const canAccessVerificationManagement = usePlatformVerificationAccess()
  const canAccessAdminUsers = usePlatformPermission('platform.user.read')
  const canAccessAdminActivity = usePlatformPermission('platform.audit.read')
  const canApprovePermissions = usePlatformPermission('platform.control.approve')
  const canGrantPermissions = usePlatformPermission('platform.control.grant')
  const canRevokePermissions = usePlatformPermission('platform.control.revoke')
  const canManageAdminPermissions = canApprovePermissions || canGrantPermissions || canRevokePermissions
  const focusMode = location.pathname === '/focus'
  const { adhdEnabled } = useReadingTheme()

  const toggleSidebar = () => setIsSidebarOpen(prev => !prev)

  useEffect(() => {
    const desktopMedia = window.matchMedia('(min-width: 768px)')
    const handleBreakpointChange = (event: MediaQueryListEvent) => {
      setIsSidebarOpen(event.matches)
    }

    desktopMedia.addEventListener('change', handleBreakpointChange)
    return () => desktopMedia.removeEventListener('change', handleBreakpointChange)
  }, [])

  useEffect(() => {
    if (!session?.user.id || profile?.role !== 'student') {
      stopSyncEngine()
      return
    }
    return startSyncEngine(session.user.id)
  }, [session?.user.id, profile?.role])

  return (
    <div className={`flex min-h-dvh w-full overflow-x-clip transition-colors duration-200 ${
      adhdEnabled
        ? 'bg-[#EEF4FC] text-slate-900 dark:bg-[#070D24] dark:text-white'
        : 'bg-background text-text'
    }`}>
      {!focusMode && (
        <Sidebar
          isOpen={isSidebarOpen}
          onClose={toggleSidebar}
          canAccessAdminDashboard={canAccessAdminDashboard}
          canAccessVerificationManagement={canAccessVerificationManagement}
          canAccessAdminUsers={canAccessAdminUsers}
          canAccessAdminActivity={canAccessAdminActivity}
          canManageAdminPermissions={canManageAdminPermissions}
        />
      )}

      {/* Overlay for mobile when sidebar is open */}
      {!focusMode && isSidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/30 md:hidden"
          onClick={toggleSidebar}
          aria-hidden="true"
        />
      )}

      {/* Page content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {!focusMode && (
          <div className="shell-topbar sticky top-0 z-20 flex h-12 items-center justify-between bg-background/85 px-4 backdrop-blur-md sm:px-6 md:px-8">
            <Link to="/dashboard" aria-label="Helen AI home" className="flex items-center md:hidden">
              <img
                src={`${import.meta.env.BASE_URL}pwa-192x192.png`}
                alt=""
                className="h-8 w-8 rounded-lg object-cover"
              />
            </Link>
            <ThemeToggle size="sm" className="shell-toggle ml-auto" />
          </div>
        )}
        <main className={focusMode
          ? 'min-w-0 flex-1 px-4 py-3'
          : 'min-w-0 flex-1 px-4 py-6 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-6 md:px-8 md:pb-24'}>
          {children}
        </main>
      </div>

      {/* Mobile bottom tab bar */}
      {!focusMode && (
        <MobileBottomNav
          maxVisible={4}
          canAccessAdminDashboard={canAccessAdminDashboard}
          canAccessVerificationManagement={canAccessVerificationManagement}
        />
      )}
      {!focusMode && adhdEnabled && <QuickThoughtCapture />}
      <ServiceWorkerUpdatePrompt />
    </div>
  )
}
