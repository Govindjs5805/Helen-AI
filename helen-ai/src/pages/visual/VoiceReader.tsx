import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useReadingTheme } from '@/context/ReadingThemeContext'
import { useSpeechPlayer } from '@/components/voice/SpeechPlayerContext'
import { ReadAlongSection } from '@/components/voice/ReadAlongSection'
import { SpotlightPanel } from '@/components/voice/SpotlightPanel'
import { SpotlightSettingsPanel } from '@/components/voice/SpotlightSettingsPanel'
import {
  buildSentenceModels,
  useSpotlightSync,
} from '@/components/voice/useSpotlightSync'
import { useForcedContrast } from '@/components/voice/useForcedContrast'
import {
  loadSpotlightSettings,
  saveSpotlightSettings,
} from '@/components/voice/spotlightSettings'

function splitSentences(text: string): string[] {
  // Keep decimal points and version numbers inside one sentence.
  const protectedText = text.replace(/(\d)\.(?=\d)/g, '$1\uE000')
  return (
    protectedText
      .match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g)
      ?.map(part => part.replace(/\uE000/g, '.').trim())
      .filter(Boolean) ?? []
  )
}

const MAX_TEXT_LENGTH = 200_000
const TEXT_INPUT_TYPES = new Set([
  'text',
  'search',
  'url',
  'tel',
  'email',
  'password',
  'number',
  'date',
  'datetime-local',
  'month',
  'time',
  'week',
])

