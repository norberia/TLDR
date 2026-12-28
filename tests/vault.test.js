import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { launchBrave } from '../scripts/brave.js'

test('encrypted settings in a disposable Brave profile', { timeout: 45000 }, async (t) => {
  const profile = await mkdtemp(join(tmpdir(), 'tldr-key-test-'))
  let browser
  t.after(async () => {
    await browser?.context.close()
    await rm(profile, { recursive: true, force: true })
  })
  const original = {
    base: 'https://www.sohu.com/test-vault',
    model: 'offline-model',
    key: 'fixture-only-for-migration',
    version: 'legacy',
    xToken: 'retired-fixture',
  }
  const state = () => browser.worker.evaluate(() => chrome.storage.local.get(null))
  const settings = async () => {
    const page = await browser.context.newPage()
    page.setDefaultTimeout(5000)
    await page.goto(new URL('options.html', browser.worker.url()).href)
    return page
  }

  browser = await launchBrave(undefined, { profile })
  await t.test(
    'upgrade removes the plaintext config and old cache, including a retired credential',
    async () => {
      await browser.worker.evaluate(
        (config) =>
          chrome.storage.local.set({
            config,
            cache: { 'https://example.org/former-news': { result: 'former-news' } },
          }),
        original,
      )
      const page = await settings()
      await page.locator('#forget').waitFor()
      assert.equal(await page.inputValue('#key'), '')
      assert.equal(await page.inputValue('#model'), original.model)
      const data = await state()
      assert.ok(data.config.encrypted.data)
      assert.deepEqual(data.cache, {})
      for (const value of [
        original.key,
        original.base,
        original.model,
        original.xToken,
        'former-news',
      ])
        assert.ok(!JSON.stringify(data).includes(value))
      const keyProperties = await browser.worker.evaluate(async () => {
        const request = indexedDB.open('tldr')
        return new Promise((resolve, reject) => {
          request.onerror = () => reject(request.error)
          request.onsuccess = () => {
            const db = request.result
            const read = db.transaction('keys').objectStore('keys').get('local')
            read.onerror = () => reject(read.error)
            read.onsuccess = () => {
              const { algorithm, extractable } = read.result
              db.close()
              resolve([algorithm.name, algorithm.length, extractable])
            }
          }
        })
      })
      assert.deepEqual(keyProperties, ['AES-GCM', 256, false])
    },
  )

  await browser.context.close()
  browser = await launchBrave(undefined, { profile })
  const page = await settings()
  const calls = []
  await browser.context.route(/^https?:/, async (route) => {
    const req = route.request()
    if (req.url() !== original.base + '/chat/completions') return route.abort()
    calls.push(req.headers().authorization)
    const english = req.postDataJSON().messages[0].content.includes('title in English')
    const result = {
      title: english ? 'Temperatures to fall by 12°C tomorrow' : '明天气温预计下降12℃',
      evidence: '明天全市平均气温将下降12℃',
    }
    return route.fulfill({ json: { choices: [{ message: { content: JSON.stringify(result) } }] } })
  })

  await t.test('a full browser restart reuses the key without putting it in the DOM', async () => {
    await page.locator('#forget').waitFor()
    assert.equal(await page.inputValue('#base'), original.base)
    assert.equal(await page.inputValue('#key'), '')
    assert.ok(!(await page.content()).includes(original.key))
    await page.click('#test')
    await page.getByText(/连接成功|連線成功|Connected/).waitFor()
    assert.deepEqual(calls, ['Bearer ' + original.key])
    const before = (await state()).config
    await page.fill('#model', 'another-model')
    await page.click('#save')
    await page.getByText(/已保存|已儲存|Saved/).waitFor()
    const after = (await state()).config
    assert.notEqual(before.encrypted.iv, after.encrypted.iv)
    assert.ok(!JSON.stringify(after).includes(original.key))
    await page.reload()
    await page.locator('#forget').waitFor()
    assert.equal(await page.inputValue('#model'), 'another-model')
  })

  await t.test('a different endpoint cannot silently receive a saved or typed key', async () => {
    await page.fill('#base', original.base + '/another-service')
    await page.click('#test')
    assert.equal(await page.locator('#key').evaluate((k) => k.validity.valueMissing), true)
    await page.fill('#key', 'unsaved-fixture')
    await page.fill('#base', 'https://example.org/v1')
    assert.equal(await page.inputValue('#key'), '')
    await page.click('#test')
    assert.equal(calls.length, 1)
  })

  await t.test('unreadable settings fail closed and a new key can replace them', async () => {
    await browser.worker.evaluate(async () => {
      const { config } = await chrome.storage.local.get('config')
      config.version = 'unrelated-config'
      await chrome.storage.local.set({ config })
    })
    await page.reload()
    await page.locator('output.error').waitFor()
    assert.equal(await page.inputValue('#key'), '')
    assert.equal(await page.locator('#key').evaluate((k) => k.required), true)
    assert.equal(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'status' })), null)
    assert.equal(calls.length, 1)
    await page.fill('#base', original.base)
    await page.fill('#key', 'replacement-fixture')
    await page.fill('#model', original.model)
    await page.click('#save')
    await page.getByText(/已保存|已儲存|Saved/).waitFor()
    await page.click('#test')
    await page.getByText(/连接成功|連線成功|Connected/).waitFor()
    assert.equal(calls.at(-1), 'Bearer replacement-fixture')
    assert.equal(await page.inputValue('#key'), '')
  })

  await t.test(
    'remove key clears settings and news cache, disabling further processing',
    async () => {
      page.once('dialog', (dialog) => dialog.accept())
      await page.click('#forget')
      await page.locator('#forget').waitFor({ state: 'hidden' })
      const data = await state()
      assert.ok(!data.config && !data.cache)
      assert.equal(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'status' })), null)
      assert.equal(await page.inputValue('#base'), '')
      assert.equal(await page.locator('#key').evaluate((k) => k.required), true)
    },
  )
})
