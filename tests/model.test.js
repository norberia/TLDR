import { test } from 'node:test'
import assert from 'node:assert/strict'
import { endpoint, validate } from '../extension/model.js'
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
  assert.equal(endpoint('http://localhost:11434/v1').port, '11434')
  for (const base of [
    'http://example.org',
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
