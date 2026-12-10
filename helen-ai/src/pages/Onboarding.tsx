import { useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { supabase } from '@/services/supabase'
import { useAuth } from '@/context/AuthContext'
import { getPresetName } from '@/theme/presets'
import { useTheme } from '@/context/ThemeContext'
import {
  DEFAULT_ATTENTION_PREFERENCES,
  DEFAULT_READING_PREFERENCES,
  useReadingTheme,
} from '@/context/ReadingThemeContext'
import { ReadingProfileEditor } from '@/components/ReadingProfileEditor'
import { AttentionProfileEditor } from '@/components/AttentionProfileEditor'
import type {
  OnboardingSubmitData,
  AccessibilityNeedType,
  PreferredPace,
  ReadingPreferences,
  AttentionPreferences,
} from '@/types'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const NEED_OPTIONS: {
  value: AccessibilityNeedType
  icon: string
  label: string
  description: string
  support: string
}[] = [
  { value: 'dyslexia', icon: '📖', label: 'Dyslexia', description: 'Easier-to-read font and spacing', support: 'dyslexia font, 110% text, wider spacing' },
  { value: 'adhd', icon: '🎯', label: 'ADHD', description: 'Fewer distractions, short focused tasks', support: 'reduced motion' },
  { value: 'autism_spectrum', icon: '🧩', label: 'Autism spectrum', description: 'Calm, predictable interface', support: 'reduced motion' },
  { value: 'visual_impairment', icon: '👁️', label: 'Visual impairment', description: 'Large text, high contrast, read-aloud', support: '130% text, high contrast, read-aloud' },
  { value: 'hearing_impairment', icon: '🦻', label: 'Hearing impairment', description: 'Captions and visual cues', support: 'captions' },
  { value: 'learning_disability', icon: '🧠', label: 'Learning disability', description: 'Flexible support for different learning needs', support: 'personalized learning support' },
  { value: 'other_learning_disability', icon: '✨', label: 'Something else', description: 'Doesn’t fit neatly into one category', support: 'flexible, personalized support' },
]

const SUBJECT_OPTIONS: Array<[string, string]> = [
  ['Maths', '➗'],
  ['Science', '🔬'],
  ['English', '✍️'],
  ['History', '🏛️'],
  ['Computer Science', '💻'],
  ['Languages', '🌍'],
  ['Economics', '📈'],
  ['Arts', '🎨'],
]

const PACES: { value: PreferredPace; label: string; description: string }[] = [
  { value: 'slow', label: 'Take it slow', description: 'I like things explained step-by-step' },
  { value: 'moderate', label: 'Steady pace', description: 'Balance between detail and speed' },
  { value: 'fast', label: 'Move quickly', description: 'I’m comfortable skipping the basics' },
]

const STUDY_MINUTES = [15, 30, 45, 60]

const PRESCHOOL_OPTIONS = ['Playgroup', 'Nursery', 'LKG', 'UKG']

function paceLabel(p: PreferredPace): string {
  if (p === 'slow') return 'Take it slow'
  if (p === 'moderate') return 'Steady pace'
  return 'Move quickly'
}

const stagger = (index: number) => ({ '--i': index }) as unknown as CSSProperties

// ---------------------------------------------------------------------------
// Icons
// ---------------------------------------------------------------------------

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 5l-7 7 7 7" />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg className="onb-ar" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}

function LockIcon() {
  return (
    <svg className="onb-lk" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="9" rx="2.5" />
      <path d="M8 11V8a4 4 0 018 0v3" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export function Onboarding() {
  const { session, profile } = useAuth()
  const { setDyslexiaEnabled, setAdhdEnabled } = useReadingTheme()
  const { theme, calmMode, setActiveDisabilityPreset, toggleTheme } = useTheme()

  const accountName = (
    profile?.full_name ||
    (session?.user?.user_metadata?.full_name as string | undefined) ||
    ''
  ).trim()
  const firstName = accountName.split(/\s+/)[0] ?? ''

  const [step, setStep] = useState(1)
  const [dir, setDir] = useState(1)
  const [errorMessage, setErrorMessage] = useState('')

  const [readingPreferences, setReadingPreferences] = useState<ReadingPreferences>(DEFAULT_READING_PREFERENCES)
  const [attentionPreferences, setAttentionPreferences] = useState<AttentionPreferences>(DEFAULT_ATTENTION_PREFERENCES)
  const [readingPreset, setReadingPreset] = useState<'easy' | 'maximum' | 'custom' | null>(null)
  const [attentionPreset, setAttentionPreset] = useState<'light' | 'strong' | 'custom' | null>(null)

  // ── Step 1 data ──────────────────────────────────────────────────────────
  const [age, setAge] = useState('')
  const [grade, setGrade] = useState('')
  const [isPreschool, setIsPreschool] = useState(false)
  const [learningGoals, setLearningGoals] = useState('')

  // ── Step 2 data ──────────────────────────────────────────────────────────
  const [selectedNeeds, setSelectedNeeds] = useState<Set<AccessibilityNeedType>>(new Set())
  const [primaryNeed, setPrimaryNeed] = useState<AccessibilityNeedType | null>(null)
  const [noneSelected, setNoneSelected] = useState(false)
  const [preferredPace, setPreferredPace] = useState<PreferredPace>('moderate')

  // ── Step 3 data ──────────────────────────────────────────────────────────
  const [subjects, setSubjects] = useState<string[]>([])
  const [subjectInput, setSubjectInput] = useState('')
  const [dailyMinutes, setDailyMinutes] = useState(30)

  // ── Submission state ──────────────────────────────────────────────────────
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitSuccess, setSubmitSuccess] = useState(false)
  const [returnToReview, setReturnToReview] = useState(false)

  // ── Redirect if already completed (fetched from DB, not from profile) ────────
  const [alreadyCompleted, setAlreadyCompleted] = useState(false)

  // ── Page theme (the demo's own light/dark switch) ─────────────────────────
  const [pageTheme, setPageTheme] = useState<'light' | 'dark' | null>(null)
  const [systemDark, setSystemDark] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
  )

  const dyslexiaSelected = selectedNeeds.has('dyslexia')
  const adhdSelected = selectedNeeds.has('adhd')
  const readingStep = 4
  const attentionStep = 4 + Number(dyslexiaSelected)
  const reviewStep = 4 + Number(dyslexiaSelected) + Number(adhdSelected)

  const steps: { label: string; sub: string; icon: string }[] = [
    { label: 'Hello', sub: 'About you', icon: '👋' },
    { label: 'Support', sub: 'How you learn', icon: '🧠' },
    { label: 'Focus', sub: 'Subjects and goal', icon: '📚' },
    ...(dyslexiaSelected ? [{ label: 'Reading', sub: 'Reading comfort', icon: '📖' }] : []),
    ...(adhdSelected ? [{ label: 'Attention', sub: 'Focus support', icon: '🎯' }] : []),
    { label: 'Review', sub: 'Check and go', icon: '✅' },
  ]
  const totalSteps = steps.length
  const pageThemeValue = pageTheme ?? (systemDark ? 'dark' : 'light')

  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystemDark(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (primaryNeed) setActiveDisabilityPreset(getPresetName(primaryNeed))
    else if (step >= 2 && selectedNeeds.size === 0) setActiveDisabilityPreset(null)
  }, [primaryNeed, selectedNeeds.size, setActiveDisabilityPreset, step])

  // ── ALL hooks must be declared before any early return ─────────────────────

  useEffect(() => {
    if (!session || !profile) return
    if (profile.role !== 'student') return

    supabase
      .from('student_profiles')
      .select('onboarding_completed')
      .eq('id', session.user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (data?.onboarding_completed === true) {
          setAlreadyCompleted(true)
        }
      })
  }, [session, profile])

  useEffect(() => {
    if (!submitSuccess) return
    const timer = setTimeout(() => {
      window.location.href = '/dashboard'
    }, 2000)
    return () => clearTimeout(timer)
  }, [submitSuccess, primaryNeed])

  // ── Auth guards — AFTER all hooks ───────────────────────────────────────────
  if (!session) return <Navigate to="/auth" replace />
  if (profile && profile.role !== 'student') {
    return <Navigate to="/dashboard" replace />
  }
  if (alreadyCompleted) return <Navigate to="/dashboard" replace />

  // ── Validation ────────────────────────────────────────────────────────────
  function gateMessage(): string {
    if (submitSuccess) return ''
    if (step === 1) {
      if (!age.trim()) return 'Enter your age'
      if (!grade.trim()) return isPreschool ? 'Choose a preschool class' : 'Enter your class or year'
      return ''
    }
    if (step === 2 && selectedNeeds.size === 0 && !noneSelected) {
      return 'Choose at least one option, or tap “None”'
    }
    if (step === 3 && subjects.length === 0) return 'Choose at least one subject'
    return ''
  }

  function validateCurrentStep(): string {
    if (step === 1) {
      const required = gateMessage()
      if (required) return required
      const numericAge = Number(age)
      const minAge = isPreschool ? 2 : 5
      if (!Number.isFinite(numericAge) || !Number.isInteger(numericAge) || numericAge < minAge || numericAge > 120) {
        return `Enter a whole-number age between ${minAge} and 120`
      }
      const numericGrade = Number(grade)
      if (isPreschool) {
        if (!grade) return 'Choose a preschool class'
      } else if (!Number.isInteger(numericGrade) || numericGrade < 1 || numericGrade > 12) {
        return 'Enter a class or year as a number between 1 and 12'
      }
      return ''
    }
    if (step === 2) return gateMessage()
    if (step === 3) return gateMessage()
    return ''
  }

  function nextStepNumber(): number {
    if (step === 1) return 2
    if (step === 2) return 3
    if (step === 3) return dyslexiaSelected ? readingStep : adhdSelected ? attentionStep : reviewStep
    if (dyslexiaSelected && step === readingStep) return adhdSelected ? attentionStep : reviewStep
    if (adhdSelected && step === attentionStep) return reviewStep
    return Math.min(step + 1, reviewStep)
  }

  function goNext() {
    if (submitting) return
    const validationMessage = validateCurrentStep()
    if (validationMessage) {
      setErrorMessage(validationMessage)
      return
    }
    setErrorMessage('')
    if (step === reviewStep) {
      void handleSubmit()
      return
    }
    if (returnToReview) {
      setReturnToReview(false)
      setDir(1)
      setStep(reviewStep)
      return
    }
    setDir(1)
    setStep(nextStepNumber())
  }

  function goBack() {
    setErrorMessage('')
    setDir(-1)
    setStep(current => Math.max(current - 1, 1))
  }

  function goTo(target: number) {
    setErrorMessage('')
    setSubmitError(null)
    setDir(target < step ? -1 : 1)
    setStep(target)
  }

  function choosePrimaryNeed(need: AccessibilityNeedType) {
    setPrimaryNeed(need)
  }

  function toggleNeed(need: AccessibilityNeedType) {
    const next = new Set(selectedNeeds)
    if (next.has(need)) {
      next.delete(need)
      if (primaryNeed === need) {
        // Promote another selected need so a primary always survives.
        setPrimaryNeed([...next][0] ?? null)
      }
    } else {
      next.add(need)
      if (next.size === 1) choosePrimaryNeed(need)
    }
    setSelectedNeeds(next)
    setNoneSelected(false)
    setErrorMessage('')
  }

  function toggleNone() {
    const next = !noneSelected
    setNoneSelected(next)
    if (next) {
      setSelectedNeeds(new Set())
      setPrimaryNeed(null)
    }
    setErrorMessage('')
  }

  function togglePreschool(checked: boolean) {
    setIsPreschool(checked)
    setGrade('')
    setErrorMessage('')
  }

  function toggleSubject(subject: string) {
    setSubjects(current =>
      current.includes(subject) ? current.filter(item => item !== subject) : [...current, subject]
    )
    setErrorMessage('')
  }

  function addCustomSubject() {
    const value = subjectInput.trim()
    if (!value) return
    if (!subjects.some(subject => subject.toLowerCase() === value.toLowerCase())) {
      setSubjects(current => [...current, value])
    }
    setSubjectInput('')
    setErrorMessage('')
  }

  function togglePageTheme() {
    const next = pageThemeValue === 'dark' ? 'light' : 'dark'
    setPageTheme(next)
    if (theme !== next) toggleTheme()
  }

  function handlePaceKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const index = PACES.findIndex(pace => pace.value === preferredPace)
    let nextIndex = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (index + 1) % PACES.length
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (index - 1 + PACES.length) % PACES.length
    } else {
      return
    }
    event.preventDefault()
    setPreferredPace(PACES[nextIndex].value)
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button[role="radio"]')
    buttons[nextIndex]?.focus()
  }

  async function handleSubmit() {
    setSubmitError(null)
    setErrorMessage('')
    setSubmitting(true)

    const userId = session!.user.id

    // Build the submit payload.
    const needsPayload: Array<{ need_type: AccessibilityNeedType; priority: 'primary' | 'secondary' }> = []
    selectedNeeds.forEach(need => {
      const isPrimary = need === primaryNeed
      needsPayload.push({
        need_type: need,
        priority: isPrimary ? 'primary' : 'secondary',
      })
    })

    const attentionPayload: AttentionPreferences = {
      ...attentionPreferences,
      daily_study_minutes: dailyMinutes,
    }

    const profilePayload: OnboardingSubmitData = {
      student_profile: {
        age: age ? Number(age) : undefined,
        grade: grade || undefined,
        subjects,
        learning_goals: learningGoals || undefined,
        preferred_pace: preferredPace,
        onboarding_completed: false,
        reading_preferences: readingPreferences,
        attention_preferences: attentionPayload,
      },
      accessibility_needs: needsPayload,
    }

    // Write both tables in a transaction-like sequence.
    // If the profile row already exists (re-onboarding), upsert it.
    const { error: profileError } = await supabase
      .from('student_profiles')
      .upsert(
        {
          id: userId,
          age: profilePayload.student_profile.age ?? null,
          grade: profilePayload.student_profile.grade ?? null,
          subjects: profilePayload.student_profile.subjects,
          learning_goals: profilePayload.student_profile.learning_goals ?? null,
          preferred_pace: profilePayload.student_profile.preferred_pace,
          onboarding_completed: false,
          reading_preferences: profilePayload.student_profile.reading_preferences,
          attention_preferences: profilePayload.student_profile.attention_preferences,
          theme_mode: theme,
          calm_mode: calmMode,
        },
        { onConflict: 'id' }
      )

    if (profileError) {
      setSubmitError("Couldn't save your profile. Check your connection and try again.")
      setSubmitting(false)
      return
    }

    // Delete existing needs and re-insert (simpler than upsert for an array).
    const { error: deleteNeedsError } = await supabase
      .from('accessibility_needs')
      .delete()
      .eq('student_id', userId)

    if (deleteNeedsError) {
      setSubmitError("Couldn't update your accessibility preferences. Check your connection and try again.")
      setSubmitting(false)
      return
    }

    if (needsPayload.length > 0) {
      const { error: needsError } = await supabase
        .from('accessibility_needs')
        .insert(
          needsPayload.map(need => ({
            student_id: userId,
            need_type: need.need_type,
            priority: need.priority,
          }))
        )

      if (needsError) {
        setSubmitError("Couldn't save your accessibility preferences. Check your connection and try again.")
        setSubmitting(false)
        return
      }
    }

    // Only mark onboarding complete once the profile and needs are safely written,
    // so a failed needs write cannot leave the account half-configured.
    const { error: completionError } = await supabase
      .from('student_profiles')
      .update({ onboarding_completed: true })
      .eq('id', userId)

    if (completionError) {
      setSubmitError("Couldn't finish setup. Check your connection and try again.")
      setSubmitting(false)
      return
    }

    setDyslexiaEnabled(selectedNeeds.has('dyslexia'))
    setAdhdEnabled(selectedNeeds.has('adhd'))
    setSubmitting(false)
    setSubmitSuccess(true)
  }

  // ── Derived display values ────────────────────────────────────────────────
  const gate = gateMessage()
  // Keep the bar from dropping when step 2 adds optional Reading/Attention steps.
  const progressTotal = step <= 2 ? 4 : totalSteps
  const percent = submitSuccess ? 100 : Math.round((step / progressTotal) * 100)
  const eyebrow = submitSuccess
    ? 'Complete'
    : `Step ${step} of ${totalSteps} · ${steps[step - 1]?.label ?? ''}`
  const isLastStep = step === reviewStep

  const supportSummary = [...new Set(
    [...selectedNeeds]
      .map(need => NEED_OPTIONS.find(option => option.value === need)?.support)
      .filter((value): value is string => Boolean(value))
  )].join(', ')

  const needsSummary = selectedNeeds.size > 0
    ? [...selectedNeeds]
        .map(need => NEED_OPTIONS.find(option => option.value === need)?.label ?? need)
        .join(', ')
    : 'None selected'

  const customSubjects = subjects.filter(
    subject => !SUBJECT_OPTIONS.some(([name]) => name === subject)
  )

  const reviewTiles: Array<{ label: string; value: string; target: number }> = [
    { label: 'Profile', value: `${age ? `Age ${age}` : 'Age not set'} · ${grade ? `${isPreschool ? 'Preschool' : 'Class'} ${grade}` : 'Class not set'}`, target: 1 },
    { label: 'Goal', value: learningGoals.trim() || 'Not set', target: 1 },
    { label: 'Support', value: needsSummary, target: 2 },
    { label: 'Subjects', value: subjects.length > 0 ? subjects.join(', ') : 'Not chosen', target: 3 },
    { label: 'Daily goal', value: `${dailyMinutes} minutes`, target: 3 },
    { label: 'Preferred pace', value: paceLabel(preferredPace), target: 2 },
    ...(dyslexiaSelected
      ? [{
          label: 'Reading profile',
          value: `${readingPreferences.font} · ${readingPreferences.text_scale}%`,
          target: readingStep,
        }]
      : []),
    ...(adhdSelected
      ? [{
          label: 'Attention profile',
          value: `${attentionPreferences.focus_session_minutes} min focus · ${attentionPreferences.break_minutes} min breaks`,
          target: attentionStep,
        }]
      : []),
  ]

  return (
    <div className="onb-demo" data-theme={pageThemeValue}>
      <style>{ONBOARDING_STYLES}</style>

      <div className="onb-bg" aria-hidden="true"><i /><i /><i /></div>
      <button
        type="button"
        className="onb-theme"
        onClick={togglePageTheme}
        aria-label="Toggle light or dark theme"
      >
        🌓
      </button>

      <div className="onb-wrap">
        <form
          className="onb-app"
          aria-label="Helen AI onboarding"
          noValidate
          onSubmit={event => { event.preventDefault(); goNext() }}
        >
          <aside className="onb-rail">
            <div className="onb-brand"><i>H</i><span>Helen AI</span></div>

            <div className="onb-mbar" aria-hidden="true">
              {steps.map((_, index) => (
                <i key={index} className={submitSuccess || index < step ? 'is-on' : ''} />
              ))}
            </div>

            <nav className="onb-steps" aria-label="Setup steps">
              {steps.map((item, index) => {
                const number = index + 1
                const completed = submitSuccess || number < step
                const active = !submitSuccess && number === step
                return (
                  <div key={`${item.label}-${index}`}>
                    <button
                      type="button"
                      className={`onb-si${active ? ' is-on' : ''}${completed ? ' is-ok' : ''}${completed && !submitSuccess ? ' is-clk' : ''}`}
                      aria-current={active ? 'step' : undefined}
                      disabled={!completed || submitSuccess}
                      onClick={() => { setReturnToReview(false); goTo(number) }}
                    >
                      <span className="onb-n">{completed ? '✓' : item.icon}</span>
                      <span>
                        <b>{item.label}</b>
                        <small>{item.sub}</small>
                      </span>
                    </button>
                    {index < steps.length - 1 && (
                      <div className={`onb-cn${completed ? ' is-on' : ''}`} aria-hidden="true"><i /></div>
                    )}
                  </div>
                )
              })}
            </nav>
          </aside>

          <div className="onb-main">
            <div className="onb-top">
              <div className="onb-eb">
                <span>{eyebrow}</span>
                <span>{percent}%</span>
              </div>
              <div className="onb-pb" aria-label={`${percent}% complete`}><i style={{ width: `${percent}%` }} /></div>
            </div>

            <div className="onb-body" aria-live="polite">
              {submitSuccess ? (
                <div className="onb-done">
                  <svg viewBox="0 0 100 100" style={{ width: 84, height: 84 }} aria-hidden="true">
                    <circle cx="50" cy="50" r="45" />
                    <path d="M30 52l14 14 27-30" />
                  </svg>
                  <h2 className="onb-h2" style={{ marginTop: 14 }}>
                    You’re all set{firstName ? `, ${firstName}` : ''}!
                  </h2>
                  <p className="onb-sub">
                    Your learning space is ready. Heading to your dashboard now…
                  </p>
                  <button
                    type="button"
                    className="onb-btn onb-ghost"
                    style={{ margin: '0 auto' }}
                    onClick={() => { window.location.href = '/dashboard' }}
                  >
                    Go to my dashboard
                  </button>
                  <Confetti />
                </div>
              ) : (
                <div className={`onb-step${dir < 0 ? ' is-back' : ''}`} key={step}>
                  {step === 1 && (
                    <div className="onb-stg">
                      <h2 className="onb-h2" style={stagger(0)}>
                        {firstName ? (
                          <>
                            Welcome, <span className="onb-grad">{firstName}</span>! Let’s personalise Helen.
                          </>
                        ) : (
                          <>Welcome! <span className="onb-grad">Let’s personalise Helen.</span></>
                        )}
                      </h2>
                      <p className="onb-sub" style={stagger(1)}>
                        It takes about a minute. Fields marked <span className="onb-req">*</span> are required.
                      </p>

                      <div className="onb-idcard" style={stagger(2)}>
                        <div className="onb-idf">
                          <div className="onb-person-grid" style={{ marginTop: 0 }}>
                            <div>
                              <label className="onb-lbl" htmlFor="onboarding-age">
                                Age <span className="onb-req">*</span>
                              </label>
                              <input
                                id="onboarding-age"
                                className="onb-input"
                                type="number"
                                min={isPreschool ? 2 : 5}
                                max={120}
                                step={1}
                                value={age}
                                placeholder="Enter age"
                                onChange={event => { setAge(event.target.value); setErrorMessage('') }}
                              />
                            </div>
                            <div>
                              <div className="onb-lbl-row">
                                <label className="onb-lbl" htmlFor="onboarding-grade">
                                  {isPreschool ? 'Preschool class' : 'Class / year'} <span className="onb-req">*</span>
                                </label>
                                <label className="onb-check">
                                  <input
                                    type="checkbox"
                                    checked={isPreschool}
                                    onChange={event => togglePreschool(event.target.checked)}
                                  />
                                  Preschool
                                </label>
                              </div>
                              {isPreschool ? (
                                <select
                                  id="onboarding-grade"
                                  className="onb-input"
                                  value={grade}
                                  onChange={event => { setGrade(event.target.value); setErrorMessage('') }}
                                >
                                  <option value="">Select class</option>
                                  {PRESCHOOL_OPTIONS.map(option => (
                                    <option key={option} value={option}>{option}</option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  id="onboarding-grade"
                                  className="onb-input"
                                  type="number"
                                  min={1}
                                  max={12}
                                  step={1}
                                  inputMode="numeric"
                                  value={grade}
                                  placeholder="Enter class"
                                  onChange={event => { setGrade(event.target.value); setErrorMessage('') }}
                                />
                              )}
                            </div>
                          </div>

                          <div className="onb-goal-block">
                            <label className="onb-lbl" htmlFor="onboarding-goal">What do you want to achieve?</label>
                            <textarea
                              id="onboarding-goal"
                              className="onb-textarea"
                              rows={3}
                              maxLength={500}
                              value={learningGoals}
                              placeholder="e.g. Get better at algebra and understand physics concepts faster"
                              onChange={event => setLearningGoals(event.target.value)}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 2 && (
                    <div className="onb-stg">
                      <h2 className="onb-h2" style={stagger(0)}>
                        How can we <span className="onb-grad">support you?</span>
                      </h2>
                      <p className="onb-sub" style={stagger(1)}>
                        <span className="onb-req">*</span> Pick at least one, or “None”. You can combine several and Helen will blend the settings.
                      </p>

                      <div className="onb-grid onb-g3" style={stagger(2)}>
                        {NEED_OPTIONS.map(option => (
                          <button
                            key={option.value}
                            type="button"
                            className="onb-opt"
                            aria-pressed={selectedNeeds.has(option.value)}
                            onClick={() => toggleNeed(option.value)}
                          >
                            <span className="onb-ic">{option.icon}</span>
                            <span>
                              <b>{option.label}</b>
                              <small>{option.description}</small>
                            </span>
                            <span className="onb-opt-ck">✓</span>
                          </button>
                        ))}
                      </div>

                      <div style={{ marginTop: 14 }}>
                        <button
                          type="button"
                          className="onb-chip"
                          aria-pressed={noneSelected}
                          onClick={toggleNone}
                        >
                          None / prefer not to say
                        </button>
                      </div>

                      {selectedNeeds.size > 0 && (
                        <div className="onb-rec">
                          <b>Helen will set up:</b> {supportSummary}
                        </div>
                      )}

                      <div className="onb-pace-block" style={stagger(3)}>
                        <span className="onb-pace-title">Preferred pace</span>
                        <div className="onb-pace-grid" role="radiogroup" aria-label="Preferred pace" onKeyDown={handlePaceKeyDown}>
                          {PACES.map(pace => (
                            <button
                              key={pace.value}
                              type="button"
                              role="radio"
                              aria-checked={preferredPace === pace.value}
                              tabIndex={preferredPace === pace.value ? 0 : -1}
                              className="onb-pace-opt"
                              onClick={() => setPreferredPace(pace.value)}
                            >
                              <b>{pace.label}</b>
                              <small>{pace.description}</small>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {step === 3 && (
                    <div className="onb-stg">
                      <h2 className="onb-h2" style={stagger(0)}>
                        What do you want to <span className="onb-grad">learn?</span>
                      </h2>
                      <p className="onb-sub" style={stagger(1)}>
                        Helen will suggest notes, flashcards and quizzes for these.
                      </p>

                      <span className="onb-lbl" style={{ ...stagger(2), marginBottom: 8 }}>
                        Subjects <span className="onb-req">*</span>{' '}
                        <span className="onb-lbl-note">(pick at least one)</span>
                      </span>
                      <div className="onb-chips" style={stagger(2)}>
                        {SUBJECT_OPTIONS.map(([name, icon]) => (
                          <button
                            key={name}
                            type="button"
                            className="onb-chip"
                            aria-pressed={subjects.includes(name)}
                            onClick={() => toggleSubject(name)}
                          >
                            {icon} {name}
                          </button>
                        ))}
                        {customSubjects.map(subject => (
                          <button
                            key={subject}
                            type="button"
                            className="onb-chip"
                            aria-pressed
                            onClick={() => toggleSubject(subject)}
                            aria-label={`Remove ${subject}`}
                          >
                            {subject} ✕
                          </button>
                        ))}
                      </div>

                      <div className="onb-custom">
                        <input
                          className="onb-input"
                          type="text"
                          value={subjectInput}
                          placeholder="Add your own subject"
                          aria-label="Add your own subject"
                          onChange={event => setSubjectInput(event.target.value)}
                          onKeyDown={event => {
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              addCustomSubject()
                            }
                          }}
                        />
                        <button type="button" className="onb-btn onb-ghost" onClick={addCustomSubject}>
                          Add
                        </button>
                      </div>

                      <span className="onb-lbl" style={{ marginTop: 26, marginBottom: 8 }}>
                        Daily study time
                      </span>
                      <div className="onb-seg" style={stagger(3)}>
                        <div
                          className="onb-seg-th"
                          style={{ transform: `translateX(${STUDY_MINUTES.indexOf(dailyMinutes) * 100}%)` }}
                        />
                        {STUDY_MINUTES.map(minutes => (
                          <button
                            key={minutes}
                            type="button"
                            aria-pressed={dailyMinutes === minutes}
                            onClick={() => setDailyMinutes(minutes)}
                          >
                            {minutes} min
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {step === readingStep && dyslexiaSelected && (
                    <div className="onb-editor">
                      <ReadingProfileEditor
                        preferences={readingPreferences}
                        activePreset={readingPreset}
                        onChange={preferences => {
                          setReadingPreset('custom')
                          setReadingPreferences(preferences)
                        }}
                        onPreset={preset => {
                          setReadingPreset(preset)
                          if (preset === 'easy') setReadingPreferences({ ...DEFAULT_READING_PREFERENCES, severity: 'mild', text_scale: 110, line_height: 1.6, background_tint: 'white', density: 'full' })
                          if (preset === 'maximum') setReadingPreferences({ ...DEFAULT_READING_PREFERENCES, severity: 'severe', text_scale: 150, letter_spacing: 0.08, word_spacing: 0.2, line_height: 1.9, paragraph_spacing: 1.5, max_line_chars: 55, reading_aid: 'ruler', density: 'chunked' })
                        }}
                      />
                    </div>
                  )}

                  {step === attentionStep && adhdSelected && (
                    <div className="onb-editor">
                      <AttentionProfileEditor
                        preferences={attentionPreferences}
                        activePreset={attentionPreset}
                        onChange={preferences => {
                          setAttentionPreset('custom')
                          setAttentionPreferences(preferences)
                        }}
                        onPreset={preset => {
                          setAttentionPreset(preset)
                          if (preset === 'light') setAttentionPreferences({
                            ...DEFAULT_ATTENTION_PREFERENCES,
                            focus_session_minutes: 20,
                            break_minutes: 5,
                            distraction_level: 'low',
                            gamification: 'light',
                            quiet_ui: false,
                          })
                          if (preset === 'strong') setAttentionPreferences({
                            ...DEFAULT_ATTENTION_PREFERENCES,
                            focus_session_minutes: 10,
                            break_minutes: 5,
                            distraction_level: 'high',
                            chunk_size: 'one_paragraph',
                            quiet_ui: true,
                          })
                        }}
                      />
                      <div style={{ marginTop: 18 }}>
                        <button type="button" className="onb-btn onb-ghost" onClick={() => { setReturnToReview(false); goTo(reviewStep) }}>
                          Skip for now
                        </button>
                      </div>
                    </div>
                  )}

                  {step === reviewStep && (
                    <div className="onb-stg">
                      <h2 className="onb-h2" style={stagger(0)}>
                        Looks <span className="onb-grad">great.</span>
                      </h2>
                      <p className="onb-sub" style={stagger(1)}>
                        Here’s your setup. Tap Edit to change anything.
                      </p>

                      <div className="onb-tiles">
                        {reviewTiles.map((tile, index) => (
                          <div className="onb-tile" key={tile.label} style={stagger(index + 2)}>
                            <span>{tile.label}</span>
                            <b>{tile.value}</b>
                            <button type="button" onClick={() => { setReturnToReview(true); goTo(tile.target) }}>Edit</button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(submitError || errorMessage) && (
                    <p className="onb-err" role="alert">{submitError ?? errorMessage}</p>
                  )}
                </div>
              )}
            </div>

            {!submitSuccess && (
              <div className="onb-foot">
                <button
                  type="button"
                  className="onb-btn onb-back"
                  aria-label="Back"
                  disabled={step === 1 || submitting}
                  onClick={goBack}
                >
                  <BackIcon />
                </button>
                <span className="onb-need">{gate ? `🔒 ${gate}` : ''}</span>
                <button
                  type="submit"
                  className={`onb-btn onb-main-btn${gate ? ' is-lock' : ''}`}
                  aria-disabled={Boolean(gate) || submitting}
                  disabled={submitting}
                >
                  <span className="onb-bl">
                    <b>{submitting ? 'Saving…' : isLastStep ? 'Finish setup' : 'Continue'}</b>
                    <small>{submitting ? 'Please wait' : isLastStep ? 'Open my learning space' : `Next: ${steps[step]?.label ?? ''}`}</small>
                  </span>
                  <span className="onb-disc">
                    {submitting ? <span className="onb-spin" /> : <><ArrowIcon /><LockIcon /></>}
                  </span>
                </button>
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Confetti
// ---------------------------------------------------------------------------

const CONFETTI_COLORS = ['#2875FB', '#28B8FF', '#C3D7FC', '#1E3FB2', '#fff', '#10b981']

function Confetti() {
  const pieces = useMemo(
    () => Array.from({ length: 70 }, (_, index) => ({
      id: index,
      left: Math.random() * 100,
      drift: (Math.random() - 0.5) * 260,
      rotation: Math.random() * 900,
      duration: 2 + Math.random() * 2,
      delay: Math.random() * 0.5,
      color: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
    })),
    []
  )

  return (
    <div className="onb-confetti" aria-hidden="true">
      {pieces.map(piece => (
        <i
          key={piece.id}
          style={{
            left: `${piece.left}vw`,
            background: piece.color,
            animationDuration: `${piece.duration}s`,
            animationDelay: `${piece.delay}s`,
            ...({ '--dx': `${piece.drift}px`, '--rot': `${piece.rotation}deg` } as unknown as CSSProperties),
          }}
        />
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Styles — scoped to .onb-demo
// ---------------------------------------------------------------------------

const ONBOARDING_STYLES = `
.onb-demo{--page:#EAF2FF;--card:#fff;--text:#030E50;--muted:#68769D;--input:#F8FBFF;--line:#D8E4F5;--p:#2875FB;--p2:#1267EC;--deep:#1E3FB2;--tint:#C3D7FC;--cyan:#28B8FF;--red:#ef4444;--green:#10b981;--blob:.55;position:relative;min-height:100dvh;background:var(--page);color:var(--text);font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;font-size:16px;line-height:1.5;overflow-x:hidden;color-scheme:light}
.onb-demo[data-theme="dark"]{--page:#030E50;--card:#0B1A4A;--text:#EEF3FF;--muted:rgba(195,215,252,.72);--input:#132653;--line:#39518f;--deep:#C3D7FC;--blob:.35;color-scheme:dark}
.onb-demo *,.onb-demo *::before,.onb-demo *::after{box-sizing:border-box}
.onb-bg{position:fixed;inset:0;overflow:hidden;z-index:0;pointer-events:none}
.onb-bg i{position:absolute;border-radius:50%;filter:blur(70px);opacity:var(--blob)}
.onb-bg i:nth-child(1){width:520px;height:520px;background:#2875FB;left:-140px;top:-120px;animation:onb-m1 18s ease-in-out infinite}
.onb-bg i:nth-child(2){width:460px;height:460px;background:#28B8FF;right:-120px;top:20%;animation:onb-m2 22s ease-in-out infinite}
.onb-bg i:nth-child(3){width:420px;height:420px;background:#1E3FB2;left:30%;bottom:-180px;animation:onb-m1 26s ease-in-out infinite reverse}
@keyframes onb-m1{50%{transform:translate(90px,60px) scale(1.15)}}
@keyframes onb-m2{50%{transform:translate(-80px,-50px) scale(1.1)}}
.onb-wrap{position:relative;z-index:1;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:16px}
.onb-theme{position:fixed;top:12px;right:14px;z-index:40;width:42px;height:42px;border-radius:50%;border:1px solid var(--line);background:var(--card);color:var(--text);font-size:18px;line-height:1;cursor:pointer;box-shadow:0 6px 16px rgba(3,14,80,.12);transition:transform .5s}
.onb-theme:hover{transform:rotate(180deg) scale(1.08)}
.onb-app{width:100%;max-width:1120px;background:var(--card);border:1px solid var(--line);border-radius:2rem;box-shadow:0 40px 100px rgba(3,14,80,.22);overflow:hidden;display:grid;grid-template-columns:1fr;animation:onb-rise .8s cubic-bezier(.22,1,.36,1)}
@keyframes onb-rise{from{opacity:0;transform:translateY(30px) scale(.97)}to{opacity:1;transform:none}}
@media(min-width:960px){.onb-app{grid-template-columns:320px minmax(0,1fr);min-height:700px}}
.onb-rail{position:relative;overflow:hidden;color:#fff;padding:22px 22px 18px;background:linear-gradient(160deg,#031451,#0B4FCB 60%,#073A9C);display:flex;flex-direction:column;gap:18px}
.onb-rail::before,.onb-rail::after{content:"";position:absolute;border-radius:50%;pointer-events:none}
.onb-rail::before{width:300px;height:240px;right:-110px;top:-90px;background:rgba(40,184,255,.25);animation:onb-m1 9s ease-in-out infinite}
.onb-rail::after{width:340px;height:200px;left:-80px;bottom:-110px;background:rgba(6,29,112,.8)}
.onb-rail>*{position:relative;z-index:1}
.onb-brand{display:flex;align-items:center;gap:10px;font-weight:900;font-size:1.05rem}
.onb-brand i{width:38px;height:38px;border-radius:12px;background:#fff;color:var(--p2);display:grid;place-items:center;font-style:normal;box-shadow:0 4px 12px rgba(0,0,0,.25)}
.onb-steps{display:none;flex-direction:column;margin-top:6px}
@media(min-width:960px){.onb-steps{display:flex}}
.onb-si{position:relative;display:flex;gap:12px;align-items:center;width:100%;text-align:left;background:none;border:0;color:inherit;font:inherit;padding:8px 10px;border-radius:14px;cursor:default;transition:background .3s,transform .3s}
.onb-si.is-clk{cursor:pointer}
.onb-si.is-clk:hover{background:rgba(255,255,255,.1);transform:translateX(4px)}
.onb-si.is-on{background:rgba(255,255,255,.16);backdrop-filter:blur(6px);box-shadow:inset 0 0 0 1px rgba(255,255,255,.25)}
.onb-n{width:36px;height:36px;border-radius:12px;flex:none;display:grid;place-items:center;font-weight:900;font-size:.85rem;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.25);transition:all .4s cubic-bezier(.34,1.56,.64,1)}
.onb-si.is-on .onb-n{background:#fff;color:var(--p2);transform:scale(1.12) rotate(-4deg);box-shadow:0 8px 18px rgba(0,0,0,.25)}
.onb-si.is-ok .onb-n{background:var(--cyan);border-color:transparent;color:#031451}
.onb-si b{display:block;font-size:.88rem}
.onb-si small{display:block;font-size:.72rem;opacity:.7}
.onb-cn{margin:-2px 0 -2px 27px;width:3px;height:14px;background:rgba(255,255,255,.2);border-radius:9px;overflow:hidden}
.onb-cn i{display:block;width:100%;height:0;background:var(--cyan);transition:height .6s}
.onb-cn.is-on i{height:100%}
.onb-mbar{display:flex;gap:6px}
.onb-mbar i{flex:1;height:5px;border-radius:9px;background:rgba(255,255,255,.25)}
.onb-mbar i.is-on{background:#fff}
@media(min-width:960px){.onb-mbar{display:none}}
.onb-main{display:flex;flex-direction:column;min-width:0}
.onb-top{padding:22px clamp(20px,4vw,44px) 0}
.onb-eb{display:flex;justify-content:space-between;align-items:center;font-size:.7rem;font-weight:900;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
.onb-pb{height:6px;background:var(--line);border-radius:9px;margin-top:10px;overflow:hidden}
.onb-pb i{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,var(--p),var(--cyan));transition:width .8s cubic-bezier(.65,0,.25,1)}
.onb-body{flex:1;padding:24px clamp(20px,4vw,44px);overflow:auto}
.onb-step{animation:onb-inR .55s cubic-bezier(.22,1,.36,1)}
.onb-step.is-back{animation-name:onb-inL}
@keyframes onb-inR{from{opacity:0;transform:translateX(40px)}to{opacity:1;transform:none}}
@keyframes onb-inL{from{opacity:0;transform:translateX(-40px)}to{opacity:1;transform:none}}
.onb-stg>*{animation:onb-up .55s cubic-bezier(.22,1,.36,1) both;animation-delay:calc(var(--i,0)*60ms)}
@keyframes onb-up{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
.onb-h2{font-size:clamp(1.9rem,4vw,2.7rem);line-height:1.02;letter-spacing:-.06em;margin:0;font-weight:800;color:var(--text);font-family:inherit;outline:none}
.onb-grad{background:linear-gradient(90deg,var(--p),var(--cyan));-webkit-background-clip:text;background-clip:text;color:transparent}
.onb-sub{margin:10px 0 22px;font-size:.92rem;color:var(--muted);max-width:46ch}
.onb-lbl{display:block;margin:0 0 8px;font-size:.7rem;font-weight:900;letter-spacing:.12em;text-transform:uppercase;color:var(--text)}
.onb-demo[data-theme="dark"] .onb-lbl{color:var(--tint)}
.onb-lbl-note{text-transform:none;letter-spacing:0;font-weight:700;color:var(--muted)}
.onb-lbl-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 8px}
.onb-lbl-row .onb-lbl{margin:0}
.onb-check{display:inline-flex;align-items:center;gap:7px;font-size:.78rem;font-weight:800;color:var(--muted);cursor:pointer;text-transform:none;letter-spacing:0;white-space:nowrap}
.onb-check input{width:17px;height:17px;accent-color:var(--p);cursor:pointer}
select.onb-input{appearance:none;cursor:pointer;padding-right:38px}
.onb-req{color:var(--red);font-weight:900}
.onb-input,.onb-textarea{width:100%;border-radius:1.1rem;border:1px solid var(--line);background:var(--input);color:var(--text);padding:0 18px;font:inherit;font-size:1.05rem;transition:all .25s}
.onb-input{height:3.6rem}
.onb-textarea{min-height:90px;padding:14px 18px;line-height:1.45;resize:vertical}
.onb-input:focus,.onb-textarea:focus{outline:none;border-color:var(--p);background:var(--card);box-shadow:0 0 0 4px rgba(40,117,251,.15),0 10px 24px rgba(40,117,251,.1);transform:translateY(-1px)}
.onb-demo input::placeholder,.onb-demo textarea::placeholder{color:var(--muted)!important;opacity:1}
.onb-idcard{padding:20px;border-radius:1.6rem;background:linear-gradient(135deg,rgba(40,117,251,.1),rgba(40,184,255,.1));border:1px solid var(--line)}
.onb-idf{min-width:0}
.onb-person-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:18px}
.onb-goal-block{margin-top:18px}
.onb-grid{display:grid;grid-template-columns:1fr;gap:12px}
@media(min-width:600px){.onb-grid{grid-template-columns:1fr 1fr}}
@media(min-width:1100px){.onb-grid.onb-g3{grid-template-columns:repeat(3,1fr)}}
.onb-opt{position:relative;display:flex;flex-direction:column;gap:10px;align-items:flex-start;text-align:left;width:100%;font:inherit;color:var(--text);background:var(--input);border:2px solid var(--line);border-radius:1.3rem;padding:16px;cursor:pointer;overflow:hidden;transition:border-color .25s,background .25s,box-shadow .3s,transform .15s}
.onb-opt:hover{border-color:var(--p);box-shadow:0 16px 30px rgba(40,117,251,.18)}
.onb-opt[aria-pressed="true"]{border-color:var(--p);background:linear-gradient(135deg,rgba(40,117,251,.14),rgba(40,184,255,.1));box-shadow:0 0 0 4px rgba(40,117,251,.12),0 16px 30px rgba(40,117,251,.18)}
.onb-ic{font-size:1.6rem;width:52px;height:52px;border-radius:16px;display:grid;place-items:center;background:var(--card);box-shadow:0 6px 14px rgba(3,14,80,.08);transition:transform .4s cubic-bezier(.34,1.56,.64,1)}
.onb-opt:hover .onb-ic{transform:scale(1.15) rotate(-6deg)}
.onb-opt b{font-size:.95rem}
.onb-opt small{color:var(--muted);font-size:.76rem;line-height:1.35;display:block}
.onb-opt-ck{position:absolute;right:12px;top:12px;width:24px;height:24px;border-radius:50%;background:var(--p);color:#fff;display:grid;place-items:center;font-size:.78rem;transform:scale(0);opacity:0;visibility:hidden}
.onb-opt[aria-pressed="true"] .onb-opt-ck{transform:scale(1);opacity:1;visibility:visible;animation:onb-ckp .45s cubic-bezier(.34,1.56,.64,1) forwards}
@keyframes onb-ckp{from{transform:scale(0);opacity:0}to{transform:scale(1);opacity:1}}
.onb-rec{margin-top:16px;padding:12px 14px;border-radius:1rem;font-size:.82rem;background:var(--input);border:1px dashed var(--p);color:var(--text);animation:onb-pop .4s}
.onb-rec b{color:var(--p)}
@keyframes onb-pop{from{opacity:0;transform:scale(.85)}to{opacity:1;transform:none}}
.onb-pace-block{margin-top:24px}
.onb-pace-title{display:block;margin-bottom:10px;font-size:.7rem;font-weight:900;letter-spacing:.12em;text-transform:uppercase}
.onb-pace-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.onb-pace-opt{display:flex;min-height:104px;flex-direction:column;align-items:flex-start;justify-content:center;gap:7px;padding:16px;text-align:left;font:inherit;color:var(--text);background:var(--input);border:1px solid var(--line);border-radius:1rem;cursor:pointer;transition:border-color .25s,background .25s,box-shadow .25s}
.onb-pace-opt:hover{border-color:var(--p)}
.onb-pace-opt[aria-checked="true"]{border-color:transparent;background:linear-gradient(135deg,var(--p),var(--p2));color:#fff;box-shadow:0 10px 20px rgba(40,117,251,.28)}
.onb-pace-opt b{font-size:.9rem}
.onb-pace-opt small{font-size:.77rem;line-height:1.35;color:var(--muted)}
.onb-pace-opt[aria-checked="true"] small{color:rgba(255,255,255,.76)}
@media(max-width:700px){.onb-pace-grid{grid-template-columns:1fr}.onb-pace-opt{min-height:84px}}
.onb-chips{display:flex;flex-wrap:wrap;gap:10px}
.onb-chip{font:inherit;font-size:.92rem;font-weight:800;padding:12px 18px;border-radius:1.1rem;border:2px solid var(--line);background:var(--input);color:var(--text);cursor:pointer;transition:all .25s}
.onb-chip:hover{border-color:var(--p);transform:translateY(-3px)}
.onb-chip[aria-pressed="true"]{background:linear-gradient(135deg,var(--p),var(--p2));border-color:transparent;color:#fff;box-shadow:0 10px 20px rgba(40,117,251,.3);animation:onb-chip .4s cubic-bezier(.34,1.56,.64,1)}
@keyframes onb-chip{from{transform:scale(.85)}to{transform:scale(1)}}
.onb-custom{display:flex;align-items:center;gap:10px;margin-top:14px}
.onb-custom .onb-input{flex:1;height:3.2rem;font-size:.95rem}
.onb-custom .onb-ghost{min-height:3.2rem;padding:0 20px}
.onb-seg{position:relative;display:grid;grid-template-columns:repeat(4,1fr);padding:5px;border-radius:1.1rem;background:var(--input);border:1px solid var(--line)}
.onb-seg-th{position:absolute;top:5px;bottom:5px;left:5px;width:calc((100% - 10px)/4);border-radius:.8rem;background:linear-gradient(90deg,var(--p),var(--p2));box-shadow:0 8px 18px rgba(40,117,251,.3);transition:transform .45s cubic-bezier(.34,1.3,.64,1)}
.onb-seg button{position:relative;z-index:1;font:inherit;font-size:.86rem;font-weight:800;border:0;background:none;color:var(--text);padding:12px 4px;cursor:pointer;transition:color .3s}
.onb-seg button[aria-pressed="true"]{color:#fff}
.onb-tiles{display:grid;gap:12px}
@media(min-width:600px){.onb-tiles{grid-template-columns:1fr 1fr}}
.onb-tile{padding:16px;border-radius:1.2rem;background:var(--input);border:1px solid var(--line);position:relative}
.onb-tile span{display:block;font-size:.68rem;font-weight:900;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-bottom:6px}
.onb-tile b{font-size:.95rem;display:block;padding-right:34px}
.onb-tile button{position:absolute;right:10px;top:10px;font:inherit;font-size:.72rem;font-weight:800;border:0;background:rgba(40,117,251,.14);color:var(--p);border-radius:99px;padding:4px 10px;cursor:pointer}
.onb-tile button:hover{background:var(--p);color:#fff}
.onb-err{margin:14px 0 0;font-size:.82rem;color:var(--red);padding:10px 14px;border-radius:1rem;background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.3);animation:onb-shake .4s}
@keyframes onb-shake{25%{transform:translateX(-7px)}75%{transform:translateX(7px)}}
.onb-done{text-align:center;padding:20px 0}
.onb-done>svg{width:120px;height:120px}
.onb-done>svg circle{fill:none;stroke:var(--green);stroke-width:5;stroke-dasharray:283;stroke-dashoffset:283;animation:onb-dr .8s .1s forwards}
.onb-done>svg path{fill:none;stroke:var(--green);stroke-width:6;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:60;stroke-dashoffset:60;animation:onb-dr .5s .8s forwards}
@keyframes onb-dr{to{stroke-dashoffset:0}}
.onb-foot{display:flex;align-items:center;gap:14px;padding:12px clamp(20px,4vw,44px) 14px;border-top:1px solid var(--line);background:color-mix(in srgb,var(--card) 88%,transparent);backdrop-filter:blur(10px)}
.onb-btn{position:relative;overflow:hidden;font:inherit;border:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:12px;transition:transform .2s,box-shadow .3s,background .3s,border-color .25s}
.onb-btn:active{transform:scale(.97)}
.onb-back{width:3.2rem;height:3.2rem;flex:none;border-radius:50%;background:var(--input);color:var(--deep);border:2px solid var(--line)}
.onb-back svg{width:22px;height:22px}
.onb-back:hover:not(:disabled){border-color:var(--p);color:var(--p);transform:translateX(-3px)}
.onb-back:disabled{opacity:.35;cursor:not-allowed}
.onb-main-btn{margin-left:auto;min-height:3.2rem;padding:5px 5px 5px 22px;justify-content:space-between;border-radius:99px;gap:14px;color:#fff;background:linear-gradient(100deg,#2875FB,#1267EC 55%,#1E3FB2);box-shadow:0 12px 28px rgba(40,117,251,.35),inset 0 1px 0 rgba(255,255,255,.35)}
.onb-main-btn::before{content:"";position:absolute;top:0;left:-70%;width:45%;height:100%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.4),transparent);transform:skewX(-20deg)}
.onb-main-btn:hover:not(.is-lock)::before{animation:onb-shine .8s}
@keyframes onb-shine{to{left:130%}}
.onb-bl{display:flex;flex-direction:column;align-items:flex-start;line-height:1.15;text-align:left}
.onb-bl b{font-size:.92rem;font-weight:900}
.onb-bl small{font-size:.68rem;font-weight:700;opacity:.8}
.onb-disc{width:2.5rem;height:2.5rem;flex:none;border-radius:50%;background:#fff;color:#1267EC;display:grid;place-items:center;transition:transform .35s cubic-bezier(.34,1.56,.64,1)}
.onb-disc svg{width:18px;height:18px;grid-area:1/1}
.onb-disc .onb-lk{display:none}
.onb-main-btn:hover:not(.is-lock) .onb-disc{transform:translateX(3px) rotate(-8deg) scale(1.06)}
.onb-main-btn.is-lock{background:var(--line);color:var(--muted);box-shadow:none;cursor:not-allowed}
.onb-main-btn.is-lock::before{display:none}
.onb-main-btn.is-lock .onb-disc{background:var(--card);color:var(--muted)}
.onb-main-btn.is-lock .onb-disc .onb-ar{display:none}
.onb-main-btn.is-lock .onb-disc .onb-lk{display:block}
.onb-main-btn:disabled{cursor:progress}
.onb-need{flex:1;align-self:center;font-size:.8rem;font-weight:700;color:var(--muted);min-width:0;animation:onb-pop .3s}
.onb-spin{width:20px;height:20px;border:3px solid rgba(18,103,236,.25);border-top-color:#1267EC;border-radius:50%;animation:onb-rot .7s linear infinite}
@keyframes onb-rot{to{transform:rotate(360deg)}}
.onb-ghost{min-height:3.2rem;padding:0 24px;border-radius:99px;background:var(--input);color:var(--deep);border:2px solid var(--line);font-weight:900}
.onb-ghost:hover{border-color:var(--p)}
.onb-confetti{position:fixed;inset:0;z-index:60;pointer-events:none;overflow:hidden}
.onb-confetti i{position:absolute;top:-20px;width:10px;height:14px;border-radius:3px;animation-name:onb-fall;animation-timing-function:linear;animation-fill-mode:forwards}
@keyframes onb-fall{to{transform:translate(var(--dx),105vh) rotate(var(--rot));opacity:.9}}
.onb-editor h1{margin:0 0 10px;color:var(--text);font-family:inherit;font-size:clamp(1.9rem,4vw,2.7rem);line-height:1.02;letter-spacing:-.06em;font-weight:800}
.onb-editor h2{color:var(--text);font-family:inherit;font-size:1rem;letter-spacing:0;margin:0}
.onb-editor label,.onb-editor legend{color:var(--text)}
.onb-editor .text-text\\/70,.onb-editor .text-text\\/60,.onb-editor .text-text\\/50{color:var(--muted)!important}
.onb-editor input:not([type="checkbox"]):not([type="range"]),.onb-editor select,.onb-editor textarea{width:100%;border:1px solid var(--line)!important;border-radius:16px!important;background:var(--input)!important;color:var(--text)!important;box-shadow:none!important;padding:0 14px;font:inherit}
.onb-editor input:not([type="checkbox"]):not([type="range"]):focus,.onb-editor select:focus,.onb-editor textarea:focus{border-color:var(--p)!important;outline:none;box-shadow:0 0 0 4px rgba(40,117,251,.16)!important}
.onb-editor select{min-height:3rem;padding:10px 14px}
.onb-editor textarea{min-height:5rem;padding:12px 14px}
.onb-editor input[type="range"]{width:100%;accent-color:var(--p)}
.onb-editor input[type="checkbox"]{accent-color:var(--p)}
.onb-editor [class*="bg-white"],.onb-editor [class*="bg-surface"],.onb-editor [class*="bg-[#F7FAFF]"]{background:var(--input)!important}
.onb-editor [class*="border-[#C3D7FC]"],.onb-editor [class*="border-text/15"],.onb-editor [class*="border-black/10"]{border-color:var(--line)!important}
.onb-editor [class*="text-[#1E3FB2]"]{color:var(--deep)!important}
.onb-editor [class*="dark:text-"]{color:var(--deep)!important}
.onb-editor button[class*="rounded-xl"]{min-height:auto!important;padding:10px 16px;border:2px solid var(--line)!important;border-radius:99px!important;background:var(--input)!important;color:var(--text)!important;font-weight:800}
.onb-editor button[class*="rounded-xl"]:hover{border-color:var(--p)!important;background:var(--input)!important;color:var(--p)!important}
.onb-editor button[class*="rounded-xl"][aria-pressed="true"]{border-color:transparent!important;background:linear-gradient(135deg,var(--p),var(--p2))!important;color:#fff!important;box-shadow:0 10px 20px rgba(40,117,251,.3)!important}
.onb-editor .reading-font-card{min-height:68px!important;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:16px 20px!important;border:2px solid var(--line)!important;border-radius:18px!important;background:var(--input)!important;color:var(--text)!important;font-weight:800!important;box-shadow:none!important;transform:none}
.onb-editor .reading-font-card:hover{border-color:var(--p)!important;transform:translateY(-2px)}
.onb-editor .reading-font-card[aria-pressed="true"]{border-color:var(--p)!important;background:linear-gradient(135deg,rgba(40,117,251,.22),rgba(40,184,255,.14))!important;box-shadow:0 0 0 4px rgba(40,117,251,.18),0 12px 26px rgba(40,117,251,.22)!important}
.onb-editor .reading-font-card[aria-pressed="true"]::after{content:'✓';font-family:system-ui,sans-serif;font-size:.9rem;font-weight:900;color:var(--p)}
.onb-demo[data-theme="dark"] .onb-editor .reading-preview{background:var(--input)!important;color:var(--text)!important;border-color:var(--line)!important}
.onb-demo :focus-visible{outline:3px solid var(--cyan);outline-offset:2px}
.onb-demo h2:focus{outline:none}
@media(max-width:959px){.onb-wrap{padding:0}.onb-app{min-height:100dvh;border:0;border-radius:0}.onb-rail{padding:16px 20px}.onb-steps{display:none}.onb-mbar{display:flex}.onb-main{min-height:calc(100dvh - 74px)}}
@media(max-width:599px){.onb-need{display:none}.onb-main-btn{flex:1}.onb-foot{padding-top:12px}.onb-theme{right:14px;top:12px}}
@media(max-width:700px){.onb-person-grid{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){.onb-demo *{animation:none!important;transition:none!important}.onb-confetti{display:none}}
`
