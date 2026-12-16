import { useEffect, useRef, useState } from 'react'
import {
  appendFinalLine,
  createCaptionState,
  findKeywordMatches,
  matchedKeywords,
  setInterimCaption,
  type CaptionLine,
  type CaptionState,
} from '@/services/captionBuffer'
import {
  createCaptionRecognizer,
  type CaptionRecognizer,
  type RecognitionError,
  type RecognitionStatus,
} from '@/services/speechRecognition'
import { useDisplayPreferences } from './useDisplayPreferences'

export interface KeywordAlert {
  id: string
  keyword: string
  text: string
  lineId: string
  at: number
}

interface CaptionSessionOptions {
  language: string
  keywords: readonly string[]
  keywordAlert: boolean
  onFinalLine?: (line: CaptionLine) => void
}

export interface CaptionSession {
  lines: CaptionLine[]
  interim: string
  status: RecognitionStatus
  error: RecognitionError | null
  paused: boolean
  alerts: KeywordAlert[]
  activeAlert: KeywordAlert | null
  start: () => void
  stop: () => void
  pause: () => void
  resume: () => void
  clear: () => void
  clearLines: () => void
  dismissAlert: () => void
}

let alertCounter = 0

/**
 * Shared state and lifecycle for live captions and conversation mode. The
 * browser does the listening; this hook only holds finished lines in memory.
 */
export function useCaptionSession(options: CaptionSessionOptions): CaptionSession {
  const [state, setState] = useState<CaptionState>(createCaptionState)
  const [status, setStatus] = useState<RecognitionStatus>('idle')
  const [error, setError] = useState<RecognitionError | null>(null)
  const [paused, setPaused] = useState(false)
  const [alerts, setAlerts] = useState<KeywordAlert[]>([])
  const [activeAlert, setActiveAlert] = useState<KeywordAlert | null>(null)

  const display = useDisplayPreferences()
  const recognizerRef = useRef<CaptionRecognizer | null>(null)
  const startedAtRef = useRef(0)
  const stateRef = useRef(state)
  const optionsRef = useRef(options)
  const displayRef = useRef(display)
  const onFinalLineRef = useRef(options.onFinalLine)

  stateRef.current = state
  optionsRef.current = options
  displayRef.current = display
  onFinalLineRef.current = options.onFinalLine

  function raiseAlert(text: string, lineId: string) {
    const settings = optionsRef.current
    if (!settings.keywordAlert) return
    const found = matchedKeywords(findKeywordMatches(text, settings.keywords))
    if (found.length === 0) return
    alertCounter += 1
    const alert: KeywordAlert = {
      id: `alert-${alertCounter}`,
      keyword: found[0],
      text,
      lineId,
      at: Date.now(),
    }
    setAlerts(previous => [alert, ...previous].slice(0, 20))
    setActiveAlert(alert)
    const flags = displayRef.current
    if (flags.reducedMotion || flags.quietUi) return
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate([80, 60, 80])
      } catch {
        // Vibration is optional; the visible banner still appears.
      }
    }
  }

  function ensureRecognizer(): CaptionRecognizer {
    if (!recognizerRef.current) {
      recognizerRef.current = createCaptionRecognizer({
        language: optionsRef.current.language,
        handlers: {
          onInterim: text => {
            const next = setInterimCaption(stateRef.current, text)
            if (next === stateRef.current) return
            stateRef.current = next
            setState(next)
          },
          onFinal: text => {
            if (startedAtRef.current === 0) startedAtRef.current = Date.now()
            const elapsed = (Date.now() - startedAtRef.current) / 1000
            const next = appendFinalLine(stateRef.current, text, elapsed)
            if (next === stateRef.current) return
            stateRef.current = next
            setState(next)
            const line = next.lines[next.lines.length - 1]
            if (line) {
              onFinalLineRef.current?.(line)
              raiseAlert(line.text, line.id)
            }
          },
          onStatus: nextStatus => setStatus(nextStatus),
          onError: nextError => setError(nextError),
        },
      })
    }
    return recognizerRef.current
  }

  useEffect(() => {
    recognizerRef.current?.setLanguage(options.language)
  }, [options.language])

  useEffect(() => {
    return () => {
      recognizerRef.current?.dispose()
      recognizerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!activeAlert) return
    const timer = setTimeout(() => setActiveAlert(null), 6000)
    return () => clearTimeout(timer)
  }, [activeAlert])

  function start() {
    if (startedAtRef.current === 0) startedAtRef.current = Date.now()
    setError(null)
    setPaused(false)
    ensureRecognizer().start()
  }

  function stop() {
    recognizerRef.current?.stop()
    setPaused(false)
  }

  function pause() {
    if (!recognizerRef.current) return
    recognizerRef.current.pause()
    setPaused(true)
  }

  function resume() {
    if (!recognizerRef.current) return
    recognizerRef.current.resume()
    setPaused(false)
  }

  function clear() {
    recognizerRef.current?.stop()
    setPaused(false)
    setStatus('idle')
    setError(null)
    setAlerts([])
    setActiveAlert(null)
    startedAtRef.current = 0
    const empty = createCaptionState()
    stateRef.current = empty
    setState(empty)
  }

  function clearLines() {
    setAlerts([])
    setActiveAlert(null)
    const empty = createCaptionState()
    stateRef.current = empty
    setState(empty)
  }

  return {
    lines: state.lines,
    interim: state.interim,
    status,
    error,
    paused,
    alerts,
    activeAlert,
    start,
    stop,
    pause,
    resume,
    clear,
    clearLines,
    dismissAlert: () => setActiveAlert(null),
  }
}
