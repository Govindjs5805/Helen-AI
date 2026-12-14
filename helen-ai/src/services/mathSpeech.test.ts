import { describe, expect, it } from 'vitest'
import { hasMathSymbols, looksLikeMath, numberToWords, speakMath } from './mathSpeech'

describe('numberToWords', () => {
  it('reads zero and single digits', () => {
    expect(numberToWords(0)).toBe('zero')
    expect(numberToWords(7)).toBe('seven')
  })

  it('reads compound numbers with a hyphen', () => {
    expect(numberToWords(21)).toBe('twenty-one')
  })

  it('reads hundreds', () => {
    expect(numberToWords(105)).toBe('one hundred five')
  })

  it('reads thousands', () => {
    expect(numberToWords(1000)).toBe('one thousand')
  })

  it('reads large grouped numbers', () => {
    expect(numberToWords(1234567)).toBe(
      'one million two hundred thirty-four thousand five hundred sixty-seven'
    )
  })

  it('reads decimals digit by digit', () => {
    expect(numberToWords('3.25')).toBe('three point two five')
  })

  it('handles a decimal that starts with a point', () => {
    expect(numberToWords('.5')).toBe('zero point five')
  })

  it('reads negative numbers', () => {
    expect(numberToWords(-12)).toBe('negative twelve')
  })

  it('reads a thousands separator', () => {
    expect(numberToWords('1,000')).toBe('one thousand')
  })
})

describe('speakMath arithmetic', () => {
  it('reads addition', () => {
    expect(speakMath('2 + 2 = 4')).toBe('two plus two equals four')
  })

  it('reads subtraction', () => {
    expect(speakMath('10 - 3 = 7')).toBe('ten minus three equals seven')
  })

  it('reads multiplication', () => {
    expect(speakMath('3 * 4 = 12')).toBe('three times four equals twelve')
  })

  it('reads division written with spaces', () => {
    expect(speakMath('10 / 2 = 5')).toBe('ten divided by two equals five')
  })

  it('reads a simple fraction', () => {
    expect(speakMath('3/4')).toBe('three over four')
  })

  it('reads a mixed number', () => {
    expect(speakMath('1 1/2')).toBe('one and one over two')
  })

  it('reads exponents', () => {
    expect(speakMath('2^3 = 8')).toBe('two to the power of three equals eight')
  })

  it('reads percentages', () => {
    expect(speakMath('50% of 20')).toBe('fifty percent of twenty')
  })

  it('reads implicit multiplication with a variable', () => {
    expect(speakMath('2x + 3 = 7')).toBe('two x plus three equals seven')
  })

  it('reads squares and variables', () => {
    expect(speakMath('x² + y² = z²')).toBe('x squared plus y squared equals z squared')
  })

  it('reads pi and a squared radius', () => {
    expect(speakMath('Area = πr²')).toBe('Area equals pi r squared')
  })

  it('reads a square root', () => {
    expect(speakMath('√9 = 3')).toBe('square root of nine equals three')
  })

  it('reads comparisons', () => {
    expect(speakMath('5 ≥ 3')).toBe('five is greater than or equal to three')
  })

  it('reads brackets', () => {
    expect(speakMath('(2 + 3) * 4')).toBe(
      'open bracket two plus three close bracket times four'
    )
  })

  it('reads a hyphen between two numbers as subtraction in a short expression', () => {
    expect(speakMath('3-2')).toBe('three minus two')
  })

  it('reads unicode multiplication and division symbols', () => {
    expect(speakMath('3 × 4')).toBe('three times four')
    expect(speakMath('8 ÷ 2')).toBe('eight divided by two')
  })

  it('reads a unicode minus sign', () => {
    expect(speakMath('9 − 4')).toBe('nine minus four')
  })

  it('reads implicit multiplication before a bracket', () => {
    expect(speakMath('2(3 + 4)')).toBe(
      'two times open bracket three plus four close bracket'
    )
  })

  it('reads a double negative', () => {
    expect(speakMath('3 - -2')).toBe('three minus negative two')
  })

  it('reads a thousands separator inside an expression', () => {
    expect(speakMath('1,000 + 1 = 1,001')).toBe(
      'one thousand plus one equals one thousand one'
    )
  })

  it('reads unicode fractions', () => {
    expect(speakMath('½ + ¼')).toBe('one half plus one quarter')
  })

  it('reads degrees, infinity, and factorial', () => {
    expect(speakMath('90°')).toBe('ninety degrees')
    expect(speakMath('∞')).toBe('infinity')
    expect(speakMath('5!')).toBe('five factorial')
  })
})

describe('speakMath protection rules', () => {
  it('leaves an ISO date unchanged', () => {
    expect(speakMath('2024-12-14')).toBe('2024-12-14')
  })

  it('leaves a slash date unchanged', () => {
    expect(speakMath('12/14/2024')).toBe('12/14/2024')
  })

  it('leaves a phone number unchanged', () => {
    expect(speakMath('Call 555-1234')).toBe('Call 555-1234')
  })

  it('leaves a hyphenated word unchanged', () => {
    expect(speakMath('well-known')).toBe('well-known')
  })

  it('leaves a number range unchanged', () => {
    expect(speakMath('pages 3-5')).toBe('pages 3-5')
  })

  it('leaves a unit word with digits unchanged', () => {
    expect(speakMath('5-year-old')).toBe('5-year-old')
  })

  it('leaves ordinary text unchanged', () => {
    expect(speakMath('MP3')).toBe('MP3')
  })
})

describe('maths detection helpers', () => {
  it('detects maths symbols', () => {
    expect(hasMathSymbols('2 + 2')).toBe(true)
    expect(hasMathSymbols('3 × 4')).toBe(true)
    expect(hasMathSymbols('x²')).toBe(true)
    expect(hasMathSymbols('2 - 2')).toBe(false)
    expect(hasMathSymbols('well-known')).toBe(false)
  })

  it('detects a numeric expression', () => {
    expect(looksLikeMath('42')).toBe(true)
    expect(looksLikeMath('3.5')).toBe(true)
  })

  it('detects simple subtraction', () => {
    expect(looksLikeMath('3-2')).toBe(true)
  })

  it('rejects dates and phone numbers', () => {
    expect(looksLikeMath('2024-12-14')).toBe(false)
    expect(looksLikeMath('555-1234')).toBe(false)
    expect(looksLikeMath('12/14/2024')).toBe(false)
  })

  it('rejects ordinary prose with a hyphen', () => {
    expect(looksLikeMath('pages 3-5')).toBe(false)
    expect(looksLikeMath('well-known')).toBe(false)
    expect(looksLikeMath('MP3')).toBe(false)
  })

  it('accepts a short variable expression', () => {
    expect(looksLikeMath('2x')).toBe(true)
    expect(looksLikeMath('x = y')).toBe(true)
  })
})

describe('empty input', () => {
  it('returns an empty string', () => {
    expect(speakMath('   ')).toBe('')
  })
})
