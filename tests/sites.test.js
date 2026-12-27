import { browserPath } from '../scripts/brave.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { resolve } from 'node:path'

test('new site adapters on offline page fixtures', { timeout: 40000 }, async (t) => {
  const dir = resolve('extension')
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    executablePath: await browserPath(),
    headless: true,
    args: ['--disable-extensions-except=' + dir, '--load-extension=' + dir],
  })
  t.after(() => context.close())
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))
  // No outside traffic. All documents, frames and model responses are synthetic.
  const baidu = 'https://news.baidu.com/'
  const bj = 'https://baijiahao.baidu.com/s?id='
  const tt = 'https://www.toutiao.com/'
  const content = [
    '市图书馆周六闭馆检修',
    '河滨公园周日免费开放',
    '城际列车下周加开两班',
    '社区计划新增儿童活动室',
    '公共自行车本周延长服务时间',
    '城市绿道周五恢复通行',
    '地铁周末增加夜间班次',
  ]
  const english = await worker.evaluate(() => chrome.i18n.getMessage('language') === 'en')
  const headlines = english
    ? [
        'Library closed for repairs on Saturday',
        'Riverside Park opens for free on Sunday',
        'Two more intercity trains next week',
        'Community plans a new playroom',
        'Bicycle service extends operating hours',
        'City trail reopens Friday',
        'Extra night trains this weekend',
      ]
    : content
  const ids = content.map((_, i) => '188568266505989720' + i)
  const original = '最新消息！这件事大家都得知道'
  const paragraph =
    '有关部门在例行发布会上公布了这项安排，相关细则和开放时间将通过各服务窗口公示，请市民留意最新通知并提前规划行程。'
  const requests = []
  const prompts = []
  let inFlight = 0,
    peak = 0
  await context.route('**/*', async (route) => {
    const request = route.request()
    const url = request.url()
    const html = (body) => route.fulfill({ contentType: 'text/html; charset=utf-8', body })
    if (url === 'https://www.sohu.com/test-model/chat/completions') {
      const body = request.postDataJSON().messages[1].content
      prompts.push(body)
      const evidence = content.find((text) => body.includes(text))
      const title = headlines[content.indexOf(evidence)]
      return route.fulfill({
        json: { choices: [{ message: { content: JSON.stringify({ title, evidence }) } }] },
      })
    }
    requests.push(url)
    if (url === baidu)
      return html(`
      <a class="a3" href="http://baijiahao.baidu.com/s?id=${ids[0]}">${original}</a>
      <a href="${bj}${ids[1]}&wfr=home">${original}</a>
      <a href="${bj}${ids[0]}#more">${original}</a>
      <a href="https://www.baidu.com/s?wd=sample">仅供搜索的热门话题</a>`)
    if (url.startsWith(bj)) {
      const i = ids.indexOf(new URL(url).searchParams.get('id'))
      if (i === 0 || i === 2)
        return html(`
        <div id="ssr-content">
          <div id="header"><div>${original}<!--title--></div><div><p>测试发布者</p></div></div>
          <div data-testid="article"><div><p data-source="cke">${content[i]}</p></div>
            <video></video><div><p>${paragraph}</p></div></div>
          <aside><div class="index-module_title_more">不应该改写的相关推荐标题</div></aside>
          <div id="commentModule"><p>用户评论</p></div><footer><p>版权声明</p></footer>
        </div>`)
      if (i === 1)
        return html(
          `<script type="application/ld+json">${JSON.stringify({ '@type': 'NewsArticle', articleBody: content[i] + paragraph })}</script>`,
        )
      return html(`<div class="index-module_articleWrap_ab"><h1>${original}</h1>
        <div class="index-module_textWrap_abc"><span>${content[i]}</span></div>
        <div class="index-module_textWrap_abc"><p>${paragraph}</p></div>
        <aside><div class="index-module_title_more">不应该改写的相关推荐标题</div></aside><div class="index-module_comment_xyz"><p>评论不能当成正文</p></div></div>`)
    }
    if (url === tt + 'scroll/')
      return html(
        `<p><a href="/article/1885682665059897999/">${original}</a></p><div style="height:3000px"></div>`,
      )
    if (url.endsWith('/1885682665059897999/')) return html('<article>加载中</article>')
    if (url === tt)
      return html(`
      <a href="/video/${ids[0]}/">视频不当作文章处理</a>
      <div id="feed"></div>
      <script>setTimeout(()=>document.getElementById('feed').innerHTML=${JSON.stringify(
        ids
          .slice(3, 6)
          .map(
            (id) =>
              '<p><a class="title" href="/article/' +
              id +
              '/?source=list">' +
              original +
              '</a></p>',
          )
          .join(''),
      )},100)</script>`)
    if (url.startsWith(tt + 'article/')) {
      const i = ids.indexOf(new URL(url).pathname.split('/')[2])
      inFlight++
      peak = Math.max(peak, inFlight)
      await new Promise((r) => setTimeout(r, 150))
      inFlight--
      return html(`<div class="article-content"><h1>${original}</h1>
        <article class="syl-article-base tt-article-content"></article></div>
        <script>setTimeout(()=> document.querySelector('article').innerHTML='<p>${content[i]}</p><p>${paragraph}</p>',150)</script>`)
    }
    return route.abort()
  })
  await worker.evaluate(() =>
    chrome.storage.local.set({
      config: {
        base: 'https://www.sohu.com/test-model',
        key: 'fixture-only',
        model: 'fixture',
        version: 'test',
      },
    }),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(7500)
  await t.test('Baidu News normalizes legacy HTTP, separates IDs, and deduplicates', async () => {
    await page.goto(baidu)
    await page.locator('[data-tldr-mark]').nth(2).waitFor()
    assert.deepEqual(await page.locator('a').allTextContents(), [
      headlines[0],
      headlines[1],
      headlines[0],
      '仅供搜索的热门话题',
    ])
    assert.equal(prompts.length, 2)
    assert.equal(requests.filter((url) => url.startsWith(bj)).length, 2)
    assert.ok(prompts.every((body) => !body.includes(original) && !body.includes('评论不能')))
  })
  await t.test('Baijiahao direct article uses its own body, not a cached sibling', async () => {
    await page.goto(bj + ids[2] + '&for=pc')
    await page.locator('#header > div:first-child [data-tldr-mark]').waitFor()
    assert.equal(await page.innerText('#header > div:first-child'), headlines[2])
    assert.equal(await page.innerText('#header p'), '测试发布者')
    assert.equal(prompts[2], content[2] + '\n' + paragraph)
    assert.ok(prompts.includes(content[0] + '\n' + paragraph))
    assert.equal(await page.locator('aside').innerText(), '不应该改写的相关推荐标题')
    assert.equal(await page.locator('[data-tldr-mark]').count(), 1)
    assert.equal(prompts.length, 3)
  })
  await t.test(
    'Toutiao lazy feed renders two isolated pages at most and removes them',
    async () => {
      await page.goto(tt)
      await page.locator('#feed [data-tldr-mark]').nth(2).waitFor()
      assert.equal(peak, 2)
      assert.equal(await page.locator('iframe').count(), 0)
      assert.deepEqual(await page.locator('a.title').allTextContents(), headlines.slice(3, 6))
      assert.equal(prompts.length, 6)
      assert.equal(requests.filter((url) => url.includes('/video/')).length, 0)
      await page.reload()
      await page.locator('#feed [data-tldr-mark]').nth(2).waitFor()
      assert.equal(requests.filter((url) => url.startsWith(tt + 'article/')).length, 3)
    },
  )
  await t.test('Toutiao direct title waits for dynamically inserted paragraphs', async () => {
    await page.goto(tt + 'article/' + ids[6] + '/')
    await page.locator('h1 [data-tldr-mark]').waitFor()
    assert.equal(await page.innerText('h1'), headlines[6])
    assert.equal(requests.filter((url) => url.includes(ids[6])).length, 1)
  })
  await t.test(
    'scrolling away cancels pending render without sending text to the model',
    async () => {
      const before = prompts.length
      await page.goto(tt + 'scroll/')
      const frame = page.locator('iframe')
      await frame.waitFor({ state: 'attached' })
      assert.equal(await frame.evaluate((node) => node.credentialless), true)
      await page.evaluate(() => window.scrollBy(0, 2000))
      await frame.waitFor({ state: 'detached', timeout: 2500 })
      assert.equal(prompts.length, before)
    },
  )
  await t.test('legacy Baijiahao h1 and text wrappers still work', async () => {
    await page.goto(bj + ids[3])
    await page.locator('h1 [data-tldr-mark]').waitFor()
    assert.equal(await page.innerText('h1'), headlines[3])
    assert.equal(prompts.at(-1), content[3] + '\n' + paragraph)
  })
})
