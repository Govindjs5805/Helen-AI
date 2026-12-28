import { type ReactNode } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { OnboardingGuard } from '@/components/OnboardingGuard'
import { Auth } from '@/pages/Auth'
import { AuthVerified } from '@/pages/AuthVerified'
import { Onboarding } from '@/pages/Onboarding'
import { Dashboard } from '@/pages/Dashboard'
import { Dashboard as TeacherDashboard } from '@/pages/teacher/Dashboard'
import { ClassroomDetail } from '@/pages/teacher/ClassroomDetail'
import { StudentProgress as TeacherStudentProgress } from '@/pages/teacher/StudentProgress'
import { AppShell } from '@/components/layout/AppShell'
import { AIAssistant } from '@/pages/AIAssistant'
import { Documents } from '@/pages/Documents'
import { Notes } from '@/pages/Notes'
import { Progress, StudentProgress } from '@/pages/Progress'
import { Classrooms } from '@/pages/Classrooms'
import { Assignments } from '@/pages/Assignments'
import { MyChild } from '@/pages/MyChild'
import { Users } from '@/pages/Users'
import { Reports } from '@/pages/Reports'
import { ThemePreview } from '@/pages/dev/ThemePreview'
import { DocumentSimplifierPreview } from '@/pages/dev/DocumentSimplifierPreview'
import { ReadingSettings } from '@/pages/ReadingSettings'
import { HomeworkHelp } from '@/pages/HomeworkHelp'
import { FocusMode } from '@/pages/FocusMode'
import { Planner } from '@/pages/Planner'
import { RequireNeed } from '@/components/RequireNeed'
import { DescribeImage } from '@/pages/visual/DescribeImage'
import { VoiceReader } from '@/pages/visual/VoiceReader'
import { MathSpeech } from '@/pages/visual/MathSpeech'
import { TranscribeMedia } from '@/pages/hearing/TranscribeMedia'
import { LiveCaptions } from '@/pages/hearing/LiveCaptions'
import { ConversationMode } from '@/pages/hearing/ConversationMode'
import { AdminDashboard } from '@/pages/admin/AdminDashboard'
import { AdminUsers } from '@/pages/admin/AdminUsers'
import { AdminActivity, AdminPermissions, AdminSettings } from '@/pages/admin/AdminControlPages'
import { VerificationCenter } from '@/pages/verification/VerificationCenter'
import { AdminVerification } from '@/pages/admin/AdminVerification'

function RootRedirect() {
  const { session, profile, loading } = useAuth()

  if (loading) return null
  if (!session) return <Navigate to="/auth" replace />
  // Authenticated users are routed by the guards on /onboarding and
  // /dashboard so the logic stays in one place.
  if (profile?.role === 'student') {
    return <Navigate to="/onboarding" replace />
  }
  return <Navigate to="/dashboard" replace />
}

function RequireSession({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth()
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-text/50 text-sm">
        Loading…
      </div>
    )
  }
  if (!session) return <Navigate to="/auth" replace />
  return <>{children}</>
}

