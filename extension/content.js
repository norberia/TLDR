function extract(html, url) {
  // Inert template: never insert fetched elements into the live document.
  const template = document.createElement('template')
  template.innerHTML = html
  return extractBody(template.content, url)
}

const baijiaBody = [
  '#ssr-content',
  '#article',
  '#article-content',
  '#article-container',
  '.article-content',
  '.article-content-container',
  '[class*="index-module_articleWrap"]',
  '[class*="index-module_contentWrap"]',
  '[class*="article-content"]',
  'article',
].join(',')

function extractBody(root, url) {
  const host = new URL(url).hostname
  const baijia = host === 'baijiahao.baidu.com'
  const selector = baijia
    ? baijiaBody
    : host === 'www.toutiao.com'
      ? 'article.tt-article-content, .article-content article, article.syl-article-base'
      : host === 'www.sohu.com'
        ? '#mp-editor, article.article'
        : host === 'www.163.com'
          ? '.post_body, #endText'
          : '#article, .article-body'
  // The SSR shell also contains publisher info, comments and footer links.
  // A selector list alone would pick that outer ancestor first in DOM order.
  const source = baijia
    ? root.querySelector('[data-testid="article"]') || root.querySelector(selector)
    : root.querySelector(selector)
  if (source) {
    const article = source.cloneNode(true)
    for (const node of article.querySelectorAll(
      'script,style,noscript,aside,footer,nav,form,h1,.ad,.statement,.show-all,.article-editor,.recommend,[hidden],[class*="_comment"],[class*="_recommend"],[class*="_related"],[class*="_author"],[class*="_title"]',
    ))
      node.remove()
    const blocks = baijia
      ? 'p,.bjh-p,[class*="index-module_textWrap"],[class*="index-module_paragraph"],[data-node="paragraph"]'
      : 'p'
    let paragraphs = [...article.querySelectorAll(blocks)]
    if (baijia && !paragraphs.length)
      paragraphs = [...article.querySelectorAll('[class*="index-module_text_"]')]
    const body = paragraphs
      .filter((p) => !p.parentElement?.closest(blocks))
      .map((p) => p.textContent.trim())
      .filter((s) => s && !/^(责任编辑|返回搜狐|点击进入专题)/.test(s))
      .join('\n')
      .slice(0, 6000)
    if (body.length >= 60) return body
  }
  // Only use structured article text from a fetched page, never stale data
  // left behind by a previous article in a single-page application.
  if (root !== document && (baijia || host === 'www.toutiao.com')) {
    for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
      try {
        const data = JSON.parse(script.textContent)
        const nodes = Array.isArray(data) ? data : data['@graph'] || [data]
        for (const node of nodes) {
          if (!['Article', 'NewsArticle', 'BlogPosting'].includes(node['@type'])) continue
          if (typeof node.articleBody === 'string' && node.articleBody.trim().length >= 60)
            return node.articleBody.trim().slice(0, 6000)
        }
      } catch {
        /* Invalid structured data is not article text. */
      }
    }
  }
  return null
}

const headingSelector =
  location.hostname === 'www.toutiao.com'
    ? '.article-content h1'
    : location.hostname === 'baijiahao.baidu.com'
      ? '#ssr-content #header > div:first-child, h1, .article-title, [class*="index-module_titleText"], [class*="index-module_title_"]'
      : 'h1.main-title, .text-title h1, h1.post_title'
function urlOf(node) {
  return articleURL(node.matches('a') ? node.href : location.href)
}

let version
const MAX_CONCURRENT = 10
let active = 0
const entries = new Map()
const visible = new Set()
const queue = new Set()
let priorityLink = null
const observer = new IntersectionObserver((records) => {
  for (const record of records) {
    const link = record.target
    if (record.isIntersecting) {
      visible.add(link)
      schedule(link)
    } else {
      if (priorityLink === link) priorityLink = null
      visible.delete(link)
      queue.delete(link)
      clearTimeout(entries.get(link)?.timer)
    }
  }
})

function schedule(link) {
  const item = entries.get(link)
  if (!version || !item || item.started || document.hidden || !visible.has(link)) return
  clearTimeout(item.timer)
  const wait = Math.max(priorityLink === link ? 0 : 350, (item.retryAt || 0) - Date.now())
  item.timer = setTimeout(
    () => {
      if (entries.get(link) !== item || !visible.has(link)) return
      queue.add(link)
      drain()
    },
    Math.min(wait, 2147483647),
  )
}

