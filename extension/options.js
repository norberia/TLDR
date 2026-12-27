import { endpoint, generate } from './model.js'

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
      throw Error('未获准访问模型接口。')
    if (testing) {
      const sample = '市气象台预计，受冷空气影响，明天全市平均气温将下降12℃，最低气温预计为5℃。'
      const result = await generate(next, sample)
      if (!result) throw Error('连接成功，但模型未返回可核验的标题。')
      output.value = '连接成功 · ' + result.title
    } else {
      await chrome.storage.local.set({ config: next, cache: {} })
      config = next
      output.value = '已保存，浏览新闻时会自动生效。'
    }
  } catch (error) {
    output.className = 'error'
    output.value = error instanceof TypeError ? '请检查接口地址、网络和服务状态。' : error.message
  } finally {
    for (const el of [base, key, model, test, save]) el.disabled = false
  }
}
