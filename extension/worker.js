import './sites.js'
import './x-thread.js'
import { generate, outputLanguage, endpoint } from './model.js'

const local = chrome.storage.local
const ready = local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage())

// Remove the retired optional credential on upgrade without changing the model.
chrome.runtime.onInstalled.addListener(async () => {
  const { config } = await local.get('config')
  if (!config || !Object.hasOwn(config, 'xToken')) return
  delete config.xToken
  await local.set({ config })
})

const pending = new Map()
let pausedUntil = 0

function rateLimitDeadline(value) {
  const now = Date.now()
  const deadline = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value)
  return Number.isFinite(deadline) ? Math.max(now + 1000, deadline) : now + 5000
}
const ttl = 24 * 3600 * 1000
let writes = Promise.resolve()
function remember(url, result, version) {
  // Serialize read-modify-write operations from simultaneous tabs.
  writes = writes
    .catch(() => {})
    .then(async () => {
      const { config, cache = {} } = await local.get(['config', 'cache'])
      if (config?.version !== version) return
      cache[url] = { result, time: Date.now(), version }
      const current = Object.entries(cache)
        .filter(([, item]) => Date.now() - item.time < ttl && item.version === version)
        .sort((a, b) => b[1].time - a[1].time)
        .slice(0, 500)
      await local.set({ cache: Object.fromEntries(current) })
    })
  return writes
}

async function fetchBody(url, sender) {
  if (articleURL(sender.url) === url) {
    return chrome.tabs.sendMessage(
      sender.tab.id,
      { type: 'current', url },
      { documentId: sender.documentId },
    )
  }
  if (
    url.startsWith('https://www.toutiao.com/article/') &&
    sender.origin === 'https://www.toutiao.com'
  ) {
    return chrome.tabs.sendMessage(
      sender.tab.id,
      { type: 'render', url },
      { documentId: sender.documentId },
    )
  }
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(10000),
  })
  if (response.status === 408 || response.status >= 500) {
    throw Object.assign(new Error('Article temporarily unavailable'), { transient: true })
  }
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return null
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength > 4_000_000) return null
  const meta = new TextDecoder().decode(bytes.slice(0, 2048))
  const encoding = /charset=["']?gb/i.test(response.headers.get('content-type') + meta)
    ? 'gb18030'
    : 'utf-8'
  const html = new TextDecoder(encoding).decode(bytes)
  return chrome.tabs.sendMessage(
    sender.tab.id,
    { type: 'extract', html, url },
    { documentId: sender.documentId },
  )
}

async function read(url, sender, config) {
  let body
  try {
    body = await fetchBody(url, sender)
  } catch (error) {
    if (error.transient || error.name === 'TimeoutError')
      return { retryAt: Date.now() + 2000, attempted: true }
    return null
  }
  if (body?.deferred) return { deferred: true }
  if (
    typeof body !== 'string' ||
    !body ||
    (await local.get('config')).config?.version !== config.version
  )
    return null
  if (Date.now() < pausedUntil) return { retryAt: pausedUntil, attempted: false }
  const result = await ask(config, body, 'news')
  if (result?.title) await remember(outputLanguage() + ':' + url, result, config.version)
  return result
}

async function ask(config, body, kind) {
  let result
  try {
    result = await generate(config, body, kind)
  } catch (error) {
    if ((await local.get('config')).config?.version !== config.version) return null
    if ([401, 402, 403].includes(error.status)) {
      pausedUntil = Math.max(pausedUntil, Date.now() + 60000)
      return null
    }
    if (error.status === 429) {
      pausedUntil = Math.max(pausedUntil, rateLimitDeadline(error.retryAfter))
      return { retryAt: pausedUntil, attempted: true }
    }
    // A single timeout or upstream error must not disable unrelated stories.
    if (error.status === 408 || error.status >= 500 || !error.status) {
      return { retryAt: Date.now() + 1500, attempted: true }
    }
    return null
  }
  return result
}

// Keep X text out of the persistent news cache. A changed post or a newly
// loaded continuation gets a different key. Only summaries live in memory.
const postCache = new Map()
async function summarize(posts, config, key) {
  if ((await local.get('config')).config?.version !== config.version) return null
  const text = posts.map((p) => p.text).join('\n\n')
  const partial = xThread.incomplete(posts) || text.length > 6000
  const excerpt = xThread.excerpt(text)
  const result = await ask(config, excerpt, 'post')
  if (!result?.title) return result
  if (result.evidence.includes('…中间省略…')) return null
  const value = { ...result, partial, count: text.length > 6000 ? 1 : posts.length }
  if (postCache.size >= 250) postCache.delete(postCache.keys().next().value)
  postCache.set(key, { value, expires: Date.now() + (partial ? 60000 : 1800000) })
  return value
}

async function handlePost(message, sender, config) {
  const { posts } = message
  if (
    sender.origin !== 'https://x.com' ||
    !sender.tab ||
    sender.frameId !== 0 ||
    !config ||
    message.version !== config.version ||
    !Array.isArray(posts) ||
    !posts.length ||
    posts.length > 12 ||
    posts.some(
      (p) =>
        !p ||
        !/^[a-zA-Z0-9_]{1,15}$/.test(p.author) ||
        p.author !== posts[0].author ||
        !/^\d{1,20}$/.test(p.id) ||
        typeof p.text !== 'string' ||
        p.text.length > 6000,
    )
  )
    return null
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(posts)),
  )
  const key =
    'post:' +
    outputLanguage() +
    ':' +
    config.version +
    ':' +
    Array.from(new Uint8Array(digest)).join('.')
  const cached = postCache.get(key)
  if (cached?.expires > Date.now()) return cached.value
  if (Date.now() < pausedUntil) return { retryAt: pausedUntil, attempted: false }
  if (!pending.has(key))
    pending.set(
      key,
      summarize(posts, config, key).finally(() => pending.delete(key)),
    )
  return pending.get(key)
}

async function handle(message, sender) {
  await ready
  const { config } = await local.get('config')
  if (!config?.key?.trim()) return null
  try {
    endpoint(config.base)
  } catch {
    return null
  }
  if (message.type === 'status') return config.version
  if (message.type === 'post') return handlePost(message, sender, config)
  const url = articleURL(message.url)
  if (!url || !sender.tab || !config || config.version !== message.version) return null
  const { cache } = await local.get('cache')
  const cacheKey = outputLanguage() + ':' + url
  const hit = cache?.[cacheKey]
  if (hit?.version === config.version && Date.now() - hit.time < ttl) return hit.result
  if (Date.now() < pausedUntil) return { retryAt: pausedUntil, attempted: false }
  const key = config.version + cacheKey
  if (!pending.has(key)) {
    pending.set(
      key,
      read(url, sender, config).finally(() => pending.delete(key)),
    )
  }
  return pending.get(key)
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!['status', 'rewrite', 'post'].includes(message.type)) return
  handle(message, sender).then(reply, () => reply(null))
  return true
})

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.config) return
  pausedUntil = 0
  postCache.clear()
  for (const tab of await chrome.tabs.query({})) {
    chrome.tabs.sendMessage(tab.id, { type: 'refresh' }).catch(() => {})
  }
})