// Delegate to support stories appended by infinite scroll, including a
// thumbnail linking to the same article as its separate headline.
function prioritize(event) {
  if (!event.isTrusted) return
  let link = event.target.closest?.('a,' + headingSelector)
  if (!link || document.hidden) return
  if (!entries.has(link)) {
    const url = urlOf(link)
    if (!url) return
    link = [...visible].find((candidate) => entries.get(candidate)?.url === url)
  }
  const item = entries.get(link)
  if (!item || (item.started && !renders.has(item.url))) return
  priorityLink = link
  if (item.started) return
  if (!visible.has(link) || item.retryAt > Date.now()) return
  clearTimeout(item.timer)
  queue.add(link)
  drain()
}

document.addEventListener('pointerover', prioritize, true)
document.addEventListener('focusin', prioritize, true)

// An inline mark keeps even truncated titles identifiable. It contains no
// text, so selecting the headline still copies only the actual headline.
function markTitle(node) {
  const mark = document.createElement('span')
  mark.setAttribute('data-tldr-mark', '')
  mark.setAttribute('role', 'img')
  mark.setAttribute('aria-label', 'TLDR 已改写')
  // Same path as icon.svg. The shadow root isolates the mark from news-site SVG styles.
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 32 32')
  svg.style.display = 'block'
  const bubble = document.createElementNS(ns, 'path')
  bubble.setAttribute(
    'd',
    'M6 3h20a5 5 0 0 1 5 5v12a5 5 0 0 1-5 5H15l-8 6v-6H6a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5zm0 9v4h11v-4zm17 0a4 4 0 1 0 0 8 4 4 0 1 0 0-8zm0 2.4a1.6 1.6 0 1 1 0 3.2 1.6 1.6 0 1 1 0-3.2z',
  )
  bubble.setAttribute('fill-rule', 'evenodd')
  // Use the headline's text brightness rather than the OS theme. An image
  // caption can be white even on an otherwise light page.
  const color = getComputedStyle(node.parentElement).color
  const [r, g, b] = color
    .match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/)
    ?.slice(1)
    .map(Number) || [0, 0, 0]
  const lightText = r * 0.213 + g * 0.715 + b * 0.072 > 160
  const contrast = lightText ? '#111' : 'white'
  bubble.setAttribute('fill', lightText ? 'white' : '#111')
  const backing = document.createElementNS(ns, 'path')
  backing.setAttribute('d', bubble.getAttribute('d').split('z')[0] + 'z')
  backing.setAttribute('fill', contrast)
  backing.setAttribute('stroke', contrast)
  backing.setAttribute('stroke-width', '2')
  backing.setAttribute('stroke-linejoin', 'round')
  svg.append(backing, bubble)
  mark.attachShadow({ mode: 'open' }).append(svg)
  mark.style.cssText = `
    all: initial !important;
    display: inline-block !important;
    width: clamp(12px, .92em, 18px) !important;
    height: clamp(12px, .92em, 18px) !important;
    font-size: inherit !important;
    vertical-align: -.06em !important;
    margin-right: .28em !important;
    pointer-events: none !important;
    user-select: none !important;
  `
  node.before(mark)
  return mark
}

// Toutiao serves a script shell to ordinary fetches. Render public articles
// only under their own origin, with an ephemeral, credentialless context.
const renders = new Map()
let rendering = 0

function stillVisible(url) {
  return !document.hidden && [...visible].some((link) => entries.get(link)?.url === url)
}

function renderToutiao(url) {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe')
    if (!('credentialless' in frame)) return resolve(null)
    frame.credentialless = true
    frame.hidden = true
    frame.style.setProperty('display', 'none', 'important')
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    frame.referrerPolicy = 'no-referrer'
    frame.src = url
    const finish = (body) => {
      clearInterval(timer)
      frame.remove()
      resolve(body)
    }
    const end = Date.now() + 12000
    const timer = setInterval(() => {
      if (!stillVisible(url)) return finish({ deferred: true })
      if (!frame.isConnected || Date.now() >= end) return finish(null)
      const doc = frame.contentDocument
      if (!doc || articleURL(doc.URL) !== url || !doc.querySelector('article p')) return
      const body = extractBody(doc, url)
      if (body) finish(body)
    }, 200)
    document.body.append(frame)
  })
}

function drainRenders() {
  while (renders.size && rendering < 2) {
    const priorityUrl = entries.get(priorityLink)?.url
    const url = renders.has(priorityUrl) ? priorityUrl : renders.keys().next().value
    const reply = renders.get(url)
    renders.delete(url)
    if (!stillVisible(url)) {
      reply({ deferred: true })
      continue
    }
    rendering++
    renderToutiao(url)
      .then(reply, () => reply(null))
      .finally(() => {
        rendering--
        drainRenders()
      })
  }
}

