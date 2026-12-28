import { useCallback, useEffect, useMemo, useState } from 'react'
import { Building2, FileCheck2, GraduationCap, ShieldCheck } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import {
  assignInstitutionAdmin,
  changeInstitutionStatus,
  decideInstitution,
  decideInstitutionAdminChangeRequest,
  decideTeacherApplication,
  getSuspendedTeachers,
  getInstitutionAdmins,
  getInstitutionAdminChangeRequests,
  getInstitutionApplicationsForReview,
  getAssignableInstitutions,
  getManagedInstitutionsForReview,
  getReviewDocuments,
  getTeacherApplicationsForReview,
  getVerificationDocumentUrl,
  getVerificationAudit,
  getVerifiedTeachers,
  reactivateTeacher,
  revokeInstitutionAdmin,
  suspendTeacher,
  type Institution,
  type InstitutionReviewStatus,
  type InstitutionAdminAssignment,
  type InstitutionAdminChangeRequest,
  type TeacherApplicationReview,
  type VerificationDocument,
  type VerificationAuditEntry,
  type VerifiedTeacher,
} from '@/services/verificationApi'

const buttonClass = 'inline-flex min-h-10 items-center justify-center rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 dark:bg-blue-500 dark:text-slate-950'
const fieldClass = 'mt-1 w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-blue-900 dark:bg-[#0D2042] dark:text-white'

function ReasonActions({
  pending,
  onApprove,
  onReject,
}: {
  pending: boolean
  onApprove: (reason: string) => Promise<void>
  onReject: (reason: string) => Promise<void>
}) {
  const [reason, setReason] = useState('')
  return (
    <form className="mt-4 space-y-2" onSubmit={event => {
      event.preventDefault()
      void onApprove(reason)
    }}>
      <label className="block text-sm font-semibold">Decision reason
        <textarea className={fieldClass} value={reason} onChange={event => setReason(event.target.value)} minLength={2} maxLength={500} required rows={2} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button className={buttonClass} type="submit" disabled={pending || !reason.trim()}>Approve</button>
        <button className="min-h-10 rounded-xl border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-800 disabled:opacity-60 dark:border-rose-900 dark:text-rose-200" type="button" disabled={pending || !reason.trim()} onClick={() => void onReject(reason)}>Reject</button>
      </div>
    </form>
  )
}

