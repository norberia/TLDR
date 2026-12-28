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

const bodySelectors = {
  'baijiahao.baidu.com': baijiaBody,
  'www.toutiao.com':
    'article.tt-article-content, .article-content article, article.syl-article-base',
  'www.sohu.com': '#mp-editor, article.article',
  'www.163.com': '.post_body, #endText',
}

function extractBody(root, url) {
  const host = new URL(url).hostname
  const baijia = host === 'baijiahao.baidu.com'
  const selector = bodySelectors[host] || '#article, .article-body'
  // The SSR shell also contains publisher info, comments and footer links.
  // A selector list alone would pick that outer ancestor first in DOM order.
  const source =
    (baijia && root.querySelector('[data-testid="article"]')) || root.querySelector(selector)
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
const queue = createQueue(isCurrent, display)

function isCurrent(link, item) {
  return (
    link.contains(item.node) &&
    urlOf(link) === item.request.url &&
    item.node.data === (item.rendered ?? item.original)
  )
}

function display(link, item, result) {
  const { node, original } = item
  const tooltip = link.getAttribute('title')
  item.rendered = original.replace(original.trim(), () => result.title)
  node.data = item.rendered
  const mark = markTitle(node)
  link.title = msg('headline', original.trim()) + '\n' + msg('source', result.evidence)
  item.undo = () => {
    mark.remove()
    if (node.data === item.rendered) node.data = original
    if (tooltip === null) link.removeAttribute('title')
    else link.title = tooltip
  }
}

// Delegate to support stories appended by infinite scroll, including a
// thumbnail linking to the same article as its separate headline.
function visibleLink(url) {
  for (const [link, item] of queue.visible) if (item.request.url === url) return link
}

function prioritize(event) {
  if (!event.isTrusted || document.hidden) return
  const link = event.target.closest?.('a,' + headingSelector)
  if (!link) return
  queue.prioritize(queue.items.has(link) ? link : visibleLink(urlOf(link)))
}

document.addEventListener('pointerover', prioritize, true)
document.addEventListener('focusin', prioritize, true)

// Toutiao serves a script shell to ordinary fetches. Render public articles
// only under their own origin, with an ephemeral, credentialless context.
const renders = new Map()
let rendering = 0

function stillVisible(url) {
  return !document.hidden && !!visibleLink(url)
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
    const priorityUrl = queue.priority?.request.url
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

function inspect(link) {
  const old = queue.items.get(link)
  if (old && link.isConnected && isCurrent(link, old)) return
  if (old) queue.remove(link)
  const url = urlOf(link)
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
      s.length <= 180 &&
      !/^(?:read more|learn more|continue reading|view article|full story|show more)$/i.test(s) &&
      /[\p{Script=Han}a-z]/iu.test(s) &&
      !node.parentElement.closest('script,style,svg,[hidden],.summary,.description') &&
      (score > priority || (score === priority && best.data.trim().length < s.length))
    ) {
      priority = score
      best = node
    }
  }
  if (!best) return
  queue.add(link, { node: best, original: best.data, request: { type: 'rewrite', url, version } })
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
    for (const node of queue.items.keys()) if (!node.isConnected) links.add(node)
  }
  links.forEach(inspect)
})

async function refresh() {
  version = await chrome.runtime.sendMessage({ type: 'status' })
  changes.disconnect()
  for (const link of queue.items.keys()) queue.remove(link)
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
