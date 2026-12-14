import { describe, expect, it } from 'vitest'
import {
  buildSpoken,
  charIndexToGroup,
  charIndexToToken,
  estimateTimings,
  groupAtElapsed,
  groupIndexForToken,
  groupTokens,
  tokenise,
} from './readAlong'

function spokenTokens(text: string) {
  return buildSpoken(tokenise(text)).tokens
}

describe('tokenise', () => {
  it('records source offsets for plain words', () => {
    const tokens = tokenise('Hello world')
    expect(tokens.map(token => token.text)).toEqual(['Hello', 'world'])
    expect(tokens.map(token => token.start)).toEqual([0, 6])
    expect(tokens.map(token => token.end)).toEqual([5, 11])
  })

  it('marks sentence boundaries', () => {
    const tokens = tokenise('One. Two!')
    expect(tokens.map(token => token.text)).toEqual(['One.', 'Two!'])
    expect(tokens.map(token => token.sentenceIndex)).toEqual([0, 1])
  })

  it('merges adjacent maths pieces into one token', () => {
    const tokens = tokenise('The answer is x ^ 2 + 2.')
    expect(tokens.map(token => token.text)).toEqual([
      'The',
      'answer',
      'is',
      'x ^ 2 + 2.',
    ])
    expect(tokens[3].isMath).toBe(true)
    expect(tokens[3].start).toBe(14)
  })

  it('keeps dates, phone numbers, and ranges as ordinary tokens', () => {
    const date = tokenise('2024-12-14')
    const phone = tokenise('555-1234')
    const range = tokenise('pages 3-5')
    expect(date[0].isMath).toBe(false)
    expect(phone[0].isMath).toBe(false)
    expect(range[1].isMath).toBe(false)
  })

  it('does not merge across a sentence boundary', () => {
    const tokens = tokenise('2 + 2. Next')
    expect(tokens[0].text).toBe('2 + 2.')
    expect(tokens[1].text).toBe('Next')
    expect(tokens[0].sentenceIndex).toBe(0)
    expect(tokens[1].sentenceIndex).toBe(1)
  })
})

describe('buildSpoken', () => {
  it('joins plain words and records spoken offsets', () => {
    const result = buildSpoken(tokenise('Hello world'))
    expect(result.spoken).toBe('Hello world')
    expect(result.tokens.map(token => token.spokenStart)).toEqual([0, 6])
  })

  it('uses the spoken maths form and keeps one token', () => {
    const result = buildSpoken(tokenise('2 + 2 = 4'))
    expect(result.spoken).toBe('two plus two equals four')
    expect(result.tokens).toHaveLength(1)
    expect(result.tokens[0].spokenStart).toBe(0)
  })

  it('reads fractions and decimals through the maths helper', () => {
    const result = buildSpoken(tokenise('3/4 + 0.5'))
    expect(result.spoken).toBe('three over four plus zero point five')
  })

  it('keeps a maths expression as one highlightable token', () => {
    const result = buildSpoken(tokenise('x ^ 2 + 2 then'))
    expect(result.tokens).toHaveLength(2)
    expect(result.tokens[0].text).toBe('x ^ 2 + 2')
    expect(result.tokens[0].spoken).toContain('to the power of')
  })
})

describe('groupTokens', () => {
  const tokens = spokenTokens('one two three four five six')

  it('groups one word at a time', () => {
    expect(groupTokens(tokens, 1).map(group => group.text)).toEqual([
      'one',
      'two',
      'three',
      'four',
      'five',
      'six',
    ])
  })

  it('groups two words at a time', () => {
    expect(groupTokens(tokens, 2).map(group => group.text)).toEqual([
      'one two',
      'three four',
      'five six',
    ])
  })

  it('groups three words at a time', () => {
    expect(groupTokens(tokens, 3).map(group => group.text)).toEqual([
      'one two three',
      'four five six',
    ])
  })

  it('splits phrase groups at punctuation and caps them at five words', () => {
    const phrase = groupTokens(
      spokenTokens('Wait, then go; now stop: yes — no'),
      'phrase'
    )
    expect(phrase.map(group => group.text)).toEqual([
      'Wait,',
      'then go;',
      'now stop:',
      'yes —',
      'no',
    ])

    const capped = groupTokens(spokenTokens('one two three four five six'), 'phrase')
    expect(capped[0].tokens).toHaveLength(5)
    expect(capped[1].text).toBe('six')
  })

  it('never crosses a sentence boundary', () => {
    const groups = groupTokens(spokenTokens('one two. three four'), 3)
    expect(groups.map(group => group.tokens.length)).toEqual([2, 2])
    expect(groups[0].sentenceIndex).toBe(0)
    expect(groups[1].sentenceIndex).toBe(1)
  })
})

