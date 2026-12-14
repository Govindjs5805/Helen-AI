const SMALL = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen',
  'seventeen', 'eighteen', 'nineteen',
]
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion']

const PHONE_PATTERN =
  /^(?:\+?\d{1,3}[ .-]?)?(?:\(\d{2,4}\)[ .-]?)?\d{3,4}[ .-]\d{3,4}(?:[ .-]\d{2,4})?$/
const DATE_PATTERN = /^\d{4}-\d{1,2}-\d{1,2}$|^\d{1,2}\/\d{1,2}\/\d{2,4}$/
const NUMERIC_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
const SIMPLE_SUBTRACTION_PATTERN = /^\s*[+-]?\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?\s*$/
const STRONG_MATH_PATTERN = /[=+*/^<>%×÷·−≤≥≠≈√±°∞]/
const SUPERSCRIPT_OR_ROOT_PATTERN = /[²³√½¼¾⅓⅔]/
const WORD_HYPHEN_PATTERN = /\b[a-zA-Z]{2,}(?:-[a-zA-Z]{2,})+\b/g
const NUMBER_HYPHEN_PATTERN = /\b(?:\d+-[a-zA-Z]+|[a-zA-Z]+-\d+)(?:-[a-zA-Z0-9]+)*\b/g
const ISO_DATE_PATTERN = /\b\d{4}-\d{1,2}-\d{1,2}\b/g
const SLASH_DATE_PATTERN = /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g
const PHONE_IN_TEXT_PATTERN = /\b\+?\d{1,3}[.-]\d{2,4}[.-]\d{3,4}(?:[.-]\d{2,4})?\b/g
const TIME_PATTERN = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g

function threeDigitsToWords(value: number): string {
  const parts: string[] = []
  const hundreds = Math.floor(value / 100)
  const remainder = value % 100
  if (hundreds > 0) parts.push(`${SMALL[hundreds]} hundred`)
  if (remainder >= 20) {
    const tens = Math.floor(remainder / 10)
    const ones = remainder % 10
    parts.push(ones === 0 ? TENS[tens] : `${TENS[tens]}-${SMALL[ones]}`)
  } else if (remainder > 0) {
    parts.push(SMALL[remainder])
  }
  return parts.join(' ')
}

function integerToWords(digits: string): string {
  const trimmed = digits.replace(/^0+(?=\d)/, '')
  if (trimmed === '0') return 'zero'
  const groups: string[] = []
  for (let end = trimmed.length; end > 0; end -= 3) {
    groups.unshift(trimmed.slice(Math.max(0, end - 3), end))
  }
  if (groups.length > SCALES.length) {
    return trimmed.split('').map(digit => SMALL[Number(digit)]).join(' ')
  }
  return groups
    .map((group, index) => {
      const value = Number(group)
      if (value === 0) return ''
      const scale = SCALES[groups.length - 1 - index]
      return `${threeDigitsToWords(value)}${scale ? ` ${scale}` : ''}`
    })
    .filter(Boolean)
    .join(' ')
}

/**
 * Convert a number (or numeric string) into spoken English words. Decimals
 * are read digit by digit, and leading zeros are preserved as digits.
 */
export function numberToWords(value: number | string): string {
  const raw = typeof value === 'number' ? String(value) : value.trim()
  const cleaned = raw.replace(/,/g, '')
  if (!cleaned || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(cleaned)) return raw

  const negative = cleaned.startsWith('-')
  const unsigned = cleaned.replace(/^[+-]/, '')
  const [integerPart = '0', decimalPart] = unsigned.split('.')
  const integerWords = integerPart.length > 1 && integerPart.startsWith('0')
    ? integerPart.split('').map(digit => SMALL[Number(digit)]).join(' ')
    : integerToWords(integerPart || '0')

  const decimalWords = decimalPart
    ? ` point ${decimalPart.split('').map(digit => SMALL[Number(digit)]).join(' ')}`
    : ''

  return `${negative ? 'negative ' : ''}${integerWords}${decimalWords}`
}

