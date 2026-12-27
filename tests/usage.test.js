import test from 'node:test'
import assert from 'node:assert/strict'
import { dayKey, today, formatMillions, totalTokens } from '../extension/usage.js'

test('M displays small nonzero calls and exact million counts', () => {
  assert.equal(formatMillions(0), '0.000 M')
  assert.equal(formatMillions(1), '0.000001 M')
  assert.equal(formatMillions(1234), '0.001234 M')
  assert.equal(formatMillions(1250000), '1.250 M')
})
test('use reported totals without double-counting cached or reasoning tokens', () => {
  assert.equal(totalTokens({ total_tokens: 100, prompt_tokens: 70, completion_tokens: 30 }), 100)
  assert.equal(
    totalTokens({ prompt_tokens: '123', completion_tokens: 27, prompt_cache_hit_tokens: 25 }),
    150,
  )
  assert.equal(totalTokens({ input_tokens: 2, output_tokens: 3 }), 5)
  assert.equal(totalTokens({ total_tokens: 0 }), 0)
  for (const u of [
    null,
    undefined,
    {},
    { prompt_tokens: 100 },
    { total_tokens: -1 },
    { total_tokens: 0.5 },
  ])
    assert.equal(totalTokens(u), null)
})
test('local calendar rollover clears both tokens and missing response counts', () => {
  const evening = dayKey(new Date(2026, 11, 31, 23, 59, 59))
  const tomorrow = dayKey(new Date(2027, 0, 1, 0, 0, 0))
  const saved = { day: evening, tokens: 888, reported: 1, missing: 3 }
  assert.equal(today(saved, evening).tokens, 888)
  assert.deepEqual(today(saved, tomorrow), { day: tomorrow, tokens: 0, reported: 0, missing: 0 })
})
