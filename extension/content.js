function extract(html, url) {
  // Inert template: never insert fetched elements into the live document.
  const template = document.createElement('template')
  template.innerHTML = html
  return extractBody(template.content, url)
}

function extractBody(root, url) {
  const selector = url.includes('sohu.com/')
    ? '#mp-editor, article.article'
    : url.includes('163.com/')
      ? '.post_body, #endText'
      : '#article, .article-body'
  const article = root.querySelector(selector)?.cloneNode(true)
  if (!article) return null
  for (const node of article.querySelectorAll(
    'script,style,noscript,aside,footer,nav,form,h1,.ad,.statement,.show-all,.article-editor,.recommend,[hidden]',
  ))
    node.remove()
  const body = [...article.querySelectorAll('p')]
    .map((p) => p.textContent.trim())
    .filter((s) => s && !/^(责任编辑|返回搜狐|点击进入专题)/.test(s))
    .join('\n')
    .slice(0, 6000)
  return body.length >= 60 ? body : null
}

const headingSelector = 'h1.main-title, .text-title h1, h1.post_title'
function urlOf(node) {
  return articleURL(node.matches('a') ? node.href : location.href)
}

let version
const MAX_CONCURRENT = 10
let active = 0
const entries = new Map()
const visible = new Set()
const queue = new Set()
const observer = new IntersectionObserver((records) => {
  for (const record of records) {
    const link = record.target
    if (record.isIntersecting) {
      visible.add(link)
      schedule(link)
    } else {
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
  item.timer = setTimeout(() => {
    queue.add(link)
    drain()
  }, 350)
}

// An inline mark keeps even truncated titles identifiable. It contains no
// text, so selecting the headline still copies only the actual headline.
function markTitle(node) {
  const mark = document.createElement('span')
  mark.setAttribute('data-tldr-mark', '')
  mark.setAttribute('role', 'img')
  mark.setAttribute('aria-label', 'TLDR 已改写')
  const line = 'linear-gradient(#cdff96, #cdff96)'
  mark.style.cssText = `
    all: initial !important;
    display: inline-block !important;
    width: clamp(12px, .92em, 18px) !important;
    height: clamp(12px, .92em, 18px) !important;
    font-size: inherit !important;
    vertical-align: -.06em !important;
    margin-right: .28em !important;
    border-radius: 24% !important;
    background: ${line} center 24% / 66% 12% no-repeat,
                ${line} center 50% / 46% 12% no-repeat,
                ${line} center 76% / 25% 12% no-repeat #155844 !important;
    pointer-events: none !important;
    user-select: none !important;
  `
  node.before(mark)
  return mark
}

function drain() {
  while (!document.hidden && active < MAX_CONCURRENT && queue.size) {
    const link = queue.values().next().value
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
  if (!link.matches('a') && !extractBody(document, url)) return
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
  if (message.type === 'current' && articleURL(location.href) === message.url) {
    reply(extractBody(document, message.url))
  }
  if (message.type === 'extract') reply(extract(message.html, message.url))
  if (message.type === 'refresh') refresh()
})
refresh()
