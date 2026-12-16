export const TARGET_SAMPLE_RATE = 16_000
export const SECTION_SECONDS = 300
export const MAX_VIDEO_BYTES = 300 * 1024 * 1024
export const MAX_FALLBACK_AUDIO_BYTES = 10 * 1024 * 1024

const AUDIO_EXTENSIONS = /\.(wav|mp3|mp4|m4a|aac|ogg|oga|webm|flac)$/i
const VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|webm|mkv|avi)$/i

export interface PreparedAudio {
  samples: Float32Array | null
  sampleRate: number
  durationSeconds: number
  isVideo: boolean
  isFallback: boolean
}

export interface AudioSection {
  blob: Blob
  filename: string
  mimeType: string
  startSeconds: number
  durationSeconds: number
  isFallback: boolean
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index))
  }
}

/** Encode mono float samples as a 16-bit PCM WAV file. */
export function encodeWav16(samples: Float32Array, sampleRate = TARGET_SAMPLE_RATE): Blob {
  const bytesPerSample = 2
  const dataSize = samples.length * bytesPerSample
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  writeAscii(view, 0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeAscii(view, 8, 'WAVE')
  writeAscii(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * bytesPerSample, true)
  view.setUint16(32, bytesPerSample, true)
  view.setUint16(34, 16, true)
  writeAscii(view, 36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let index = 0; index < samples.length; index += 1, offset += bytesPerSample) {
    const sample = Math.max(-1, Math.min(1, samples[index]))
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

/** Take up to one section of samples, starting at startSeconds. */
export function sliceSection(
  samples: Float32Array,
  sampleRate: number,
  startSeconds: number,
  sectionSeconds = SECTION_SECONDS,
): Float32Array {
  if (sampleRate <= 0 || samples.length === 0 || sectionSeconds <= 0) {
    return new Float32Array(0)
  }
  const start = Math.max(0, Math.floor(startSeconds * sampleRate))
  const end = Math.min(
    samples.length,
    start + Math.floor(sectionSeconds * sampleRate),
  )
  return start >= samples.length ? new Float32Array(0) : samples.slice(start, end)
}

export function sectionCount(durationSeconds: number, sectionSeconds = SECTION_SECONDS): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || sectionSeconds <= 0) return 0
  return Math.ceil(durationSeconds / sectionSeconds)
}

export function isVideoFile(file: File): boolean {
  return file.type.startsWith('video/') || VIDEO_EXTENSIONS.test(file.name)
}

export function isAudioFile(file: File): boolean {
  return file.type.startsWith('audio/') || AUDIO_EXTENSIONS.test(file.name)
}

/** Return a plain-language problem, or null when the file can be used. */
export function validateMediaFile(file: File): string | null {
  if (!isAudioFile(file) && !isVideoFile(file)) {
    return 'Choose an audio or video file, such as WAV, MP3, M4A, OGG, WebM, FLAC, MP4, or MOV.'
  }
  if (isVideoFile(file) && file.size > MAX_VIDEO_BYTES) {
    return 'That video is larger than 300 MB. Choose a shorter video and try again.'
  }
  return null
}

type AudioContextConstructor = new () => AudioContext

async function decodeToMono(file: File): Promise<{
  samples: Float32Array
  sampleRate: number
  durationSeconds: number
}> {
  const audioWindow = window as Window & { webkitAudioContext?: AudioContextConstructor }
  const AudioContextClass = window.AudioContext
    ?? audioWindow.webkitAudioContext
  if (!AudioContextClass) {
    throw new Error('This browser cannot prepare audio. Try Chrome, Edge, Firefox, or Safari.')
  }

  const context = new AudioContextClass()
  try {
    const encoded = await file.arrayBuffer()
    const decoded = await context.decodeAudioData(encoded.slice(0))
    const length = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE))
    const offline = new OfflineAudioContext(1, length, TARGET_SAMPLE_RATE)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start()
    const rendered = await offline.startRendering()
    return {
      samples: rendered.getChannelData(0).slice(),
      sampleRate: rendered.sampleRate,
      durationSeconds: decoded.duration,
    }
  } finally {
    await context.close().catch(() => undefined)
  }
}

async function probeDuration(file: File): Promise<number> {
  if (typeof document === 'undefined') return 0
  return new Promise(resolve => {
    const url = URL.createObjectURL(file)
    const media = document.createElement('audio')
    let settled = false
    const finish = (value: number) => {
      if (settled) return
      settled = true
      URL.revokeObjectURL(url)
      resolve(Number.isFinite(value) && value > 0 ? value : 0)
    }
    media.preload = 'metadata'
    media.onloadedmetadata = () => finish(media.duration)
    media.onerror = () => finish(0)
    media.src = url
  })
}

/**
 * Decode a recording into mono 16 kHz samples. If the browser cannot decode
 * an audio file that is already small enough, fall back to sending the
 * original audio as one section instead of blocking the student.
 */
export async function prepareAudio(file: File): Promise<PreparedAudio> {
  const isVideo = isVideoFile(file)
  if (isVideo && file.size > MAX_VIDEO_BYTES) {
    throw new Error('That video is larger than 300 MB. Choose a shorter video and try again.')
  }

  try {
    const decoded = await decodeToMono(file)
    return { ...decoded, isVideo, isFallback: false }
  } catch {
    if (!isVideo && file.size <= MAX_FALLBACK_AUDIO_BYTES) {
      const durationSeconds = await probeDuration(file)
      return {
        samples: null,
        sampleRate: TARGET_SAMPLE_RATE,
        durationSeconds,
        isVideo: false,
        isFallback: true,
      }
    }
    throw new Error(
      isVideo
        ? 'This video could not be read in your browser. Try a shorter video or convert it to an audio file first.'
        : 'This recording could not be read in your browser. Try a shorter audio file.',
    )
  }
}

export function buildSection(
  prepared: PreparedAudio,
  file: File,
  startSeconds: number,
): AudioSection {
  if (prepared.isFallback || !prepared.samples) {
    return {
      blob: file,
      filename: file.name,
      mimeType: file.type || 'audio/mpeg',
      startSeconds: 0,
      durationSeconds: prepared.durationSeconds,
      isFallback: true,
    }
  }

  const start = Math.max(0, Math.floor(startSeconds))
  const samples = sliceSection(prepared.samples, prepared.sampleRate, start)
  const base = file.name.replace(/\.[^.]+$/, '') || 'recording'
  return {
    blob: encodeWav16(samples, prepared.sampleRate),
    filename: `${base}-${Math.floor(start / 60)}m.wav`,
    mimeType: 'audio/wav',
    startSeconds: start,
    durationSeconds: samples.length / prepared.sampleRate,
    isFallback: false,
  }
}

export function hasMoreAudio(prepared: PreparedAudio, section: AudioSection): boolean {
  if (prepared.isFallback || prepared.samples === null) return false
  return section.startSeconds + section.durationSeconds < prepared.durationSeconds - 0.5
}
