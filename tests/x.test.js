import { launchBrave } from '../scripts/brave.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import '../extension/x-thread.js'

test('only adjacent ordered parts by the same author are joined', () => {
  const first = { author: 'ren', id: '100', text: 'A story (1/2)', thread: true }
  const second = { author: 'ren', id: '101', text: '（2／2）终于找到钥匙了' }
  assert.equal(xThread.chain(first, [second]).length, 2)
  for (const other of [
    { ...second, id: '99' },
    { ...second, author: 'other' },
    { ...second, text: '2/3 something' },
    { ...second, text: 'Another topic' },
  ]) {
    assert.equal(xThread.chain(first, [other, second]).length, 1)
  }
  assert.equal(xThread.candidate({ text: '午饭吃什么？' }), false)
  assert.equal(xThread.candidate(first), true)
  assert.equal(xThread.candidate({ ...second, truncated: true }), false)
  assert.deepEqual(xThread.part('Part 1 of 2: What happened'), { index: 1, total: 2 })
  assert.deepEqual(xThread.part('And that was the end (2 of 2)'), { index: 2, total: 2 })
  assert.equal(xThread.threadHint('结果我放评论区了，后续见评论'), true)
  assert.equal(xThread.threadHint('今天我接下一个项目'), false)
  assert.equal(xThread.threadHint('故事太长了，下半截放在评论里'), true)
})

test('open-ended numbering and long threads preserve the final outcome', () => {
  assert.deepEqual(xThread.part('1/ A story'), { index: 1, total: null })
  assert.deepEqual(xThread.part('2/ Next'), { index: 2, total: null })
  const value = xThread.excerpt('First ' + 'x'.repeat(9000) + ' Last')
  assert.ok(value.startsWith('First') && value.endsWith('Last') && value.length <= 6000)
})

