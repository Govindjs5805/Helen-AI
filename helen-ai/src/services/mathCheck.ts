import { looksLikeMath } from './mathSpeech'

export type MathCheck =
  | { kind: 'value'; value: number; steps: string[] }
  | { kind: 'answer'; value: number; steps: string[] }
  | { kind: 'equation'; left: number; right: number; correct: boolean; steps: string[] }
  | {
      kind: 'comparison'
      left: number
      right: number
      operator: string
      correct: boolean
      steps: string[]
    }
  | { kind: 'unsupported'; reason: string }

class MathParseError extends Error {}

const ALLOWED_PATTERN = /^[\d.+\-*/^()<>=!?\s]+$/
const PLAIN_NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
const DISPLAY_SYMBOLS: Record<string, string> = {
  '+': '+',
  '-': '−',
  '*': '×',
  '/': '÷',
  '^': '^',
}
const MAX_STEPS = 10
const MAX_DEPTH = 200
const MAX_POWER = 1000

/** Format a result for display without floating-point noise. */
export function formatMathNumber(value: number): string {
  if (!Number.isFinite(value)) return 'not a number'
  if (Number.isInteger(value)) return String(value)
  return String(Number(value.toFixed(6)))
}

function nearlyEqual(left: number, right: number): boolean {
  return Math.abs(left - right) <= 1e-9 * Math.max(1, Math.abs(left), Math.abs(right))
}

function normalise(input: string): string {
  return input
    .replace(/[−–—]/g, '-')
    .replace(/[×·]/g, '*')
    .replace(/÷/g, '/')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/,/g, '')
    // "50% of 80" and a bare "50%" both become ordinary arithmetic.
    .replace(/(\d+(?:\.\d+)?)\s*%\s*of\s+/gi, '($1/100)*')
    .replace(/(\d+(?:\.\d+)?)\s*%/g, '($1/100)')
    .trim()
}

interface ComparisonParts {
  left: string
  right: string
  operator: string
}

function findComparison(text: string): ComparisonParts | 'multiple' | null {
  let depth = 0
  let found: { index: number; operator: string } | null = null

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '(') {
      depth += 1
      continue
    }
    if (char === ')') {
      depth = Math.max(0, depth - 1)
      continue
    }
    if (depth !== 0) continue

    const pair = text.slice(index, index + 2)
    const operator =
      pair === '>=' || pair === '<=' || pair === '!=' || pair === '=='
        ? pair
        : char === '=' || char === '>' || char === '<'
          ? char
          : ''
    if (!operator) continue
    if (found) return 'multiple'
    found = { index, operator }
    index += operator.length - 1
  }

  if (!found) return null
  return {
    left: text.slice(0, found.index),
    right: text.slice(found.index + found.operator.length),
    operator: found.operator,
  }
}

/**
 * A small recursive-descent parser for numeric arithmetic. It never uses eval,
 * so pasted text cannot run code. Unsupported input is reported instead of
 * guessed at.
 */
class ExpressionParser {
  private position = 0
  private depth = 0
  private readonly steps: string[] = []
  private readonly text: string

  constructor(text: string) {
    this.text = text
  }

  parse(): { value: number; steps: string[] } {
    const value = this.expression()
    this.skipSpace()
    if (this.position < this.text.length) {
      throw new MathParseError(
        'This expression has a symbol or word that cannot be calculated automatically.'
      )
    }
    return { value, steps: this.steps }
  }

  private peek(): string {
    return this.text[this.position] ?? ''
  }

  private skipSpace(): void {
    while (/\s/.test(this.peek())) this.position += 1
  }

  private take(char: string): boolean {
    this.skipSpace()
    if (this.peek() !== char) return false
    this.position += 1
    return true
  }

  private expect(char: string): void {
    if (!this.take(char)) {
      throw new MathParseError('Check the brackets in this expression.')
    }
  }

  private expression(): number {
    let value = this.term()
    while (true) {
      this.skipSpace()
      const operator = this.peek()
      if (operator !== '+' && operator !== '-') return value
      this.position += 1
      value = this.record(operator, value, this.term())
    }
  }

  private term(): number {
    let value = this.unary()
    while (true) {
      this.skipSpace()
      const operator = this.peek()
      if (operator === '*' || operator === '/') {
        this.position += 1
        value = this.record(operator, value, this.unary())
        continue
      }
      if (operator === '(') {
        value = this.record('*', value, this.unary())
        continue
      }
      return value
    }
  }

  private unary(): number {
    if (this.take('+')) return this.unary()
    if (this.take('-')) return -this.unary()
    return this.power()
  }

  private power(): number {
    const base = this.factorial()
    if (this.take('^')) return this.record('^', base, this.unary())
    return base
  }

  private factorial(): number {
    let value = this.primary()
    while (this.take('!')) value = this.recordFactorial(value)
    return value
  }

  private primary(): number {
    this.skipSpace()
    if (this.peek() === '(') {
      this.position += 1
      this.depth += 1
      if (this.depth > MAX_DEPTH) {
        throw new MathParseError('This expression has too many nested brackets.')
      }
      const value = this.expression()
      this.expect(')')
      this.depth -= 1
      return value
    }
    return this.number()
  }

