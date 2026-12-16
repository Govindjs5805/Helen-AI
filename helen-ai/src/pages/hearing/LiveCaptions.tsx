import { useEffect, useState } from 'react'
import { CaptionControls } from '@/components/captions/CaptionControls'
import { CaptionHistory } from '@/components/captions/CaptionHistory'
import { CaptionSettingsPanel } from '@/components/captions/CaptionSettingsPanel'
import { CaptionSummaryCard } from '@/components/captions/CaptionSummaryCard'
import { CaptionView } from '@/components/captions/CaptionView'
import { KeywordAlerts } from '@/components/captions/KeywordAlerts'
import { SessionTools } from '@/components/captions/SessionTools'
import { useCaptionSession } from '@/components/captions/useCaptionSession'
import { useDisplayPreferences } from '@/components/captions/useDisplayPreferences'
import { useAuth } from '@/context/AuthContext'
import { formatCaptionTranscript } from '@/services/captionBuffer'
import {
  loadCaptionSettings,
  resetCaptionSettings,
  saveCaptionSettings,
  type CaptionSettings,
} from '@/services/captionSettings'
import {
  UNSUPPORTED_MESSAGE,
  isSpeechRecognitionSupported,
} from '@/services/speechRecognition'
import { supabase } from '@/services/supabase'

export function LiveCaptions() {
  const { session: authSession } = useAuth()
  const display = useDisplayPreferences()
  const [settings, setSettings] = useState<CaptionSettings>(loadCaptionSettings)
  const [language, setLanguage] = useState('en-IN')
  const [actionMessage, setActionMessage] = useState('')
  const [noteState, setNoteState] = useState({ saving: false, message: '' })
  const [supported] = useState(isSpeechRecognitionSupported)

  const caption = useCaptionSession({
    language,
    keywords: settings.keywords,
    keywordAlert: settings.keywordAlert,
  })

  useEffect(() => {
    saveCaptionSettings(settings)
  }, [settings])

  const listening = supported && !caption.paused && (
    caption.status === 'listening'
      || caption.status === 'starting'
      || caption.status === 'restarting'
  )
  const active = listening || caption.paused
  const transcript = formatCaptionTranscript(caption.lines)

  const statusText = actionMessage || (() => {
    if (!supported) return UNSUPPORTED_MESSAGE
    if (caption.error) return caption.error.message
    if (caption.paused) return 'Paused. Your captions stay on screen. Press Resume to keep listening.'
    if (caption.status === 'listening') return 'Listening for speech.'
    if (caption.status === 'starting') return 'Starting the microphone…'
    if (caption.status === 'restarting') return 'Reconnecting so captions keep coming…'
    if (caption.status === 'error') return 'Speech recognition stopped. Read the message above, then try again.'
    return caption.lines.length > 0
      ? 'Stopped. Your captions stay on this page.'
      : 'Not listening yet. Press Start to begin.'
  })()

  function toggleListening() {
    setActionMessage('')
    setNoteState({ saving: false, message: '' })
    if (active) caption.stop()
    else caption.start()
  }

  function changeLanguage(value: string) {
    setLanguage(value)
    setActionMessage('')
  }

  async function saveToNotes() {
    if (!authSession?.user.id) {
      setNoteState({ saving: false, message: 'Sign in again to save captions to your notes.' })
      return
    }
    if (!transcript.trim()) return
    setNoteState({ saving: true, message: '' })
    const now = new Date().toISOString()
    const { error } = await supabase.from('student_notes').insert({
      id: crypto.randomUUID(),
      student_id: authSession.user.id,
      title: `Live captions, ${new Date().toLocaleString()}`.slice(0, 180),
      content: transcript,
      created_at: now,
      updated_at: now,
    })
    setNoteState({
      saving: false,
      message: error
        ? 'Your captions could not be saved to notes. Check your connection and try again.'
        : 'Saved to your notes privately.',
    })
  }

  return (
    <section className="mx-auto w-full max-w-4xl space-y-6 text-text">
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted">Hearing support</p>
        <h1 className="font-heading text-3xl font-bold sm:text-4xl">Live captions</h1>
        <p className="max-w-2xl text-base text-muted">
          Your browser turns speech into text. In Chrome and Edge the audio is processed by the
          browser vendor&apos;s speech service. Helen AI does not record or store audio.
        </p>
      </header>

      {!supported && (
        <div role="alert" className="rounded-2xl border border-red-700/50 bg-surface p-4">
          <p className="font-semibold">{UNSUPPORTED_MESSAGE}</p>
          <p className="mt-2 text-sm">
            You can still use Conversation mode to type replies and have them read aloud.
          </p>
        </div>
      )}

      <CaptionControls
        idPrefix="live-captions"
        languageLabel="Spoken language"
        language={language}
        onLanguageChange={changeLanguage}
        supported={supported}
        active={active}
        listening={listening}
        paused={caption.paused}
        statusText={statusText}
        error={caption.error}
        startLabel="Start captions"
        stopLabel="Stop captions"
        onToggle={toggleListening}
        onPause={caption.pause}
        onResume={caption.resume}
      />

      <KeywordAlerts
        activeAlert={caption.activeAlert}
        alerts={caption.alerts}
        lines={caption.lines}
        onDismiss={caption.dismissAlert}
      />

      <CaptionView
        lines={caption.lines}
        interim={caption.interim}
        settings={settings}
        keywords={settings.keywords}
        forcesOwnContrast={display.forcesOwnContrast}
        emptyHint={supported
          ? 'Press Start, then speak or play a video nearby.'
          : 'Speech recognition is not available in this browser.'}
      />

      <CaptionHistory
        lines={caption.lines}
        keywords={settings.keywords}
        showTimestamps={settings.showTimestamps}
        followLatest={settings.followLatest}
        reducedMotion={display.reducedMotion}
        onFollowLatestChange={value => setSettings(previous => ({ ...previous, followLatest: value }))}
      />

      <CaptionSettingsPanel
        settings={settings}
        forcesOwnContrast={display.forcesOwnContrast}
        onChange={setSettings}
        onReset={() => setSettings(resetCaptionSettings())}
      />

      <SessionTools
        transcript={transcript}
        paused={caption.paused}
        canPause={supported && active}
        noteSaving={noteState.saving}
        noteMessage={noteState.message}
        onPause={caption.pause}
        onResume={caption.resume}
        onClear={caption.clear}
        onSaveNotes={() => void saveToNotes()}
        onStatus={setActionMessage}
      />

      <CaptionSummaryCard
        transcript={transcript}
        language={language}
        onStatus={setActionMessage}
      />
    </section>
  )
}
