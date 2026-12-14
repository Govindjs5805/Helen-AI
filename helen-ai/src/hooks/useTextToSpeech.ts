import { useCallback, useEffect, useRef, useState } from 'react'

interface SpeechOptions {
  rate?: number
  voice?: string
  pauseSeconds?: number
}

interface ActiveSpeech {
  id: symbol
  reset: () => void
}

/**
 * The browser has one global speech synthesis queue. Track which hook owns it
 * so a page that unmounts (or React StrictMode's extra effect pass) does not
 * cancel speech another page started.
 */
let activeSpeech: ActiveSpeech | null = null

export function useTextToSpeech(defaultOptions: SpeechOptions = {}) {
  const [supported, setSupported] = useState(false)
  const [isSpeaking, setIsSpeaking] = useState(false)
  const [isPaused, setIsPaused] = useState(false)
  const [activeSegment, setActiveSegment] = useState(-1)
  const [activeCharacter, setActiveCharacter] = useState(-1)
  const runId = useRef(0)
  const pauseTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const instanceId = useRef(Symbol('speech-owner'))

  const reset = useCallback(() => {
    setIsSpeaking(false)
    setIsPaused(false)
    setActiveSegment(-1)
    setActiveCharacter(-1)
  }, [])

  useEffect(() => {
    setSupported(
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      'SpeechSynthesisUtterance' in window
    )
    return () => {
      runId.current += 1
      if (pauseTimer.current) clearTimeout(pauseTimer.current)
      if (activeSpeech?.id === instanceId.current) {
        activeSpeech = null
        window.speechSynthesis?.cancel()
      }
    }
  }, [])

  const stop = useCallback(() => {
    runId.current += 1
    if (pauseTimer.current) clearTimeout(pauseTimer.current)
    if (!activeSpeech || activeSpeech.id === instanceId.current) {
      activeSpeech = null
      window.speechSynthesis?.cancel()
    }
    reset()
  }, [reset])

  const speakSegments = useCallback((segments: string[], options: SpeechOptions = {}) => {
    if (!('speechSynthesis' in window) || !segments.length) return
    runId.current += 1
    const currentRun = runId.current
    if (pauseTimer.current) clearTimeout(pauseTimer.current)

    if (activeSpeech && activeSpeech.id !== instanceId.current) {
      const previous = activeSpeech
      activeSpeech = null
      previous.reset()
    }
    window.speechSynthesis.cancel()
    activeSpeech = { id: instanceId.current, reset }

    setIsSpeaking(true)
    setIsPaused(false)
    const settings = { ...defaultOptions, ...options }

    const speakAt = (index: number) => {
      if (currentRun !== runId.current) return
      if (activeSpeech?.id !== instanceId.current) return
      if (index >= segments.length) {
        if (activeSpeech?.id === instanceId.current) activeSpeech = null
        setIsSpeaking(false)
        setIsPaused(false)
        setActiveSegment(-1)
        setActiveCharacter(-1)
        return
      }

      const utterance = new SpeechSynthesisUtterance(segments[index])
      utterance.rate = settings.rate ?? 1
      if (settings.voice) {
        const voice = window.speechSynthesis.getVoices().find(item => item.name === settings.voice)
        if (voice) utterance.voice = voice
      }
      setActiveSegment(index)
      setActiveCharacter(-1)
      utterance.onboundary = event => setActiveCharacter(event.charIndex)
      utterance.onend = () => {
        const delay = Math.max(0, (settings.pauseSeconds ?? 0) * 1000)
        if (delay) pauseTimer.current = setTimeout(() => speakAt(index + 1), delay)
        else speakAt(index + 1)
      }
      utterance.onerror = event => {
        if (event.error === 'canceled' || event.error === 'interrupted') return
        if (currentRun === runId.current) {
          if (activeSpeech?.id === instanceId.current) activeSpeech = null
          setIsSpeaking(false)
          setIsPaused(false)
          setActiveSegment(-1)
        }
      }
      window.speechSynthesis.speak(utterance)
    }

    speakAt(0)
  }, [defaultOptions, reset])

  const pause = useCallback(() => {
    if (!('speechSynthesis' in window)) return
    if (activeSpeech?.id !== instanceId.current) return
    window.speechSynthesis.pause()
    setIsPaused(true)
  }, [])

  const resume = useCallback(() => {
    if (!('speechSynthesis' in window)) return
    if (activeSpeech?.id !== instanceId.current) return
    window.speechSynthesis.resume()
    setIsPaused(false)
  }, [])

  return { supported, isSpeaking, isPaused, activeSegment, activeCharacter, speakSegments, pause, resume, stop }
}