  private number(): number {
    this.skipSpace()
    const start = this.position
    while (/\d/.test(this.peek())) this.position += 1
    const integerDigits = this.position - start
    let decimalDigits = 0
    if (this.peek() === '.') {
      this.position += 1
      const decimalStart = this.position
      while (/\d/.test(this.peek())) this.position += 1
      decimalDigits = this.position - decimalStart
    }
    if (integerDigits === 0 && decimalDigits === 0) {
      throw new MathParseError(
        'This expression has a symbol or word that cannot be calculated automatically.'
      )
    }
    const raw = this.text.slice(start, this.position)
    const value = Number(raw)
    if (!Number.isFinite(value)) {
      throw new MathParseError('Those numbers are too large to check.')
    }
    return value
  }

  private recordFactorial(value: number): number {
    if (!Number.isInteger(value) || value < 0) {
      throw new MathParseError('A factorial needs a whole number from zero upwards.')
    }
    if (value > 170) {
      throw new MathParseError('That factorial is too large to check.')
    }
    let result = 1
    for (let factor = 2; factor <= value; factor += 1) result *= factor
    this.pushStep(`${formatMathNumber(value)}! = ${formatMathNumber(result)}`)
    return result
  }

  private record(operator: string, left: number, right: number): number {
    let value: number
    if (operator === '+') value = left + right
    else if (operator === '-') value = left - right
    else if (operator === '*') value = left * right
    else if (operator === '/') {
      if (right === 0) throw new MathParseError('Division by zero is not possible.')
      value = left / right
    } else {
      if (Math.abs(right) > MAX_POWER) {
        throw new MathParseError('That power is too large to check.')
      }
      value = Math.pow(left, right)
    }

    if (!Number.isFinite(value)) {
      throw new MathParseError('That calculation is too large to check.')
    }
    this.pushStep(
      `${formatMathNumber(left)} ${DISPLAY_SYMBOLS[operator]} ${formatMathNumber(right)} = ${formatMathNumber(value)}`
    )
    return value
  }

  private pushStep(step: string): void {
    if (this.steps.length < MAX_STEPS) this.steps.push(step)
  }
}

function evaluateSide(text: string): { value: number; steps: string[] } {
  const trimmed = text.trim()
  if (!trimmed) {
    throw new MathParseError('One side of the comparison is missing.')
  }
  return new ExpressionParser(trimmed).parse()
}

function unsupported(reason: string): MathCheck {
  return { kind: 'unsupported', reason }
}

/**
 * Check a numeric calculation, equation, or comparison. Returns null for empty
 * input and an "unsupported" result for variables, prose, or unknown symbols.
 */
export function checkMath(input: string): MathCheck | null {
  const text = normalise(input)
  if (!text) return null
  if (!looksLikeMath(text)) {
    return unsupported('This does not look like a calculation. Enter numbers with an operator, such as 2 + 3.')
  }
  if (/[a-zA-Z]/.test(text)) {
    return unsupported(
      'This expression has letters or variables, so it cannot be calculated automatically.'
    )
  }
  if (!ALLOWED_PATTERN.test(text)) {
    return unsupported(
      'This expression includes a symbol that cannot be calculated automatically.'
    )
  }
  if (PLAIN_NUMBER_PATTERN.test(text)) {
    return unsupported('Add an operation, such as 2 + 3, to check a calculation.')
  }

  const parts = findComparison(text)
  if (parts === 'multiple') {
    return unsupported('Use only one equals sign or comparison at a time.')
  }

  try {
    if (!parts) {
      const { value, steps } = evaluateSide(text)
      return { kind: 'value', value, steps }
    }

    const leftText = parts.left.trim()
    const rightText = parts.right.trim()
    const leftMissing = leftText === '' || leftText === '?'
    const rightMissing = rightText === '' || rightText === '?'
    const isEquation = parts.operator === '=' || parts.operator === '=='

    if (isEquation) {
      if (leftMissing && rightMissing) {
        return unsupported('Add the numbers you want to check.')
      }
      if (leftMissing || rightMissing) {
        const { value, steps } = evaluateSide(leftMissing ? rightText : leftText)
        return { kind: 'answer', value, steps }
      }
      const left = evaluateSide(leftText)
      const right = evaluateSide(rightText)
      return {
        kind: 'equation',
        left: left.value,
        right: right.value,
        correct: nearlyEqual(left.value, right.value),
        steps: [...left.steps, ...right.steps].slice(0, MAX_STEPS),
      }
    }

    if (leftMissing || rightMissing) {
      return unsupported('A comparison needs a number on both sides.')
    }
    const left = evaluateSide(leftText)
    const right = evaluateSide(rightText)
    const correct =
      parts.operator === '>'
        ? left.value > right.value
        : parts.operator === '<'
          ? left.value < right.value
          : parts.operator === '>='
            ? left.value >= right.value || nearlyEqual(left.value, right.value)
            : parts.operator === '<='
              ? left.value <= right.value || nearlyEqual(left.value, right.value)
              : !nearlyEqual(left.value, right.value)

    return {
      kind: 'comparison',
      left: left.value,
      right: right.value,
      operator: parts.operator,
      correct,
      steps: [...left.steps, ...right.steps].slice(0, MAX_STEPS),
    }
  } catch (error) {
    if (error instanceof MathParseError) return unsupported(error.message)
    return unsupported('This expression is too complex to check.')
  }
}
