import assert from 'node:assert/strict'
import { join } from 'node:path'

const news = 'https://news.sina.com.cn/'
const article = new URL('c/doc-tldr-fixture.shtml', news).href
const home = 'https://x.com/home'
const model = 'https://www.sohu.com/tldr-fixture'
const evidence = '市气象台预计，上海明天平均气温将下降12℃，最低气温为5℃。'
const ending = 'The station staff found my suitcase on the last train.'
const original = 'I was looking for my suitcase all morning. What happened next surprised me. (1/2)'
const css =
  '<style>body{margin:24px;color:#151515;font:17px/1.7 system-ui}a{color:inherit}article{max-width:510px;border-bottom:1px solid #ddd;padding:16px 0}time{font-size:13px}button{font:inherit}</style>'
const card = (id, text) =>
  `<article data-testid="tweet"><a href="/reader/status/${id}"><time>@reader · 10:30</time></a><div data-testid="tweetText">${text}</div></article>`

export async function verify({ context, worker }, hash, output) {
  context.setDefaultTimeout(6000)
  const build = await worker.evaluate(
    async ({ base, hash }) => {
      const config = { base, key: 'fixture-only', model: 'offline', version: hash }
      await chrome.storage.local.set({ config, cache: {} })
      return {
        hash: globalThis.__tldrDevBuild,
        version: chrome.runtime.getManifest().version,
        english: chrome.i18n.getMessage('language') === 'en',
      }
    },
    { base: model, hash },
  )
  assert.equal(build.hash, hash, 'Stale extension worker')
  const { english } = build
  const title = english
    ? 'Shanghai expects a 12°C drop tomorrow and a low of 5°C'
    : '上海明天预计降温12℃，最低气温5℃'
  const answer = english
    ? 'Staff found the missing suitcase on the last train.'
    : '工作人员在末班车上找到了作者的行李箱。'
  const errors = []
  const calls = []
  context.on('weberror', (err) => errors.push(err.error().message))
  await context.route(/^https?:/, async (route) => {
    const request = route.request()
    const url = request.url()
    const html = (body) =>
      route.fulfill({ contentType: 'text/html; charset=utf-8', body: css + body })
    if (url === news) return html(`<a href="${article}">冷空气来了，上海明天零下12℃？</a>`)
    if (url === article)
      return html(
        `<div id="article"><p>${evidence}</p><p>这是开发环境中的模拟新闻，用来验证标题改写、气温和温差的区分以及原文依据。</p></div>`,
      )
    if (url === home) return html(card(100, original) + card(101, ending + ' (2/2)'))
    if (url === model + '/chat/completions' && request.method() === 'POST') {
      const body = request.postDataJSON().messages[1].content
      const post = body.includes(ending) && body.includes(original)
      const result = post
        ? { title: answer, evidence: ending }
        : body.includes(evidence)
          ? { title, evidence }
          : {}
      calls.push(post ? 'thread' : 'news')
      return route.fulfill({
        json: { choices: [{ message: { content: JSON.stringify(result) } }] },
      })
    }
    return route.abort()
  })

  const settings = context.pages()[0] || (await context.newPage())
  await settings.goto(new URL('options.html', worker.url()).href)
  await settings.waitForFunction(() => document.querySelector('#model')?.value === 'offline')
  await settings.getByRole('link', { name: /Twitter/ }).waitFor()
  await settings.screenshot({ path: join(output, 'settings.png'), fullPage: true })

  const list = await context.newPage()
  await list.goto(news)
  await list.locator('[data-tldr-mark]').waitFor()
  assert.equal(await list.locator('a').innerText(), title)
  assert.ok((await list.locator('a').getAttribute('title')).includes(evidence))
  await list.screenshot({
    path: join(output, 'news.png'),
    clip: { x: 0, y: 0, width: 550, height: 90 },
  })

  const posts = await context.newPage()
  await posts.goto(home)
  const bar = posts.locator('[data-tldr-post]')
  await bar.getByText(answer).waitFor()
  await bar.getByRole('button').click()
  assert.equal(await posts.locator('[data-testid=tweetText]').first().innerText(), original)
  await bar.getByRole('button').click()
  await bar.getByText(answer).waitFor()
  await posts.screenshot({
    path: join(output, 'thread.png'),
    clip: { x: 0, y: 0, width: 580, height: 280 },
  })
  assert.ok(calls.includes('news') && calls.includes('thread'), 'Expected fresh mock calls')
  assert.deepEqual(errors, [])
  return {
    version: build.version,
    checks: ['settings', 'news', 'thread', 'restore'],
    calls: calls.length,
  }
}
