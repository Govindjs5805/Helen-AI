import { isMathToken, speakMathToken } from '@/services/mathSpeech'

export type GroupSize = 1 | 2 | 3 | 'phrase'

export interface ReadAlongToken {
  text: string
  start: number
  end: number
  sentenceIndex: number
  isMath: boolean
}

export interface SpokenToken extends ReadAlongToken {
  spoken: string
  spokenStart: number
  spokenEnd: number
  tokenIndex: number
}

export interface SpokenText {
  spoken: string
  tokens: SpokenToken[]
}

export interface TokenGroup {
  tokens: SpokenToken[]
  text: string
  spoken: string
  spokenStart: number
  spokenEnd: number
  sentenceIndex: number
  firstTokenIndex: number
  lastTokenIndex: number
}

export interface GroupTiming {
  groupIndex: number
  startMs: number
  endMs: number
}

const SENTENCE_END_PATTERN = /[.!?][)"'\]”’]*$/
const OPERATOR_ONLY_PATTERN = /^[()+\-*/^=<>%×÷·−≤≥≠≈√±!]+$/
const NUMERIC_PATTERN = /^[+-]?(?:\d[\d,]*(?:\.\d*)?|\.\d+)(?:[%°!]|[²³])?$/
const VARIABLE_PATTERN = /^[a-zA-Z][²³]?$/
const SYMBOL_PATTERN = /^[π∞½¼¾⅓⅔]+$/
const FRACTION_PATTERN = /^\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?$/
const CLAUSE_END_PATTERN = /[,;:—–]$/

function basicTokens(text: string): ReadAlongToken[] {
  const tokens: ReadAlongToken[] = []
  let sentenceIndex = 0
  for (const match of text.matchAll(/\S+/g)) {
    const value = match[0]
    tokens.push({
      text: value,
      start: match.index,
      end: match.index + value.length,
      sentenceIndex,
      isMath: false,
    })
    if (SENTENCE_END_PATTERN.test(value)) sentenceIndex += 1
  }
  return tokens
}

