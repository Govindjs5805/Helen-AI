import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { useTextToSpeech } from '@/hooks/useTextToSpeech'

/** The passage and playback map the reader handed to speech synthesis. */
export interface SpeechSession {
  segments: string[]
  sentenceIndexes: number[]
  offsets: number[]
  sentences: string[]
  sourceText: string
  startIndex: number
  rate: number
  voice: string
  pauseSeconds: number
}

interface SpeechPlayerValue {
  supported: boolean
  isSpeaking: boolean
  isPaused: boolean
  activeSegment: number
  activeCharacter: number
  session: SpeechSession | null
  play: (session: SpeechSession) => void
  pause: () => void
  resume: () => void
  stop: () => void
  clear: () => void
}

const SpeechPlayerContext = createContext<SpeechPlayerValue | null>(null)

// Callers pass their own rate/voice when they start speech, so the provider
// keeps an empty, stable default instead of creating one on every render.
const SHARED_DEFAULT_OPTIONS = {}


/**
 * Keeps one speech-synthesis run alive above the router so read-aloud
 * continues when the student opens another page. Pages call `play`, and the
 * mini-player calls the shared pause, resume, and stop controls.
 */
export function SpeechPlayerProvider({ children }: { children: ReactNode }) {
  const speech = useTextToSpeech(SHARED_DEFAULT_OPTIONS)
  const [session, setSession] = useState<SpeechSession | null>(null)

  const play = useCallback(
    (next: SpeechSession) => {
      if (!next.segments.length) return
      setSession(next)
      speech.speakSegments(next.segments, {
        rate: next.rate,
        voice: next.voice,
        pauseSeconds: next.pauseSeconds,
      })
    },
    [speech.speakSegments]
  )

  const stop = useCallback(() => {
    speech.stop()
    setSession(current => (current ? { ...current, startIndex: 0 } : null))
  }, [speech.stop])

  const clear = useCallback(() => {
    speech.stop()
    setSession(null)
  }, [speech.stop])

  const value = useMemo<SpeechPlayerValue>(
    () => ({
      supported: speech.supported,
      isSpeaking: speech.isSpeaking,
      isPaused: speech.isPaused,
      activeSegment: speech.activeSegment,
      activeCharacter: speech.activeCharacter,
      session,
      play,
      pause: speech.pause,
      resume: speech.resume,
      stop,
      clear,
    }),
    [
      speech.supported,
      speech.isSpeaking,
      speech.isPaused,
      speech.activeSegment,
      speech.activeCharacter,
      speech.pause,
      speech.resume,
      session,
      play,
      stop,
      clear,
    ]
  )

  return <SpeechPlayerContext.Provider value={value}>{children}</SpeechPlayerContext.Provider>
}

export function useSpeechPlayer(): SpeechPlayerValue {
  const value = useContext(SpeechPlayerContext)
  if (!value) {
    throw new Error('useSpeechPlayer must be used inside SpeechPlayerProvider')
  }
  return value
}
