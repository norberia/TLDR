// Exercise a real watcher in a scratch checkout. Never edit a developer's sources.
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../', import.meta.url))
await mkdir(join(root, 'work', 'dev'), { recursive: true })
const temp = await mkdtemp(join(root, 'work', 'dev', 'reload-test-'))
const extension = join(temp, 'extension')
const output = join(temp, 'work', 'dev')
let child
let last, closed
async function expectStatus(status) {
  const end = Date.now() + 30000
  while (Date.now() < end) {
    assert.equal(child.exitCode, null, 'watcher exited prematurely')
    const raw = await readFile(join(output, 'status.json'), 'utf8').catch(() => null)
    if (raw) {
      const report = JSON.parse(raw)
      if (report.hash !== last && report.status !== 'checking') {
        assert.equal(report.status, status, report.error || 'unexpected verification result')
        last = report.hash
        return report
      }
    }
    await delay(100)
  }
  throw Error('Timed out waiting for watcher: ' + status)
}
try {
  await cp(join(root, 'extension'), extension, { recursive: true })
  await cp(join(root, 'scripts'), join(temp, 'scripts'), { recursive: true })
  await writeFile(join(temp, 'package.json'), '{"type":"module"}')
  child = spawn(process.execPath, ['scripts/dev.js'], { cwd: temp, stdio: 'inherit' })
  closed = once(child, 'close')
  const start = await expectStatus('passed')
  assert.equal(start.mode, 'launch')
  const before = await readFile(join(output, 'settings.png'))
  const extra = join(extension, 'temporary.txt')
  const css = join(extension, 'options.css')
  const js = join(extension, 'options.js')
  const src = await readFile(js, 'utf8')
  // An editor's atomic rename followed by another file saved in the same burst.
  await writeFile(extra, 'test deletion')
  await writeFile(css + '.tmp', (await readFile(css, 'utf8')) + '\nbody{background:#ddd}\n')
  await rename(css + '.tmp', css)
  await writeFile(js, src + '\ndocument.querySelector("h1").textContent="Reloaded"\n')
  const edited = await expectStatus('passed')
  assert.equal(edited.mode, 'relaunch')
  assert.deepEqual(edited.changed.sort(), ['options.css', 'options.js', 'temporary.txt'])
  assert.notDeepEqual(await readFile(join(output, 'settings.png')), before)

  await rm(extra)
  assert.deepEqual((await expectStatus('passed')).changed, ['temporary.txt'])

  await writeFile(js, 'const broken = ;')
  assert.match((await expectStatus('failed')).error, /SyntaxError/)
  await writeFile(js, src)
  const fixed = await expectStatus('passed')
  assert.ok(fixed.checks.includes('restore'))

  // A syntactically valid worker that fails the real rewrite assertion.
  const worker = join(extension, 'worker.js')
  const original = await readFile(worker, 'utf8')
  await writeFile(worker, original + '\nthrow Error("reload fixture")\n')
  await expectStatus('failed')
  await writeFile(worker, original)
  await expectStatus('passed')
  console.log('Reload, atomic save, deletion, diagnostics, recovery and cleanup verified.')
} finally {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM')
    await closed
  }
  await rm(temp, { recursive: true, force: true })
}
