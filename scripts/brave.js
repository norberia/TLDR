import { access, constants } from 'node:fs/promises'
import { join } from 'node:path'

// Use a locally installed Brave. Never fall back to a managed browser.
export async function browserPath() {
  const defaults = {
    darwin: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    linux: '/usr/bin/brave-browser',
    win32: join(process.env.ProgramFiles || 'C:\\Program Files', 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'),
  }
  const path = process.env.TLDR_BROWSER || defaults[process.platform]
  if (path) {
    try {
      await access(path, constants.X_OK)
      return path
    } catch {
      // Give the same actionable message for missing and inaccessible paths.
    }
  }
  throw new Error('未找到可执行的 Brave。请用 TLDR_BROWSER 指定已安装的 Brave 路径。')
}
