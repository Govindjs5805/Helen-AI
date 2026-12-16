import { describe, expect, it } from 'vitest'
import { checkMath } from './mathCheck'
import { describeMathCheck, toneLabel } from './mathCheckResult'

function viewFor(input: string) {
  return describeMathCheck(input, checkMath(input))
}

describe('describeMathCheck', () => {
  it('returns null when there is nothing to check', () => {
    expect(describeMathCheck('', null)).toBeNull()
  })

  it('confirms a correct equation without relying on colour', () => {
    expect(viewFor('2 + 2 = 4')).toMatchObject({
      tone: 'correct',
      headline: 'Correct',
      summary: 'Both sides equal 4.',
    })
  })

  it('explains an incorrect equation', () => {
    expect(viewFor('2 + 2 = 5')).toMatchObject({
      tone: 'incorrect',
      headline: 'Not quite',
      summary: 'The left side works out to 4, but the right side is 5.',
    })
  })

  it('shows the answer and the working for an expression', () => {
    expect(viewFor('3/4 + 0.5')).toMatchObject({
      tone: 'worked',
      headline: 'The answer is 1.25',
      summary: '3/4 + 0.5 = 1.25',
    })
    expect(viewFor('3/4 + 0.5')?.steps).toHaveLength(2)
  })

  it('hides the working when it only repeats the answer', () => {
    expect(viewFor('12 + 8')?.steps).toEqual([])
  })

  it('fills in a missing answer', () => {
    expect(viewFor('12 + 8 =')).toMatchObject({
      tone: 'worked',
      headline: 'The answer is 20',
      summary: 'Put 20 into the statement to make it true.',
    })
  })

  it('states a correct comparison in words', () => {
    expect(viewFor('8 < 10')).toMatchObject({
      tone: 'correct',
      summary: '8 is less than 10.',
    })
  })

  it('states the true relation for an incorrect comparison', () => {
    expect(viewFor('10 < 8')).toMatchObject({
      tone: 'incorrect',
      summary: '10 is greater than 8.',
    })
  })

  it('explains unsupported input', () => {
    const view = viewFor('x + 2')
    expect(view).toMatchObject({ tone: 'unsupported', headline: 'Cannot check this one' })
    expect(view?.steps).toEqual([])
  })
})

describe('read-aloud speech', () => {
  it('speaks the equation and the verdict', () => {
    const view = viewFor('2 + 2 = 4')
    expect(view?.speech).toHaveLength(2)
    expect(view?.speech[0]).toContain('two plus two equals four')
    expect(view?.speech[1]).toBe('That is correct.')
  })

  it('speaks the correct answer for a wrong equation', () => {
    const view = viewFor('2 + 2 = 5')
    expect(view?.speech.join(' ')).toContain('The left side is four and the right side is five.')
  })

  it('speaks the working steps after a multi-step answer', () => {
    const view = viewFor('3/4 + 0.5')
    expect(view?.speech).toHaveLength(3)
    expect(view?.speech[0]).toContain('equals')
    expect(view?.speech[1]).toContain('divided by')
  })

  it('speaks the reason when it cannot check', () => {
    expect(viewFor('x + 2')?.speech[0]).toContain('letters')
  })
})

describe('toneLabel', () => {
  it('gives every tone a text label', () => {
    expect(toneLabel('correct')).toBe('Correct')
    expect(toneLabel('incorrect')).toBe('Check this')
    expect(toneLabel('worked')).toBe('Answer')
    expect(toneLabel('unsupported')).toBe('No check')
  })
})
