import { browserPath } from '../scripts/brave.js'
// Replay a locally saved article in a disposable profile. Never navigate to
// the source page or load its scripts, assets, credentials or real model.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const file = process.argv[2] || 'samples/article.html'
if (!/\.html?$/i.test(file)) throw Error('请提供本地 .html 或 .htm 文件')
const raw = await readFile(file, 'utf8')
const dir = resolve('extension')
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  executablePath: await browserPath(),
  headless: true,
  args: [
    '--disable-extensions-except=' + dir,
    '--load-extension=' + dir,
    '--host-resolver-rules=MAP * ~NOTFOUND',
  ],
})
try {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))
  const list = 'https://news.baidu.com/'
  // Synthetic IDs keep the two tests independent of the extension cache.
  const article = 'https://baijiahao.baidu.com/s?id=100000000000000000'
  const mock = 'https://www.sohu.com/test-model'
  const replacement = await worker.evaluate(() =>
    chrome.i18n.getMessage('language') === 'en' ? 'Offline test headline' : '本地测试标题已替换',
  )
  const bodies = []
  let sample
  await context.route('**/*', async (route) => {
    const req = route.request()
    const url = req.url()
    if (url === mock + '/chat/completions' && req.method() === 'POST') {
      const text = req.postDataJSON().messages[1].content
      bodies.push(text)
      const result = { title: replacement, evidence: text.trim().slice(0, 180) }
      return route.fulfill({
        json: { choices: [{ message: { content: JSON.stringify(result) } }] },
      })
    }
    const offline = (body) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        headers: {
          'Content-Security-Policy': "default-src 'none'; base-uri 'none'; form-action 'none'",
        },
        body,
      })
    if (url === list) return offline(`<a href="${article}1">这是一条模拟的百度新闻标题</a>`)
    if (url === article + '1' || url === article + '2') return offline(sample)
    return route.abort()
  })
  const page = await context.newPage()
  sample = await page.evaluate((html) => {
    const template = document.createElement('template')
    template.innerHTML = html
    template.content
      .querySelectorAll(
        'base,meta,link,style,iframe,object,embed,script:not([type="application/ld+json"])',
      )
      .forEach((n) => n.remove())
    for (const e of template.content.querySelectorAll('*')) {
      for (const attr of e.getAttributeNames()) {
        if (/^on|^(href|src|srcset|style|action|poster|ping)$/i.test(attr)) e.removeAttribute(attr)
      }
    }
    return template.innerHTML
  }, raw)
  await worker.evaluate(
    (base) =>
      chrome.storage.local.set({
        config: { base, key: 'fixture-only', model: 'offline', version: 'sample' },
      }),
    mock,
  )
  for (const [label, url] of [
    ['百度新闻列表', list],
    ['百家号文章页', article + '2'],
  ]) {
    const before = bodies.length
    await page.goto(url)
    const mark = page.locator('[data-tldr-mark]').first()
    const success = await mark.waitFor({ state: 'attached', timeout: 3500 }).then(
      () => true,
      () => false,
    )
    const size = bodies[before]?.length || 0
    const applied =
      success &&
      (await mark.evaluate(
        (el, title) => el.nextSibling?.textContent.trim() === title,
        replacement,
      ))
    const detail = applied
      ? '改写和标记成功'
      : size
        ? '已提取正文，未完成替换'
        : '未送出正文，请检查样本、标题和正文容器'
    console.log(`${label} · ${size} 字符 · ${detail}`)
    if (!applied || size < 60 || bodies.length !== before + 1) process.exitCode = 1
  }
  // Compare against the saved public article block independently of the
  // extension's extraction logic. Do not print the user's article.
  const paragraphs = await page.locator('[data-testid="article"] p').allTextContents()
  const expected = paragraphs
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, 6000)
  if (expected) {
    const exact = bodies.length === 2 && bodies.every((body) => body === expected)
    console.log(
      `正文核对 · ${paragraphs.length} 段 · ${exact ? '两次提取均与原文一致' : '段落有差异，请检查'}`,
    )
    if (!exact) process.exitCode = 1
  }
} finally {
  await context.close()
}