function bareToken(text: string): string {
  return text
    .replace(/^[("'[\]{}]+/, '')
    .replace(/[)"'\]{}.,;:!?]+$/, '')
}

function isNumericLike(text: string): boolean {
  const bare = bareToken(text)
  return NUMERIC_PATTERN.test(bare) || FRACTION_PATTERN.test(bare) || SYMBOL_PATTERN.test(bare)
}

function isWordOperand(text: string): boolean {
  const bare = bareToken(text)
  return /^[a-zA-Z][a-zA-Z0-9]*$/.test(bare) && !isMathToken(bare)
}

function mathKind(text: string): 'operator' | 'operand' | 'other' {
  if (OPERATOR_ONLY_PATTERN.test(text)) return 'operator'
  const bare = bareToken(text)
  if (!bare) return 'other'
  if (
    NUMERIC_PATTERN.test(bare) ||
    VARIABLE_PATTERN.test(bare) ||
    SYMBOL_PATTERN.test(bare) ||
    isMathToken(bare)
  ) {
    return 'operand'
  }
  return 'other'
}

/** Split words, merging adjacent pieces of one maths expression. */
export function tokenise(text: string): ReadAlongToken[] {
  const basic = basicTokens(text)
  const tokens: ReadAlongToken[] = []
  let index = 0

  while (index < basic.length) {
    const current = basic[index]
    const next = basic[index + 1]
    const currentKind = mathKind(current.text)
    const nextKind = next ? mathKind(next.text) : 'other'
    const startsMath =
      (currentKind === 'operator' && nextKind === 'operand') ||
      (currentKind === 'operand' &&
        (nextKind === 'operator' ||
          (isNumericLike(current.text) && Boolean(next) && isNumericLike(next.text)))) ||
      (currentKind === 'other' && nextKind === 'operator')

    if (!startsMath) {
      const bare = bareToken(current.text)
      tokens.push({
        text: current.text,
        start: current.start,
        end: current.end,
        sentenceIndex: current.sentenceIndex,
        isMath: currentKind !== 'other' && isMathToken(bare),
      })
      index += 1
      continue
    }

    let end = index
    let hasOperator = currentKind === 'operator' || nextKind === 'operator'
    while (end + 1 < basic.length && basic[end + 1].sentenceIndex === current.sentenceIndex) {
      const candidate = basic[end + 1]
      const candidateKind = mathKind(candidate.text)
      const previousKind = mathKind(basic[end].text)
      const canContinue =
        candidateKind === 'operator' ||
        candidateKind === 'operand' ||
        (candidateKind === 'other' && isWordOperand(candidate.text) && previousKind === 'operator')
      if (!canContinue) break
      end += 1
      if (candidateKind === 'operator') hasOperator = true
      if (CLAUSE_END_PATTERN.test(candidate.text)) break
    }

    const canMerge =
      end > index &&
      (hasOperator || basic.slice(index, end + 1).every(token => isNumericLike(token.text)))
    if (canMerge) {
      const first = basic[index]
      const last = basic[end]
      tokens.push({
        text: text.slice(first.start, last.end),
        start: first.start,
        end: last.end,
        sentenceIndex: first.sentenceIndex,
        isMath: true,
      })
      index = end + 1
    } else {
      const bare = bareToken(current.text)
      tokens.push({
        text: current.text,
        start: current.start,
        end: current.end,
        sentenceIndex: current.sentenceIndex,
        isMath: currentKind !== 'other' && isMathToken(bare),
      })
      index += 1
    }
  }

  return tokens
}

/** Build the spoken string and record where every token starts inside it. */
export function buildSpoken(tokens: readonly ReadAlongToken[]): SpokenText {
  let spoken = ''
  const spokenTokens: SpokenToken[] = tokens.map((token, tokenIndex) => {
    const text = (token.isMath ? speakMathToken(token.text) : token.text).trim()
    if (text) {
      if (spoken) spoken += ' '
      const spokenStart = spoken.length
      spoken += text
      return { ...token, spoken: text, spokenStart, spokenEnd: spoken.length, tokenIndex }
    }
    return {
      ...token,
      spoken: '',
      spokenStart: spoken.length,
      spokenEnd: spoken.length,
      tokenIndex,
    }
  })
  return { spoken, tokens: spokenTokens }
}

function makeGroup(tokens: SpokenToken[]): TokenGroup {
  const first = tokens[0]
  const last = tokens[tokens.length - 1]
  return {
    tokens,
    text: tokens.map(token => token.text).join(' '),
    spoken: tokens.map(token => token.spoken).filter(Boolean).join(' '),
    spokenStart: first.spokenStart,
    spokenEnd: last.spokenEnd,
    sentenceIndex: first.sentenceIndex,
    firstTokenIndex: first.tokenIndex,
    lastTokenIndex: last.tokenIndex,
  }
}

/** Group spoken tokens; phrase mode splits clauses and caps groups at five. */
export function groupTokens(
  tokens: readonly SpokenToken[],
  size: GroupSize
): TokenGroup[] {
  const groups: TokenGroup[] = []
  let current: SpokenToken[] = []

  const flush = () => {
    if (current.length) groups.push(makeGroup(current))
    current = []
  }

  for (const token of tokens) {
    if (current.length && current[0].sentenceIndex !== token.sentenceIndex) flush()
    current.push(token)

    if (size === 'phrase') {
      const maxWords = 5
      const endsPhrase = CLAUSE_END_PATTERN.test(token.text) || token.text === '-'
      if (current.length >= maxWords || endsPhrase) flush()
    } else if (current.length >= size) {
      flush()
    }
  }
  flush()
  return groups
}

/** Find the token containing a character index in the spoken string. */
export function charIndexToToken(
  tokens: readonly SpokenToken[],
  charIndex: number
): number {
  if (!tokens.length) return -1
  let low = 0
  let high = tokens.length - 1
  let result = 0
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    if (tokens[middle].spokenStart <= charIndex) {
      result = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return tokens[result].tokenIndex
}

/** Map a SpeechSynthesis boundary charIndex to its spotlight group. */
export function charIndexToGroup(
  groups: readonly TokenGroup[],
  charIndex: number
): number {
  if (!groups.length) return -1
  let low = 0
  let high = groups.length - 1
  let result = 0
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    if (groups[middle].spokenStart <= charIndex) {
      result = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return result
}

/** Find the group that owns a sentence token index. */
export function groupIndexForToken(
  groups: readonly TokenGroup[],
  tokenIndex: number
): number {
  if (!groups.length) return -1
  let low = 0
  let high = groups.length - 1
  let result = 0
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    if (groups[middle].firstTokenIndex <= tokenIndex) {
      result = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return result
}

function wordDurationSeconds(word: string, rate: number): number {
  const safeRate = Math.max(0.1, rate)
  const base = 60 / (150 * safeRate)
  const letters = word.replace(/[^\p{L}\p{N}]/gu, '').length
  const lengthFactor = 0.55 + Math.min(0.9, letters * 0.055)
  return base * lengthFactor
}

function punctuationPauseSeconds(text: string): number {
  if (/[.!?]["')\]]*$/.test(text)) return 0.35
  if (/[,;:]["')\]]*$/.test(text)) return 0.18
  if (/[—–]$/.test(text)) return 0.12
  return 0
}

/** Estimate when each group becomes active without boundary events, in ms. */
export function estimateTimings(
  groups: readonly TokenGroup[],
  rate: number
): GroupTiming[] {
  let elapsedMs = 0
  return groups.map((group, groupIndex) => {
    const words = group.spoken.split(/\s+/).filter(Boolean)
    const speechMs = words.reduce(
      (total, word) => total + wordDurationSeconds(word, rate) * 1000,
      0
    )
    const pauseMs = punctuationPauseSeconds(group.spoken) * 1000
    const startMs = elapsedMs
    elapsedMs += speechMs + pauseMs
    return { groupIndex, startMs, endMs: elapsedMs }
  })
}

/** Current fallback group for an elapsed time, advancing in order. */
export function groupAtElapsed(
  timings: readonly GroupTiming[],
  elapsedMs: number
): GroupTiming | null {
  if (!timings.length) return null
  let low = 0
  let high = timings.length - 1
  let result = timings[0]
  while (low <= high) {
    const middle = Math.floor((low + high) / 2)
    if (timings[middle].startMs <= elapsedMs) {
      result = timings[middle]
      low = middle + 1
    } else {
      high = middle - 1
    }
  }
  return result
}