test('X feed in an isolated browser', { timeout: 60000 }, async (t) => {
  const { context, worker } = await launchBrave()
  t.after(() => context.close())
  await worker.evaluate(() =>
    chrome.storage.local.set({
      config: {
        base: 'https://www.sohu.com/test',
        key: 'model-only',
        model: 'fixture',
        version: crypto.randomUUID(),
      },
    }),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(5500)
  const model = [],
    unexpected = []
  const zh =
    '卧槽，等了好久终于有了消息！\n市图书馆将从下周起每周五延长开放时间，原来的闭馆安排也有变动，周末还会上新一批大家一直盼着的书。'
  const en =
    'I spent the whole morning looking for my missing suitcase at the train station. What happened next surprised me. (1/2)'
  const ending =
    'The station staff found my suitcase on the last train and returned it to me. (2/2)'
  const evidence = 'The station staff found my suitcase on the last train'
  const lang = await worker.evaluate(() => chrome.i18n.getMessage('language'))
  const english = lang === 'en'
  const target = english
    ? 'English'
    : lang === 'zh-TW'
      ? 'Traditional Chinese'
      : 'Simplified Chinese'
  const title = english
    ? 'Station staff found the author’s suitcase on the last train.'
    : '车站工作人员在末班车上找到了作者的行李箱。'
  const expanded = 'The library will stay open every Friday evening starting next week.'
  const card = (
    id,
    text,
    user = 'river',
    extra = '',
  ) => `<article data-testid="tweet" id="post${id}">
    <div data-testid="User-Name"><b>@${user}</b> · <a role="link" href="/${user}/status/${id}"><time>10:30</time></a></div>
    <div data-testid="tweetText" style="white-space:pre-wrap"><span>${text}</span></div>${extra}
    <div role="group"><button>回复</button><button>转发</button><button>喜欢</button></div></article>`
  let feed = ''
  const show = async (html, path = 'home') => {
    feed = html
    await page.goto('https://x.com/' + path)
  }
  const mark = (id) => page.locator('#post' + id + ' [data-tldr-post]')
  await context.route('**/*', async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.hostname === 'x.com')
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `
      <style>body{margin:0;font:16px/1.45 system-ui;color:#151515}article{max-width:480px;padding:18px 20px;border-bottom:1px solid #ddd}a,[role=group] button{color:#666;text-decoration:none;background:none;border:0;font:13px system-ui;padding:0} [role=group]{display:flex;gap:70px;margin-top:14px}[data-testid=User-Name]{margin-bottom:8px}</style>
      <main>${feed}</main>`,
      })
    if (url.hostname !== 'www.sohu.com') {
      unexpected.push(url.origin)
      return route.abort()
    }
    const { messages } = req.postDataJSON()
    const body = messages[1].content
    model.push({ body, auth: req.headers().authorization, prompt: messages[0].content })
    let result = {
      title: english
        ? 'The author searched the station for a lost suitcase.'
        : '作者在车站寻找丢失的行李箱。',
      evidence: 'my missing suitcase at the train station',
    }
    if (body.includes(evidence)) result = { title, evidence }
    if (body.includes('市图书馆'))
      result = {
        title: english
          ? 'The city library will extend Friday hours next week.'
          : '市图书馆下周起每周五延长开放时间。',
        evidence: '市图书馆将从下周起每周五延长开放时间',
      }
    if (body.includes(expanded))
      result = {
        title: english
          ? 'The library will open on Friday evenings next week.'
          : '图书馆下周起每周五晚开放。',
        evidence: expanded,
      }
    if (body.includes('WAIT')) await new Promise((resolve) => setTimeout(resolve, 500))
    await route.fulfill({
      json: {
        usage: { total_tokens: 500 },
        choices: [{ message: { content: JSON.stringify(result) } }],
      },
    })
  })
  await t.test(
    'Chinese hook, visible English thread, quote exclusion, reversible summary',
    async () => {
      await show(
        card(100, zh, 'lin', '<div role="link"><div data-testid="tweetText">QUOTED</div></div>') +
          card(101, en) +
          card(102, ending) +
          card(103, '好消息！'),
      )
      await mark(100).waitFor()
      await mark(101).waitFor()
      assert.match(await mark(101).innerText(), /串帖 · 2 条|串文 · 2 則|Thread · 2 posts/)
      assert.ok((await mark(101).innerText()).includes(title))
      assert.equal(await mark(102).count(), 0)
      assert.equal(await mark(103).count(), 0)
      assert.equal(model.length, 2)
      assert.equal(
        await worker.evaluate(
          async () => (await chrome.storage.local.get('dailyUsage')).dailyUsage.tokens,
        ),
        1000,
      )
      assert.ok(model.some((call) => call.body === en + '\n\n' + ending))
      assert.ok(
        model.every(
          (call) => !call.body.includes('QUOTED') && call.prompt.includes('title in ' + target),
        ),
      )
      assert.deepEqual(unexpected, [])
      if (process.env.X_PREVIEW)
        await page.locator('#post101').screenshot({ path: process.env.X_PREVIEW })
      const button = mark(101).getByRole('button')
      assert.match(await button.innerText(), /^(Original|原文)$/)
      await button.click()
      assert.equal(await page.locator('#post101 [data-testid=tweetText]').innerText(), en)
      assert.equal(await page.locator('#post101 [role=group] button').count(), 3)
      assert.equal(await page.locator('#post101 time').isVisible(), true)
      await button.click()
      assert.equal(await page.locator('#post101 [data-testid=tweetText]').isVisible(), false)
    },
  )
  await t.test('partial coverage and dynamic arrival of part two', async () => {
    await show(card(200, en) + card(201, '(2/2) unrelated reply', 'outsider'))
    await mark(200)
      .getByText(/仅部分内容|僅部分內容|Partial summary/)
      .waitFor()
    assert.deepEqual(unexpected, [])
    assert.equal(model.at(-1).body, en)
    await page
      .locator('#post200')
      .evaluate((el, next) => el.insertAdjacentHTML('afterend', next), card(202, ending))
    await mark(200).getByText(title).waitFor()
    assert.equal(model.at(-1).body, en + '\n\n' + ending)
  })
  await t.test(
    'protected posts, compose dialogs, private messages and short posts stay local',
    async () => {
      const n = model.length
      await show(
        card(300, zh, 'locked', '<svg data-testid="icon-lock"></svg>') +
          '<div role="dialog">' +
          card(301, zh) +
          '</div>' +
          card(302, '短消息'),
      )
      await page.waitForTimeout(650)
      await show(card(303, zh), 'i/chat')
      await page.waitForTimeout(650)
      assert.equal(model.length, n)
    },
  )
  await t.test(
    'offscreen posts wait for scrolling and keep a light foreground on dark cards',
    async () => {
      const before = model.length
      await show(
        '<div style="height:2500px"></div><section style="color:white;background:black">' +
          card(400, zh) +
          '</section>',
      )
      await page.waitForTimeout(500)
      assert.equal(model.length, before)
      await page.locator('#post400').scrollIntoViewIfNeeded()
      await mark(400).waitFor()
      assert.equal(
        await mark(400).evaluate((el) => getComputedStyle(el).color),
        'rgb(255, 255, 255)',
      )
      assert.equal(model.length, before + 1)
    },
  )
  await t.test(
    'folded posts use only visible text and update when the user expands them',
    async () => {
      const teaser = 'I spent all morning looking for my missing suitcase at the train station…'
      await show(
        card(
          600,
          teaser,
          'book',
          '<button data-testid="tweet-text-show-more-link">Show more</button>',
        ),
      )
      await mark(600)
        .getByText(/仅部分内容|僅部分內容|Partial summary/)
        .waitFor()
      assert.equal(model.at(-1).body, teaser)
      const n = model.length
      await page.reload()
      await mark(600).waitFor()
      assert.equal(model.length, n)
      await mark(600).getByRole('button').click()
      const more = page.getByText('Show more')
      assert.equal(await more.isVisible(), true)
      await more.evaluate(
        (el, full) => {
          el.previousElementSibling.textContent = full
          el.remove()
        },
        teaser + '\n' + expanded,
      )
      await mark(600)
        .getByText(/一句话|一句話|Summary/)
        .waitFor()
      assert.ok(model.at(-1).body.includes(expanded))
      assert.deepEqual(unexpected, [])
      assert.ok(model.every((call) => call.auth === 'Bearer model-only'))
    },
  )
  await t.test(
    'duplicate X cards share one request without persisting posts or summaries',
    async () => {
      const before = model.length
      const post = card(710, 'WAIT ' + zh)
      await show(post + post.replace('id="post710"', 'id="duplicate"'))
      await page.locator('[data-tldr-post]').nth(1).waitFor()
      assert.equal(model.length, before + 1)
      const stored = await worker.evaluate(() => chrome.storage.local.get(null))
      assert.deepEqual(Object.keys(stored).sort(), ['cache', 'config', 'dailyUsage'])
      assert.deepEqual(stored.cache, {})
      assert.ok(!JSON.stringify(stored).includes(zh))
    },
  )
  await t.test('stale replies never overwrite reused cards', async () => {
    await show(card(800, 'WAIT ' + zh))
    await page.waitForTimeout(500)
    await page.locator('#post800').evaluate((el) => {
      el.querySelector('a').href = '/other/status/801'
      el.querySelector('[data-testid=tweetText]').textContent = '新帖子'
    })
    await page.waitForTimeout(800)
    assert.equal(await mark(800).count(), 0)
    assert.equal(await page.getByText('新帖子').isVisible(), true)
  })
})
