import { readConfig, saveConfig } from './vault.js'
import { endpoint, generate } from './model.js'
import { today, formatMillions } from './usage.js'

const msg = chrome.i18n.getMessage
document.documentElement.lang = msg('language')
for (const el of document.querySelectorAll('[data-msg]')) el.textContent = msg(el.dataset.msg)
for (const el of document.querySelectorAll('[data-placeholder]'))
  el.placeholder = msg(el.dataset.placeholder)

const usage = document.querySelector('#usage')
const tokens = document.querySelector('#tokens')
const coverage = document.querySelector('#coverage')
let savedUsage
function renderUsage() {
  const { tokens: total, reported, missing } = today(savedUsage)
  const unknown = missing > 0 && reported === 0
  tokens.textContent = unknown ? '— M' : formatMillions(total)
  coverage.hidden = !missing
  coverage.textContent = !missing ? '' : unknown ? msg('noUsage') : msg('partialUsage')
  usage.title = [
    msg('unit'),
    unknown ? msg('unknown') : msg('total', total.toLocaleString('en-US')),
    missing ? msg('missing', String(missing)) : '',
  ]
    .filter(Boolean)
    .join('\n')
  usage.setAttribute('aria-label', msg('today') + ' · ' + usage.title)
}
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.dailyUsage) return
  savedUsage = changes.dailyUsage.newValue
  renderUsage()
})
savedUsage = (await chrome.storage.local.get('dailyUsage')).dailyUsage
renderUsage()
document.addEventListener('visibilitychange', renderUsage)
function scheduleMidnight() {
  const next = new Date()
  next.setHours(24, 0, 0, 0)
  setTimeout(
    () => {
      renderUsage()
      scheduleMidnight()
    },
    Math.max(1, next.getTime() - Date.now()),
  )
}
scheduleMidnight()

// Derive links from the pages where TLDR actually runs. Provider and
// article-fetch permissions are deliberately excluded.
const names = new Map([
  ['sina.com.cn', msg('sina')],
  ['sohu.com', msg('sohu')],
  ['163.com', msg('netease')],
  ['x.com', msg('twitter')],
  ['toutiao.com', msg('toutiao')],
  ['news.baidu.com', msg('baidu')],
  ['baijiahao.baidu.com', msg('baijia')],
])
const sites = document.querySelector('#sites')
const groups = new Map()
for (const pattern of chrome.runtime
  .getManifest()
  .content_scripts.flatMap((script) => script.matches)) {
  const { origin, hostname } = new URL(pattern)
  const domain = names.has(hostname) ? hostname : hostname.replace(/^(www|news)\./, '')
  const name = names.get(domain) || domain
  if (!groups.has(domain)) {
    const row = document.createElement('li')
    const label = document.createElement('span')
    label.textContent = name
    const host = document.createElement('small')
    host.textContent = domain
    label.append(host)
    row.append(label)
    sites.append(row)
    groups.set(domain, row)
  }
  // The Baijiahao root is a creator login, not a public reader homepage.
  if (hostname === 'baijiahao.baidu.com') {
    const scope = document.createElement('small')
    scope.textContent = msg('public')
    groups.get(domain).append(scope)
    continue
  }
  const link = document.createElement('a')
  link.href = origin
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  link.textContent = hostname.startsWith('news.') && domain !== hostname ? msg('news') : msg('home')
  link.setAttribute('aria-label', msg('open', [name, link.textContent]))
  link.title = hostname
  groups.get(domain).append(link)
}

const form = document.querySelector('form')
const { base, key, model, test, save, forget } = form.elements
const output = document.querySelector('output')
const notice = document.querySelector('#notice span')
let saved

// Only reuse an encrypted credential for the exact saved endpoint, including its path.
function sameEndpoint() {
  try {
    return saved && endpoint(base.value).href === endpoint(saved.base).href
  } catch {
    return false
  }
}

function updateKeyField() {
  const reuse = sameEndpoint()
  key.required = !reuse
  key.placeholder = reuse ? msg('keySaved') : 'sk-…'
  save.textContent = msg(reuse ? 'save' : 'agree')
  notice.textContent = msg(reuse ? 'privacy' : 'disclosure')
}

function showSettings(config) {
  // Never repopulate a password field or retain the decrypted key in the form.
  saved = config && { base: config.base, version: config.version }
  base.value = config?.base || ''
  model.value = config?.model || ''
  key.value = ''
  forget.hidden = !saved
  updateKeyField()
}

function storageError() {
  output.className = 'error'
  output.value = msg('storageError')
}

try {
  showSettings(await readConfig())
} catch {
  // Allow removal even if the browser can no longer decrypt the record.
  forget.hidden = false
  storageError()
}
let typedFor
key.oninput = () => {
  typedFor = base.value.trim()
}
base.oninput = () => {
  if (typedFor && typedFor !== base.value.trim()) key.value = ''
  updateKeyField()
}
form.oninput = () => {
  output.value = ''
}
forget.onclick = async () => {
  if (!confirm(msg('forgetPrompt'))) return
  try {
    await saveConfig(null)
    showSettings(null)
    output.value = ''
  } catch {
    storageError()
  }
}
test.onclick = () => run(true)
form.onsubmit = (event) => {
  event.preventDefault()
  run(false)
}

async function run(testing) {
  if (!form.reportValidity()) return
  const next = {
    base: base.value.trim(),
    model: model.value.trim(),
    key: key.value.trim(),
    version: crypto.randomUUID(),
  }
  output.className = ''
  try {
    if (!next.key && !sameEndpoint()) throw Error(msg('keyRequired'))
    if (!next.model) throw Error(msg('required'))
    const url = endpoint(next.base)
    const pattern = url.protocol + '//' + url.hostname + '/*'
    for (const el of form.elements) el.disabled = true
    output.value = testing ? msg('testing') : msg('saving')
    if (!(await chrome.permissions.request({ origins: [pattern] }))) throw Error(msg('denied'))
    if (!next.key) {
      const current = await readConfig().catch(() => null)
      if (!current || current.version !== saved.version || current.base !== saved.base)
        return storageError()
      next.key = current.key
    }
    if (testing) {
      const sample = '市气象台预计，受冷空气影响，明天全市平均气温将下降12℃，最低气温预计为5℃。'
      const result = await generate(next, sample)
      if (!result) throw Error(msg('invalidResult'))
      output.value = msg('connected', result.title)
    } else {
      try {
        await saveConfig(next)
      } catch {
        return storageError()
      }
      showSettings(next)
      output.value = msg('saved')
    }
  } catch (error) {
    output.className = 'error'
    output.value = error instanceof TypeError ? msg('network') : error.message
  } finally {
    for (const el of form.elements) el.disabled = false
  }
}
