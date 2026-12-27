// X recycles timeline elements. Keep the original text node and its links
// intact, and never apply a late answer to a recycled post.
const cardSelector = 'article[data-testid="tweet"]'
const textSelector = '[data-testid="tweetText"]'
const moreSelector = '[data-testid="tweet-text-show-more-link"]'
const items = new Map()
const visible = new Set()
const queue = new Set()
let version, priority, scanTimer
let active = 0

function allowed() {
  // A timeline article can also appear as an embedded card inside private
  // UI. Restrict processing to known public reading surfaces.
  const path = location.pathname
  if (
    /^\/(?:messages|i|settings|compose|account|login|notifications|chat|grok)(?:\/|$)/i.test(path)
  )
    return false
  return /^\/(?:[a-zA-Z0-9_]{1,15}(?:\/(?:status\/\d+|with_replies|media|articles))?)?\/?$/.test(
    path,
  )
}

function readCard(card) {
  if (
    card.closest(
      '[role="dialog"],[data-testid="DMDrawer"],[data-testid="DMConversation"],[contenteditable="true"],aside,[data-testid="sidebarColumn"],article[data-testid="tweet"] article',
    ) ||
    card.querySelector(
      '[data-testid="icon-lock"],[data-testid="User-Name"] [aria-label*="Protected" i],[data-testid="User-Name"] [aria-label*="受保护"],[aria-label="Protected account" i],[aria-label="受保护的账号"]',
    )
  )
    return null
  const stamp = card.querySelector('a[href*="/status/"] time')
  const link = stamp?.closest('a')
  if (!link || link.origin !== location.origin || link.closest('div[role="link"]')) return null
  const match = link.pathname.match(/^\/([a-zA-Z0-9_]{1,15})\/status\/(\d{1,20})\/?$/)
  if (!match) return null
  const node = [...card.querySelectorAll(textSelector)].find(
    (el) =>
      el.closest(cardSelector) === card &&
      !el.closest('div[role="link"],[data-testid="quoteTweet"]'),
  )
  if (!node) return null
  const copy = node.cloneNode(true)
  for (const n of copy.querySelectorAll(moreSelector + ',script,style,[aria-hidden="true"]'))
    n.remove()
  for (const img of copy.querySelectorAll('img[alt]')) img.replaceWith(img.alt)
  for (const br of copy.querySelectorAll('br')) br.replaceWith('\n')
  const raw = copy.textContent.trim()
  if (!raw) return null
  const more = [...card.querySelectorAll(moreSelector)].find(
    (el) => !el.closest('div[role="link"],[data-testid="quoteTweet"]'),
  )
  const text = xThread.excerpt(raw)
  const thread =
    xThread.threadHint(text) ||
    [...card.querySelectorAll('a,button')].some((el) =>
      /^(show this thread|显示此帖文串|显示此对话|查看此主题帖|显示此主题帖)$/i.test(
        el.textContent.trim(),
      ),
    )
  return {
    node,
    more,
    post: {
      id: match[2],
      author: match[1].toLowerCase(),
      text,
      thread,
      truncated: !!more || raw.length > text.length,
    },
  }
}

function display(item, result) {
  const { node, more } = item
  const bar = document.createElement('div')
  bar.dataset.tldrPost = ''
  bar.style.cssText = 'font:inherit;line-height:1.45;overflow-wrap:anywhere;margin:3px 0 5px'
  const style = getComputedStyle(node)
  bar.style.color = style.color
  bar.style.fontFamily = style.fontFamily
  bar.style.fontSize = style.fontSize
  const text = document.createElement('span')
  text.textContent = result.title
  bar.append(text)
  node.before(bar)
  const icon = markTitle(text)
  const label = document.createElement('span')
  label.style.cssText = 'font-size:12px;opacity:.78;margin-inline-end:8px'
  label.textContent = result.partial
    ? result.count > 1
      ? msg('partCount', String(result.count))
      : msg('partial')
    : result.count > 1
      ? msg('thread', String(result.count))
      : msg('summary')
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.style.cssText =
    'background:none;border:0;padding:2px 0;font:inherit;font-size:12px;color:inherit;cursor:pointer;text-decoration:underline;text-underline-offset:3px'
  const controls = document.createElement('div')
  controls.style.cssText = 'line-height:18px;margin-top:3px'
  controls.append(label, toggle)
  bar.append(controls)
  const originals = [node]
  if (more && !node.contains(more)) originals.push(more)
  const styles = originals.map((el) => [
    el.style.getPropertyValue('display'),
    el.style.getPropertyPriority('display'),
  ])
  function restore() {
    originals.forEach((el, i) => el.style.setProperty('display', ...styles[i]))
  }
  function show(open) {
    if (open) restore()
    else originals.forEach((el) => el.style.setProperty('display', 'none', 'important'))
    text.hidden = open
    icon.style.setProperty('display', open ? 'none' : 'inline-block', 'important')
    toggle.textContent = open ? msg('collapse') : msg('original')
    toggle.setAttribute('aria-label', toggle.textContent)
    toggle.setAttribute('aria-expanded', String(open))
    bar.title = open ? '' : msg(result.partial ? 'partialSource' : 'postSource', result.evidence)
  }
  toggle.addEventListener('click', (e) => {
    e.preventDefault()
    e.stopPropagation()
    show(!text.hidden)
  })
  show(false)
  item.undo = () => {
    restore()
    bar.remove()
  }
  item.bar = bar
}

