import { useCallback, useEffect, useState } from 'react'
import { BadgeCheck, Building2, FileText, GraduationCap, Upload } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import {
  createTeacherInvitation,
  getInstitutions,
  getTeacherApplication,
  redeemTeacherInvitation,
  submitInstitution,
  submitTeacherApplication,
  updateInstitution,
  uploadVerificationDocument,
  type Institution,
  type TeacherApplication,
} from '@/services/verificationApi'

const fieldClass = 'mt-1 w-full rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200 dark:border-blue-900 dark:bg-[#0D2042] dark:text-white dark:focus:ring-blue-900'
const buttonClass = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-blue-500 dark:text-slate-950 dark:hover:bg-blue-400'

const emptyInstitution = {
  name: '',
  institution_type: 'school' as const,
  location: '',
  contact_name: '',
  contact_email: '',
  contact_phone: '',
}

function StatusBadge({ status }: { status: string }) {
  const tone = status === 'approved'
    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
    : status === 'rejected' || status === 'suspended'
      ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
      : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
  return <span className={`rounded-full px-3 py-1 text-xs font-bold capitalize ${tone}`}>{status}</span>
}

export function VerificationCenter() {
  const { session } = useAuth()
  const token = session?.access_token
  const [application, setApplication] = useState<TeacherApplication | null>(null)
  const [institutions, setInstitutions] = useState<Institution[]>([])
  const [statement, setStatement] = useState('')
  const [institutionForm, setInstitutionForm] = useState(emptyInstitution)
  const [redeemToken, setRedeemToken] = useState('')
  const [document, setDocument] = useState<File | null>(null)
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async (signal?: AbortSignal) => {
    if (!token) return
    setLoading(true)
    setError('')
    try {
      const [teacherResult, institutionResult] = await Promise.all([
        getTeacherApplication(token, signal),
        getInstitutions(token, signal),
      ])
      setApplication(teacherResult.application)
      setInstitutions(institutionResult)
      const existingStatement = teacherResult.application?.details.statement
      if (typeof existingStatement === 'string') setStatement(existingStatement)
    } catch (caught) {
      if (!signal?.aborted) setError(caught instanceof Error ? caught.message : 'Verification details are unavailable.')
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [token])

  useEffect(() => {
    const controller = new AbortController()
    void load(controller.signal)
    return () => controller.abort()
  }, [load])

  async function runAction(action: () => Promise<unknown>, success: string) {
    setWorking(true)
    setError('')
    setMessage('')
    try {
      await action()
      setMessage(success)
      await load()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The verification action could not be completed.')
    } finally {
      setWorking(false)
    }
  }

  async function upload(ownerType: 'teacher_application' | 'institution', ownerId: string) {
    if (!token || !document) return
    await runAction(
      () => uploadVerificationDocument(token, ownerType, ownerId, document),
      'Document uploaded to private verification storage.',
    )
    setDocument(null)
  }

  if (!token) {
    return <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Sign in to manage verification applications.</p>
  }

  return (
    <main className="mx-auto w-full max-w-5xl space-y-7 pb-10">
      <header className="rounded-3xl bg-gradient-to-br from-blue-800 to-blue-500 px-6 py-7 text-white shadow-lg sm:px-8">
        <p className="text-sm font-bold uppercase tracking-[.15em] text-blue-100">Teacher and institution verification</p>
        <h1 className="mt-2 font-heading text-3xl font-bold sm:text-4xl">Verification center</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-blue-50">
          Teacher accounts stay pending until reviewed. Verification files are private and available only to authorized reviewers and their submitters.
        </p>
      </header>

      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{error}</p>}
      {message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">{message}</p>}
      {loading && <p role="status" className="rounded-xl border border-blue-100 bg-white p-4 text-sm text-slate-600 dark:border-blue-900 dark:bg-[#0D2042] dark:text-slate-200">Loading verification information…</p>}

      <section className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm dark:border-blue-900/70 dark:bg-[#0D2042] sm:p-6">
        <div className="flex items-start gap-3">
          <GraduationCap className="mt-1 h-6 w-6 text-blue-700 dark:text-blue-300" aria-hidden="true" />
          <div className="flex-1">
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Teacher verification</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Submit an application and supporting documents. Reapproval does not restore previously revoked attention-sharing consent.</p>
          </div>
          {application && <StatusBadge status={application.status} />}
        </div>
        {application?.decision_reason && <p className="mt-4 rounded-xl bg-slate-50 p-3 text-sm text-slate-700 dark:bg-slate-900/50 dark:text-slate-200">Review note: {application.decision_reason}</p>}
        <form
          className="mt-5 space-y-3"
          onSubmit={event => {
            event.preventDefault()
            void runAction(
              () => submitTeacherApplication(token, statement),
              'Teacher application submitted for review.',
            )
          }}
        >
          <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
            Application statement
            <textarea
              className={fieldClass}
              rows={4}
              maxLength={4000}
              required
              value={statement}
              onChange={event => setStatement(event.target.value)}
              placeholder="Describe your teaching role and the verification information provided."
            />
          </label>
          <button className={buttonClass} type="submit" disabled={working || application?.status === 'pending' || application?.status === 'approved'}>
            <BadgeCheck size={17} aria-hidden="true" />
            {application?.status === 'pending' ? 'Application under review' : 'Submit teacher application'}
          </button>
        </form>
        {application?.id && (
          <div className="mt-5 border-t border-blue-100 pt-4 dark:border-blue-900">
            <label className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
              Supporting document (PDF, JPEG, or PNG; max 10 MB)
              <input
                className={`${fieldClass} file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-1 file:text-sm file:font-semibold file:text-blue-800 dark:file:bg-blue-950 dark:file:text-blue-200`}
                type="file"
                accept="application/pdf,image/jpeg,image/png"
                onChange={event => setDocument(event.target.files?.[0] ?? null)}
              />
            </label>
            <button className={`${buttonClass} mt-3`} type="button" disabled={!document || working} onClick={() => void upload('teacher_application', application.id)}>
              <Upload size={16} aria-hidden="true" /> Upload private document
            </button>
          </div>
        )}
        <form
          className="mt-5 flex flex-col gap-3 border-t border-blue-100 pt-4 sm:flex-row dark:border-blue-900"
          onSubmit={event => {
            event.preventDefault()
            void runAction(
              () => redeemTeacherInvitation(token, redeemToken),
              'Institution invitation accepted. Your verification remains pending until reviewed.',
            )
            setRedeemToken('')
          }}
        >
          <label className="flex-1 text-sm font-semibold text-slate-800 dark:text-slate-100">
            Redeem an institution invitation
            <input className={fieldClass} value={redeemToken} onChange={event => setRedeemToken(event.target.value)} required />
          </label>
          <button className={`${buttonClass} self-end`} type="submit" disabled={working}>Accept invitation</button>
        </form>
      </section>

      <section className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm dark:border-blue-900/70 dark:bg-[#0D2042] sm:p-6">
        <div className="flex items-start gap-3">
          <Building2 className="mt-1 h-6 w-6 text-blue-700 dark:text-blue-300" aria-hidden="true" />
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Institution registration and management</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Institution administrator access is assigned only by a platform administrator.</p>
          </div>
        </div>
        <form
          className="mt-5 grid gap-3 sm:grid-cols-2"
          onSubmit={event => {
            event.preventDefault()
            void runAction(() => submitInstitution(token, institutionForm), 'Institution submitted for verification.')
            setInstitutionForm(emptyInstitution)
          }}
        >
          <label className="text-sm font-semibold">Institution name<input className={fieldClass} required maxLength={200} value={institutionForm.name} onChange={event => setInstitutionForm({ ...institutionForm, name: event.target.value })} /></label>
          <label className="text-sm font-semibold">Institution type<select className={fieldClass} value={institutionForm.institution_type} onChange={event => setInstitutionForm({ ...institutionForm, institution_type: event.target.value as typeof institutionForm.institution_type })}><option value="school">School</option><option value="college">College</option><option value="university">University</option><option value="organization">Organization</option><option value="other">Other</option></select></label>
          <label className="text-sm font-semibold">Location<input className={fieldClass} required maxLength={500} value={institutionForm.location} onChange={event => setInstitutionForm({ ...institutionForm, location: event.target.value })} /></label>
          <label className="text-sm font-semibold">Contact name<input className={fieldClass} required maxLength={160} value={institutionForm.contact_name} onChange={event => setInstitutionForm({ ...institutionForm, contact_name: event.target.value })} /></label>
          <label className="text-sm font-semibold">Contact email<input className={fieldClass} type="email" required maxLength={254} value={institutionForm.contact_email} onChange={event => setInstitutionForm({ ...institutionForm, contact_email: event.target.value })} /></label>
          <label className="text-sm font-semibold">Contact phone<input className={fieldClass} type="tel" required maxLength={40} value={institutionForm.contact_phone} onChange={event => setInstitutionForm({ ...institutionForm, contact_phone: event.target.value })} /></label>
          <button className={`${buttonClass} sm:col-span-2 sm:justify-self-start`} type="submit" disabled={working}>Submit institution</button>
        </form>

        <div className="mt-6 space-y-3">
          {institutions.map(institution => (
            <InstitutionCard
              key={institution.id}
              institution={institution}
              token={token}
              working={working}
              document={document}
              onDocumentChange={setDocument}
              onAction={runAction}
            />
          ))}
          {!loading && institutions.length === 0 && <p className="rounded-xl border border-dashed border-blue-200 p-4 text-sm text-slate-600 dark:border-blue-900 dark:text-slate-300">No institution applications are linked to your account.</p>}
        </div>
      </section>
    </main>
  )
}

function InstitutionCard({
  institution,
  token,
  working,
  document,
  onDocumentChange,
  onAction,
}: {
  institution: Institution
  token: string
  working: boolean
  document: File | null
  onDocumentChange: (file: File | null) => void
  onAction: (action: () => Promise<unknown>, success: string) => Promise<void>
}) {
  const [editing, setEditing] = useState(false)
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteToken, setInviteToken] = useState('')
  const [form, setForm] = useState({
    name: institution.name,
    institution_type: institution.institution_type as typeof emptyInstitution.institution_type,
    location: institution.location,
    contact_name: institution.contact_name,
    contact_email: institution.contact_email,
    contact_phone: institution.contact_phone,
  })

  return (
    <article className="rounded-xl border border-blue-100 p-4 dark:border-blue-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h3 className="font-bold text-slate-900 dark:text-white">{institution.name}</h3><p className="text-sm text-slate-600 dark:text-slate-300">{institution.location}</p></div>
        <StatusBadge status={institution.status} />
      </div>
      {institution.decision_reason && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{institution.decision_reason}</p>}
      {editing ? (
        <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={event => {
          event.preventDefault()
          void onAction(
            () => updateInstitution(token, institution.id, form),
            'Institution profile updated.',
          )
          setEditing(false)
        }}>
          <label className="text-sm font-semibold">Name<input className={fieldClass} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} required /></label>
          <label className="text-sm font-semibold">Type<select className={fieldClass} value={form.institution_type} onChange={event => setForm({ ...form, institution_type: event.target.value as typeof form.institution_type })}><option value="school">School</option><option value="college">College</option><option value="university">University</option><option value="organization">Organization</option><option value="other">Other</option></select></label>
          <label className="text-sm font-semibold">Location<input className={fieldClass} value={form.location} onChange={event => setForm({ ...form, location: event.target.value })} required /></label>
          <label className="text-sm font-semibold">Contact name<input className={fieldClass} value={form.contact_name} onChange={event => setForm({ ...form, contact_name: event.target.value })} required /></label>
          <label className="text-sm font-semibold">Contact email<input className={fieldClass} type="email" value={form.contact_email} onChange={event => setForm({ ...form, contact_email: event.target.value })} required /></label>
          <label className="text-sm font-semibold">Contact phone<input className={fieldClass} type="tel" value={form.contact_phone} onChange={event => setForm({ ...form, contact_phone: event.target.value })} required /></label>
          <div className="flex gap-2 sm:col-span-2"><button className={buttonClass} disabled={working}>Save profile</button><button className="rounded-xl border border-slate-300 px-4 py-2 text-sm" type="button" onClick={() => setEditing(false)}>Cancel</button></div>
        </form>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {(institution.status === 'pending' || institution.status === 'rejected' || institution.status === 'approved') && (
            <button className="rounded-xl border border-blue-200 px-3 py-2 text-sm font-semibold text-blue-800 dark:border-blue-800 dark:text-blue-200" type="button" onClick={() => setEditing(true)}>Edit profile</button>
          )}
        </div>
      )}
      {institution.status === 'approved' && (
        <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={event => {
          event.preventDefault()
          void onAction(async () => {
            const result = await createTeacherInvitation(token, institution.id, inviteEmail)
            setInviteToken(result.token)
          }, 'Invitation token created. Share it directly with the invited teacher.')
        }}>
          <label className="flex-1 text-sm font-semibold">Invite teacher by email<input className={fieldClass} type="email" value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} required /></label>
          <button className={`${buttonClass} self-end`} disabled={working}>Create invitation</button>
        </form>
      )}
      {inviteToken && <p className="mt-2 break-all rounded-lg bg-blue-50 p-3 text-xs text-blue-900 dark:bg-blue-950 dark:text-blue-100">Share this one-time token securely; it expires in seven days: {inviteToken}</p>}
      {(institution.status === 'pending' || institution.status === 'rejected') && (
        <div className="mt-4 border-t border-blue-100 pt-3 dark:border-blue-900">
          <label className="block text-sm font-semibold">Institution verification document<input className={fieldClass} type="file" accept="application/pdf,image/jpeg,image/png" onChange={event => onDocumentChange(event.target.files?.[0] ?? null)} /></label>
          <button className={`${buttonClass} mt-2`} type="button" disabled={!document || working} onClick={() => document && void onAction(() => uploadVerificationDocument(token, 'institution', institution.id, document), 'Institution document uploaded privately.')}>
            <FileText size={16} aria-hidden="true" /> Upload private document
          </button>
        </div>
      )}
    </article>
  )
}
