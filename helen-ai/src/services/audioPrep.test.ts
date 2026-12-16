import { describe, expect, it } from 'vitest'
import {
  MAX_VIDEO_BYTES,
  buildSection,
  encodeWav16,
  hasMoreAudio,
  sectionCount,
  sliceSection,
  validateMediaFile,
  type PreparedAudio,
} from '@/services/audioPrep'

function ascii(buffer: ArrayBuffer, offset: number, length: number): string {
  return String.fromCharCode(...new Uint8Array(buffer.slice(offset, offset + length)))
}

describe('encodeWav16', () => {
  it('writes a valid mono 16 kHz WAV header', async () => {
    const blob = encodeWav16(new Float32Array([0, 0.5, -0.5]), 16_000)
    const buffer = await blob.arrayBuffer()
    const view = new DataView(buffer)

    expect(ascii(buffer, 0, 4)).toBe('RIFF')
    expect(ascii(buffer, 8, 4)).toBe('WAVE')
    expect(ascii(buffer, 12, 4)).toBe('fmt ')
    expect(ascii(buffer, 36, 4)).toBe('data')
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint16(34, true)).toBe(16)
  })

  it('writes byte counts that match the samples', async () => {
    const samples = new Float32Array(100)
    const buffer = await encodeWav16(samples).arrayBuffer()
    const view = new DataView(buffer)

    expect(buffer.byteLength).toBe(44 + samples.length * 2)
    expect(view.getUint32(40, true)).toBe(samples.length * 2)
    expect(view.getUint32(4, true)).toBe(buffer.byteLength - 8)
  })

  it('clamps samples outside the audio range', async () => {
    const buffer = await encodeWav16(new Float32Array([2, -2])).arrayBuffer()
    const view = new DataView(buffer)

    expect(view.getInt16(44, true)).toBe(32_767)
    expect(view.getInt16(46, true)).toBe(-32_768)
  })
})

describe('sliceSection', () => {
  const samples = new Float32Array(16_000 * 10)

  it('returns a full section from the start', () => {
    expect(sliceSection(samples, 16_000, 0, 5).length).toBe(16_000 * 5)
  })

  it('returns a full later section', () => {
    expect(sliceSection(samples, 16_000, 5, 5).length).toBe(16_000 * 5)
  })

  it('returns only what remains near the end', () => {
    expect(sliceSection(samples, 16_000, 8, 5).length).toBe(16_000 * 2)
  })

  it('clamps negative start times to the beginning', () => {
    expect(sliceSection(samples, 16_000, -3, 5).length).toBe(16_000 * 5)
  })

  it('returns empty data past the end', () => {
    expect(sliceSection(samples, 16_000, 12, 5).length).toBe(0)
  })
})

describe('sectionCount', () => {
  it('rounds partial sections up', () => {
    expect(sectionCount(0)).toBe(0)
    expect(sectionCount(300)).toBe(1)
    expect(sectionCount(301)).toBe(2)
    expect(sectionCount(10 * 60)).toBe(2)
  })
})

describe('validateMediaFile', () => {
  it('rejects unsupported file types', () => {
    const file = new File([new Uint8Array(10)], 'notes.txt', { type: 'text/plain' })
    expect(validateMediaFile(file)).toContain('audio or video')
  })

  it('rejects videos larger than 300 MB', () => {
    const file = new File([new Uint8Array(1)], 'lecture.mp4', { type: 'video/mp4' })
    Object.defineProperty(file, 'size', { value: MAX_VIDEO_BYTES + 1 })
    expect(validateMediaFile(file)).toContain('300 MB')
  })

  it('accepts a normal audio file', () => {
    const file = new File([new Uint8Array(10)], 'talk.mp3', { type: 'audio/mpeg' })
    expect(validateMediaFile(file)).toBeNull()
  })
})

describe('buildSection', () => {
  it('keeps the original audio when decoding fell back to upload', () => {
    const file = new File([new Uint8Array(10)], 'talk.mp3', { type: 'audio/mpeg' })
    const prepared: PreparedAudio = {
      samples: null,
      sampleRate: 16_000,
      durationSeconds: 42,
      isVideo: false,
      isFallback: true,
    }
    const section = buildSection(prepared, file, 600)

    expect(section.startSeconds).toBe(0)
    expect(section.durationSeconds).toBe(42)
    expect(section.filename).toBe('talk.mp3')
    expect(section.isFallback).toBe(true)
    expect(hasMoreAudio(prepared, section)).toBe(false)
  })
})
