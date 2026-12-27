import { endpoint, generate } from './model.js'

import { today, formatMillions } from './usage.js'

const usage = document.querySelector('#usage')
const tokens = document.querySelector('#tokens')
const coverage = document.querySelector('#coverage')
let savedUsage
function renderUsage() {
  const { tokens: total, reported, missing } = today(savedUsage)
  const unknown = missing > 0 && reported === 0
  tokens.textContent = unknown ? '— M' : formatMillions(total)
  coverage.hidden = !missing
  coverage.textContent = !missing ? '' : unknown ? '接口未返回用量' : '仅含已上报用量'
  usage.title = [
    '1 M = 1,000,000 Token，按本机日期统计',
    unknown ? '用量未知' : '输入与输出合计 ' + total.toLocaleString('en-US') + ' Token',
    missing ? missing + ' 次响应未提供用量' : '',
  ]
    .filter(Boolean)
    .join('\n')
  usage.setAttribute('aria-label', '今日 Token 用量。' + usage.title)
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
  ['sina.com.cn', '新浪'],
  ['sohu.com', '搜狐'],
  ['163.com', '网易'],
  ['x.com', 'X（Twitter）'],
  ['toutiao.com', '今日头条'],
  ['news.baidu.com', '百度新闻'],
  ['baijiahao.baidu.com', '百家号'],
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
    scope.textContent = '公开文章页'
    groups.get(domain).append(scope)
    continue
  }
  const link = document.createElement('a')
  link.href = origin
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  link.textContent = hostname.startsWith('news.') && domain !== hostname ? '新闻' : '首页'
  link.setAttribute('aria-label', name + link.textContent + '（新标签页打开）')
  link.title = hostname
  groups.get(domain).append(link)
}

const form = document.querySelector('form')
const { base, key, model, test, save } = form.elements
const output = document.querySelector('output')
let { config } = await chrome.storage.local.get('config')
for (const field of [base, key, model]) field.value = config?.[field.id] || ''
// Never silently carry a saved secret over to a different provider.
base.oninput = () => {
  if (!config?.key || key.value !== config.key) return
  try {
    if (endpoint(base.value).origin === endpoint(config.base).origin) return
  } catch {
    /* The field is being edited. */
  }
  key.value = ''
}
form.oninput = () => {
  output.value = ''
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
    if (!next.model) throw Error('请填写模型名称。')
    const url = endpoint(next.base)
    const pattern = url.protocol + '//' + url.hostname + '/*'
    for (const el of [base, key, model, test, save]) el.disabled = true
    output.value = testing ? '正在测试…' : '正在保存…'
    if (!(await chrome.permissions.request({ origins: [pattern] })))
      throw Error('请允许访问模型接口后重试。')
    if (testing) {
      const sample = '市气象台预计，受冷空气影响，明天全市平均气温将下降12℃，最低气温预计为5℃。'
      const result = await generate(next, sample)
      if (!result) throw Error('连接成功，但模型未返回可核验的标题。')
      output.value = '连接成功 · ' + result.title
    } else {
      await chrome.storage.local.set({ config: next, cache: {} })
      config = next
      output.value = '已保存，浏览支持的站点时会自动生效。'
    }
  } catch (error) {
    output.className = 'error'
    output.value = error instanceof TypeError ? '请检查接口地址、网络和服务状态。' : error.message
  } finally {
    for (const el of [base, key, model, test, save]) el.disabled = false
  }
}
