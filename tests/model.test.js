import { test } from 'node:test'
import assert from 'node:assert/strict'
import { endpoint, validate, systemPrompt } from '../extension/model.js'
import '../extension/sites.js'

const evidence = '受冷空气影响，预计明日气温将下降12℃，最低气温为5℃。'
function check(title, quote = evidence) {
  return validate(JSON.stringify({ title, evidence: quote }), '市气象台称，' + evidence)
}

test('distinguishes a fall of 12 degrees from a temperature of minus 12', () => {
  assert.ok(check('受冷空气影响，预计明天降温12℃'))
  assert.ok(check('预计明日最低气温为5摄氏度'))
  for (const value of [
    '-12℃',
    '零下12℃',
    '12摄氏度',
    '−12℃',
    '负12℃',
    '零下5℃',
    '降温5℃',
    '升温12℃',
  ]) {
    assert.equal(check('预计明日气温' + value), null, value)
  }
})
test('rejects invented numbers, unsupported quotes and HTML', () => {
  assert.equal(check('明天全市降温18℃'), null)
  assert.equal(check('市气象台预计明日大幅降温', '原文中没有这一句话'), null)
  assert.equal(check('<b>明天气温下降</b>'), null)
})
test('normalizes provider endpoints and requires secure remote hosts', () => {
  for (const base of ['https://example.org/v1/', 'https://example.org/v1/chat/completions']) {
    assert.equal(endpoint(base).href, 'https://example.org/v1/chat/completions')
  }
  for (const base of [
    'http://example.org',
    'http://localhost:11434/v1',
    'http://127.0.0.1/v1',
    'https://localhost/',
    'https://127.0.0.1',
    'https://[::1]',
    'https://192.168.1.9/v1',
    'https://model.local',
    'file:///tmp',
    'https://a:b@example.org',
    'https://example.org/?key=test',
  ]) {
    assert.throws(() => endpoint(base))
  }
})
test('limits article retrieval to known paths and removes tracking data', () => {
  assert.equal(
    articleURL('http://www.sohu.com/a/123_456?track=1#section'),
    'https://www.sohu.com/a/123_456',
  )
  for (const url of [
    'https://example.org/a/123_456',
    'https://www.sohu.com.evil.test/a/123_456',
    'https://news.sina.com.cn/',
    'https://www.163.com:8080/article/abc.html',
    'https://www.sohu.com/login',
  ]) {
    assert.equal(articleURL(url), null)
  }
})
test('does not confuse percentage points with percentages or omit scale', () => {
  const evidence = '集团预计营收增加12亿元，利润率同比提高2个百分点。'
  for (const title of ['集团预计利润率同比提高2%', '集团预计营收增加12万元']) {
    assert.equal(validate(JSON.stringify({ title, evidence }), evidence), null)
  }
})

test('Toutiao and Baijiahao keep complete identifiers without tracking parameters', () => {
  const id = '1885682665059897209'
  assert.equal(
    articleURL('http://baijiahao.baidu.com/s?for=pc&id=' + id + '&wfr=spider'),
    'https://baijiahao.baidu.com/s?id=' + id,
  )
  assert.equal(
    articleURL('https://www.toutiao.com/article/' + id + '?source=feed'),
    'https://www.toutiao.com/article/' + id + '/',
  )
  for (const url of [
    'https://baijiahao.baidu.com/builder/theme/bjh/login',
    'https://baijiahao.baidu.com/s?id=' + id + '&id=' + id,
    'https://baijiahao.baidu.com/s?id=abc',
    'https://baijiahao.baidu.com.evil.test/s?id=' + id,
    'https://www.toutiao.com/video/' + id + '/',
    'https://www.toutiao.com/trending/' + id + '/',
    'https://news.baidu.com/search?word=天气',
  ])
    assert.equal(articleURL(url), null)
})

test('target language follows UI, while source evidence stays verbatim', () => {
  for (const kind of ['post', 'news']) {
    assert.match(systemPrompt(kind, 'en'), /title in English/)
    assert.match(systemPrompt(kind, 'zh-CN'), /title in Simplified Chinese/)
    assert.match(systemPrompt(kind, 'zh-TW'), /title in Traditional Chinese/)
  }
  const translation = (title, evidence, lang) =>
    validate(JSON.stringify({ title, evidence }), evidence, lang)
  const en = 'The forecast calls for a 12°C drop tomorrow, with a low of 5°C.'
  assert.ok(
    translation('Temperatures will fall by 12°C tomorrow, with a low of 5°C', evidence, 'en'),
  )
  assert.ok(translation('预计明天降温12℃，最低气温5℃', en, 'zh-CN'))
  assert.ok(translation('預計明天降溫12℃，最低氣溫5℃', en, 'zh-TW'))
  assert.ok(translation('The forecast low is -12°C', '天气预报显示最低气温为零下12℃。', 'en'))
  assert.equal(translation('Temperatures will fall to 12°C tomorrow', evidence, 'en'), null)
  assert.equal(translation('Tomorrow will be −12°C', evidence, 'en'), null)
  assert.equal(translation('明天最低气温12℃', en, 'zh-CN'), null)
  assert.equal(translation('明日降温12℃', evidence, 'en'), null)
  assert.equal(translation('Expect a cold day', en, 'zh-CN'), null)
  assert.equal(
    validate(JSON.stringify({ title: 'Tomorrow will be colder', evidence: en }), evidence, 'en'),
    null,
  )
})
test('translated scales and percentage points remain comparable', () => {
  const evidence = '公司收入达到12亿元，利润率提高2个百分点。'
  const run = (title) => validate(JSON.stringify({ title, evidence }), evidence, 'en')
  assert.ok(run('Revenue reached 1.2 billion yuan and margins rose 2 percentage points'))
  assert.equal(run('Revenue reached 12 billion yuan'), null)
  assert.equal(run('Margins rose 2%'), null)
})
