import { describe, expect, it } from 'vitest'
import {
  MAX_CAPTION_HISTORY,
  appendFinalLine,
  cleanCaptionText,
  countTranscriptWords,
  createCaptionState,
  findKeywordMatches,
  formatCaptionTime,
  formatCaptionTranscript,
  matchedKeywords,
  setInterimCaption,
  splitCaptionHighlights,
} from './captionBuffer'

describe('caption text cleanup', () => {
  it('trims and collapses spaces', () => {
    expect(cleanCaptionText('  hello   there  ')).toBe('Hello there')
  })

  it('capitalises the first letter', () => {
    expect(cleanCaptionText('the exam is on monday.')).toBe('The exam is on monday.')
  })

  it('adds a full stop to long unpunctuated lines', () => {
    expect(cleanCaptionText('we will start the lesson with a short quiz')).toBe(
      'We will start the lesson with a short quiz.',
    )
  })

  it('leaves short lines without a full stop', () => {
    expect(cleanCaptionText('one two three four five six')).toBe('One two three four five six')
  })

  it('keeps existing end punctuation', () => {
    expect(cleanCaptionText('is the homework due today?')).toBe('Is the homework due today?')
    expect(cleanCaptionText('please sit down!')).toBe('Please sit down!')
  })

  it('removes a trailing comma before adding a full stop', () => {
    expect(cleanCaptionText('first second third fourth fifth sixth seventh,')).toBe(
      'First second third fourth fifth sixth seventh.',
    )
  })

  it('returns an empty string for blank input', () => {
    expect(cleanCaptionText('   ')).toBe('')
  })
})

describe('caption state merging', () => {
  it('adds final lines with a timestamp and clears the interim', () => {
    const state = setInterimCaption(createCaptionState(), 'hello')
    const next = appendFinalLine(state, 'hello there', 12.345)
    expect(next.lines).toHaveLength(1)
    expect(next.lines[0].text).toBe('Hello there')
    expect(next.lines[0].startSeconds).toBe(12.35)
    expect(next.interim).toBe('')
  })

  it('drops an identical repeated final line', () => {
    const first = appendFinalLine(createCaptionState(), 'the exam starts now', 1)
    const second = appendFinalLine(first, 'THE EXAM STARTS NOW', 2)
    expect(second.lines).toHaveLength(1)
  })

  it('keeps genuinely different lines', () => {
    const first = appendFinalLine(createCaptionState(), 'first line', 1)
    const second = appendFinalLine(first, 'second line', 2)
    expect(second.lines.map(line => line.text)).toEqual(['First line', 'Second line'])
  })

  it('caps history at the maximum and drops the oldest', () => {
    let state = createCaptionState()
    for (let index = 0; index < MAX_CAPTION_HISTORY + 5; index += 1) {
      state = appendFinalLine(state, `line number ${index}`, index)
    }
    expect(state.lines).toHaveLength(MAX_CAPTION_HISTORY)
    expect(state.lines[0].text).toBe('Line number 5')
  })

  it('gives every line a unique id', () => {
    const first = appendFinalLine(createCaptionState(), 'one', 0)
    const second = appendFinalLine(first, 'two', 1)
    expect(second.lines[0].id).not.toBe(second.lines[1].id)
  })

  it('replaces interim text as the student keeps speaking', () => {
    const first = setInterimCaption(createCaptionState(), 'we are')
    const second = setInterimCaption(first, 'we are going')
    expect(second.lines).toHaveLength(0)
    expect(second.interim).toBe('We are going')
  })
})

describe('keyword matching', () => {
  it('matches whole words without regard to case', () => {
    const matches = findKeywordMatches('The Exam is soon.', ['exam'])
    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({ start: 4, end: 8, keyword: 'exam' })
  })

  it('does not match inside a longer word', () => {
    expect(findKeywordMatches('The example is easy.', ['exam'])).toEqual([])
  })

  it('matches multi-word phrases across punctuation', () => {
    const matches = findKeywordMatches('The exam, is on Monday.', ['exam is'])
    expect(matches).toHaveLength(1)
    expect(matches[0].end - matches[0].start).toBe('exam, is'.length)
  })

  it('ignores punctuation around names', () => {
    const matches = findKeywordMatches('Anjali, please read the next line.', ['anjali'])
    expect(matches).toHaveLength(1)
    expect(matches[0].start).toBe(0)
  })

  it('finds every occurrence in order', () => {
    const matches = findKeywordMatches('Maths and maths again', ['maths'])
    expect(matches.map(match => match.start)).toEqual([0, 10])
  })

  it('returns no matches for empty keywords or text', () => {
    expect(findKeywordMatches('hello', [])).toEqual([])
    expect(findKeywordMatches('', ['hello'])).toEqual([])
  })

  it('lists each matched keyword once', () => {
    const matches = findKeywordMatches('exam and exam and homework', ['exam', 'homework'])
    expect(matchedKeywords(matches)).toEqual(['exam', 'homework'])
  })

  it('splits text into highlighted and plain segments', () => {
    const text = 'The exam starts at nine'
    const segments = splitCaptionHighlights(text, findKeywordMatches(text, ['exam']))
    expect(segments).toEqual([
      { text: 'The ', isMatch: false },
      { text: 'exam', isMatch: true },
      { text: ' starts at nine', isMatch: false },
    ])
  })

  it('returns a single plain segment when nothing matches', () => {
    expect(splitCaptionHighlights('no keywords here', [])).toEqual([
      { text: 'no keywords here', isMatch: false },
    ])
  })
})

describe('caption export', () => {
  it('pads elapsed time as mm:ss', () => {
    expect(formatCaptionTime(0)).toBe('[00:00]')
    expect(formatCaptionTime(65.9)).toBe('[01:05]')
    expect(formatCaptionTime(3725)).toBe('[62:05]')
    expect(formatCaptionTime(Number.NaN)).toBe('[00:00]')
  })

  it('writes one line per caption with a time marker', () => {
    let state = appendFinalLine(createCaptionState(), 'first line', 5)
    state = appendFinalLine(state, 'second line', 70)
    expect(formatCaptionTranscript(state.lines)).toBe(
      '[00:05] First line\n[01:10] Second line',
    )
  })

  it('counts words in final and interim text', () => {
    const state = setInterimCaption(
      appendFinalLine(createCaptionState(), 'one two three', 0),
      'four five',
    )
    expect(countTranscriptWords(state)).toBe(5)
  })
})
