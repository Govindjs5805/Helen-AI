/**
 * Small wrapper around the browser SpeechRecognition API used by live captions
 * and conversation mode. Audio never leaves the browser through Helen AI; in
 * Chrome and Edge the browser vendor's speech service does the recognition.
 */

export type RecognitionStatus = 'idle' | 'starting' | 'listening' | 'restarting' | 'error'

export type RecognitionErrorKind =
  | 'not-allowed'
  | 'service-not-allowed'
  | 'no-speech'
  | 'audio-capture'
  | 'network'
  | 'language-not-supported'
  | 'aborted'
  | 'unknown'

export interface RecognitionError {
  kind: RecognitionErrorKind
  message: string
  action: string
}

export interface RecognitionHandlers {
  onInterim?: (text: string) => void
  onFinal?: (text: string, id: string) => void
  onStatus?: (status: RecognitionStatus) => void
  onError?: (error: RecognitionError) => void
}

export interface CaptionRecognizer {
  start: () => void
  stop: () => void
  pause: () => void
  resume: () => void
  dispose: () => void
  setLanguage: (language: string) => void
}

export const UNSUPPORTED_MESSAGE =
  'Live speech recognition works in Chrome and Edge on desktop and Android. Safari and Firefox are not fully supported.'

const ERROR_COPY: Record<
  Exclude<RecognitionErrorKind, 'aborted'>,
  readonly [message: string, action: string]
> = {
  'not-allowed': [
    'The microphone is blocked, so nothing was heard.',
    'Open the padlock or site-settings icon in the address bar, allow Microphone, then press Start again.',
  ],
  'service-not-allowed': [
    'This browser is not allowed to use its speech service on this page.',
    'Open the address-bar site settings and allow microphone access, or use Chrome or Edge.',
  ],
  'no-speech': [
    'No speech was heard yet.',
    'Keep speaking, or move closer to the microphone.',
  ],
  'audio-capture': [
    'No microphone was found.',
    'Connect a microphone, close any app that is using it, then press Start again.',
  ],
  network: [
    'Speech recognition needs an internet connection.',
    'Check your connection, then press Start again.',
  ],
  'language-not-supported': [
    'This browser cannot recognise the chosen language.',
    'Choose another language, or use Chrome or Edge and try again.',
  ],
  unknown: [
    'Speech recognition stopped unexpectedly.',
    'Press Start again. If it keeps stopping, check the microphone permission.',
  ],
}

interface CaptionSpeechResult {
  readonly isFinal: boolean
  readonly length: number
  [index: number]: { readonly transcript: string }
}

interface CaptionSpeechEvent extends Event {
  readonly resultIndex: number
  readonly results: { readonly length: number; [index: number]: CaptionSpeechResult }
}

interface CaptionSpeechErrorEvent extends Event {
  readonly error: string
}

