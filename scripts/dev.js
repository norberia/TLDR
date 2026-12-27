import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, mkdir, writeFile, rename, rm } from 'node:fs/promises'
import { join, dirname, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { spawnSync } from 'node:child_process'
import { browserPath } from './brave.js'
import { openBrowser } from './dev-browser.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = join(root, 'extension')
const output = join(root, 'work', 'dev')
const once = process.argv.includes('--once')
const headed = process.argv.includes('--headed')

// TLDR is small. Content hashes also catch atomic saves, deletions and edits
// made while a previous verification was running.
async function snapshot() {
  const files = new Map()
  const hash = createHash('sha256')
  const entries = await readdir(source, { recursive: true, withFileTypes: true })
  for (const entry of entries
    .filter((e) => e.isFile())
    .sort((a, b) => a.parentPath.localeCompare(b.parentPath) || a.name.localeCompare(b.name))) {
    const path = join(entry.parentPath, entry.name)
    const name = relative(source, path)
    if (name.split(/[\\/]/).some((part) => part.startsWith('.')) || /(~|\.tmp|\.swp)$/.test(name))
      continue
    const bytes = await readFile(path)
    hash.update(JSON.stringify([name, bytes.length])).update(bytes)
    files.set(name, bytes)
  }
  return { hash: hash.digest('hex').slice(0, 16), files }
}

async function stage({ hash, files }, dir, previous) {
  const manifest = JSON.parse(files.get('manifest.json')?.toString() || 'null')
  if (!manifest?.background?.service_worker)
    throw Error('No background service worker in manifest.json')
  const worker = manifest.background.service_worker
  const required = [
    worker,
    manifest.options_page,
    ...Object.values(manifest.icons || {}),
    ...manifest.content_scripts.flatMap((s) => [...s.js, ...(s.css || [])]),
  ]
  for (const name of required) if (!files.has(name)) throw Error('Missing extension file: ' + name)
  for (const [name, bytes] of files) {
    if (!name.endsWith('.js') || previous?.get(name)?.equals(bytes)) continue
    const check = spawnSync(process.execPath, ['--check', '--input-type=module'], {
      input: bytes,
      encoding: 'utf8',
    })
    if (check.status !== 0) throw Error(name + ': ' + check.stderr.split('    at ')[0].trim())
  }
  for (const name of previous?.keys() || [])
    if (!files.has(name)) await rm(join(dir, name), { force: true })
  for (const [name, bytes] of files) {
    const path = join(dir, name)
    await mkdir(dirname(path), { recursive: true })
    // Instrument only the temporary copy. Reading this value back from the
    // worker proves a new build actually started, even after a CSS-only edit.
    await writeFile(
      path,
      name === worker
        ? bytes + '\n;globalThis.__tldrDevBuild=' + JSON.stringify(hash) + ';\n'
        : bytes,
    )
  }
}

async function report(data) {
  await writeFile(
    join(output, 'status.tmp'),
    JSON.stringify({ ...data, time: new Date().toISOString() }, null, 2) + '\n',
  )
  await rename(join(output, 'status.tmp'), join(output, 'status.json'))
}

async function main() {
  await mkdir(output, { recursive: true })
  const executable = await browserPath()
  const dir = await mkdtemp(join(tmpdir(), 'tldr-dev-'))
  let browser,
    previous,
    last,
    candidate,
    stop = false,
    restartOnly = false
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      stop = true
    })
  console.log('TLDR dev | ' + executable + ' | ' + (once ? 'once' : 'watch') + ' | ' + output)
  try {
    do {
      let build
      try {
        build = await snapshot()
      } catch (err) {
        if (once || err.code !== 'ENOENT') throw err
        await sleep(250)
        continue
      }
      if (!once && (candidate !== build.hash || last === build.hash)) {
        candidate = build.hash
        await sleep(250)
        continue
      }
      last = build.hash
      const changed = [...new Set([...build.files.keys(), ...(previous?.keys() || [])])].filter(
        (n) => !previous?.get(n)?.equals(build.files.get(n)),
      )
      const run = { hash: last, changed: previous ? changed : ['initial'] }
      console.log('CHECK', last, run.changed.join(', '))
      await report({ ...run, status: 'checking' })
      try {
        await stage(build, dir, previous)
        previous = build.files
        let mode = browser ? 'reload' : 'launch'
        if (browser) {
          if (!restartOnly) {
            try {
              await browser.reload()
            } catch {
              restartOnly = true
              console.log(
                'Worker did not restart in place. Using fresh disposable browsers for this session.',
              )
            }
          }
          if (restartOnly) {
            await browser.close()
            browser = undefined
            mode = 'relaunch'
          }
        }
        if (!browser) browser = await openBrowser(dir, executable, headed)
        const result = await browser.verify(last, output)
        await report({ ...run, ...result, status: 'passed', mode })
        console.log('PASS', last, mode, result.checks.join(', '))
      } catch (err) {
        const error = err.message
        await report({ ...run, status: 'failed', error })
        console.error('FAIL', last, error)
        if (once) process.exitCode = 1
        if (previous === build.files) {
          await browser?.close()
          browser = undefined
        }
      }
    } while (!once && !stop)
  } finally {
    await browser?.close()
    await rm(dir, { recursive: true, force: true })
  }
}
await main()