function encodeIndex(index: number): string {
  let value = index
  let encoded = ''
  do {
    encoded = String.fromCharCode(97 + (value % 26)) + encoded
    value = Math.floor(value / 26)
  } while (value > 0)
  return encoded
}

function decodeIndex(encoded: string): number {
  return [...encoded].reduce((total, letter) => total * 26 + (letter.charCodeAt(0) - 97), 0)
}

function protectMatches(text: string, pattern: RegExp, protectedValues: string[]): string {
  return text.replace(pattern, match => {
    const token = `\uE000${encodeIndex(protectedValues.length)}\uE001`
    protectedValues.push(match)
    return token
  })
}

/**
 * True when the text contains symbols that should be read as maths. A plain
 * hyphen is not enough on its own, so dates, phone numbers, and hyphenated
 * words do not count.
 */
export function hasMathSymbols(text: string): boolean {
  return STRONG_MATH_PATTERN.test(text) || SUPERSCRIPT_OR_ROOT_PATTERN.test(text)
}

/**
 * Whether the text looks like a maths expression rather than ordinary prose.
 * This deliberately does not treat every hyphen as a minus sign.
 */
export function looksLikeMath(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (PHONE_PATTERN.test(trimmed) || DATE_PATTERN.test(trimmed)) return false
  if (NUMERIC_PATTERN.test(trimmed)) return true
  if (/^[+-]?(?:\d{1,3}(?:,\d{3})+)(?:\.\d*)?$/.test(trimmed)) return true
  if (SIMPLE_SUBTRACTION_PATTERN.test(trimmed)) return true
  if (/^\s*[+-]?\d+(?:\.\d+)?\s*-\s*-\s*\d+(?:\.\d+)?\s*$/.test(trimmed)) return true
  if (/\d\s*!/.test(trimmed)) return true
  if (STRONG_MATH_PATTERN.test(trimmed)) return true
  if (SUPERSCRIPT_OR_ROOT_PATTERN.test(trimmed)) return true
  return /^\s*\d+(?:\.\d+)?\s*[a-zA-Z]\s*$/.test(trimmed)
}

/**
 * Convert a maths expression into words suitable for speech synthesis.
 * Ordinary prose is returned unchanged, so dates, phone numbers, and
 * hyphenated words are never mistaken for subtraction.
 */
