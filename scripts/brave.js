import { access, constants } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const defaults = {
  darwin: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  linux: '/usr/bin/brave-browser',
  win32: join(
    process.env.ProgramFiles || 'C:\\Program Files',
    'BraveSoftware',
    'Brave-Browser',
    'Application',
    'brave.exe',
  ),
}
export const executablePath = process.env.TLDR_BROWSER || defaults[process.platform]
try {
  await access(executablePath, constants.X_OK)
} catch {
  throw new Error('未找到可执行的 Brave。请用 TLDR_BROWSER 指定已安装的 Brave 路径。')
}

// All tests use a fresh profile and locally intercepted requests. No managed browser.
export async function launchBrave(dir = resolve('extension'), { profile = '', ...options } = {}) {
  const context = await chromium.launchPersistentContext(profile, {
    ...options,
    channel: 'chromium',
    executablePath,
    args: [
      '--disable-extensions-except=' + dir,
      '--load-extension=' + dir,
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  })
  try {
    const isTLDR = (worker) => worker.url().endsWith('/worker.js')
    const worker =
      context.serviceWorkers().find(isTLDR) ||
      (await context.waitForEvent('serviceworker', { predicate: isTLDR, timeout: 6000 }))
    return { context, worker }
  } catch (error) {
    await context.close()
    throw error
  }
}
