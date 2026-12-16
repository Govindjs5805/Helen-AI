import { describe, expect, it } from 'vitest'
import {
  buildSubtitleCues,
  formatTime,
  toSrt,
  toTxt,
  toVtt,
  transcriptToText,
  type TranscriptSegment,
} from '@/services/subtitles'

const segments: TranscriptSegment[] = [
  { start_seconds: 0, speaker: null, text: 'First line.', is_sound_cue: false },
  { start_seconds: 5, speaker: 'Speaker 1', text: 'Second line.', is_sound_cue: false },
  { start_seconds: 9, speaker: null, text: 'music', is_sound_cue: true },
]

describe('formatTime', () => {
  it('formats SRT timestamps with a comma', () => {
    expect(formatTime(65.5, 'srt')).toBe('00:01:05,500')
  })

  it('formats WebVTT timestamps with a dot', () => {
    expect(formatTime(65.5, 'vtt')).toBe('00:01:05.500')
  })

  it('formats plain-text timestamps as [mm:ss]', () => {
    expect(formatTime(65, 'txt')).toBe('[01:05]')
    expect(formatTime(3_600, 'txt')).toBe('[60:00]')
  })

  it('never returns a negative timestamp', () => {
    expect(formatTime(-5, 'srt')).toBe('00:00:00,000')
  })
})

describe('buildSubtitleCues', () => {
  it('ends each cue at the next start time', () => {
    const cues = buildSubtitleCues(segments)
    expect(cues[0]).toEqual({ start: 0, end: 5, text: 'First line.' })
  })

  it('gives the last cue four seconds', () => {
    const cues = buildSubtitleCues([segments[0]])
    expect(cues[0].end).toBe(4)
  })

  it('caps every cue at seven seconds', () => {
    const cues = buildSubtitleCues([
      { start_seconds: 0, speaker: null, text: 'Long gap.', is_sound_cue: false },
      { start_seconds: 20, speaker: null, text: 'Next.', is_sound_cue: false },
    ])
    expect(cues[0].end).toBe(7)
  })

  it('adds speaker labels and brackets sound cues', () => {
    const cues = buildSubtitleCues(segments)
    expect(cues[1].text).toBe('Speaker 1: Second line.')
    expect(cues[2].text).toBe('[music]')
  })
})

describe('subtitle output', () => {
  it('writes numbered SRT blocks', () => {
    const srt = toSrt(segments)
    expect(srt).toContain('1\n00:00:00,000 --> 00:00:05,000\nFirst line.')
    expect(srt).toContain('2\n00:00:05,000 --> 00:00:09,000\nSpeaker 1: Second line.')
  })

  it('starts WebVTT output with a header', () => {
    expect(toVtt(segments).startsWith('WEBVTT\n\n')).toBe(true)
    expect(toVtt(segments)).toContain('00:00:05.000 --> 00:00:09.000')
  })

  it('writes bracketed plain-text timestamps', () => {
    expect(toTxt(segments)).toContain('[00:05] Speaker 1: Second line.')
  })

  it('includes the summary and key points in the copied text', () => {
    const text = transcriptToText({
      language: 'en',
      segments,
      summary: 'A short talk.',
      key_points: ['One point'],
      uncertain: ['A name'],
    })
    expect(text).toContain('[00:00] First line.')
    expect(text).toContain('Summary\nA short talk.')
    expect(text).toContain('- One point')
    expect(text).toContain('- A name')
  })
})
