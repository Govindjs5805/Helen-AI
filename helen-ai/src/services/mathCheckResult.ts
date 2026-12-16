import { formatMathNumber, type MathCheck } from './mathCheck'
import { speakMath } from './mathSpeech'

export type MathCheckTone = 'correct' | 'incorrect' | 'worked' | 'unsupported'

export interface MathCheckView {
  tone: MathCheckTone
  headline: string
  summary: string
  steps: string[]
  speech: string[]
}

const RELATION_WORDS: Record<string, string> = {
  '>': 'is greater than',
  '<': 'is less than',
  '>=': 'is greater than or equal to',
  '<=': 'is less than or equal to',
  '!=': 'is not equal to',
}

const MAX_SPOKEN_STEPS = 4

function tidySpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function spokenNumber(value: number): string {
  return speakMath(formatMathNumber(value))
}

function trueRelation(left: number, right: number): string {
  if (left > right) return 'is greater than'
  if (left < right) return 'is less than'
  return 'is equal to'
}

function spokenSteps(steps: string[]): string[] {
  return steps.slice(0, MAX_SPOKEN_STEPS).map(step => speakMath(step))
}

/**
 * Turn a raw check result into text for the result card and the read-aloud
 * button. The summary never relies on colour: it states the verdict in words.
 */
export function describeMathCheck(
  input: string,
  check: MathCheck | null
): MathCheckView | null {
  if (!check) return null
  const text = tidySpaces(input)

  if (check.kind === 'unsupported') {
    return {
      tone: 'unsupported',
      headline: 'Cannot check this one',
      summary: check.reason,
      steps: [],
      speech: [check.reason],
    }
  }

  if (check.kind === 'value') {
    const answer = formatMathNumber(check.value)
    const showSteps = check.steps.length > 1
    return {
      tone: 'worked',
      headline: `The answer is ${answer}`,
      summary: `${text} = ${answer}`,
      steps: showSteps ? check.steps : [],
      speech: [
        speakMath(`${text} = ${answer}`),
        ...(showSteps ? spokenSteps(check.steps) : []),
      ],
    }
  }

  if (check.kind === 'answer') {
    const answer = formatMathNumber(check.value)
    const showSteps = check.steps.length > 1
    return {
      tone: 'worked',
      headline: `The answer is ${answer}`,
      summary: `Put ${answer} into the statement to make it true.`,
      steps: showSteps ? check.steps : [],
      speech: [
        `The answer is ${spokenNumber(check.value)}.`,
        ...(showSteps ? spokenSteps(check.steps) : []),
      ],
    }
  }

  if (check.kind === 'equation') {
    const left = formatMathNumber(check.left)
    const right = formatMathNumber(check.right)
    if (check.correct) {
      return {
        tone: 'correct',
        headline: 'Correct',
        summary: `Both sides equal ${left}.`,
        steps: check.steps,
        speech: [speakMath(text), 'That is correct.'],
      }
    }
    return {
      tone: 'incorrect',
      headline: 'Not quite',
      summary: `The left side works out to ${left}, but the right side is ${right}.`,
      steps: check.steps,
      speech: [
        speakMath(text),
        `That is not correct. The left side is ${spokenNumber(check.left)} and the right side is ${spokenNumber(check.right)}.`,
      ],
    }
  }

  const left = formatMathNumber(check.left)
  const right = formatMathNumber(check.right)
  if (check.correct) {
    const relation = RELATION_WORDS[check.operator] ?? 'is compared with'
    return {
      tone: 'correct',
      headline: 'Correct',
      summary: `${left} ${relation} ${right}.`,
      steps: check.steps,
      speech: [`${left} ${relation} ${right}.`, 'That is correct.'],
    }
  }
  const relation = trueRelation(check.left, check.right)
  return {
    tone: 'incorrect',
    headline: 'Not quite',
    summary: `${left} ${relation} ${right}.`,
    steps: check.steps,
    speech: [`${left} ${relation} ${right}.`, 'That is not correct.'],
  }
}

/** A short, stable label that does not rely on colour alone. */
export function toneLabel(tone: MathCheckTone): string {
  if (tone === 'correct') return 'Correct'
  if (tone === 'incorrect') return 'Check this'
  if (tone === 'worked') return 'Answer'
  return 'No check'
}
