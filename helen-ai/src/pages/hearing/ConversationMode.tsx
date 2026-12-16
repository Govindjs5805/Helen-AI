import { useEffect, useRef, useState } from 'react'
import { SPEECH_LANGUAGES } from '@/components/captions/CaptionControls'
import { CaptionSettingsPanel } from '@/components/captions/CaptionSettingsPanel'
import { TheySaidPanel } from '@/components/captions/TheySaidPanel'
import {
  ConversationLog,
  formatConversationLog,
  type ConversationEntry,
} from '@/components/captions/ConversationLog'
import {
  QuickReplies,
  loadQuickReplies,
  saveQuickReplies,
} from '@/components/captions/QuickReplies'
import {
  ReplyPanel,
  loadSpeechPreferences,
  saveSpeechPreferences,
  type SpeechPreferences,
} from '@/components/captions/ReplyPanel'
import { useCaptionSession } from '@/components/captions/useCaptionSession'
import { useDisplayPreferences } from '@/components/captions/useDisplayPreferences'
import { useAuth } from '@/context/AuthContext'
import { useTextToSpeech } from '@/hooks/useTextToSpeech'
import {
  loadCaptionSettings,
  resetCaptionSettings,
  saveCaptionSettings,
  type CaptionSettings,
} from '@/services/captionSettings'
import {
  isSpeechRecognitionSupported,
} from '@/services/speechRecognition'
import { supabase } from '@/services/supabase'