describe('character mapping', () => {
  it('maps spoken characters to groups without maths', () => {
    const tokenList = spokenTokens('one two three four')
    const groups = groupTokens(tokenList, 2)
    expect(groups[0].spoken).toBe('one two')
    expect(groups[1].spoken).toBe('three four')
    expect(charIndexToGroup(groups, 0)).toBe(0)
    expect(charIndexToGroup(groups, 5)).toBe(0)
    expect(charIndexToGroup(groups, 9)).toBe(1)
    expect(charIndexToGroup(groups, 17)).toBe(1)
  })

  it('maps characters inside a spoken maths phrase to its one token', () => {
    const tokenList = spokenTokens('x ^ 2 + 2 then')
    expect(charIndexToToken(tokenList, 12)).toBe(0)
    expect(charIndexToToken(tokenList, 31)).toBe(1)
  })

  it('keeps a maths expression in one group even when spoken as many words', () => {
    const tokenList = spokenTokens('x ^ 2 + 2 then')
    const groups = groupTokens(tokenList, 1)
    expect(groups).toHaveLength(2)
    expect(charIndexToGroup(groups, 0)).toBe(0)
    expect(charIndexToGroup(groups, 20)).toBe(0)
    expect(charIndexToGroup(groups, 31)).toBe(1)
  })

  it('finds the group for a preserved token index', () => {
    const groups = groupTokens(spokenTokens('one two three four'), 2)
    expect(groupIndexForToken(groups, 0)).toBe(0)
    expect(groupIndexForToken(groups, 2)).toBe(1)
    expect(groupIndexForToken(groups, 3)).toBe(1)
  })
})

describe('fallback timing estimates', () => {
  it('returns ordered, increasing timings', () => {
    const groups = groupTokens(spokenTokens('one two three four five'), 2)
    const timings = estimateTimings(groups, 1)
    expect(timings).toHaveLength(3)
    expect(timings[0].startMs).toBe(0)
    expect(timings[0].endMs).toBeGreaterThan(0)
    expect(timings[1].startMs).toBeGreaterThanOrEqual(timings[0].endMs)
    expect(timings[2].startMs).toBeGreaterThanOrEqual(timings[1].endMs)
  })

  it('adds a pause after punctuation', () => {
    const plain = estimateTimings(groupTokens(spokenTokens('wait'), 1), 1)
    const paused = estimateTimings(groupTokens(spokenTokens('wait,'), 1), 1)
    expect(paused[0].endMs).toBeGreaterThan(plain[0].endMs)
  })

  it('advances fallback groups in order as time passes', () => {
    const groups = groupTokens(spokenTokens('one two three four five six'), 2)
    const timings = estimateTimings(groups, 1)
    expect(groupAtElapsed(timings, 0)?.groupIndex).toBe(0)
    expect(groupAtElapsed(timings, timings[0].endMs + 1)?.groupIndex).toBe(1)
    expect(groupAtElapsed(timings, timings[1].endMs + 1)?.groupIndex).toBe(2)
    expect(groupAtElapsed(timings, 60_000)?.groupIndex).toBe(2)
  })

  it('is faster at a higher speech rate', () => {
    const groups = groupTokens(spokenTokens('one two three four'), 2)
    const slow = estimateTimings(groups, 0.6)
    const fast = estimateTimings(groups, 1.6)
    expect(fast[fast.length - 1].endMs).toBeLessThan(slow[slow.length - 1].endMs)
  })
})

describe('empty input', () => {
  it('returns empty token, spoken, group, and timing collections', () => {
    expect(tokenise('')).toEqual([])
    expect(buildSpoken([]).spoken).toBe('')
    expect(groupTokens([], 2)).toEqual([])
    expect(estimateTimings([], 1)).toEqual([])
    expect(groupAtElapsed([], 0)).toBeNull()
  })
})