export default function App() {
  const { profile } = useAuth()
  return (
    <Routes>
      <Route path="/" element={<RootRedirect />} />
      <Route path="/auth" element={<Auth />} />
      <Route path="/auth/verified" element={<AuthVerified />} />
      <Route path="/dev/theme-preview" element={<ThemePreview />} />
      <Route path="/dev/document-simplifier" element={<DocumentSimplifierPreview />} />
      <Route path="/onboarding" element={<Onboarding />} />
      <Route
        path="/dashboard"
        element={
          <OnboardingGuard>
            <AppShell>
              {profile?.role === 'teacher' ? <TeacherDashboard /> : <Dashboard />}
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/admin/dashboard"
        element={
          <RequireSession>
            <AppShell>
              <AdminDashboard />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/admin/users"
        element={
          <RequireSession>
            <AppShell>
              <AdminUsers />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/admin/teachers"
        element={
          <RequireSession>
            <AppShell>
              <AdminUsers initialRole="teacher" />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/admin/parents"
        element={
          <RequireSession>
            <AppShell>
              <AdminUsers initialRole="parent" />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/admin/students"
        element={
          <RequireSession>
            <AppShell>
              <AdminUsers initialRole="student" />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/admin/institutions"
        element={
          <RequireSession>
            <AppShell>
              <AdminVerification />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/admin/verification"
        element={
          <RequireSession>
            <AppShell>
              <AdminVerification />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/admin/activity"
        element={
          <RequireSession>
            <AppShell>
              <AdminActivity />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/admin/permissions"
        element={
          <RequireSession>
            <AppShell>
              <AdminPermissions />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/admin/settings"
        element={
          <RequireSession>
            <AppShell>
              <AdminSettings />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/verification"
        element={
          <RequireSession>
            <AppShell>
              <VerificationCenter />
            </AppShell>
          </RequireSession>
        }
      />
      <Route
        path="/ai-assistant"
        element={
          <OnboardingGuard>
            <AppShell>
              <AIAssistant />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/documents"
        element={
          <OnboardingGuard>
            <AppShell>
              <Documents />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/homework"
        element={
          <OnboardingGuard>
            <AppShell>
              <HomeworkHelp />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/focus"
        element={
          <OnboardingGuard>
            <AppShell>
              <FocusMode />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/planner"
        element={
          <OnboardingGuard>
            <AppShell>
              <Planner />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/notes"
        element={
          <OnboardingGuard>
            <AppShell>
              <Notes />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/progress"
        element={
          <OnboardingGuard>
            <AppShell>
              <Progress />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/settings/reading"
        element={
          <OnboardingGuard>
            <AppShell>
              <ReadingSettings />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/describe-image"
        element={
          <OnboardingGuard>
            <RequireNeed need="visual_impairment">
              <AppShell>
                <DescribeImage />
              </AppShell>
            </RequireNeed>
          </OnboardingGuard>
        }
      />
      <Route
        path="/voice-reader"
        element={
          <OnboardingGuard>
            <RequireNeed need="visual_impairment">
              <AppShell>
                <VoiceReader />
              </AppShell>
            </RequireNeed>
          </OnboardingGuard>
        }
      />
      <Route
        path="/math-speech"
        element={
          <OnboardingGuard>
            <RequireNeed need="visual_impairment">
              <AppShell>
                <MathSpeech />
              </AppShell>
            </RequireNeed>
          </OnboardingGuard>
        }
      />
      <Route
        path="/transcribe"
        element={
          <OnboardingGuard>
            <RequireNeed need="hearing_impairment">
              <AppShell>
                <TranscribeMedia />
              </AppShell>
            </RequireNeed>
          </OnboardingGuard>
        }
      />
      <Route
        path="/live-captions"
        element={
          <OnboardingGuard>
            <RequireNeed need="hearing_impairment">
              <AppShell>
                <LiveCaptions />
              </AppShell>
            </RequireNeed>
          </OnboardingGuard>
        }
      />
      <Route
        path="/conversation"
        element={
          <OnboardingGuard>
            <RequireNeed need="hearing_impairment">
              <AppShell>
                <ConversationMode />
              </AppShell>
            </RequireNeed>
          </OnboardingGuard>
        }
      />
      <Route
        path="/classrooms/:classroomId"
        element={
          <OnboardingGuard>
            <AppShell>
              <ClassroomDetail />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/classrooms"
        element={
          <OnboardingGuard>
            <AppShell>
              <Classrooms />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/assignments"
        element={
          <OnboardingGuard>
            <AppShell>
              <Assignments />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/student-progress"
        element={
          <OnboardingGuard>
            <AppShell>
              {profile?.role === 'teacher' ? <TeacherStudentProgress /> : <StudentProgress />}
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/my-child"
        element={
          <OnboardingGuard>
            <AppShell>
              <MyChild />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/users"
        element={
          <OnboardingGuard>
            <AppShell>
              <Users />
            </AppShell>
          </OnboardingGuard>
        }
      />
      <Route
        path="/reports"
        element={
          <OnboardingGuard>
            <AppShell>
              <Reports />
            </AppShell>
          </OnboardingGuard>
        }
      />
    </Routes>
  )
}
