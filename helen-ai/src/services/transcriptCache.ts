import type { TranscriptResult } from '@/services/subtitles'

export interface TranscriptCacheStorage {
  readonly length: number
  key(index: number): string | null
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface CachedTranscript {
  result: TranscriptResult
  createdAt: number
}

export interface TranscriptCacheInput {
  name: string
  size: number
  lastModified: number
  startSeconds: number
  language: string
}

const PREFIX = 'helen-ai:transcript:'
export const MAX_CACHED_TRANSCRIPTS = 20

function browserStorage(): TranscriptCacheStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

function fallbackHash(text: string): string {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** SHA-256 of the file identity, section start, and language. */
export async function transcriptCacheKey(input: TranscriptCacheInput): Promise<string> {
  const payload = [
    input.name,
    input.size,
    input.lastModified,
    input.startSeconds,
    input.language,
  ].join('|')
  const subtle = globalThis.crypto?.subtle
  if (!subtle) return `${PREFIX}fnv-${fallbackHash(payload)}`
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(payload))
  return `${PREFIX}${hex(new Uint8Array(digest))}`
}

function isTranscriptResult(value: unknown): value is TranscriptResult {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (typeof record.language !== 'string' || typeof record.summary !== 'string') return false
  if (!Array.isArray(record.segments) || !Array.isArray(record.key_points) || !Array.isArray(record.uncertain)) {
    return false
  }
  const segmentsOk = record.segments.every(segment => {
    if (!segment || typeof segment !== 'object') return false
    const item = segment as Record<string, unknown>
    return typeof item.start_seconds === 'number'
      && typeof item.text === 'string'
      && typeof item.is_sound_cue === 'boolean'
      && (item.speaker === null || item.speaker === undefined || typeof item.speaker === 'string')
  })
  return segmentsOk
    && record.key_points.every(point => typeof point === 'string')
    && record.uncertain.every(item => typeof item === 'string')
}

function parseCached(raw: string | null): CachedTranscript | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const record = parsed as Record<string, unknown>
    if (typeof record.createdAt !== 'number' || !isTranscriptResult(record.result)) return null
    return { result: record.result, createdAt: record.createdAt }
  } catch {
    return null
  }
}

export function readTranscript(
  key: string,
  storage: TranscriptCacheStorage | null = browserStorage(),
): CachedTranscript | null {
  if (!storage) return null
  try {
    const cached = parseCached(storage.getItem(key))
    if (!cached) storage.removeItem(key)
    return cached
  } catch {
    return null
  }
}

/** Keep only the 20 newest transcripts, removing the oldest first. */
export function pruneTranscripts(storage: TranscriptCacheStorage | null): void {
  if (!storage) return
  try {
    const entries: Array<{ key: string; createdAt: number }> = []
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (!key || !key.startsWith(PREFIX)) continue
      const cached = parseCached(storage.getItem(key))
      entries.push({ key, createdAt: cached?.createdAt ?? 0 })
    }
    entries.sort((a, b) => b.createdAt - a.createdAt)
    for (const entry of entries.slice(MAX_CACHED_TRANSCRIPTS)) {
      storage.removeItem(entry.key)
    }
  } catch {
    // Storage can be unavailable or full. The transcript still works in memory.
  }
}

export function writeTranscript(
  key: string,
  result: TranscriptResult,
  storage: TranscriptCacheStorage | null = browserStorage(),
  createdAt = Date.now(),
): void {
  if (!storage) return
  try {
    storage.setItem(key, JSON.stringify({ result, createdAt }))
    pruneTranscripts(storage)
  } catch {
    // Ignore quota and privacy-mode failures.
  }
}

export async function getCachedTranscript(
  input: TranscriptCacheInput,
  storage: TranscriptCacheStorage | null = browserStorage(),
): Promise<CachedTranscript | null> {
  return readTranscript(await transcriptCacheKey(input), storage)
}

export async function putCachedTranscript(
  input: TranscriptCacheInput,
  result: TranscriptResult,
  storage: TranscriptCacheStorage | null = browserStorage(),
): Promise<void> {
  writeTranscript(await transcriptCacheKey(input), result, storage)
}