export function AdminVerification() {
  const { session } = useAuth()
  const token = session?.access_token
  const [teacherApps, setTeacherApps] = useState<TeacherApplicationReview[]>([])
  const [institutionApps, setInstitutionApps] = useState<Institution[]>([])
  const [verifiedTeachers, setVerifiedTeachers] = useState<VerifiedTeacher[]>([])
  const [suspendedTeachers, setSuspendedTeachers] = useState<VerifiedTeacher[]>([])
  const [managedInstitutions, setManagedInstitutions] = useState<Institution[]>([])
  const [adminChangeRequests, setAdminChangeRequests] = useState<InstitutionAdminChangeRequest[]>([])
  const [teacherStatus, setTeacherStatus] = useState<'pending' | 'approved' | 'rejected'>('pending')
  const [institutionStatus, setInstitutionStatus] = useState<InstitutionReviewStatus>('pending')
  const [applicationSearch, setApplicationSearch] = useState('')
  const [applicationSort, setApplicationSort] = useState<'newest' | 'oldest'>('newest')
  const [auditEntries, setAuditEntries] = useState<VerificationAuditEntry[]>([])
  const [teacherError, setTeacherError] = useState('')
  const [suspendedTeacherError, setSuspendedTeacherError] = useState('')
  const [institutionError, setInstitutionError] = useState('')
  const [auditError, setAuditError] = useState('')
  const [approvalError, setApprovalError] = useState('')
  const [globalError, setGlobalError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [documents, setDocuments] = useState<Record<string, VerificationDocument[]>>({})
  const [adminAssignments, setAdminAssignments] = useState<Record<string, InstitutionAdminAssignment[]>>({})
  const [canReviewInstitutions, setCanReviewInstitutions] = useState(false)
  const [canManageInstitutionAdmins, setCanManageInstitutionAdmins] = useState(false)

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!token) return
    setLoading(true)
    setTeacherError('')
    setInstitutionError('')
    const [teacherResult, institutionResult, verifiedResult, suspendedResult, managedResult, assignableResult, auditResult, approvalResult] = await Promise.allSettled([
      getTeacherApplicationsForReview(token, signal, teacherStatus),
      getInstitutionApplicationsForReview(token, signal, institutionStatus),
      getVerifiedTeachers(token, signal),
      getSuspendedTeachers(token, signal),
      getManagedInstitutionsForReview(token, signal),
      getAssignableInstitutions(token, signal),
      getVerificationAudit(token, signal),
      getInstitutionAdminChangeRequests(token, signal),
    ])
    if (signal?.aborted) return
    if (auditResult.status === 'fulfilled') {
      setAuditEntries(auditResult.value)
      setAuditError('')
    } else {
      setAuditEntries([])
      setAuditError(auditResult.reason instanceof Error ? auditResult.reason.message : 'Verification history is unavailable.')
    }
    if (approvalResult.status === 'fulfilled') {
      setAdminChangeRequests(approvalResult.value)
      setApprovalError('')
    } else {
      setAdminChangeRequests([])
      setApprovalError(approvalResult.reason instanceof Error ? approvalResult.reason.message : 'Institution administrator approvals are unavailable.')
    }
    if (teacherResult.status === 'fulfilled') {
      setTeacherApps(teacherResult.value)
      setVerifiedTeachers(verifiedResult.status === 'fulfilled' ? verifiedResult.value : [])
      setTeacherError(verifiedResult.status === 'rejected' ? 'Verified teachers could not be loaded.' : '')
    } else {
      setTeacherApps([])
      setVerifiedTeachers([])
      setTeacherError(teacherResult.reason instanceof Error ? teacherResult.reason.message : 'Teacher review access is unavailable.')
    }
    if (suspendedResult.status === 'fulfilled') {
      setSuspendedTeachers(suspendedResult.value)
      setSuspendedTeacherError('')
    } else {
      setSuspendedTeachers([])
      setSuspendedTeacherError(suspendedResult.reason instanceof Error
        ? suspendedResult.reason.message
        : 'Suspended teacher records are unavailable.')
    }
    if (institutionResult.status === 'fulfilled') {
      setInstitutionApps(institutionResult.value)
      setCanReviewInstitutions(true)
    } else {
      setInstitutionApps([])
      setCanReviewInstitutions(false)
    }
    setCanManageInstitutionAdmins(assignableResult.status === 'fulfilled')
    const combinedInstitutions = [
      ...(managedResult.status === 'fulfilled' ? managedResult.value : []),
      ...(assignableResult.status === 'fulfilled' ? assignableResult.value : []),
    ]
    setManagedInstitutions([...new Map(combinedInstitutions.map(item => [item.id, item])).values()])
    if (institutionResult.status === 'rejected') {
      setInstitutionError(
        institutionResult.reason instanceof Error
          ? institutionResult.reason.message
          : 'Institution review access is unavailable.',
      )
    } else if (managedResult.status === 'rejected' && assignableResult.status === 'rejected') {
      setInstitutionError('Institution management records are unavailable.')
    } else {
      setInstitutionError('')
    }
    setLoading(false)
  }, [institutionStatus, teacherStatus, token])

  const visibleTeacherApps = useMemo(() => {
    const needle = applicationSearch.trim().toLocaleLowerCase()
    return teacherApps
      .filter(application => !needle || [
        application.teacher.full_name,
        application.teacher.email,
        application.teacher_id,
        application.decision_reason,
        ...Object.values(application.details).map(value => typeof value === 'string' ? value : ''),
      ].some(value => value?.toLocaleLowerCase().includes(needle)))
      .sort((left, right) => {
        const leftTime = left.submitted_at ? new Date(left.submitted_at).getTime() : 0
        const rightTime = right.submitted_at ? new Date(right.submitted_at).getTime() : 0
        return applicationSort === 'newest' ? rightTime - leftTime : leftTime - rightTime
      })
  }, [applicationSearch, applicationSort, teacherApps])

  const visibleInstitutionApps = useMemo(() => {
    const needle = applicationSearch.trim().toLocaleLowerCase()
    return institutionApps
      .filter(institution => !needle || [
        institution.name,
        institution.location,
        institution.contact_name,
        institution.contact_email,
        institution.contact_phone,
        institution.decision_reason,
      ].some(value => value?.toLocaleLowerCase().includes(needle)))
      .sort((left, right) => {
        const leftTime = left.submitted_at ? new Date(left.submitted_at).getTime() : 0
        const rightTime = right.submitted_at ? new Date(right.submitted_at).getTime() : 0
        return applicationSort === 'newest' ? rightTime - leftTime : leftTime - rightTime
      })
  }, [applicationSearch, applicationSort, institutionApps])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  async function perform(id: string, operation: () => Promise<unknown>, success?: string) {
    setBusy(id)
    setGlobalError('')
    setSuccessMessage('')
    try {
      await operation()
      await load()
      if (success) setSuccessMessage(success)
    } catch (caught) {
      setGlobalError(caught instanceof Error ? caught.message : 'The administrative action could not be completed.')
    } finally {
      setBusy('')
    }
  }

  async function showDocuments(ownerType: 'teacher_application' | 'institution', ownerId: string) {
    if (!token) return
    const key = `${ownerType}:${ownerId}`
    try {
      const result = await getReviewDocuments(token, ownerType, ownerId)
      setDocuments(current => ({ ...current, [key]: result }))
    } catch (caught) {
      setGlobalError(caught instanceof Error ? caught.message : 'Verification documents are unavailable.')
    }
  }

  async function openDocument(document: VerificationDocument) {
    if (!token) return
    const documentWindow = window.open('about:blank', '_blank')
    if (!documentWindow) {
      setGlobalError('Allow pop-ups to open a private verification document.')
      return
    }
    documentWindow.opener = null
    try {
      const result = await getVerificationDocumentUrl(token, document.id)
      documentWindow.location.href = result.url
    } catch (caught) {
      documentWindow.close()
      setGlobalError(caught instanceof Error ? caught.message : 'The document could not be opened.')
    }
  }

  async function loadAdmins(institutionId: string) {
    if (!token) return
    try {
      const result = await getInstitutionAdmins(token, institutionId)
      setAdminAssignments(current => ({ ...current, [institutionId]: result }))
    } catch (caught) {
      setGlobalError(caught instanceof Error ? caught.message : 'Institution administrators are unavailable.')
    }
  }

  if (!token) return <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">Sign in to review verification applications.</p>

  return (
    <main className="mx-auto w-full max-w-6xl space-y-7 pb-10">
      <header className="rounded-3xl bg-gradient-to-br from-blue-900 to-blue-600 px-6 py-7 text-white shadow-lg sm:px-8">
        <p className="text-sm font-bold uppercase tracking-[.15em] text-blue-100">Permission-controlled review</p>
        <h1 className="mt-2 font-heading text-3xl font-bold sm:text-4xl">Teacher and institution review</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-blue-50">Every decision requires the relevant platform permission and fresh MFA. Uploaded verification documents are served as short-lived private links.</p>
      </header>
      {globalError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{globalError}</p>}
      {successMessage && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">{successMessage}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold text-slate-800 dark:text-slate-100">Search applications
          <input className={fieldClass} type="search" value={applicationSearch} onChange={event => setApplicationSearch(event.target.value)} placeholder="Name, email, location, or decision reason" />
        </label>
        <label className="text-sm font-semibold text-slate-800 dark:text-slate-100">Sort applications
          <select className={fieldClass} value={applicationSort} onChange={event => setApplicationSort(event.target.value as 'newest' | 'oldest')}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
          </select>
        </label>
      </div>
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2"><GraduationCap className="h-6 w-6 text-blue-700 dark:text-blue-300" /><h2 className="text-2xl font-bold text-slate-900 dark:text-white">Teacher applications</h2></div>
          <label className="text-sm font-semibold text-slate-800 dark:text-slate-100">Application status
            <select className={`${fieldClass} min-w-40`} value={teacherStatus} onChange={event => setTeacherStatus(event.target.value as 'pending' | 'approved' | 'rejected')}>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </label>
        </div>
        <ReviewQueueFeedback loading={loading} error={teacherError} empty={!visibleTeacherApps.length} emptyMessage={`No ${teacherStatus} teacher applications match this filter.`} loadingMessage="Loading teacher applications…" />
        {visibleTeacherApps.map(application => (
          <article key={application.id} className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm dark:border-blue-900/70 dark:bg-[#0D2042]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h3 className="text-lg font-bold text-slate-900 dark:text-white">{application.teacher.full_name || 'Teacher applicant'}</h3><p className="text-sm text-slate-600 dark:text-slate-300">{application.teacher.email || application.teacher_id}</p></div>
              <span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${application.status === 'approved' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100' : application.status === 'rejected' ? 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-100' : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100'}`}>{application.status}</span>
            </div>
            <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
              {Object.entries(application.details).map(([label, value]) => {
                const displayValue = typeof value === 'string'
                  ? value
                  : Array.isArray(value)
                    ? value.filter(item => typeof item === 'string').join(', ')
                    : null
                return displayValue === null ? null : (
                  <div key={label} className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/50">
                    <dt className="font-semibold capitalize text-slate-600 dark:text-slate-300">{label.replaceAll('_', ' ')}</dt>
                    <dd className="mt-1 whitespace-pre-wrap break-words text-slate-900 dark:text-white">{displayValue}</dd>
                  </div>
                )
              })}
            </dl>
            <DocumentPanel
              ownerType="teacher_application"
              ownerId={application.id}
              docs={documents[`teacher_application:${application.id}`]}
              onLoad={() => void showDocuments('teacher_application', application.id)}
              onOpen={openDocument}
            />
            {application.status === 'pending'
              ? <ReasonActions
                  pending={busy === application.id}
                  onApprove={reason => perform(application.id, () => decideTeacherApplication(token, application.id, 'approved', reason))}
                  onReject={reason => perform(application.id, () => decideTeacherApplication(token, application.id, 'rejected', reason))}
                />
              : <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">Decision {application.reviewed_at ? `recorded ${new Date(application.reviewed_at).toLocaleString()}` : 'recorded'}: {application.decision_reason || 'No reason recorded.'}</p>}
          </article>
        ))}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Building2 className="h-6 w-6 text-blue-700 dark:text-blue-300" /><h2 className="text-2xl font-bold text-slate-900 dark:text-white">Institution applications</h2></div>
          <label className="text-sm font-semibold text-slate-800 dark:text-slate-100">Institution status
            <select className={`${fieldClass} min-w-40`} value={institutionStatus} onChange={event => setInstitutionStatus(event.target.value as InstitutionReviewStatus)}>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="suspended">Suspended</option>
            </select>
          </label>
        </div>
        <ReviewQueueFeedback loading={loading} error={institutionError} empty={!visibleInstitutionApps.length} emptyMessage={`No ${institutionStatus} institutions match this filter.`} loadingMessage="Loading institution applications…" />
        {visibleInstitutionApps.map(institution => (
          <article key={institution.id} className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm dark:border-blue-900/70 dark:bg-[#0D2042]">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-lg font-bold text-slate-900 dark:text-white">{institution.name}</h3><p className="text-sm text-slate-600 dark:text-slate-300">{institution.institution_type} · {institution.location}</p></div><span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${institution.status === 'approved' ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100' : institution.status === 'rejected' ? 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-100' : institution.status === 'suspended' ? 'bg-slate-200 text-slate-900 dark:bg-slate-700 dark:text-slate-100' : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100'}`}>{institution.status}</span></div>
            <p className="mt-3 text-sm text-slate-700 dark:text-slate-200">{institution.contact_name} · {institution.contact_email} · {institution.contact_phone}</p>
            <DocumentPanel ownerType="institution" ownerId={institution.id} docs={documents[`institution:${institution.id}`]} onLoad={() => void showDocuments('institution', institution.id)} onOpen={openDocument} />
            {institution.status === 'pending'
              ? <ReasonActions
                  pending={busy === institution.id}
                  onApprove={reason => perform(institution.id, () => decideInstitution(token, institution.id, 'approved', reason))}
                  onReject={reason => perform(institution.id, () => decideInstitution(token, institution.id, 'rejected', reason))}
                />
              : <p className="mt-4 text-sm text-slate-600 dark:text-slate-300">Decision {institution.decided_at ? `recorded ${new Date(institution.decided_at).toLocaleString()}` : 'recorded'}: {institution.decision_reason || 'No reason recorded.'}</p>}
          </article>
        ))}
      </section>

      <section className="space-y-4">
        <div className="flex items-center gap-2"><ShieldCheck className="h-6 w-6 text-blue-700 dark:text-blue-300" /><h2 className="text-2xl font-bold text-slate-900 dark:text-white">Institution administrator approvals</h2></div>
        <ReviewQueueFeedback
          loading={loading}
          error={approvalError}
          empty={!adminChangeRequests.length}
          emptyMessage="No institution administrator requests need your approval."
          loadingMessage="Loading institution administrator requests…"
        />
        {adminChangeRequests.map(request => (
          <article key={request.request_id} className="rounded-2xl border border-blue-100 bg-white p-5 dark:border-blue-900/70 dark:bg-[#0D2042]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-bold capitalize text-slate-900 dark:text-white">Administrator {request.action} request</h3>
                <p className="mt-1 break-all text-sm text-slate-600 dark:text-slate-300">Institution {request.institution_id} · target {request.target_user_id}</p>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Requested by {request.requester_user_id} · {request.approval_count} of 2 approvals</p>
              </div>
              <time className="text-sm text-slate-500 dark:text-slate-400" dateTime={request.created_at}>{new Date(request.created_at).toLocaleString()}</time>
            </div>
            <p className="mt-3 text-sm text-slate-800 dark:text-slate-200">{request.request_reason}</p>
            <ReasonActions
              pending={busy === request.request_id}
              onApprove={reason => perform(
                request.request_id,
                () => decideInstitutionAdminChangeRequest(token, request.request_id, 'approved', reason),
                request.approval_count === 1
                  ? `Second approval recorded; administrator ${request.action} completed.`
                  : 'First approval recorded; another distinct approver must approve.',
              )}
              onReject={reason => perform(
                request.request_id,
                () => decideInstitutionAdminChangeRequest(token, request.request_id, 'rejected', reason),
                'Institution administrator request rejected.',
              )}
            />
          </article>
        ))}
      </section>

      <section className="space-y-4">
        <div className="flex items-center gap-2"><ShieldCheck className="h-6 w-6 text-blue-700 dark:text-blue-300" /><h2 className="text-2xl font-bold text-slate-900 dark:text-white">Active verification and institution access</h2></div>
        {verifiedTeachers.map(teacher => (
          <article key={teacher.id} className="flex flex-col gap-3 rounded-2xl border border-blue-100 bg-white p-5 dark:border-blue-900/70 dark:bg-[#0D2042] sm:flex-row sm:items-center sm:justify-between">
            <div><h3 className="font-bold text-slate-900 dark:text-white">{teacher.teacher.full_name || 'Verified teacher'}</h3><p className="text-sm text-slate-600 dark:text-slate-300">{teacher.teacher.email || teacher.id} · {teacher.institute_name}</p></div>
            <ReasonField label="Suspension reason" onSubmit={reason => perform(teacher.id, () => suspendTeacher(token, teacher.id, reason))} buttonLabel="Suspend teacher" pending={busy === teacher.id} />
          </article>
        ))}
        {managedInstitutions.map(institution => (
          <InstitutionManagement
            key={institution.id}
            institution={institution}
            busy={busy === institution.id}
            canReview={canReviewInstitutions}
            canManageAdmins={canManageInstitutionAdmins}
            assignments={adminAssignments[institution.id]}
            onStatus={suspended => reason => perform(institution.id, () => changeInstitutionStatus(token, institution.id, suspended, reason))}
            onAssign={(userId, reason) => perform(
              institution.id,
              () => assignInstitutionAdmin(token, institution.id, userId, reason),
              'Institution administrator assignment queued for two-person approval.',
            )}
            onRevoke={(userId, reason) => perform(
              institution.id,
              () => revokeInstitutionAdmin(token, institution.id, userId, reason),
              'Institution administrator revocation queued for two-person approval.',
            )}
            onLoadAdmins={() => void loadAdmins(institution.id)}
          />
        ))}
      </section>

      <section className="space-y-4">
        <div className="flex items-center gap-2"><ShieldCheck className="h-6 w-6 text-amber-700 dark:text-amber-300" /><h2 className="text-2xl font-bold text-slate-900 dark:text-white">Suspended teachers</h2></div>
        <ReviewQueueFeedback
          loading={loading}
          error={suspendedTeacherError}
          empty={!suspendedTeachers.length}
          emptyMessage="No teachers are currently suspended."
          loadingMessage="Loading suspended teachers…"
        />
        {suspendedTeachers.map(teacher => (
          <article key={teacher.id} className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-white p-5 dark:border-amber-900/70 dark:bg-[#0D2042] sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white">{teacher.teacher.full_name || 'Suspended teacher'}</h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">{teacher.teacher.email || teacher.id} · {teacher.institute_name}</p>
            </div>
            <ReasonField
              label="Reactivation reason"
              onSubmit={reason => perform(teacher.id, () => reactivateTeacher(token, teacher.id, reason), 'Teacher reactivated. Existing attention-sharing consent remains revoked.')}
              buttonLabel="Reactivate teacher"
              intent="primary"
              pending={busy === teacher.id}
            />
          </article>
        ))}
      </section>

      <section className="space-y-4">
        <div className="flex items-center gap-2"><ShieldCheck className="h-6 w-6 text-blue-700 dark:text-blue-300" /><h2 className="text-2xl font-bold text-slate-900 dark:text-white">Recent verification activity</h2></div>
        <ReviewQueueFeedback
          loading={loading}
          error={auditError}
          empty={!auditEntries.length}
          emptyMessage="No verification activity is recorded yet."
          loadingMessage="Loading verification history…"
        />
        {auditEntries.map(entry => (
          <article key={entry.correlation_id + entry.created_at} className="rounded-2xl border border-blue-100 bg-white p-4 text-sm dark:border-blue-900/70 dark:bg-[#0D2042]">
            <div className="flex flex-wrap justify-between gap-2">
              <p className="font-semibold text-slate-900 dark:text-white">{entry.action.replaceAll('_', ' ')}</p>
              <time className="text-slate-500 dark:text-slate-400" dateTime={entry.created_at}>{new Date(entry.created_at).toLocaleString()}</time>
            </div>
            <p className="mt-1 break-all text-slate-600 dark:text-slate-300">
              {entry.target_type} · {entry.target_id || 'No target'} · actor {entry.actor_user_id || 'system'}
            </p>
            <p className="mt-2 text-slate-700 dark:text-slate-200">{entry.reason}</p>
          </article>
        ))}
      </section>
    </main>
  )
}

export function ReviewQueueFeedback({
  loading,
  error,
  empty,
  emptyMessage,
  loadingMessage,
}: {
  loading: boolean
  error: string
  empty: boolean
  emptyMessage: string
  loadingMessage: string
}) {
  if (loading) {
    return <p role="status" className="rounded-xl border border-blue-100 bg-white p-4 text-sm text-slate-600 dark:border-blue-900 dark:bg-[#0D2042] dark:text-slate-200">{loadingMessage}</p>
  }
  if (error) {
    return <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">{error}</p>
  }
  if (empty) {
    return <p role="status" className="rounded-xl border border-dashed border-blue-200 p-5 text-sm text-slate-600 dark:border-blue-900 dark:text-slate-300">{emptyMessage}</p>
  }
  return null
}

function DocumentPanel({
  ownerType,
  ownerId,
  docs,
  onLoad,
  onOpen,
}: {
  ownerType: 'teacher_application' | 'institution'
  ownerId: string
  docs: VerificationDocument[] | undefined
  onLoad: () => void
  onOpen: (document: VerificationDocument) => Promise<void>
}) {
  return (
    <div className="mt-4">
      <button className="inline-flex items-center gap-2 rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-800 dark:border-blue-800 dark:text-blue-200" type="button" onClick={onLoad}>
        <FileCheck2 size={16} aria-hidden="true" /> Load private documents
      </button>
      {docs && (
        docs.length ? <ul className="mt-2 space-y-2">{docs.map(document => (
          <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-900/50">
            <span>{document.original_filename} · {(document.byte_size / 1024).toFixed(0)} KB</span>
            <button type="button" className="font-semibold text-blue-700 underline dark:text-blue-300" onClick={() => void onOpen(document)}>Open temporary link</button>
          </li>
        ))}</ul> : <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">No verification documents uploaded.</p>
      )}
      <span className="sr-only">{ownerType} {ownerId}</span>
    </div>
  )
}

function ReasonField({
  label,
  onSubmit,
  pending,
  buttonLabel,
  intent = 'danger',
}: {
  label: string
  onSubmit: (reason: string) => Promise<void>
  pending: boolean
  buttonLabel: string
  intent?: 'danger' | 'primary'
}) {
  const [reason, setReason] = useState('')
  return <form className="flex flex-col gap-2 sm:flex-row" onSubmit={event => { event.preventDefault(); void onSubmit(reason) }}>
    <input className="min-h-10 rounded-xl border border-blue-200 bg-white px-3 text-sm text-slate-900 dark:border-blue-900 dark:bg-[#0D2042] dark:text-white" aria-label={label} value={reason} onChange={event => setReason(event.target.value)} placeholder={label} required minLength={2} maxLength={500} />
    <button className={`min-h-10 rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-60 ${intent === 'primary' ? 'border-blue-300 text-blue-800 dark:border-blue-900 dark:text-blue-200' : 'border-rose-300 text-rose-800 dark:border-rose-900 dark:text-rose-200'}`} disabled={pending || !reason.trim()}>{buttonLabel}</button>
  </form>
}

function InstitutionManagement({
  institution,
  busy,
  canReview,
  canManageAdmins,
  assignments,
  onStatus,
  onAssign,
  onRevoke,
  onLoadAdmins,
}: {
  institution: Institution
  busy: boolean
  canReview: boolean
  canManageAdmins: boolean
  assignments: InstitutionAdminAssignment[] | undefined
  onStatus: (suspended: boolean) => (reason: string) => Promise<void>
  onAssign: (userId: string, reason: string) => Promise<void>
  onRevoke: (userId: string, reason: string) => Promise<void>
  onLoadAdmins: () => void
}) {
  const [reason, setReason] = useState('')
  const [userId, setUserId] = useState('')
  const [assignReason, setAssignReason] = useState('')
  const [revokeReason, setRevokeReason] = useState('')
  return (
    <article className="rounded-2xl border border-blue-100 bg-white p-5 dark:border-blue-900/70 dark:bg-[#0D2042]">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-bold text-slate-900 dark:text-white">{institution.name}</h3><p className="text-sm text-slate-600 dark:text-slate-300">{institution.location}</p></div><span className="rounded-full bg-blue-100 px-3 py-1 text-xs font-bold capitalize text-blue-900 dark:bg-blue-950 dark:text-blue-100">{institution.status}</span></div>
      {canReview && <form className="mt-3 flex flex-col gap-2 sm:flex-row" onSubmit={event => {
        event.preventDefault()
        void onStatus(institution.status === 'approved')(reason)
      }}>
        <input className="min-h-10 flex-1 rounded-xl border border-blue-200 bg-white px-3 text-sm dark:border-blue-900 dark:bg-[#0D2042]" aria-label="Status-change reason" placeholder="Reason required" value={reason} onChange={event => setReason(event.target.value)} required minLength={2} maxLength={500} />
        <button className={buttonClass} disabled={busy || !reason.trim()}>{institution.status === 'approved' ? 'Suspend institution' : 'Reactivate institution'}</button>
      </form>}
      {canManageAdmins && <button className="mt-3 rounded-lg border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-800 dark:border-blue-800 dark:text-blue-200" type="button" onClick={onLoadAdmins}>Load institution administrators</button>}
      {canManageAdmins && assignments && <ul className="mt-2 space-y-2">{assignments.map(assignment => (
        <li key={assignment.id} className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-900/50">
          <p className="break-all font-medium">{assignment.user_id}</p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input className="min-h-9 flex-1 rounded-lg border border-blue-200 bg-white px-2 text-xs dark:border-blue-900 dark:bg-[#0D2042]" aria-label="Administrator revocation reason" placeholder="Revocation reason" value={revokeReason} onChange={event => setRevokeReason(event.target.value)} />
            <button className="rounded-lg border border-rose-300 px-3 py-1 text-xs font-semibold text-rose-800 dark:border-rose-900 dark:text-rose-200" type="button" disabled={busy || !revokeReason.trim()} onClick={() => void onRevoke(assignment.user_id, revokeReason)}>Revoke</button>
          </div>
        </li>
      ))}</ul>}
      {canManageAdmins && <form className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={event => { event.preventDefault(); void onAssign(userId, assignReason) }}>
        <input className="min-h-10 rounded-xl border border-blue-200 bg-white px-3 text-sm dark:border-blue-900 dark:bg-[#0D2042]" aria-label="Institution administrator user ID" placeholder="User UUID" value={userId} onChange={event => setUserId(event.target.value)} required />
        <input className="min-h-10 rounded-xl border border-blue-200 bg-white px-3 text-sm dark:border-blue-900 dark:bg-[#0D2042]" aria-label="Assignment reason" placeholder="Assignment reason" value={assignReason} onChange={event => setAssignReason(event.target.value)} required minLength={2} maxLength={500} />
        <button className={buttonClass} disabled={busy || !userId.trim() || !assignReason.trim()}>Assign administrator</button>
      </form>}
    </article>
  )
}
