import { LIMITS } from '../limits'

const FOLDS: Readonly<Record<string, string>> = {
  ä: 'ae',
  ö: 'oe',
  ü: 'ue',
  ß: 'ss',
  à: 'a',
  á: 'a',
  â: 'a',
  é: 'e',
  è: 'e',
  ê: 'e',
  í: 'i',
  ì: 'i',
  ó: 'o',
  ò: 'o',
  ú: 'u',
  ù: 'u',
  ñ: 'n',
}

/**
 * Closed stopword list. Matching ignores these words on both the indexed text
 * and the query, so a query made only of stopwords has no searchable terms.
 */
const STOPWORDS = new Set([
  'a',
  'an',
  'the',
  'and',
  'or',
  'but',
  'for',
  'nor',
  'so',
  'yet',
  'with',
  'from',
  'into',
  'onto',
  'over',
  'under',
  'than',
  'then',
  'that',
  'this',
  'these',
  'those',
  'was',
  'were',
  'been',
  'being',
  'are',
  'is',
  'am',
  'be',
  'have',
  'has',
  'had',
  'not',
  'you',
  'your',
  'our',
  'their',
  'its',
  'it',
  'of',
  'to',
  'in',
  'on',
  'at',
  'by',
  'as',
  'if',
  'about',
  'der',
  'die',
  'das',
  'den',
  'dem',
  'des',
  'ein',
  'eine',
  'einer',
  'einem',
  'einen',
  'und',
  'oder',
  'aber',
  'fuer',
  'von',
  'mit',
  'auf',
  'ist',
  'sind',
  'war',
  'nicht',
  'auch',
  'als',
  'bei',
  'nach',
  'aus',
  'wie',
  'sich',
  'im',
  'zu',
  'zum',
  'zur',
  'dass',
])

/**
 * Lexical tokens for the Firestore index.
 *
 * The same function prepares stored text and queries:
 * NFKC, lower case, split on letters and numbers, drop short words and
 * stopwords, fold umlauts (ä to ae, ö to oe, ü to ue, ß to ss).
 * There is no stemming and no synonym list. Only the first
 * {@link LIMITS.maxTokens} tokens are kept, with earlier text winning.
 */
export function tokenize(text: string): string[] {
  const normalized = text.normalize('NFKC').toLowerCase()
  const parts = normalized.split(/[^\p{L}\p{N}]+/u)
  const tokens: string[] = []
  const seen = new Set<string>()

  for (const part of parts) {
    if (part.length < LIMITS.minTokenLength || part.length > LIMITS.maxTokenLength) continue
    const token = foldToken(part)
    if (STOPWORDS.has(token) || seen.has(token)) continue
    seen.add(token)
    tokens.push(token)
    if (tokens.length >= LIMITS.maxTokens) break
  }

  return tokens
}

export function foldToken(token: string): string {
  let folded = ''
  for (const char of token) folded += FOLDS[char] ?? char
  return folded
}
