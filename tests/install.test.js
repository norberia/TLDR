import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { resolve } from 'node:path'

test('unmodified extension loads and sends no requests before setup', { timeout: 30000 }, async t => {
  const dir = resolve('extension')
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    executablePath: process.env.TLDR_BROWSER,
    headless: true,
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
  })
  t.after(() => context.close())
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const origin = 'chrome-extension://' + new URL(worker.url()).host
  const page = await context.newPage()
  await page.goto(origin + '/options.html')
  assert.equal(await page.locator('input').count(), 3)
  assert.equal(await page.inputValue('#key'), '')
  const requests = []
  await context.route('**/*', route => {
    requests.push(route.request().url())
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<a href="https://www.sohu.com/a/123_456">明天突然减12℃，发生了什么？</a>',
    })
  })
  await page.goto('https://news.sina.com.cn/')
  await page.waitForTimeout(800)
  assert.deepEqual(requests, ['https://news.sina.com.cn/'])
  assert.equal(await page.innerText('a'), '明天突然减12℃，发生了什么？')
})
