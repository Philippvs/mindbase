import assert from 'node:assert/strict'
import test from 'node:test'

import { LIMITS } from '../lib/domain/limits.js'
import { tokenize } from '../lib/domain/search/tokenizer.js'

test('tokenizer folds case and German umlauts', () => {
  assert.deepEqual(tokenize('Antifragilität'), ['antifragilitaet'])
  assert.deepEqual(tokenize('FÜR'), tokenize('fuer'))
})

test('tokenizer keeps every searchable word', () => {
  assert.deepEqual(tokenize('Composite, index!'), ['composite', 'index'])
})

test('tokenizer drops stopwords and one-letter tokens', () => {
  assert.deepEqual(tokenize('The API and a plan'), ['api', 'plan'])
  assert.deepEqual(tokenize('der und die'), [])
})

test('tokenizer caps the token list', () => {
  const words = Array.from({ length: LIMITS.maxTokens + 10 }, (_, index) => `word${index}`)
  assert.equal(tokenize(words.join(' ')).length, LIMITS.maxTokens)
  assert.equal(tokenize(words.join(' '))[0], 'word0')
})