function drain() {
  while (!document.hidden && active < MAX_CONCURRENT && queue.size) {
    const link = queue.has(priorityLink) ? priorityLink : queue.values().next().value
    queue.delete(link)
    const item = entries.get(link)
    if (!item || item.started || !visible.has(link) || !link.isConnected) continue
    item.started = true
    active++
    chrome.runtime
      .sendMessage({ type: 'rewrite', url: item.url, version })
      .then((result) => {
        if (
          !result ||
          entries.get(link) !== item ||
          !link.contains(item.node) ||
          urlOf(link) !== item.url ||
          item.node.data !== item.original
        )
          return
        if (result.deferred) {
          item.started = false
          schedule(link)
          return
        }
        if (result.retryAt) {
          // Cooldown skips did not send a request. Only count real attempts.
          if (result.attempted && item.retried) return
          if (result.attempted) item.retried = true
          item.retryAt = result.retryAt
          item.started = false
          schedule(link)
          return
        }
        item.rendered = item.original.replace(item.original.trim(), () => result.title)
        item.node.data = item.rendered
        item.mark = markTitle(item.node)
        link.title = 'TLDR · 原标题：' + item.original.trim() + '\n正文依据：' + result.evidence
      })
      .catch(() => {})
      .finally(() => {
        active--
        drain()
      })
  }
}

function forget(link, item) {
  if (priorityLink === link) priorityLink = null
  observer.unobserve(link)
  clearTimeout(item.timer)
  entries.delete(link)
  queue.delete(link)
  visible.delete(link)
  if (item.rendered) {
    item.mark?.remove()
    if (item.node.data === item.rendered) item.node.data = item.original
    if (item.tooltip === null) link.removeAttribute('title')
    else link.title = item.tooltip
  }
}

function inspect(link) {
  const old = entries.get(link)
  const url = urlOf(link)
  if (old) {
    if (
      link.isConnected &&
      old.url === url &&
      link.contains(old.node) &&
      old.node.data === (old.rendered ?? old.original)
    )
      return
    forget(link, old)
  }
  if (!url || !link.isConnected || link.closest('nav,footer,[contenteditable]')) return
  if (!link.matches('a')) {
    if (location.hostname === 'baijiahao.baidu.com') {
      const main =
        document.querySelector('#ssr-content #header > div:first-child') ||
        document.querySelector('h1') ||
        document.querySelector(headingSelector)
      if (link !== main || link.closest('aside,[class*="_recommend"],[class*="_related"]')) return
    }
    if (link.closest('a') || !extractBody(document, url)) return
  }
  const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT)
  let best
  let priority = -1
  while (walker.nextNode()) {
    const node = walker.currentNode
    const s = node.data.trim()
    const score = node.parentElement.closest('h1,h2,h3,h4,.title,.title-text,[class*="-title"]')
      ? 1
      : 0
    if (
      s.length >= 6 &&
      s.length <= 100 &&
      /[\u3400-\u9fff]/.test(s) &&
      !node.parentElement.closest('script,style,svg,[hidden],.summary,.description') &&
      (score > priority || (score === priority && best.data.trim().length < s.length))
    ) {
      priority = score
      best = node
    }
  }
  if (!best) return
  entries.set(link, { url, node: best, original: best.data, tooltip: link.getAttribute('title') })
  observer.observe(link)
}

const changes = new MutationObserver((records) => {
  const links = new Set()
  for (const record of records) {
    const parent = record.target.nodeType === 1 ? record.target : record.target.parentElement
    const current = parent?.closest('a')
    if (current) links.add(current)
    for (const el of [...record.addedNodes, ...record.removedNodes]) {
      if (el.nodeType !== 1) continue
      if (el.matches('a')) links.add(el)
      el.querySelectorAll('a').forEach((link) => links.add(link))
    }
  }
  if (articleURL(location.href)) {
    document.querySelectorAll(headingSelector).forEach((el) => links.add(el))
    for (const node of entries.keys()) if (!node.isConnected) links.add(node)
  }
  links.forEach(inspect)
})

async function refresh() {
  version = await chrome.runtime.sendMessage({ type: 'status' })
  changes.disconnect()
  for (const [link, item] of entries) forget(link, item)
  if (!version) return
  document.querySelectorAll('a[href]').forEach(inspect)
  if (articleURL(location.href)) document.querySelectorAll(headingSelector).forEach(inspect)
  changes.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['href'],
  })
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    visible.forEach(schedule)
    drain()
  }
})
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (
    message.type === 'render' &&
    location.origin === 'https://www.toutiao.com' &&
    articleURL(message.url) === message.url &&
    message.url.startsWith(location.origin + '/article/')
  ) {
    renders.set(message.url, reply)
    drainRenders()
    return true
  }
  if (message.type === 'current' && articleURL(location.href) === message.url) {
    reply(extractBody(document, message.url))
  }
  if (message.type === 'extract') reply(extract(message.html, message.url))
  if (message.type === 'refresh') refresh()
})
refresh()
