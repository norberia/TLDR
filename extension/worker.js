import './sites.js'
import { generate } from './model.js'

const local = chrome.storage.local
const ready = local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage())

const pending = new Map()
let unavailableUntil = 0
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
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(10000),
  })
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
  const body = await fetchBody(url, sender)
  if (!body || (await local.get('config')).config?.version !== config.version) return null
  if (Date.now() < unavailableUntil) return null
  let result
  try {
    result = await generate(config, body)
  } catch {
    // Pause the queue if the service is offline, rate limited or rejects the key.
    if ((await local.get('config')).config?.version === config.version) {
      unavailableUntil = Date.now() + 60000
    }
    return null
  }
  if (result) await remember(url, result, config.version)
  return result
}

async function handle(message, sender) {
  await ready
  const { config } = await local.get('config')
  if (message.type === 'status') return config?.version || null
  const url = articleURL(message.url)
  if (!url || !sender.tab || !config || config.version !== message.version) return null
  const { cache } = await local.get('cache')
  const hit = cache?.[url]
  if (hit?.version === config.version && Date.now() - hit.time < ttl) return hit.result
  if (Date.now() < unavailableUntil) return null
  const key = config.version + url
  if (!pending.has(key)) {
    pending.set(
      key,
      read(url, sender, config).finally(() => pending.delete(key)),
    )
  }
  return pending.get(key)
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!['status', 'rewrite'].includes(message.type)) return
  handle(message, sender).then(reply, () => reply(null))
  return true
})

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.config) return
  unavailableUntil = 0
  for (const tab of await chrome.tabs.query({})) {
    chrome.tabs.sendMessage(tab.id, { type: 'refresh' }).catch(() => {})
  }
})
