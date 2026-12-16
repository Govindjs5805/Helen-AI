import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react'
import { useReducedMotion } from 'framer-motion'
import { TranscribeResults, type TranscriptEntry } from '@/components/transcribe/TranscribeResults'
import { TranscribeSourcePanel } from '@/components/transcribe/TranscribeSourcePanel'
import {
  isTranscriptResult,
  messageForStatus,
  transcribeRequest,
} from '@/components/transcribe/transcribeApi'
import {
  loadTranscriptSettings,
  saveTranscriptSettings,
  type TranscriptDisplaySettings,
} from '@/components/transcribe/TranscriptSettings'
import { useAuth } from '@/context/AuthContext'
import {
  buildSection,
  hasMoreAudio,
  prepareAudio,
  validateMediaFile,
  type PreparedAudio,
} from '@/services/audioPrep'
import { supabase } from '@/services/supabase'
import { formatTime, transcriptToText, type TranscriptSegment } from '@/services/subtitles'
import { readTranscript, transcriptCacheKey, writeTranscript } from '@/services/transcriptCache'

export function TranscribeMedia() {
  const { session } = useAuth()
  const reducedMotion = useReducedMotion() ?? false
  const [file, setFile] = useState<File | null>(null)
  const [prepared, setPrepared] = useState<PreparedAudio | null>(null)
  const [objectUrl, setObjectUrl] = useState('')
  const [language, setLanguage] = useState('auto')
  const [startMinute, setStartMinute] = useState('0')
  const [entries, setEntries] = useState<TranscriptEntry[]>([])
  const [requestsUsed, setRequestsUsed] = useState(0)
  const [busy, setBusy] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [currentTime, setCurrentTime] = useState(0)
  const [settings, setSettings] = useState<TranscriptDisplaySettings>(() => loadTranscriptSettings())
  const [noteState, setNoteState] = useState({ saving: false, message: '' })
  const mediaRef = useRef<HTMLMediaElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [objectUrl])
  useEffect(() => () => abortRef.current?.abort(), [])
  useEffect(() => { saveTranscriptSettings(settings) }, [settings])

  const registerMedia = useCallback((element: HTMLMediaElement | null) => {
    mediaRef.current = element
  }, [])

  const allSegments = useMemo<TranscriptSegment[]>(
    () => entries.flatMap(entry => entry.result.segments).sort((a, b) => a.start_seconds - b.start_seconds),
    [entries],
  )
  const fullText = useMemo(
    () => entries.map((entry, index) =>
      `Part ${index + 1} (from ${formatTime(entry.section.startSeconds, 'txt')})\n\n${transcriptToText(entry.result)}`
    ).join('\n\n'),
    [entries],
  )
  const lastEntry = entries[entries.length - 1]
  const moreRemaining = prepared !== null && lastEntry !== undefined && hasMoreAudio(prepared, lastEntry.section)

  function resetResults() {
    setEntries([])
    setRequestsUsed(0)
    setCurrentTime(0)
    setError('')
    setStatus('')
    setProgress(0)
    setNoteState({ saving: false, message: '' })
  }

  async function loadFile(selected: File) {
    abortRef.current?.abort()
    const problem = validateMediaFile(selected)
    if (problem) {
      setFile(null)
      setPrepared(null)
      setObjectUrl('')
      resetResults()
      setError(problem)
      return
    }
    resetResults()
    setFile(selected)
    setPrepared(null)
    setPreparing(true)
    setStatus(`Preparing ${selected.name}…`)
    try {
      const nextPrepared = await prepareAudio(selected)
      setPrepared(nextPrepared)
      setObjectUrl(URL.createObjectURL(selected))
      setStartMinute('0')
      setStatus(nextPrepared.isFallback
        ? 'This file could not be split in your browser, so it will be sent as one file from the beginning.'
        : 'Ready. Each request covers up to 5 minutes.')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'This recording could not be prepared.')
      setStatus('')
    } finally {
      setPreparing(false)
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0]
    event.target.value = ''
    if (selected) void loadFile(selected)
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    if (busy || preparing) return
    const dropped = event.dataTransfer.files?.[0]
    if (dropped) void loadFile(dropped)
  }

  async function createTranscript(startOverride?: number) {
    if (!file || !prepared) {
      setError('Choose an audio or video file first.')
      return
    }
    if (prepared.isFallback && entries.length > 0) {
      setError('This file can only be transcribed once from the beginning.')
      return
    }
    const requested = prepared.isFallback
      ? 0
      : startOverride ?? Math.max(0, Math.round(Number(startMinute) * 60))
    if (!Number.isFinite(requested)) {
      setError('Enter a start minute as a number, such as 0 or 12.')
      return
    }
    if (!prepared.isFallback && requested >= prepared.durationSeconds) {
      setError('That start time is past the end of the recording. Choose an earlier minute.')
      return
    }
    const section = buildSection(prepared, file, requested)
    if (!section.isFallback && section.durationSeconds <= 0) {
      setError('There is no audio left to transcribe from that point. Choose an earlier minute.')
      return
    }

    const controller = new AbortController()
    abortRef.current = controller
    setBusy(true)
    setError('')
    setProgress(10)
    setStatus('Checking this device for a saved transcript…')
    try {
      const cacheKey = await transcriptCacheKey({
        name: file.name,
        size: file.size,
        lastModified: file.lastModified,
        startSeconds: section.startSeconds,
        language,
      })
      const cached = readTranscript(cacheKey)
      if (cached) {
        if (entries.some(entry => entry.section.startSeconds === section.startSeconds)) {
          setProgress(100)
          setStatus('This part is already in your transcript. No new request was used.')
          return
        }
        setEntries(previous => [...previous, { section, result: cached.result }])
        setProgress(100)
        setStatus('Loaded this part from this device. No new request was used.')
        return
      }

      const body = new FormData()
      body.set('file', section.blob, section.filename)
      body.set('language', language)
      body.set('start_offset_seconds', String(section.startSeconds))
      setProgress(35)
      setStatus('Sending this part for transcription. A 5-minute part can take a moment…')

      const response = await transcribeRequest(body, controller.signal)
      setProgress(85)
      const payload: unknown = await response.json().catch(() => null)
      if (!response.ok) {
        setProgress(0)
        setStatus('')
        setError(messageForStatus(response.status, payload))
        return
      }
      if (!isTranscriptResult(payload)) {
        setProgress(0)
        setStatus('')
        setError('The transcript came back in an unexpected format. Please try again.')
        return
      }

      setEntries(previous => [...previous, { section, result: payload }])
      writeTranscript(cacheKey, payload)
      setRequestsUsed(count => count + 1)
      setProgress(100)
      setStatus(`Part ${entries.length + 1} is ready.`)
    } catch (caught) {
      setProgress(0)
      if (controller.signal.aborted) {
        setStatus('Cancelled. No transcript was added.')
        setError('')
      } else {
        setStatus('')
        setError(caught instanceof Error ? caught.message : 'The recording could not be transcribed. Please try again.')
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null
      setBusy(false)
    }
  }

  function transcribeNext() {
    if (!lastEntry) return
    const nextSeconds = lastEntry.section.startSeconds + lastEntry.section.durationSeconds
    setStartMinute(String(Math.ceil(nextSeconds / 60)))
    void createTranscript(nextSeconds)
  }

  function seek(seconds: number) {
    const media = mediaRef.current
    if (!media) return
    media.currentTime = Math.max(0, seconds)
    setCurrentTime(media.currentTime)
    void media.play().catch(() => undefined)
  }

  async function saveToNotes() {
    if (!session?.user.id) {
      setNoteState({ saving: false, message: 'Sign in again to save your transcript to notes.' })
      return
    }
    if (!file || entries.length === 0) return
    setNoteState({ saving: true, message: '' })
    const now = new Date().toISOString()
    const { error: saveError } = await supabase.from('student_notes').insert({
      id: crypto.randomUUID(),
      student_id: session.user.id,
      title: `Transcript: ${file.name}`.slice(0, 180),
      content: fullText,
      created_at: now,
      updated_at: now,
    })
    const message = saveError
      ? 'Your transcript could not be saved to notes. Check your connection and try again.'
      : 'Saved to your notes privately.'
    setNoteState({ saving: false, message })
    setStatus(message)
  }

  function clearAll() {
    abortRef.current?.abort()
    setFile(null)
    setPrepared(null)
    setObjectUrl('')
    setStartMinute('0')
    resetResults()
  }

  function retry() {
    if (!file) return
    if (prepared) void createTranscript()
    else void loadFile(file)
  }

  return (
    <section className="mx-auto w-full max-w-4xl space-y-6 text-text">
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted">Hearing support</p>
        <h1 className="font-heading text-3xl font-bold sm:text-4xl">Audio and video to text</h1>
        <p className="max-w-2xl text-base text-muted">
          Upload a recording and get a searchable transcript with timestamps, sound cues, a summary,
          and subtitle files. Audio is processed in memory and is never saved.
        </p>
      </header>

      <TranscribeSourcePanel
        file={file}
        prepared={prepared}
        preparing={preparing}
        busy={busy}
        language={language}
        startMinute={startMinute}
        entriesCount={entries.length}
        requestsUsed={requestsUsed}
        progress={progress}
        status={status}
        error={error}
        canRetry={file !== null && !busy && !preparing}
        onChooseFile={chooseFile}
        onDrop={handleDrop}
        onSubmit={() => void createTranscript()}
        onLanguageChange={setLanguage}
        onStartMinuteChange={setStartMinute}
        onCancel={() => abortRef.current?.abort()}
        onClear={clearAll}
        onRetry={retry}
      />

      {objectUrl && file && prepared && (
        <TranscribeResults
          file={file}
          objectUrl={objectUrl}
          isVideo={prepared.isVideo}
          entries={entries}
          segments={allSegments}
          text={fullText}
          currentTime={currentTime}
          settings={settings}
          reducedMotion={reducedMotion}
          moreRemaining={moreRemaining}
          busy={busy}
          savingNote={noteState.saving}
          noteMessage={noteState.message}
          onTimeUpdate={setCurrentTime}
          onSettingsChange={setSettings}
          onSeek={seek}
          onTranscribeNext={transcribeNext}
          onSaveToNotes={() => void saveToNotes()}
          onStatus={setStatus}
          registerMedia={registerMedia}
        />
      )}
    </section>
  )
}
