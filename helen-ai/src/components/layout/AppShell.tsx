import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Sidebar } from './Sidebar'
import { MobileBottomNav } from './MobileBottomNav'
import { useReadingTheme } from '@/context/ReadingThemeContext'
import { QuickThoughtCapture } from '@/components/QuickThoughtCapture'
import { ConnectionBadge } from '@/components/layout/ConnectionBadge'
import { ServiceWorkerUpdatePrompt } from '@/components/ServiceWorkerUpdatePrompt'
import { useAuth } from '@/context/AuthContext'
import { startSyncEngine, stopSyncEngine } from '@/sync/syncEngine'

export function AppShell({ children }: { children: React.ReactNode }) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(() =>
    window.matchMedia('(min-width: 768px)').matches
  )
  const location = useLocation()
  const { session, profile } = useAuth()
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
      {!focusMode && <Sidebar isOpen={isSidebarOpen} onClose={toggleSidebar} />}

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
        <ConnectionBadge />
        <main className={focusMode
          ? 'min-w-0 flex-1 px-4 py-3'
          : 'min-w-0 flex-1 px-4 py-6 pb-[calc(5rem+env(safe-area-inset-bottom)+5rem)] sm:px-6 md:px-8 md:pb-24'}>
          {children}
        </main>
      </div>

      {/* Mobile bottom tab bar */}
      {!focusMode && <MobileBottomNav maxVisible={4} />}
      {!focusMode && adhdEnabled && <QuickThoughtCapture />}
      <ServiceWorkerUpdatePrompt />
    </div>
  )
}