export function VoiceReader() {
  const { preferences } = useReadingTheme()
  const speech = useSpeechPlayer()
  const restored = speech.session
  const [text, setText] = useState(() => restored?.sourceText ?? '')
  const [rate, setRate] = useState(() => restored?.rate ?? preferences.tts.rate)
  const [voice, setVoice] = useState(() => restored?.voice ?? preferences.tts.voice)
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [startIndex, setStartIndex] = useState(() => restored?.startIndex ?? 0)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [settings, setSettings] = useState(loadSpotlightSettings)
  const [playback, setPlayback] = useState<{
    sentenceIndexes: number[]
    offsets: number[]
  }>(() =>
    restored
      ? { sentenceIndexes: restored.sentenceIndexes, offsets: restored.offsets }
      : { sentenceIndexes: [], offsets: [] }
  )
  const fileInput = useRef<HTMLInputElement>(null)
  const readAloudRef = useRef<HTMLButtonElement>(null)
  const forcedContrast = useForcedContrast()

  const sentences = useMemo(() => splitSentences(text), [text])
  const sentenceModels = useMemo(
    () => buildSentenceModels(sentences, settings.groupSize),
    [sentences, settings.groupSize]
  )
  const spotlight = useSpotlightSync({
    models: sentenceModels,
    segmentSentenceIndexes: playback.sentenceIndexes,
    segmentOffsets: playback.offsets,
    activeSegment: speech.activeSegment,
    activeCharacter: speech.activeCharacter,
    isSpeaking: speech.isSpeaking,
    isPaused: speech.isPaused,
    rate,
  })
  const currentIndex =
    speech.activeSegment >= 0
      ? playback.sentenceIndexes[speech.activeSegment] ?? startIndex + speech.activeSegment
      : -1
  const currentSentence = currentIndex >= 0 ? sentences[currentIndex] ?? '' : ''
  const activeSentenceText = spotlight.active
    ? sentences[spotlight.active.sentenceIndex] ?? ''
    : currentSentence
  const showSpotlight =
    settings.zoomEnabled &&
    Boolean(text.trim()) &&
    (speech.isSpeaking || speech.isPaused)
  const wordCount = text.trim() ? text.trim().split(/\s+/).length : 0
  const shownSentences = sentences.length > 400 ? sentences.slice(0, 400) : sentences

  useEffect(() => {
    setRate(preferences.tts.rate)
    setVoice(preferences.tts.voice)
  }, [preferences.tts.rate, preferences.tts.voice])

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    const updateVoices = () => setVoices(window.speechSynthesis.getVoices())
    updateVoices()
    window.speechSynthesis.addEventListener('voiceschanged', updateVoices)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', updateVoices)
  }, [])

  useEffect(() => {
    saveSpotlightSettings(settings)
  }, [settings])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key !== 'z' && event.key !== 'Z') return
      const target = event.target
      if (target instanceof HTMLElement) {
        if (target.isContentEditable) return
        if (target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return
        if (target instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(target.type)) return
      }
      event.preventDefault()
      setSettings(current => ({ ...current, zoomEnabled: !current.zoomEnabled }))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (currentIndex < 0) {
      setStatus('')
      return
    }
    setStatus(`Reading sentence ${currentIndex + 1} of ${sentences.length}.`)
  }, [currentIndex, sentences.length])

  function changeText(value: string) {
    speech.clear()
    setStartIndex(0)
    setPlayback({ sentenceIndexes: [], offsets: [] })
    setText(value)
    setError('')
  }

  function playFrom(index: number, tokenIndex?: number) {
    if (!sentenceModels.length) return
    const next = Math.max(0, Math.min(sentenceModels.length - 1, index))
    const models = sentenceModels.slice(next)
    const segments = models.map(model => model.spoken)
    const offsets = models.map(() => 0)

    if (tokenIndex !== undefined) {
      const token = sentenceModels[next].tokens.find(item => item.tokenIndex === tokenIndex)
      if (token) {
        offsets[0] = token.spokenStart
        segments[0] = sentenceModels[next].spoken.slice(token.spokenStart)
      }
    }

    const playable = models
      .map((model, position) => ({
        sentenceIndex: model.index,
        spoken: segments[position],
        offset: offsets[position],
      }))
      .filter(item => item.spoken.trim())

    if (!playable.length) return
    setStartIndex(playable[0].sentenceIndex)
    setPlayback({
      sentenceIndexes: playable.map(item => item.sentenceIndex),
      offsets: playable.map(item => item.offset),
    })
    speech.play({
      segments: playable.map(item => item.spoken),
      sentenceIndexes: playable.map(item => item.sentenceIndex),
      offsets: playable.map(item => item.offset),
      sentences,
      sourceText: text,
      startIndex: playable[0].sentenceIndex,
      rate,
      voice,
      pauseSeconds: preferences.tts.pause_seconds,
    })
  }

  function toggleSpeech() {
    if (!sentenceModels.length) return
    if (speech.isSpeaking && !speech.isPaused) {
      speech.pause()
      return
    }
    if (speech.isPaused) {
      speech.resume()
      return
    }
    playFrom(startIndex < sentenceModels.length ? startIndex : 0)
  }

  function stop() {
    speech.stop()
    setStartIndex(0)
    setPlayback({ sentenceIndexes: [], offsets: [] })
    setStatus('')
  }

  function previousSentence() {
    const index = currentIndex >= 0 ? currentIndex - 1 : startIndex - 1
    playFrom(index)
  }

  function nextSentence() {
    const index = currentIndex >= 0 ? currentIndex + 1 : startIndex + 1
    playFrom(index)
  }

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0]
    setError('')
    if (!selected) return
    if (selected.size > MAX_TEXT_LENGTH) {
      setError('That file is too large for the reader. Use a file smaller than 200,000 characters.')
      event.target.value = ''
      return
    }
    try {
      const contents = await selected.text()
      if (contents.length > MAX_TEXT_LENGTH) {
        setError('That file is too large for the reader. Use a file smaller than 200,000 characters.')
        return
      }
      changeText(contents)
    } catch {
      setError('That file could not be read. Try a plain-text file.')
    } finally {
      event.target.value = ''
    }
  }

  function clear() {
    stop()
    changeText('')
    if (fileInput.current) fileInput.current.value = ''
  }

  return (
    <section className="mx-auto w-full max-w-4xl space-y-6 text-text">
      <header className="space-y-2 overflow-visible pb-1">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted">Visual support</p>
        <h1 className="overflow-visible pb-1 font-heading text-3xl font-bold leading-tight sm:text-4xl">
          Voice reader
        </h1>
        <p className="max-w-2xl text-base text-muted">
          Paste text or open a plain-text file, then listen one sentence at a time. Nothing is sent
          to a server.
        </p>
      </header>

      {!speech.supported && (
        <p role="alert" className="rounded-xl border border-red-700/50 bg-surface p-4 text-base">
          This browser does not support read-aloud. You can still read and select the text below.
        </p>
      )}

      <div className="space-y-4 rounded-2xl border border-text/20 bg-surface p-5 sm:p-6">
        <label htmlFor="voice-reader-text" className="block space-y-2 text-base font-semibold">
          <span>Text to read</span>
          <textarea
            id="voice-reader-text"
            value={text}
            onChange={event => changeText(event.target.value)}
            rows={9}
            maxLength={MAX_TEXT_LENGTH}
            placeholder="Paste a passage, worksheet, or notes here…"
            className="w-full resize-y rounded-xl border border-text/25 bg-background p-4 text-base font-normal leading-relaxed text-text placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-describedby="voice-reader-count"
          />
          <span id="voice-reader-count" className="block text-sm font-normal text-muted">
            {wordCount.toLocaleString()} {wordCount === 1 ? 'word' : 'words'} ·{' '}
            {sentences.length.toLocaleString()} {sentences.length === 1 ? 'sentence' : 'sentences'}
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-3">
          <label
            htmlFor="voice-reader-file"
            className="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-within:ring-2 focus-within:ring-primary"
          >
            Open a .txt file
          </label>
          <input
            ref={fileInput}
            id="voice-reader-file"
            type="file"
            accept=".txt,text/plain"
            onChange={loadFile}
            className="sr-only"
          />
          <button
            type="button"
            onClick={clear}
            disabled={!text}
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            Clear text
          </button>
        </div>

        {error && (
          <p role="alert" className="rounded-xl border border-red-700/50 bg-background p-4 text-base">
            {error}
          </p>
        )}
      </div>

      {speech.supported && (
        <div className="space-y-4 rounded-2xl border border-primary/40 bg-surface p-5 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <label htmlFor="voice-reader-speed" className="block space-y-2 text-base font-semibold">
              <span>Reading speed: {rate.toFixed(2)}×</span>
              <input
                id="voice-reader-speed"
                type="range"
                min={0.6}
                max={1.6}
                step={0.05}
                value={rate}
                onChange={event => setRate(Number(event.target.value))}
                className="min-h-11 w-full accent-primary"
              />
            </label>
            <label htmlFor="voice-reader-voice" className="block space-y-2 text-base font-semibold">
              <span>Voice</span>
              <select
                id="voice-reader-voice"
                value={voice}
                onChange={event => setVoice(event.target.value)}
                className="min-h-12 w-full rounded-xl border border-text/25 bg-background px-3 py-2 font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="">Device default</option>
                {voices.map(item => (
                  <option key={`${item.name}-${item.lang}`} value={item.name}>
                    {item.name} ({item.lang})
                  </option>
                ))}
              </select>
              {voices.length === 0 && (
                <span className="block text-sm font-normal text-muted">
                  No extra voices were found. Your device default will be used.
                </span>
              )}
            </label>
          </div>

          <p role="status" aria-live="polite" className="sr-only">{status}</p>

          <div className="flex flex-wrap gap-3">
            <button
              ref={readAloudRef}
              type="button"
              onClick={toggleSpeech}
              disabled={!sentences.length}
              className="inline-flex min-h-14 items-center justify-center rounded-xl bg-primary px-6 py-3 text-lg font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              {speech.isSpeaking ? (speech.isPaused ? 'Resume' : 'Pause') : 'Read aloud'}
            </button>
            <button
              type="button"
              onClick={previousSentence}
              disabled={!sentences.length}
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              Previous sentence
            </button>
            <button
              type="button"
              onClick={nextSentence}
              disabled={!sentences.length}
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              Next sentence
            </button>
            <button
              type="button"
              onClick={stop}
              disabled={!speech.isSpeaking && !speech.isPaused}
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            >
              Stop
            </button>
          </div>

          {currentSentence && (
            <div className="rounded-xl border border-primary bg-primary/10 p-4">
              <p className="text-sm font-bold uppercase tracking-wide text-primary">Now reading</p>
              <p className="mt-1 text-lg leading-relaxed">{currentSentence}</p>
            </div>
          )}
        </div>
      )}

      {!speech.supported && sentences.length > 0 && (
        <p className="rounded-xl border border-text/25 bg-surface p-4 text-base text-muted">
          The read-along text below is still available, but the zoom panel needs read-aloud
          support.
        </p>
      )}

      <SpotlightSettingsPanel
        settings={settings}
        font={preferences.font}
        forcedContrast={forcedContrast}
        onChange={setSettings}
      />

      {showSpotlight && (
        <SpotlightPanel
          active={spotlight.active}
          sentenceText={activeSentenceText}
          settings={settings}
          forcedContrast={forcedContrast}
          approximate={spotlight.approximate}
          isPaused={speech.isPaused}
          onPause={speech.pause}
          onResume={speech.resume}
          onStop={() => {
            stop()
            readAloudRef.current?.focus({ preventScroll: true })
          }}
        />
      )}

      {sentenceModels.length > 0 && (
        <ReadAlongSection
          models={sentenceModels}
          active={spotlight.active}
          settings={settings}
          forcedContrast={forcedContrast}
          onStartFromWord={speech.supported ? playFrom : undefined}
        />
      )}

      {sentences.length > 0 && (
        <section aria-labelledby="voice-reader-sentences" className="space-y-3 rounded-2xl border border-text/20 bg-surface p-5 sm:p-6">
          <h2 id="voice-reader-sentences" className="font-heading text-2xl font-bold">
            Sentences
          </h2>
          <p className="text-sm text-muted">
            Choose a sentence to start reading from that point.
          </p>
          <ol className="space-y-2">
            {shownSentences.map((sentence, index) => {
              const isCurrent = index === currentIndex
              return (
                <li key={`${index}-${sentence.slice(0, 24)}`}>
                  <button
                    type="button"
                    onClick={() => playFrom(index)}
                    aria-current={isCurrent ? 'true' : undefined}
                    className={`min-h-12 w-full rounded-xl border p-3 text-left text-base leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      isCurrent
                        ? 'border-primary bg-primary/10 font-semibold'
                        : 'border-text/15 bg-background hover:border-primary/60'
                    }`}
                  >
                    <span className="mr-2 font-bold text-muted">{index + 1}.</span>
                    {sentence}
                    {isCurrent && <span className="ml-2 font-bold text-primary">(now reading)</span>}
                  </button>
                </li>
              )
            })}
          </ol>
          {sentences.length > shownSentences.length && (
            <p className="text-sm text-muted">
              Only the first {shownSentences.length} sentences are listed. “Read aloud” still reads
              the whole text.
            </p>
          )}
        </section>
      )}
    </section>
  )
}
