export interface TranscriptSegment {
  start_seconds: number
  speaker: string | null
  text: string
  is_sound_cue: boolean
}

export interface TranscriptResult {
  language: string
  segments: TranscriptSegment[]
  summary: string
  key_points: string[]
  uncertain: string[]
}

export type TimeStyle = 'srt' | 'vtt' | 'txt'

export interface SubtitleCue {
  start: number
  end: number
  text: string
}

const DEFAULT_CUE_SECONDS = 4
const MAX_CUE_SECONDS = 7

function twoDigits(value: number): string {
  return String(value).padStart(2, '0')
}

/** Format seconds for SRT, WebVTT, or the plain-text [mm:ss] transcript. */
export function formatTime(seconds: number, style: TimeStyle = 'srt'): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  const totalMs = Math.round(safe * 1000)
  const hours = Math.floor(totalMs / 3_600_000)
  const minutes = Math.floor((totalMs % 3_600_000) / 60_000)
  const secs = Math.floor((totalMs % 60_000) / 1000)
  const ms = totalMs % 1000

  if (style === 'txt') {
    const totalMinutes = Math.floor(totalMs / 60_000)
    return `[${twoDigits(totalMinutes)}:${twoDigits(secs)}]`
  }

  const stamp = `${twoDigits(hours)}:${twoDigits(minutes)}:${twoDigits(secs)}`
  return style === 'srt'
    ? `${stamp},${String(ms).padStart(3, '0')}`
    : `${stamp}.${String(ms).padStart(3, '0')}`
}

export function cueText(segment: TranscriptSegment): string {
  const trimmed = segment.text.trim()
  const text = segment.is_sound_cue && !(trimmed.startsWith('[') && trimmed.endsWith(']'))
    ? `[${trimmed}]`
    : trimmed
  return segment.speaker ? `${segment.speaker}: ${text}` : text
}

/**
 * Build subtitle cues. A cue ends at the next cue's start, or four seconds
 * after it starts for the last line. No cue is longer than seven seconds.
 */
export function buildSubtitleCues(segments: readonly TranscriptSegment[]): SubtitleCue[] {
  const ordered = [...segments].sort((a, b) => a.start_seconds - b.start_seconds)
  return ordered.map((segment, index) => {
    const start = Number.isFinite(segment.start_seconds)
      ? Math.max(0, segment.start_seconds)
      : 0
    const next = ordered[index + 1]?.start_seconds
    const naturalEnd = typeof next === 'number' && Number.isFinite(next) && next > start
      ? next
      : start + DEFAULT_CUE_SECONDS
    return {
      start,
      end: Math.min(naturalEnd, start + MAX_CUE_SECONDS),
      text: cueText(segment),
    }
  })
}

export function toSrt(segments: readonly TranscriptSegment[]): string {
  return buildSubtitleCues(segments)
    .map((cue, index) => [
      String(index + 1),
      `${formatTime(cue.start, 'srt')} --> ${formatTime(cue.end, 'srt')}`,
      cue.text,
    ].join('\n'))
    .join('\n\n')
}

export function toVtt(segments: readonly TranscriptSegment[]): string {
  const cues = buildSubtitleCues(segments)
    .map(cue => [
      `${formatTime(cue.start, 'vtt')} --> ${formatTime(cue.end, 'vtt')}`,
      cue.text,
    ].join('\n'))
    .join('\n\n')
  return `WEBVTT\n\n${cues}`
}

export function toTxt(segments: readonly TranscriptSegment[]): string {
  return buildSubtitleCues(segments)
    .map(cue => `${formatTime(cue.start, 'txt')} ${cue.text}`)
    .join('\n')
}

/** A single text version used by Copy and Save to notes. */
export function transcriptToText(result: TranscriptResult): string {
  const parts = [toTxt(result.segments)]
  if (result.summary.trim()) parts.push(`Summary\n${result.summary.trim()}`)
  if (result.key_points.length) {
    parts.push(`Key points\n${result.key_points.map(point => `- ${point}`).join('\n')}`)
  }
  if (result.uncertain.length) {
    parts.push(`Uncertain\n${result.uncertain.map(item => `- ${item}`).join('\n')}`)
  }
  return parts.filter(Boolean).join('\n\n')
}
