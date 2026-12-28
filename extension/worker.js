import './sites.js'
import './x-thread.js'
import { fingerprint, migrateConfig, readConfig, seal, unseal } from './vault.js'
import { generate, outputLanguage, endpoint } from './model.js'

const local = chrome.storage.local
const ready = local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage())

// Upgrade on worker startup, even if no supported site is open. readConfig
// retries a failed upgrade before any request can use the old credential.
ready.then(migrateConfig).catch(() => console.warn(chrome.i18n.getMessage('storageError')))

const pending = new Map()
let pausedUntil = 0

// Share requests across tabs. A cooldown skip does not spend a retry.
function requestOnce(key, run) {
  if (Date.now() < pausedUntil) return { retryAt: pausedUntil }
  const current = pending.get(key)
  if (current) return current
  const request = run().finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}

function rateLimitDeadline(value) {
  const now = Date.now()
  const deadline = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value)
  return Number.isFinite(deadline) ? Math.max(now + 1000, deadline) : now + 5000
}

const ttl = 24 * 3600 * 1000
function remember(key, result, version) {
  // Serialize updates from concurrent requests, just like the usage counter.
  return navigator.locks.request('tldr-news-cache', async () => {
    const { config, cache = {} } = await local.get(['config', 'cache'])
    if (config?.version !== version) return
    const time = Date.now()
    const encrypted = await seal(`news:${version}:${key}:${time}`, result)
    cache[key] = { encrypted, time, version }
    const current = Object.entries(cache)
      .filter(([, item]) => time - item.time < ttl && item.version === version)
      .sort((a, b) => b[1].time - a[1].time)
      .slice(0, 500)
    await local.set({ cache: Object.fromEntries(current) })
  })
}

async function fetchBody(url, sender) {
  const askPage = (type, html) =>
    chrome.tabs.sendMessage(sender.tab.id, { type, url, html }, { documentId: sender.documentId })
  if (articleURL(sender.url) === url) return askPage('current')
  if (
    url.startsWith('https://www.toutiao.com/article/') &&
    sender.origin === 'https://www.toutiao.com'
  )
    return askPage('render')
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
  return askPage('extract', new TextDecoder(encoding).decode(bytes))
}

async function read(url, sender, config, cacheKey) {
  let body
  try {
    body = await fetchBody(url, sender)
  } catch (error) {
    if (error.transient || error.name === 'TimeoutError')
      return { retryAt: Date.now() + 2000, attempted: true }
    return null
  }
  if (body?.deferred) return { deferred: true }
  if (typeof body !== 'string' || !body) return null
  const result = await ask(config, body, 'news')
  if (result?.title) await remember(cacheKey, result, config.version)
  return result
}

async function ask(config, body, kind) {
  // Fetching an article or hashing a thread can outlive a settings change.
  if ((await local.get('config')).config?.version !== config.version) return null
  if (Date.now() < pausedUntil) return { retryAt: pausedUntil }
  try {
    return await generate(config, body, kind)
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
}

// Keep X text out of the persistent news cache. A changed post or a newly
// loaded continuation gets a different key. Only summaries live in memory.
const postCache = new Map()
async function summarize(posts, config, key) {
  const text = posts.map((p) => p.text).join('\n\n')
  const partial = xThread.incomplete(posts) || text.length > 6000
  const result = await ask(config, xThread.excerpt(text), 'post')
  if (!result?.title) return result
  if (result.evidence.includes('…中间省略…')) return null
  const value = { ...result, partial, count: text.length > 6000 ? 1 : posts.length }
  if (postCache.size >= 250) postCache.delete(postCache.keys().next().value)
  postCache.set(key, { value, expires: Date.now() + (partial ? 60000 : 1800000) })
  return value
}

async function handlePost(posts, sender, config) {
  if (
    sender.origin !== 'https://x.com' ||
    sender.frameId !== 0 ||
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
  const key = `post:${outputLanguage()}:${config.version}:${await fingerprint(JSON.stringify(posts))}`
  const cached = postCache.get(key)
  if (cached?.expires > Date.now()) return cached.value
  return requestOnce(key, () => summarize(posts, config, key))
}

async function handle(message, sender) {
  await ready
  const config = await readConfig()
  if (!config?.key?.trim()) return null
  try {
    endpoint(config.base)
  } catch {
    return null
  }
  if (message.type === 'status') return config.version
  if (!sender.tab || config.version !== message.version) return null
  if (message.type === 'post') return handlePost(message.posts, sender, config)
  const url = articleURL(message.url)
  if (!url) return null
  const { cache } = await local.get('cache')
  const cacheKey = await fingerprint(outputLanguage() + ':' + url)
  const hit = cache?.[cacheKey]
  if (hit?.version === config.version && Date.now() - hit.time < ttl) {
    const result = await unseal(
      `news:${config.version}:${cacheKey}:${hit.time}`,
      hit.encrypted,
    ).catch(() => null)
    if (result) return result
  }
  return requestOnce(config.version + cacheKey, () => read(url, sender, config, cacheKey))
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
