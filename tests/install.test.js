import { browserPath } from '../scripts/brave.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { resolve } from 'node:path'

test(
  'unmodified extension loads and sends no requests before setup',
  { timeout: 30000 },
  async (t) => {
    const dir = resolve('extension')
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      executablePath: await browserPath(),
      headless: true,
      args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
    })
    t.after(() => context.close())
    const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))
    const origin = 'chrome-extension://' + new URL(worker.url()).host
    const page = await context.newPage()
    await page.goto(origin + '/options.html')
    assert.equal(await page.locator('input').count(), 3)
    assert.equal(await page.inputValue('#key'), '')
    const requests = []
    await context.route('**/*', (route) => {
      requests.push(route.request().url())
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<a href="https://www.sohu.com/a/123_456">明天突然减12℃，发生了什么？</a>',
      })
    })
    await t.test('site list exposes all supported entrances and keeps settings open', async () => {
      const nav = page.getByRole('navigation', { name: '支持的站点' })
      assert.equal(await nav.getByRole('listitem').count(), 7)
      const links = await nav.getByRole('link').evaluateAll((nodes) => nodes.map((a) => a.href))
      assert.deepEqual(links.sort(), [
        'https://news.163.com/',
        'https://news.baidu.com/',
        'https://news.sina.com.cn/',
        'https://news.sohu.com/',
        'https://www.163.com/',
        'https://www.sina.com.cn/',
        'https://www.sohu.com/',
        'https://www.toutiao.com/',
        'https://x.com/',
      ])
      assert.equal(await nav.getByText('公开文章页').count(), 1)
      assert.equal(await nav.getByRole('link', { name: /百家号/ }).count(), 0)
      await page.setViewportSize({ width: 320, height: 560 })
      assert.ok(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            document.querySelector('nav').getBoundingClientRect().bottom <= innerHeight,
        ),
      )
      const opened = context.waitForEvent('page')
      await nav.getByRole('link', { name: /新浪新闻/ }).click()
      const news = await opened
      await news.waitForLoadState()
      assert.equal(news.url(), 'https://news.sina.com.cn/')
      assert.equal(page.url(), origin + '/options.html')
      assert.equal(await news.evaluate(() => window.opener), null)
      await news.waitForTimeout(800)
      assert.deepEqual(requests, ['https://news.sina.com.cn/'])
      assert.equal(await news.innerText('a'), '明天突然减12℃，发生了什么？')
    })
  },
)
