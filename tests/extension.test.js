import { launchBrave } from '../scripts/brave.js'
import test from 'node:test'
import assert from 'node:assert/strict'

test(
  'MV3: settings, lazy news links, grounded titles, cache and fallback',
  { timeout: 45000 },
  async (t) => {
    const calls = []
    const evidence = '市气象台预计，受冷空气影响，明天全市平均气温将下降12℃，最低气温预计为5℃。'
    const modelURL = 'https://www.sohu.com/v1/chat/completions'
    const { context, worker } = await launchBrave()
    t.after(() => context.close())
    const origin = 'chrome-extension://' + new URL(worker.url()).host
    const lang = await worker.evaluate(() => chrome.i18n.getMessage('language'))
    const title =
      lang === 'en'
        ? 'Temperatures forecast to fall by 12°C tomorrow'
        : '市气象台预计明天全市平均气温下降12℃'
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    page.on('pageerror', (e) => console.error(e))
    const hits = []
    const article = 'https://news.sina.com.cn/c/2026-01-01/doc-test001.shtml'
    const original = '明天突然减12℃，发生了什么？'
    await context.route('https://**/*', async (route) => {
      const url = route.request().url()
      if (url === modelURL) {
        const req = route.request()
        const data = req.postDataJSON()
        calls.push({ url: new URL(url).pathname, auth: req.headers().authorization, data })
        const result = { title, evidence }
        if (data.messages[1].content.includes('无效证据'))
          result.evidence = '完全不存在于文章中的引文'
        return route.fulfill({
          json: {
            usage: { total_tokens: 1250 },
            choices: [{ message: { content: JSON.stringify(result) } }],
          },
        })
      }
      if (url === 'https://news.sina.com.cn/')
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<a id="one" href="${article}?tracking=x"><strong>${original}</strong></a>
      <a id="duplicate" style="color:white;background:black" href="${article}">${original}</a>
      <a href="/news/">一个普通的新闻分类</a>
      <div style="height:2500px"></div>
      <a id="two" href="https://www.sohu.com/a/222_789">${original}</a>`,
        })
      if (url.endsWith('/doc-direct.shtml'))
        return route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<h1 class="main-title">${original}</h1><div id="article"><p>${evidence}</p>
        <p>请及时关注气象台发布的信息，外出注意天气变化并做好准备。</p></div>`,
        })
      if (url.endsWith('/doc-blocked.shtml')) return route.fulfill({ status: 403 })
      hits.push(url)
      const tag = url.includes('sohu')
        ? 'id="mp-editor"'
        : url.includes('163.com')
          ? 'class="post_body"'
          : 'id="article"'
      const suffix = url.includes('invalid') ? '无效证据' : ''
      await route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<div ${tag}><h1>标题不应发送</h1><p>${evidence}</p><p>这是用于离线测试的模拟天气新闻，后续气温还可能继续变化，请关注预报。${suffix}</p><script>throw Error("never")</script></div>`,
      })
    })
    await page.goto(origin + '/options.html')
    if (process.env.TLDR_PREVIEW) {
      await page.setViewportSize({ width: 760, height: 1220 })
      await page.screenshot({ path: process.env.TLDR_PREVIEW, fullPage: true })
    }
    assert.equal(await page.innerText('#tokens'), '0.000 M')
    const usage = () =>
      worker.evaluate(async () => (await chrome.storage.local.get('dailyUsage')).dailyUsage)
    await page.fill('#base', 'https://www.sohu.com/v1')
    assert.equal(await page.locator('#key').evaluate((el) => el.required), true)
    await page.fill('#key', 'test-only')
    await page.fill('#model', 'fixture')
    await page.click('#test')
    await page.waitForFunction(
      () =>
        document.querySelector('output').textContent.includes(' · ') ||
        document.querySelector('.error'),
    )
    assert.match(await page.innerText('output'), /连接成功|連線成功|Connected/)
    await page.locator('#tokens').getByText('0.00125 M').waitFor()
    assert.match(await page.getAttribute('#usage', 'title'), /1,250 (?:tokens|Token)/)
    await page.click('#save')
    await page.getByText(/已保存|已儲存|Saved/).waitFor()
    assert.equal(await page.inputValue('#key'), '')
    assert.equal(await page.isVisible('#forget'), true)
    await page.goto('https://news.sina.com.cn/')
    await page.waitForTimeout(100)
    assert.equal(hits.length, 0)
    await page.locator('#one strong').getByText(title).waitFor()
    await page.locator('#duplicate [data-tldr-mark]').waitFor()
    await t.test(
      'bubble follows headline contrast and retains the original text color',
      async () => {
        const color = (selector) =>
          page.locator(selector + ' [data-tldr-mark] svg path:last-child').getAttribute('fill')
        assert.equal(await color('#one'), '#111')
        assert.equal(await color('#duplicate'), 'white')
        assert.equal(
          await page.locator('#duplicate').evaluate((el) => getComputedStyle(el).color),
          'rgb(255, 255, 255)',
        )
      },
    )
    assert.equal(await page.innerText('#duplicate'), title)
    assert.equal(await page.locator('[data-tldr-mark]').count(), 2)
    assert.equal(await page.locator('#one strong [data-tldr-mark]').count(), 1)
    assert.equal(await page.getAttribute('#one', 'href'), article + '?tracking=x')
    const tooltip = await page.getAttribute('#one', 'title')
    assert.ok(tooltip.includes(original))
    assert.match(tooltip, /原标题|原標題|Original headline/)
    assert.match(tooltip, /正文依据|內文依據|Source excerpt/)
    assert.deepEqual(hits, [article])
    assert.equal(calls.length, 2)
    const target =
      lang === 'en' ? 'English' : lang === 'zh-TW' ? 'Traditional Chinese' : 'Simplified Chinese'
    assert.ok(calls.every((call) => call.data.messages[0].content.includes('title in ' + target)))
    assert.ok(tooltip.includes(evidence))
    assert.equal(calls[1].auth, 'Bearer test-only')
    assert.equal(calls[1].url, '/v1/chat/completions')
    assert.equal(calls[1].data.model, 'fixture')
    assert.ok(!calls[1].data.messages[1].content.includes('标题不应发送'))
    await page.reload()
    await page.locator('#one strong').getByText(title).waitFor()
    assert.equal(hits.length, 1)
    await page.locator('#two').scrollIntoViewIfNeeded()
    await page.locator('#two').getByText(title).waitFor()
    assert.equal(hits.length, 2)
    await page.evaluate((original) => {
      const a = document.createElement('a')
      a.href = 'https://www.163.com/news/article/ABC123.html'
      a.id = 'added'
      a.textContent = original
      document.body.append(a)
    }, original)
    await page.locator('#added').getByText(title).waitFor()
    await page
      .locator('#added')
      .evaluate((a) => (a.href = 'https://www.163.com/news/article/invalid.html'))
    await page.waitForTimeout(850)
    assert.equal(calls.length, 5)
    assert.equal(await page.innerText('#added'), original)
    assert.equal(await page.locator('#added [data-tldr-mark]').count(), 0)
    await page.goto('https://news.sina.com.cn/c/doc-direct.shtml')
    await page.locator('h1').getByText(title).waitFor()
    assert.equal(calls.length, 6)
    assert.equal(hits.length, 4)
    await page.evaluate((original) => {
      const a = document.createElement('a')
      a.href = '/c/doc-blocked.shtml'
      a.textContent = original
      document.body.append(a)
    }, original)
    await page.waitForTimeout(700)
    assert.equal(await page.innerText('a'), original)
    assert.equal(await page.locator('a [data-tldr-mark]').count(), 0)
    assert.equal(await page.locator('h1 [data-tldr-mark]').count(), 1)
    assert.equal(calls.length, 6)
    assert.equal((await usage()).tokens, 6 * 1250)
    await t.test('ten concurrent model calls, then queued titles and cached marks', async () => {
      const list = 'https://news.sina.com.cn/list/'
      const html = Array.from(
        { length: 20 },
        (_, i) => `<a href="/c/doc-batch${i}.shtml">${original}</a>`,
      ).join('')
      await context.route(list, (route) =>
        route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<style>body{font:16px/28px sans-serif}a{display:block;color:#224466;text-decoration:none}</style>${html}`,
        }),
      )
      let active = 0
      let peak = 0
      let total = 0
      const gate = Promise.withResolvers()
      await context.route(modelURL, async (route) => {
        active++
        total++
        const position = total
        peak = Math.max(peak, active)
        await gate.promise
        if (position > 1 && position <= 10)
          await page.locator('a').last().locator('[data-tldr-mark]').waitFor()
        await new Promise((resolve) => setTimeout(resolve, 100))
        active--
        await route.fulfill({
          json: {
            usage: { prompt_tokens: 900, completion_tokens: 100 },
            choices: [{ message: { content: JSON.stringify({ title, evidence }) } }],
          },
        })
      })
      await page.goto(list)
      try {
        for (let n = 0; n < 50 && active < 10; n++) await page.waitForTimeout(100)
        await page.waitForTimeout(100)
        await page.locator('a').last().hover()
        assert.equal(active, 10)
        assert.equal(total, 10)
        assert.equal(await page.locator('[data-tldr-mark]').count(), 0)
      } finally {
        gate.resolve()
      }
      await page.locator('[data-tldr-mark]').nth(19).waitFor()
      assert.ok(hits.filter((url) => url.includes('doc-batch'))[10].endsWith('doc-batch19.shtml'))
      assert.equal(peak, 10)
      assert.equal(total, 20)
      await page.reload()
      await page.locator('[data-tldr-mark]').nth(19).waitFor()
      assert.equal(total, 20)
      assert.equal(await page.locator('[data-tldr-mark]').count(), 20)
      assert.equal((await usage()).tokens, 6 * 1250 + 20 * 1000)
      assert.equal((await usage()).reported, 26)
    })
    await t.test('a temporary provider error does not discard later scroll results', async () => {
      const list = 'https://news.sina.com.cn/scroll/'
      await context.route(list, (route) =>
        route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<a href="https://www.163.com/dy/article/FAIL.html">${original}</a>
          <div style="height:3000px"></div><section></section>`,
        }),
      )
      let requests = 0
      await context.route(modelURL, async (route) => {
        requests++
        if (requests === 1) return route.fulfill({ status: 503 })
        return route.fulfill({
          json: { choices: [{ message: { content: JSON.stringify({ title, evidence }) } }] },
        })
      })
      await page.goto(list)
      for (let i = 0; i < 40 && !requests; i++) await page.waitForTimeout(50)
      assert.equal(requests, 1)
      await page.evaluate((original) => {
        document.querySelector('section').innerHTML =
          `<h3><a href="//www.163.com/dy/article/LATER.html">${original}</a></h3>`
      }, original)
      await page.locator('h3').scrollIntoViewIfNeeded()
      await page.locator('h3 [data-tldr-mark]').waitFor({ timeout: 3000 })
      assert.equal(requests, 2)
      await page.locator('a').first().scrollIntoViewIfNeeded()
      await page.locator('a').first().locator('[data-tldr-mark]').waitFor()
      assert.equal(requests, 3)
    })
    await t.test(
      'rate limiting resumes visible stories and hover respects Retry-After',
      async () => {
        const list = 'https://news.sina.com.cn/limited/'
        await context.route(list, (route) =>
          route.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: `<a href="https://www.163.com/dy/article/LIMITED.html">${original}</a>`,
          }),
        )
        const times = []
        await context.route(modelURL, async (route) => {
          times.push(Date.now())
          if (times.length === 1)
            return route.fulfill({ status: 429, headers: { 'Retry-After': '1' } })
          return route.fulfill({
            json: { choices: [{ message: { content: JSON.stringify({ title, evidence }) } }] },
          })
        })
        await page.goto(list)
        for (let i = 0; i < 40 && !times.length; i++) await page.waitForTimeout(50)
        assert.equal(times.length, 1)
        await page.waitForTimeout(100)
        await page.evaluate((original) => {
          document.body.insertAdjacentHTML(
            'beforeend',
            `<a href="https://www.163.com/dy/article/DEFERRED.html"><b>${original}</b></a>`,
          )
        }, original)
        await page.locator('b').hover()
        await page.locator('[data-tldr-mark]').nth(1).waitFor()
        assert.equal(times.length, 3)
        assert.ok(times[1] - times[0] >= 990)
      },
    )
    await page.goto(origin + '/options.html')
    await page.waitForFunction(() => document.querySelector('#model').value === 'fixture')
    assert.equal(await page.innerText('#tokens'), '0.0275 M')
    assert.match(
      await page.innerText('#coverage'),
      /仅含已上报用量|僅含已回報用量|Reported usage only/,
    )
    await worker.evaluate(async () => {
      const { dailyUsage } = await chrome.storage.local.get('dailyUsage')
      await chrome.storage.local.set({
        dailyUsage: { ...dailyUsage, reported: 0, tokens: 0, missing: 1 },
      })
    })
    await page.getByText(/接口未返回用量|未收到用量資料|Usage not reported/).waitFor()
    assert.equal(await page.innerText('#tokens'), '— M')
    await worker.evaluate(() =>
      chrome.storage.local.set({
        dailyUsage: { day: '2000-1-1', tokens: 3000000, reported: 1, missing: 0 },
      }),
    )
    await page.getByText('0.000 M').waitFor()
    await t.test('English source on a supported site keeps its English evidence', async () => {
      const url = 'https://news.sina.com.cn/c/doc-language.shtml'
      const quote = 'The city library will reopen on Friday after the repairs are complete.'
      const expected =
        lang === 'en'
          ? 'City library to reopen Friday'
          : lang === 'zh-TW'
            ? '市圖書館將於週五重新開放'
            : '市图书馆将于周五重新开放'
      await context.route(url, (route) =>
        route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<div id="article"><p>${quote}</p></div>`,
        }),
      )
      await context.route(modelURL, (route) =>
        route.fulfill({
          json: {
            choices: [
              { message: { content: JSON.stringify({ title: expected, evidence: quote }) } },
            ],
          },
        }),
      )
      await page.goto('https://news.sina.com.cn/')
      await page.evaluate(
        (url) =>
          (document.body.innerHTML = `<a href="${url}">What happens next at our library?</a>`),
        url,
      )
      await page.getByText(expected).waitFor()
      assert.ok((await page.getAttribute('a', 'title')).includes(quote))
      const cache = await worker.evaluate(
        async () => (await chrome.storage.local.get('cache')).cache,
      )
      assert.ok(Object.keys(cache).length > 0)
      assert.ok(Object.values(cache).every((entry) => entry.encrypted?.data && !entry.result))
      for (const value of [url, expected, quote]) assert.ok(!JSON.stringify(cache).includes(value))
      await page.goto(origin + '/options.html')
      await page.locator('#forget').waitFor()
      assert.equal(await page.inputValue('#key'), '')
      assert.equal(await page.locator('#key').evaluate((el) => el.required), false)
    })
    await page.fill('#base', 'https://www.sohu.com/other-path')
    assert.equal(await page.locator('#key').evaluate((el) => el.required), true)
    await page.fill('#base', 'https://other.example/v1')
    assert.equal(await page.locator('#key').evaluate((el) => el.required), true)
    assert.equal(await page.inputValue('#key'), '')
    await t.test(
      'reusing a news link while a request is pending preserves the new headline',
      async () => {
        const list = 'https://news.sina.com.cn/reuse/'
        const gate = Promise.withResolvers()
        await context.route(list, (route) =>
          route.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: `<a href="/c/doc-reuse.shtml">${original}</a>`,
          }),
        )
        await context.route(modelURL, async (route) => {
          await gate.promise
          return route.fulfill({
            json: { choices: [{ message: { content: JSON.stringify({ title, evidence }) } }] },
          })
        })
        const started = context.waitForEvent('request', {
          predicate: (req) => req.url() === modelURL,
          timeout: 5000,
        })
        await page.goto(list)
        try {
          await started
          await page.locator('a').evaluate((link) => {
            link.after(link.cloneNode(true))
            link.href = '/category/'
            link.textContent = '新闻分类'
            link.title = '栏目'
          })
        } finally {
          gate.resolve()
        }
        await page.locator('a').last().getByText(title).waitFor()
        const reused = page.locator('a').first()
        assert.equal(await reused.innerText(), '新闻分类')
        assert.equal(await reused.getAttribute('title'), '栏目')
        assert.equal(await reused.locator('[data-tldr-mark]').count(), 0)
      },
    )
  },
)
