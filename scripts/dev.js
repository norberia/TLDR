import { createHash } from 'node:crypto'
import { watch } from 'node:fs'
import { mkdtemp, readFile, readdir, mkdir, writeFile, rename, rm } from 'node:fs/promises'
import { join, dirname, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'
import { spawnSync } from 'node:child_process'
import { executablePath, launchBrave } from './brave.js'
import { verify } from './dev-browser.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = join(root, 'extension')
const output = join(root, 'work', 'dev')
const once = process.argv.includes('--once')
const headed = process.argv.includes('--headed')

// A file event can fire more than once for the same save. Verify each snapshot once.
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
  const dir = await mkdtemp(join(tmpdir(), 'tldr-dev-'))
  let browser, previous, last
  let stop = false
  // Events during a check resolve the next wait. Idle watchers do no file reads.
  let pending = Promise.withResolvers()
  const watcher = once ? null : watch(source, { recursive: true }, () => pending.resolve())
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.on(signal, () => {
      stop = true
      pending.resolve()
    })
  console.log('TLDR dev | ' + executablePath + ' | ' + (once ? 'once' : 'watch') + ' | ' + output)
  try {
    do {
      if (last) {
        await pending.promise
        if (stop) break
        await sleep(200)
      }
      pending = Promise.withResolvers()
      let build
      try {
        build = await snapshot()
      } catch (error) {
        if (once || error.code !== 'ENOENT') throw error
        pending.resolve() // A file moved mid-snapshot.
        continue
      }
      if (last === build.hash) continue
      const changed = previous
        ? [...new Set([...build.files.keys(), ...previous.keys()])].filter(
            (name) => !build.files.has(name) || !previous.get(name)?.equals(build.files.get(name)),
          )
        : ['initial']
      const mode = last ? 'relaunch' : 'launch'
      last = build.hash
      const run = { hash: last, changed }
      console.log('CHECK', last, changed.join(', '))
      await report({ ...run, status: 'checking' })
      try {
        await browser?.context.close()
        browser = undefined
        await stage(build, dir, previous)
        previous = build.files
        browser = await launchBrave(dir, {
          headless: !headed,
          viewport: { width: 840, height: 1200 },
          // This watcher closes the browser and removes its staged extension on exit.
          handleSIGINT: false,
          handleSIGTERM: false,
        })
        const result = await verify(browser, last, output)
        await report({ ...run, ...result, status: 'passed', mode })
        console.log('PASS', last, mode, result.checks.join(', '))
      } catch (err) {
        const error = err.message
        await report({ ...run, status: 'failed', error })
        console.error('FAIL', last, error)
        if (once) process.exitCode = 1
      } finally {
        if (!headed) {
          await browser?.context.close()
          browser = undefined
        }
      }
    } while (!once && !stop)
  } finally {
    watcher?.close()
    await browser?.context.close()
    await rm(dir, { recursive: true, force: true })
  }
}
await main()