export function ConversationMode() {
  const { session: authSession } = useAuth()
  const display = useDisplayPreferences()
  const tts = useTextToSpeech()
  const [supported] = useState(isSpeechRecognitionSupported)
  const [settings, setSettings] = useState<CaptionSettings>(loadCaptionSettings)
  const [language, setLanguage] = useState('en-IN')
  const [replyText, setReplyText] = useState('')
  const [showAsText, setShowAsText] = useState(false)
  const [speechPreferences, setSpeechPreferences] =
    useState<SpeechPreferences>(loadSpeechPreferences)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [quickReplies, setQuickReplies] = useState<string[]>(loadQuickReplies)
  const [entries, setEntries] = useState<ConversationEntry[]>([])
  const [actionMessage, setActionMessage] = useState('')
  const [noteState, setNoteState] = useState({ saving: false, message: '' })

  const conversationStart = useRef(Date.now())
  const echoPaused = useRef(false)

  const caption = useCaptionSession({
    language,
    keywords: settings.keywords,
    keywordAlert: settings.keywordAlert,
    onFinalLine: line => {
      appendEntry('them', line.text)
    },
  })

  function elapsedSeconds(): number {
    return (Date.now() - conversationStart.current) / 1000
  }

  function appendEntry(who: ConversationEntry['who'], text: string) {
    setEntries(previous => [
      ...previous,
      { id: crypto.randomUUID(), who, text, seconds: elapsedSeconds() },
    ])
  }

  useEffect(() => { saveCaptionSettings(settings) }, [settings])
  useEffect(() => { saveQuickReplies(quickReplies) }, [quickReplies])
  useEffect(() => { saveSpeechPreferences(speechPreferences) }, [speechPreferences])

  useEffect(() => {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : null
    if (!synth) return
    const update = () => setVoices(synth.getVoices())
    update()
    synth.addEventListener('voiceschanged', update)
    return () => synth.removeEventListener('voiceschanged', update)
  }, [])

  useEffect(() => {
    if (tts.isSpeaking) {
      if (!caption.paused && caption.status !== 'idle') {
        caption.pause()
        echoPaused.current = true
      }
      return
    }
    if (echoPaused.current) {
      echoPaused.current = false
      caption.resume()
    }
  }, [tts.isSpeaking])

  function speak(text: string) {
    const clean = text.replace(/\s+/g, ' ').trim()
    if (!clean) {
      setActionMessage('Type a reply first, then press Speak.')
      return
    }
    setReplyText(clean)
    setShowAsText(true)
    appendEntry('you', clean)
    tts.speakSegments([clean], {
      voice: speechPreferences.voice,
      rate: speechPreferences.rate,
      pauseSeconds: 0,
    })
  }

  function sendQuickReply(text: string) {
    setActionMessage('')
    speak(text)
  }

  function toggleListening() {
    setActionMessage('')
    if (active) caption.stop()
    else caption.start()
  }

  const listening = supported && !caption.paused && (
    caption.status === 'listening'
      || caption.status === 'starting'
      || caption.status === 'restarting'
  )
  const active = listening || caption.paused

  const statusText = actionMessage || (() => {
    if (caption.paused) return 'Paused. Press Resume to listen again.'
    if (caption.status === 'listening') return 'Listening to the other person.'
    if (caption.status === 'starting') return 'Starting the microphone…'
    if (caption.status === 'restarting') return 'Reconnecting so captions keep coming…'
    if (caption.status === 'error') return 'Speech recognition stopped. Read the message above, then try again.'
    return supported
      ? 'Press the microphone button to caption the other person.'
      : 'Microphone captions are unavailable in this browser. You can still type and speak.'
  })()

  async function saveToNotes() {
    if (!authSession?.user.id) {
      setNoteState({ saving: false, message: 'Sign in again to save the conversation to your notes.' })
      return
    }
    if (entries.length === 0) return
    setNoteState({ saving: true, message: '' })
    const now = new Date().toISOString()
    const { error } = await supabase.from('student_notes').insert({
      id: crypto.randomUUID(),
      student_id: authSession.user.id,
      title: `Conversation, ${new Date().toLocaleString()}`.slice(0, 180),
      content: formatConversationLog(entries),
      created_at: now,
      updated_at: now,
    })
    setNoteState({
      saving: false,
      message: error
        ? 'The conversation could not be saved to notes. Check your connection and try again.'
        : 'Saved to your notes privately.',
    })
  }

  return (
    <section className="mx-auto w-full max-w-6xl space-y-6 text-text">
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted">Hearing support</p>
        <h1 className="font-heading text-3xl font-bold sm:text-4xl">Conversation mode</h1>
        <p className="max-w-2xl text-base text-muted">
          Their speech appears as large captions. Type your reply to show it in large text and read
          it aloud. Speech recognition runs in your browser; Helen AI never records or stores audio.
        </p>
      </header>

      <div className="space-y-3 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5">
        {supported && (
          <label
            htmlFor="conversation-language"
            className="block space-y-2 text-base font-semibold"
          >
            <span>Their spoken language</span>
            <select
              id="conversation-language"
              value={language}
              onChange={event => { setLanguage(event.target.value); setActionMessage('') }}
              className="min-h-12 w-full rounded-xl border border-text/25 bg-background px-3 py-2 font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {SPEECH_LANGUAGES.map(option => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
        )}

        <p role="status" aria-live="polite" className="text-base font-medium">{statusText}</p>

        {caption.error && (
          <div
            role="alert"
            className="space-y-1 rounded-xl border border-red-700/50 bg-background p-4"
          >
            <p className="font-semibold">{caption.error.message}</p>
            <p>{caption.error.action}</p>
          </div>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <TheySaidPanel
          lines={caption.lines}
          interim={caption.interim}
          settings={settings}
          keywords={settings.keywords}
          forcesOwnContrast={display.forcesOwnContrast}
          supported={supported}
          listening={listening}
          paused={caption.paused}
          active={active}
          canClear={caption.lines.length > 0 || caption.interim.length > 0}
          onToggleListening={toggleListening}
          onPause={() => { setActionMessage(''); caption.pause() }}
          onResume={() => { setActionMessage(''); caption.resume() }}
          onClear={() => {
            caption.clearLines()
            setActionMessage('Cleared their words from the caption area. The conversation log still has them.')
          }}
        />

        <section
          aria-labelledby="you-say-heading"
          className="flex min-w-0 flex-col gap-3 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5"
        >
          <h2 id="you-say-heading" className="font-heading text-2xl font-bold">You say</h2>
          <ReplyPanel
            text={replyText}
            onTextChange={setReplyText}
            voices={voices}
            preferences={speechPreferences}
            onPreferencesChange={setSpeechPreferences}
            onSpeak={() => speak(replyText)}
            onStop={tts.stop}
            onClear={() => {
              tts.stop()
              setReplyText('')
              setShowAsText(false)
              setActionMessage('Cleared your words. The conversation log still has them.')
            }}
            speaking={tts.isSpeaking}
            ttsSupported={tts.supported}
            showAsText={showAsText}
            onShowAsTextChange={setShowAsText}
          />
        </section>
      </div>

      {showAsText && replyText.trim() && (
        <section
          aria-label="Your message in large text"
          className="space-y-3 rounded-2xl border-4 border-primary bg-background p-4 sm:p-5"
        >
          <p className="text-sm font-semibold">Your message for the other person</p>
          <p className="break-words text-3xl font-bold leading-snug sm:text-5xl">
            {replyText}
          </p>
          <button
            type="button"
            onClick={() => setShowAsText(false)}
            className="inline-flex min-h-12 items-center rounded-xl border border-text/25 bg-surface px-4 py-2 text-sm font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Hide large text
          </button>
        </section>
      )}

      <QuickReplies replies={quickReplies} onChange={setQuickReplies} onSend={sendQuickReply} />

      <CaptionSettingsPanel
        settings={settings}
        forcesOwnContrast={display.forcesOwnContrast}
        onChange={setSettings}
        onReset={() => setSettings(resetCaptionSettings())}
      />

      <ConversationLog
        entries={entries}
        noteSaving={noteState.saving}
        noteMessage={noteState.message}
        onClear={() => {
          setEntries([])
          conversationStart.current = Date.now()
        }}
        onClearSpeaker={who => {
          setEntries(previous => previous.filter(entry => entry.who !== who))
        }}
        onSaveNotes={() => void saveToNotes()}
        onStatus={setActionMessage}
      />

      <p className="text-sm text-muted">
        Voice and speed are remembered on this device. Quick replies are saved on this device only.
      </p>
    </section>
  )
}
