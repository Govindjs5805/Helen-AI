import { describe, expect, it } from 'vitest'
import {
  MAX_CACHED_TRANSCRIPTS,
  getCachedTranscript,
  putCachedTranscript,
  readTranscript,
  transcriptCacheKey,
  writeTranscript,
  type TranscriptCacheStorage,
} from '@/services/transcriptCache'
import type { TranscriptResult } from '@/services/subtitles'

class MemoryStorage implements TranscriptCacheStorage {
  private data = new Map<string, string>()

  get length(): number {
    return this.data.size
  }

  key(index: number): string | null {
    return Array.from(this.data.keys())[index] ?? null
  }

  getItem(key: string): string | null {
    return this.data.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }

  removeItem(key: string): void {
    this.data.delete(key)
  }
}

const result: TranscriptResult = {
  language: 'en',
  segments: [
    { start_seconds: 0, speaker: null, text: 'Hello.', is_sound_cue: false },
  ],
  summary: 'A greeting.',
  key_points: ['Greeting'],
  uncertain: [],
}

const input = {
  name: 'lecture.mp3',
  size: 1024,
  lastModified: 1_700_000_000_000,
  startSeconds: 0,
  language: 'en',
}

describe('transcriptCacheKey', () => {
  it('is stable for the same file and section', async () => {
    const first = await transcriptCacheKey(input)
    const second = await transcriptCacheKey({ ...input })
    expect(first).toBe(second)
    expect(first).toMatch(/^helen-ai:transcript:[0-9a-f]+$/)
  })

  it('changes when the language changes', async () => {
    const english = await transcriptCacheKey(input)
    const hindi = await transcriptCacheKey({ ...input, language: 'hi' })
    expect(english).not.toBe(hindi)
  })

  it('changes when the section start changes', async () => {
    const first = await transcriptCacheKey(input)
    const second = await transcriptCacheKey({ ...input, startSeconds: 300 })
    expect(first).not.toBe(second)
  })
})

describe('transcriptCache storage', () => {
  it('reads back what was written', async () => {
    const storage = new MemoryStorage()
    const key = await transcriptCacheKey(input)
    writeTranscript(key, result, storage, 123)

    expect(readTranscript(key, storage)).toEqual({ result, createdAt: 123 })
  })

  it('returns null and removes corrupted entries', async () => {
    const storage = new MemoryStorage()
    const key = await transcriptCacheKey(input)
    storage.setItem(key, '{not json')

    expect(readTranscript(key, storage)).toBeNull()
    expect(storage.getItem(key)).toBeNull()
  })

  it('keeps only the 20 newest transcripts', async () => {
    const storage = new MemoryStorage()
    const keys: string[] = []
    for (let index = 0; index < MAX_CACHED_TRANSCRIPTS + 1; index += 1) {
      const key = await transcriptCacheKey({ ...input, startSeconds: index * 300 })
      keys.push(key)
      writeTranscript(key, result, storage, index)
    }

    expect(storage.length).toBe(MAX_CACHED_TRANSCRIPTS)
    expect(storage.getItem(keys[0])).toBeNull()
    expect(storage.getItem(keys[keys.length - 1])).not.toBeNull()
  })

  it('does not throw when storage is unavailable', async () => {
    const key = await transcriptCacheKey(input)
    expect(() => writeTranscript(key, result, null)).not.toThrow()
    expect(readTranscript(key, null)).toBeNull()
  })

  it('finds a cached section without a new request', async () => {
    const storage = new MemoryStorage()
    await putCachedTranscript(input, result, storage)

    const cached = await getCachedTranscript(input, storage)
    expect(cached?.result).toEqual(result)
  })

  it('misses when the section has not been transcribed', async () => {
    const storage = new MemoryStorage()
    const cached = await getCachedTranscript({ ...input, startSeconds: 300 }, storage)
    expect(cached).toBeNull()
  })
})
