/**
 * Pure helpers for live captions: merge final and interim speech into lines,
 * clean the text locally, find keyword hits, and export plain text.
 * No AI and no React in this file.
 */

export interface CaptionLine {
  id: string
  text: string
  startSeconds: number
}

export interface CaptionState {
  lines: CaptionLine[]
  interim: string
}

export interface KeywordMatch {
  start: number
  end: number
  keyword: string
}

export interface HighlightSegment {
  text: string
  isMatch: boolean
}

export const MAX_CAPTION_HISTORY = 2000
export const PERIOD_WORD_THRESHOLD = 6

const SENTENCE_END = /[.!?…]$/
const WORD_PATTERN = /[\p{L}\p{N}]+/gu

let lineCounter = 0

function nextLineId(): string {
  lineCounter += 1
  return `caption-${lineCounter}`
}

/** Trim, collapse spaces, capitalise, and finish long unpunctuated lines. */
export function cleanCaptionText(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim()
  if (!collapsed) return ''
  const withoutTrailingJoiners = collapsed.replace(/[,;:]+$/, '')
  const capitalised = withoutTrailingJoiners.charAt(0).toUpperCase() + withoutTrailingJoiners.slice(1)
  const words = capitalised.split(' ')
  if (words.length > PERIOD_WORD_THRESHOLD && !SENTENCE_END.test(capitalised)) {
    return `${capitalised}.`
  }
  return capitalised
}

export function createCaptionState(): CaptionState {
  return { lines: [], interim: '' }
}

/** Add a final spoken line. Identical repeats are dropped (Chrome resends them). */
export function appendFinalLine(
  state: CaptionState,
  rawText: string,
  startSeconds: number,
): CaptionState {
  const text = cleanCaptionText(rawText)
  if (!text) return state
  const last = state.lines[state.lines.length - 1]
  if (last && last.text.toLowerCase() === text.toLowerCase()) {
    return { ...state, interim: '' }
  }
  const line: CaptionLine = {
    id: nextLineId(),
    text,
    startSeconds: Math.max(0, Math.round(startSeconds * 100) / 100),
  }
  const lines = [...state.lines, line]
  return {
    lines: lines.length > MAX_CAPTION_HISTORY ? lines.slice(-MAX_CAPTION_HISTORY) : lines,
    interim: '',
  }
}

export function setInterimCaption(state: CaptionState, rawText: string): CaptionState {
  const interim = cleanCaptionText(rawText)
  return interim === state.interim ? state : { ...state, interim }
}

interface Token {
  word: string
  start: number
  end: number
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = []
  for (const match of text.matchAll(WORD_PATTERN)) {
    const start = match.index ?? 0
    tokens.push({
      word: match[0].toLowerCase(),
      start,
      end: start + match[0].length,
    })
  }
  return tokens
}

export function normalizeKeyword(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim()
}

/**
 * Whole-word, case-insensitive keyword search. Punctuation is ignored, so
 * "Anjali," matches "anjali" and multi-word phrases work.
 */
export function findKeywordMatches(
  text: string,
  keywords: readonly string[],
): KeywordMatch[] {
  if (!text || keywords.length === 0) return []
  const haystack = tokenize(text)
  if (haystack.length === 0) return []
  const matches: KeywordMatch[] = []

  for (const raw of keywords) {
    const phrase = normalizeKeyword(raw)
    const needle = tokenize(phrase).map(token => token.word)
    if (needle.length === 0 || needle.length > haystack.length) continue
    for (let index = 0; index + needle.length <= haystack.length; index += 1) {
      let hit = true
      for (let offset = 0; offset < needle.length; offset += 1) {
        if (haystack[index + offset].word !== needle[offset]) {
          hit = false
          break
        }
      }
      if (hit) {
        matches.push({
          start: haystack[index].start,
          end: haystack[index + needle.length - 1].end,
          keyword: phrase,
        })
      }
    }
  }

  matches.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start))
  const merged: KeywordMatch[] = []
  let cursor = -1
  for (const match of matches) {
    if (match.start >= cursor) {
      merged.push(match)
      cursor = match.end
    }
  }
  return merged
}

export function matchedKeywords(matches: readonly KeywordMatch[]): string[] {
  const seen = new Set<string>()
  const words: string[] = []
  for (const match of matches) {
    const key = match.keyword.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    words.push(match.keyword)
  }
  return words
}

export function splitCaptionHighlights(
  text: string,
  matches: readonly KeywordMatch[],
): HighlightSegment[] {
  if (matches.length === 0) return [{ text, isMatch: false }]
  const segments: HighlightSegment[] = []
  let cursor = 0
  for (const match of matches) {
    if (match.start > cursor) {
      segments.push({ text: text.slice(cursor, match.start), isMatch: false })
    }
    segments.push({ text: text.slice(match.start, match.end), isMatch: true })
    cursor = match.end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), isMatch: false })
  return segments
}

/** Elapsed session time as [mm:ss]. */
export function formatCaptionTime(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, seconds) : 0
  const totalSeconds = Math.floor(safe)
  const minutes = Math.floor(totalSeconds / 60)
  const rest = totalSeconds % 60
  return `[${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}]`
}

export function formatCaptionTranscript(lines: readonly CaptionLine[]): string {
  return lines.map(line => `${formatCaptionTime(line.startSeconds)} ${line.text}`).join('\n')
}

export function countWords(text: string): number {
  const matches = text.match(WORD_PATTERN)
  return matches ? matches.length : 0
}

export function countTranscriptWords(state: CaptionState): number {
  const spoken = state.lines.reduce((total, line) => total + countWords(line.text), 0)
  return spoken + countWords(state.interim)
}
