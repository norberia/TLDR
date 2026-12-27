import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
const load = (locale) =>
  JSON.parse(readFileSync('extension/_locales/' + locale + '/messages.json', 'utf8'))
test('Chinese and English use matching UI keys and placeholders', () => {
  const english = load('en')
  for (const locale of ['zh_CN', 'zh_TW']) {
    const catalog = load(locale)
    assert.deepEqual(Object.keys(catalog).sort(), Object.keys(english).sort())
    for (const [key, value] of Object.entries(catalog)) {
      assert.ok(value.message.trim(), key)
      assert.deepEqual(value.placeholders, english[key].placeholders, key)
      for (const name of Object.keys(value.placeholders || {})) {
        assert.ok(value.message.includes('$' + name + '$'), key)
        assert.ok(english[key].message.includes('$' + name + '$'), key)
      }
    }
  }
})