function remove(card, item) {
  clearTimeout(item.timer)
  observer.unobserve(card)
  queue.delete(card)
  visible.delete(card)
  if (priority === card) priority = null
  item.undo?.()
  items.delete(card)
}

function scan() {
  if (!version) return
  const cards = allowed() ? [...document.querySelectorAll(cardSelector)] : []
  const reads = cards.map(readCard)
  const all = reads.map((r) => r?.post)
  const keep = new Set()
  for (const [i, card] of cards.entries()) {
    const data = reads[i]
    if (!data) continue
    const { node, post, more } = data
    if (!post.thread && !post.truncated && !xThread.candidate(post.text)) continue
    if ((xThread.part(post.text)?.index || 1) > 1) continue
    const posts = xThread.chain(post, all.slice(i + 1, i + 12))
    const key = JSON.stringify(posts)
    keep.add(card)
    const old = items.get(card)
    if (
      old?.key === key &&
      old.node === node &&
      old.more === more &&
      (!old.bar || old.bar.isConnected)
    )
      continue
    if (old) remove(card, old)
    items.set(card, { node, more, posts, key })
    observer.observe(card)
  }
  for (const [card, item] of items) if (!keep.has(card)) remove(card, item)
}

function schedule(card) {
  const item = items.get(card)
  if (!item || item.started || document.hidden || !visible.has(card)) return
  clearTimeout(item.timer)
  const delay = Math.max(priority === card ? 0 : 350, (item.retryAt || 0) - Date.now())
  item.timer = setTimeout(
    () => {
      if (items.get(card) !== item || !visible.has(card)) return
      queue.add(card)
      drain()
    },
    Math.min(delay, 2147483647),
  )
}
function drain() {
  while (active < 10 && queue.size && !document.hidden && allowed()) {
    const card = queue.has(priority) ? priority : queue.values().next().value
    queue.delete(card)
    const item = items.get(card)
    if (!item || item.started || !card.isConnected || !visible.has(card)) continue
    if (JSON.stringify(readCard(card)?.post) !== JSON.stringify(item.posts[0])) continue
    item.started = true
    active++
    chrome.runtime
      .sendMessage({ type: 'post', version, posts: item.posts })
      .then((result) => {
        if (
          !result ||
          !allowed() ||
          items.get(card) !== item ||
          !card.contains(item.node) ||
          JSON.stringify(readCard(card)?.post) !== JSON.stringify(item.posts[0])
        )
          return
        if (result.retryAt) {
          if (result.attempted && item.retried) return
          if (result.attempted) item.retried = true
          item.started = false
          item.retryAt = result.retryAt
          schedule(card)
        } else if (result.title) display(item, result)
      })
      .catch(() => {})
      .finally(() => {
        active--
        drain()
      })
  }
}

const observer = new IntersectionObserver((records) => {
  for (const { target: card, isIntersecting } of records) {
    if (isIntersecting) {
      visible.add(card)
      schedule(card)
    } else {
      clearTimeout(items.get(card)?.timer)
      visible.delete(card)
      queue.delete(card)
      if (priority === card) priority = null
    }
  }
})
function prioritize(event) {
  const card = event.target.closest?.(cardSelector)
  if (!event.isTrusted || !items.has(card)) return
  priority = card
  schedule(card)
}
document.addEventListener('pointerover', prioritize, true)
document.addEventListener('focusin', prioritize, true)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    scan()
    visible.forEach(schedule)
    drain()
  }
})
const mutations = new MutationObserver((records) => {
  if (scanTimer) return
  const changed = records.some((record) => {
    const parent = record.target.nodeType === 1 ? record.target : record.target.parentElement
    if (parent?.closest('[data-tldr-post]')) return false
    if (parent?.closest(cardSelector)) return true
    return [...record.addedNodes, ...record.removedNodes].some(
      (node) =>
        node.nodeType === 1 && (node.matches(cardSelector) || node.querySelector(cardSelector)),
    )
  })
  if (!changed) return
  scanTimer = setTimeout(() => {
    scanTimer = null
    scan()
  }, 100)
})
async function refresh() {
  mutations.disconnect()
  for (const [card, item] of items) remove(card, item)
  version = await chrome.runtime.sendMessage({ type: 'status' })
  if (!version) return
  mutations.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['href', 'data-testid'],
  })
  scan()
}
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === 'refresh') refresh()
})
refresh()
