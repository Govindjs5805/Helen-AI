import { describe, expect, it } from 'vitest'
import { checkMath, formatMathNumber } from './mathCheck'

function valueOf(input: string): number | null {
  const result = checkMath(input)
  if (!result || result.kind === 'unsupported') return null
  if (result.kind === 'equation' || result.kind === 'comparison') return null
  return result.value
}

describe('checkMath arithmetic', () => {
  it('returns null for empty input', () => {
    expect(checkMath('')).toBeNull()
    expect(checkMath('   ')).toBeNull()
  })

  it('respects multiplication before addition', () => {
    const result = checkMath('2 + 3 * 4')
    expect(result).toMatchObject({ kind: 'value', value: 14 })
  })

  it('respects brackets', () => {
    expect(valueOf('(2 + 3) * 4')).toBe(20)
  })

  it('evaluates powers from the right', () => {
    expect(valueOf('2^3^2')).toBe(512)
  })

  it('applies a leading minus after the power', () => {
    expect(valueOf('-3^2')).toBe(-9)
  })

  it('reads unicode operators', () => {
    expect(valueOf('10 ÷ 4 × 2')).toBe(5)
    expect(valueOf('2 − 5')).toBe(-3)
  })

  it('ignores thousands separators', () => {
    expect(valueOf('1,000 + 1')).toBe(1001)
  })

  it('reads percentages as fractions', () => {
    expect(valueOf('50%')).toBe(0.5)
    expect(valueOf('50% + 25%')).toBe(0.75)
    expect(valueOf('50% of 80')).toBe(40)
  })

  it('evaluates factorials', () => {
    expect(valueOf('5!')).toBe(120)
    expect(valueOf('3! + 2')).toBe(8)
  })

  it('shows the working steps', () => {
    const result = checkMath('2 + 3 * 4')
    expect(result).toMatchObject({
      kind: 'value',
      steps: ['3 × 4 = 12', '2 + 12 = 14'],
    })
  })
})

describe('checkMath equations', () => {
  it('accepts a correct equation', () => {
    expect(checkMath('3/4 + 0.5 = 1.25')).toMatchObject({
      kind: 'equation',
      left: 1.25,
      right: 1.25,
      correct: true,
    })
  })

  it('rejects an incorrect equation', () => {
    expect(checkMath('2 + 2 = 5')).toMatchObject({
      kind: 'equation',
      left: 4,
      right: 5,
      correct: false,
    })
  })

  it('allows a tiny floating-point difference', () => {
    expect(checkMath('0.1 + 0.2 = 0.3')).toMatchObject({ kind: 'equation', correct: true })
  })

  it('fills in a missing right side', () => {
    expect(checkMath('12 + 8 =')).toMatchObject({ kind: 'answer', value: 20 })
  })

  it('fills in a missing left side', () => {
    expect(checkMath('= 12 + 8')).toMatchObject({ kind: 'answer', value: 20 })
  })

  it('treats a question mark as the missing side', () => {
    expect(checkMath('12 + 8 = ?')).toMatchObject({ kind: 'answer', value: 20 })
  })
})

describe('checkMath comparisons', () => {
  it('checks less than and greater than', () => {
    expect(checkMath('8 < 10')).toMatchObject({ kind: 'comparison', correct: true })
    expect(checkMath('8 > 10')).toMatchObject({ kind: 'comparison', correct: false })
  })

  it('checks the or-equal forms', () => {
    expect(checkMath('8 <= 10')).toMatchObject({ kind: 'comparison', correct: true })
    expect(checkMath('5 >= 5')).toMatchObject({ kind: 'comparison', correct: true })
    expect(checkMath('4 >= 5')).toMatchObject({ kind: 'comparison', correct: false })
  })

  it('checks not equal', () => {
    expect(checkMath('5 != 4')).toMatchObject({ kind: 'comparison', correct: true })
    expect(checkMath('5 != 5')).toMatchObject({ kind: 'comparison', correct: false })
  })

  it('evaluates expressions on both sides', () => {
    expect(checkMath('2 + 3 < 2 * 3')).toMatchObject({
      kind: 'comparison',
      left: 5,
      right: 6,
      correct: true,
    })
  })
})

describe('checkMath unsupported input', () => {
  it('reports letters and variables', () => {
    const result = checkMath('x + 2')
    expect(result).toMatchObject({ kind: 'unsupported' })
    if (result?.kind === 'unsupported') expect(result.reason).toContain('letters')
  })

  it('asks for an operation when given only a number', () => {
    expect(checkMath('42')).toMatchObject({ kind: 'unsupported' })
  })

  it('reports division by zero', () => {
    const result = checkMath('1 / 0')
    expect(result).toMatchObject({ kind: 'unsupported' })
    if (result?.kind === 'unsupported') expect(result.reason).toContain('Division by zero')
  })

  it('rejects more than one comparison', () => {
    expect(checkMath('2 = 2 = 2')).toMatchObject({ kind: 'unsupported' })
  })

  it('reports an incomplete expression', () => {
    expect(checkMath('2 +')).toMatchObject({ kind: 'unsupported' })
  })

  it('reports a power that is too large', () => {
    const result = checkMath('10^2000')
    expect(result).toMatchObject({ kind: 'unsupported' })
    if (result?.kind === 'unsupported') expect(result.reason).toContain('power')
  })
})

describe('formatMathNumber', () => {
  it('keeps whole numbers clean', () => {
    expect(formatMathNumber(1200)).toBe('1200')
  })

  it('removes floating-point noise', () => {
    expect(formatMathNumber(0.1 + 0.2)).toBe('0.3')
  })
})