interface MinimalRecognition {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  onstart: (() => void) | null
  onresult: ((event: CaptionSpeechEvent) => void) | null
  onerror: ((event: CaptionSpeechErrorEvent) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}

type RecognitionConstructor = new () => MinimalRecognition

type SpeechWindow = Window & {
  SpeechRecognition?: RecognitionConstructor
  webkitSpeechRecognition?: RecognitionConstructor
}

interface WakeLockLike {
  request: (type: 'screen') => Promise<{ release: () => Promise<void> }>
}

type WakeLockNavigator = Navigator & { wakeLock?: WakeLockLike }
export function speechRecognitionConstructor(): RecognitionConstructor | null {
  if (typeof window === 'undefined') return null
  const scoped = window as SpeechWindow
  return scoped.SpeechRecognition ?? scoped.webkitSpeechRecognition ?? null
}

export function isSpeechRecognitionSupported(): boolean {
  return speechRecognitionConstructor() !== null
}

const RESTART_DELAY_MS = 300
const RESTART_WINDOW_MS = 30_000
const MAX_FAILED_RESTARTS = 5
const HEALTHY_SESSION_MS = 1200
const RECENT_FINAL_LIMIT = 8

const ERROR_KINDS: readonly RecognitionErrorKind[] = [
  'not-allowed', 'service-not-allowed', 'no-speech', 'audio-capture',
  'network', 'language-not-supported', 'aborted', 'unknown',
]

function toErrorKind(code: string): RecognitionErrorKind {
  return ERROR_KINDS.find(kind => kind === code) ?? 'unknown'
}

export function createCaptionRecognizer(
  options: { language: string; handlers: RecognitionHandlers },
): CaptionRecognizer {
  const handlers = options.handlers
  let language = options.language
  let status: RecognitionStatus = 'idle'
  let shouldListen = false
  let suspended = false
  let disposed = false
  let instance: MinimalRecognition | null = null
  let restartTimer: ReturnType<typeof setTimeout> | null = null
  let wakeLock: { release: () => Promise<void> } | null = null
  let failedRestarts: number[] = []
  let recentFinals: string[] = []
  let finalCount = 0
  let startedAt = 0
  let heardSomething = false

  function emitStatus(next: RecognitionStatus): void {
    if (status === next) return
    status = next
    handlers.onStatus?.(next)
  }

  function emitError(kind: Exclude<RecognitionErrorKind, 'aborted'>): void {
    const [message, action] = ERROR_COPY[kind]
    handlers.onError?.({ kind, message, action })
  }

  function clearRestartTimer(): void {
    if (restartTimer !== null) {
      clearTimeout(restartTimer)
      restartTimer = null
    }
  }

  async function acquireWakeLock(): Promise<void> {
    const scoped = navigator as WakeLockNavigator
    if (!scoped.wakeLock || wakeLock) return
    try {
      wakeLock = await scoped.wakeLock.request('screen')
    } catch {
      wakeLock = null
    }
  }

  function releaseWakeLock(): void {
    const current = wakeLock
    wakeLock = null
    if (current) void current.release().catch(() => undefined)
  }

  function handleVisibilityChange(): void {
    if (document.visibilityState === 'hidden') releaseWakeLock()
    else if (shouldListen && !suspended) void acquireWakeLock()
  }

  function handleResult(event: CaptionSpeechEvent): void {
    const { results, resultIndex } = event
    let interim = ''
    for (let index = resultIndex; index < results.length; index += 1) {
      const result = results[index]
      const text = result?.[0]?.transcript ?? ''
      if (!text.trim()) continue
      heardSomething = true
      if (!result.isFinal) {
        interim += ` ${text}`
        continue
      }
      const key = text.trim().toLowerCase()
      if (recentFinals.includes(key)) continue
      recentFinals.push(key)
      if (recentFinals.length > RECENT_FINAL_LIMIT) recentFinals.shift()
      finalCount += 1
      handlers.onFinal?.(text.trim(), `speech-${finalCount}`)
    }
    if (interim.trim()) handlers.onInterim?.(interim.trim())
  }

  function handleError(event: CaptionSpeechErrorEvent): void {
    const kind = toErrorKind(event.error)
    if (kind === 'aborted' || kind === 'no-speech') return
    shouldListen = false
    clearRestartTimer()
    releaseWakeLock()
    emitError(kind)
    emitStatus('error')
  }

  function scheduleRestart(failed: boolean): void {
    const now = Date.now()
    failedRestarts = failedRestarts.filter(time => now - time < RESTART_WINDOW_MS)
    if (failed) {
      failedRestarts.push(now)
      if (failedRestarts.length >= MAX_FAILED_RESTARTS) {
        shouldListen = false
        releaseWakeLock()
        handlers.onError?.({
          kind: 'unknown',
          message: 'Speech recognition kept failing to restart.',
          action: 'Reload the page, check the microphone permission, then press Start again.',
        })
        emitStatus('error')
        return
      }
    }
    const attempt = Math.max(0, failedRestarts.length - 1)
    const delay = failed
      ? Math.min(RESTART_DELAY_MS * 2 ** Math.min(attempt, 3), 2_400)
      : RESTART_DELAY_MS
    emitStatus('restarting')
    clearRestartTimer()
    restartTimer = setTimeout(() => {
      restartTimer = null
      begin()
    }, delay)
  }

  function begin(): void {
    if (disposed || !shouldListen || suspended || instance) return
    const Constructor = speechRecognitionConstructor()
    if (!Constructor) {
      shouldListen = false
      emitError('unknown')
      emitStatus('error')
      return
    }
    const recognition = new Constructor()
    recognition.lang = language
    recognition.continuous = true
    recognition.interimResults = true
    recognition.onstart = () => {
      startedAt = Date.now()
      heardSomething = false
      emitStatus('listening')
      void acquireWakeLock()
    }
    recognition.onresult = handleResult
    recognition.onerror = handleError
    recognition.onend = () => {
      if (instance !== recognition) return
      instance = null
      if (!shouldListen || suspended || disposed) {
        releaseWakeLock()
        if (status !== 'error') emitStatus('idle')
        return
      }
      const livedFor = Date.now() - startedAt
      scheduleRestart(!heardSomething && livedFor < HEALTHY_SESSION_MS)
    }
    instance = recognition
    try {
      recognition.start()
    } catch {
      if (instance === recognition) instance = null
      scheduleRestart(true)
    }
  }

  function start(): void {
    if (disposed) return
    shouldListen = true
    suspended = false
    failedRestarts = []
    recentFinals = []
    clearRestartTimer()
    const current = instance
    instance = null
    current?.abort()
    emitStatus('starting')
    begin()
  }

  function halt(): void {
    clearRestartTimer()
    const current = instance
    instance = null
    current?.abort()
    releaseWakeLock()
  }

  function stop(): void {
    shouldListen = false
    suspended = false
    halt()
    emitStatus('idle')
  }

  function pause(): void {
    suspended = true
    halt()
    emitStatus('idle')
  }

  function resume(): void {
    if (disposed || !shouldListen || !suspended) return
    suspended = false
    emitStatus('starting')
    begin()
  }

  function dispose(): void {
    disposed = true
    stop()
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }

  return {
    start,
    stop,
    pause,
    resume,
    dispose,
    setLanguage: (next: string) => {
      if (next === language) return
      language = next
      if (shouldListen && !suspended) {
        clearRestartTimer()
        const current = instance
        instance = null
        current?.abort()
        begin()
      }
    },
  }
}