export function speakMath(input: string): string {
  const original = input.trim()
  if (!original || !looksLikeMath(original)) return original

  const protectedValues: string[] = []
  let text = original

  // Protect values where a hyphen or slash is not a maths operator.
  text = protectMatches(text, ISO_DATE_PATTERN, protectedValues)
  text = protectMatches(text, SLASH_DATE_PATTERN, protectedValues)
  text = protectMatches(text, PHONE_IN_TEXT_PATTERN, protectedValues)
  text = protectMatches(text, TIME_PATTERN, protectedValues)
  text = protectMatches(text, WORD_HYPHEN_PATTERN, protectedValues)
  text = protectMatches(text, NUMBER_HYPHEN_PATTERN, protectedValues)

  // Normalise symbols before applying the operator rules below.
  text = text
    .replace(/−/g, '-')
    .replace(/×/g, '*')
    .replace(/·/g, '*')
    .replace(/÷/g, '/')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/≈/g, ' approximately equals ')
    .replace(/±/g, ' plus or minus ')
    .replace(/√/g, ' square root of ')
    .replace(/π/g, ' pi ')
    .replace(/∞/g, ' infinity ')
    .replace(/°/g, ' degrees ')
    .replace(/²/g, ' squared')
    .replace(/³/g, ' cubed')
    .replace(/½/g, ' one half ')
    .replace(/¼/g, ' one quarter ')
    .replace(/¾/g, ' three quarters ')
    .replace(/⅓/g, ' one third ')
    .replace(/⅔/g, ' two thirds ')

  // Mixed numbers: 1 1/2 -> "one and one over two".
  text = text.replace(/\b(\d+)\s+(\d+)\s*\/\s*(\d+)\b/g, '$1 and $2 over $3')
  // Unspaced fractions: 3/4 -> "three over four".
  text = text.replace(/\b(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\b/g, (match, numerator: string, denominator: string) =>
    match.includes(' ') ? match : `${numerator} over ${denominator}`
  )
  // Exponents: 2^3 -> "two to the power of three".
  text = text.replace(
    /\b([a-zA-Z0-9.]+)\s*\^\s*([a-zA-Z0-9.]+)\b/g,
    '$1 to the power of $2'
  )
  // Percentages before the multiplication symbol is handled.
  text = text.replace(/\b(\d+(?:\.\d+)?)\s*%/g, '$1 percent')

  // Subtraction and negative signs. Hyphenated words are protected above.
  text = text.replace(/(\d|\)|[a-zA-Z])\s*-\s*-\s*(?=\d)/g, '$1 minus negative ')
  text = text.replace(/(\d|\)|[a-zA-Z])\s*-\s*(?=\d|\(|[a-zA-Z])/g, '$1 minus ')
  text = text.replace(/(^|[\s(=,;:+\-*/^<>])\s*-\s*(?=\d|\.)/g, '$1negative ')

  text = text
    .replace(/(\d|\))\s*\(/g, '$1 times (')
    .replace(/\*/g, ' times ')
    .replace(/\//g, ' divided by ')
    .replace(/<=/g, ' is less than or equal to ')
    .replace(/>=/g, ' is greater than or equal to ')
    .replace(/!=/g, ' is not equal to ')
    .replace(/</g, ' is less than ')
    .replace(/>/g, ' is greater than ')
    .replace(/==/g, ' equals ')
    .replace(/=/g, ' equals ')
    .replace(/(\d)\s*!/g, '$1 factorial')
    .replace(/\+/g, ' plus ')
    .replace(/\(/g, ' open bracket ')
    .replace(/\)/g, ' close bracket ')

  // Implicit multiplication: 2x -> "two x".
  text = text.replace(/(\d)\s*([a-zA-Z])/g, '$1 $2')

  text = text
    .replace(/\b\d{1,3}(?:,\d{3})+(?:\.\d+)?\b/g, match => numberToWords(match))
    .replace(/(?:\d+(?:\.\d+)?|\.\d+)/g, match => numberToWords(match))

  text = text.replace(/\uE000([a-z]+)\uE001/g, (_match, encoded: string) => {
    return protectedValues[decodeIndex(encoded)] ?? ''
  })

  return text
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim()
}

const READ_ALONG_RANGE_PATTERN = /^\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?$/
const READ_ALONG_NUMBER_PATTERN =
  /^[+-]?(?:\d[\d,]*(?:\.\d*)?|\.\d+)(?:[%°!]|[²³])?$/
const READ_ALONG_NUMBER_LETTER_PATTERN = /^\d+(?:\.\d+)?[a-zA-Z][²³]?$/
const READ_ALONG_SYMBOL_PATTERN = /[=+*/^<>%×÷·−≤≥≠≈√±°∞²³½¼¾⅓⅔]/

/**
 * True when a token is best treated as one maths token for read-along
 * highlighting. Ordinary words, dates, phone numbers, hyphenated words, and
 * simple number ranges such as "3-5" return false.
 */
export function isMathToken(token: string): boolean {
  const trimmed = token.trim()
  if (!trimmed || READ_ALONG_RANGE_PATTERN.test(trimmed)) return false
  if (!looksLikeMath(trimmed)) return false
  return (
    READ_ALONG_NUMBER_PATTERN.test(trimmed) ||
    READ_ALONG_NUMBER_LETTER_PATTERN.test(trimmed) ||
    READ_ALONG_SYMBOL_PATTERN.test(trimmed)
  )
}

/** Spoken form for a single maths token, used by the read-along builder. */
export function speakMathToken(token: string): string {
  return speakMath(token)
}
