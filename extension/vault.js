// Only trusted extension pages and the service worker import this module.
// Keep the non-exportable CryptoKey in extension-origin IndexedDB, never in storage.local.
const local = chrome.storage.local
const utf8 = new TextEncoder()
let keyPromise

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function loadKey() {
  const open = indexedDB.open('tldr', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('keys')
  const db = await request(open)
  try {
    const saved = await request(db.transaction('keys').objectStore('keys').get('local'))
    if (saved) return saved
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ])
    // Do not write any ciphertext until the key transaction has committed.
    const tx = db.transaction('keys', 'readwrite')
    tx.objectStore('keys').add(key, 'local')
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve
      tx.onabort = () => reject(tx.error)
    })
    return key
  } finally {
    db.close()
  }
}

function localKey() {
  // The options page and worker can open for the first time concurrently.
  return (keyPromise ??= navigator.locks.request('tldr-key', loadKey).catch((error) => {
    keyPromise = null
    throw error
  }))
}

const encode = (bytes) => btoa(Array.from(bytes, (n) => String.fromCharCode(n)).join(''))
const decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export async function fingerprint(text) {
  return encode(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8.encode(text))))
}

export async function seal(label, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: utf8.encode(label) },
    await localKey(),
    utf8.encode(JSON.stringify(value)),
  )
  return { iv: encode(iv), data: encode(new Uint8Array(ciphertext)) }
}

export async function unseal(label, { iv, data }) {
  const bytes = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: decode(iv), additionalData: utf8.encode(label) },
    await localKey(),
    decode(data),
  )
  return JSON.parse(new TextDecoder().decode(bytes))
}

async function writeConfig({ base, key, model, version }) {
  const encrypted = await seal('config:' + version, { base, key, model })
  await local.set({ config: { version, encrypted }, cache: {} })
}

// Serialize the upgrade and edits with news cache writes. Replace a legacy
// credential and its plaintext news cache together, dropping the retired xToken.
export function migrateConfig() {
  return navigator.locks.request('tldr-news-cache', async () => {
    const { config } = await local.get('config')
    if (!config || config.encrypted) return
    if (!config.key) return local.remove(['config', 'cache'])
    await writeConfig({ ...config, version: config.version || crypto.randomUUID() })
  })
}

export function saveConfig(config) {
  return navigator.locks.request('tldr-news-cache', () =>
    config ? writeConfig(config) : local.remove(['config', 'cache']),
  )
}

export async function readConfig() {
  let { config } = await local.get('config')
  if (config && !config.encrypted) {
    await migrateConfig()
    config = (await local.get('config')).config
  }
  if (!config) return null
  const value = await unseal('config:' + config.version, config.encrypted)
  return { ...value, version: config.version }
}
