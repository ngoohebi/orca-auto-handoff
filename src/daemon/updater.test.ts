// The plugin's own updates in `oahd`: checking GitHub (and git when GitHub refuses), the reminder,
// "Update now" through `orca plugin update`, approval, and the restart that finishes an update.
import assert from 'node:assert/strict'
import test from 'node:test'
import { AUTO_AWAY, AUTO_SOAK, HOUR, PENDING_TIMEOUT, type UpdateState, type UpdateStore } from '../core/update.ts'
import { Updater, type ExecLike, type FetchLike, type UpdaterDeps } from './updater.ts'

const LIST = (kind = 'git', key = 'ngoohebi.oah', reference = 'v0.8.1') =>
  JSON.stringify({ ok: true, result: { plugins: [{ pluginKey: key, version: '0.8.1', repository: 'https://github.com/ngoohebi/orca-auto-handoff', source: { kind, reference } }] } })

type World = {
  updater: Updater
  store: { value: UpdateStore }
  calls: string[][]
  fetched: { url: string; headers: Record<string, string> }[]
  notes: string[]
  changes: UpdateState[]
  clock: { now: number }
  set(over: Partial<{ autoUpdate: boolean; checkEnabled: boolean; quiet: boolean; idleMs: number }>): void
}

function world(opts: {
  version?: string
  tags?: string[] | number
  release?: { body: string; html_url: string } | number
  exec?: (file: string, args: string[]) => { code: number; stdout: string; stderr?: string } | undefined
  store?: UpdateStore
  folderVersion?: string
} = {}): World {
  const store = { value: { ...(opts.store ?? {}) } }
  const calls: string[][] = []
  const fetched: World['fetched'] = []
  const notes: string[] = []
  const changes: UpdateState[] = []
  const clock = { now: 1_800_000_000_000 }
  const flags = { autoUpdate: false, checkEnabled: true, quiet: true, idleMs: AUTO_AWAY }
  const fetch: FetchLike = async (url, init) => {
    fetched.push({ url, headers: init?.headers ?? {} })
    const json = (status: number, body: unknown, etag?: string) => ({
      status,
      ok: status >= 200 && status < 300,
      headers: { get: (n: string) => (n.toLowerCase() === 'etag' ? (etag ?? null) : null) },
      json: async () => body
    })
    if (url.includes('/tags?')) {
      if (typeof opts.tags === 'number') {
        if (opts.tags === 0) throw new Error('getaddrinfo ENOTFOUND api.github.com')
        return json(opts.tags, {})
      }
      if (init?.headers?.['If-None-Match'] === '"e1"') return json(304, null)
      return json(200, (opts.tags ?? ['v0.8.1', 'v0.9.0']).map((name) => ({ name })), '"e1"')
    }
    if (url.includes('/releases/tags/')) {
      if (typeof opts.release === 'number' || opts.release === undefined) return json(typeof opts.release === 'number' ? opts.release : 404, {})
      return json(200, opts.release)
    }
    return json(404, {})
  }
  const exec: ExecLike = async (file, args) => {
    calls.push([file, ...args])
    const custom = opts.exec?.(file, args)
    if (custom) return { stderr: '', ...custom }
    if (args[0] === 'plugin' && args[1] === 'list') return { code: 0, stdout: LIST(), stderr: '' }
    if (args[0] === 'plugin' && args[1] === 'update') return { code: 0, stdout: JSON.stringify({ ok: true, result: { version: '0.9.0' } }), stderr: '' }
    if (file === 'git') return { code: 0, stdout: 'abc\trefs/tags/v0.8.1\ndef\trefs/tags/v0.9.1\n', stderr: '' }
    return { code: 0, stdout: '{}', stderr: '' }
  }
  const deps: UpdaterDeps = {
    version: opts.version ?? '0.8.1',
    load: () => structuredClone(store.value),
    save: (s) => {
      store.value = structuredClone(s)
    },
    fetch,
    exec,
    orcaCli: () => '/orca',
    entryPath: '/data/plugins/ngoohebi.oah/abc123/src/daemon/main.ts',
    now: () => clock.now,
    notify: async (title) => {
      notes.push(title)
      return true
    },
    log: () => undefined,
    settings: () => ({ autoUpdate: flags.autoUpdate, checkEnabled: flags.checkEnabled }),
    quiet: () => ({ quiet: flags.quiet, idleMs: flags.idleMs }),
    folderVersion: () => opts.folderVersion,
    onChange: (s) => changes.push(s),
    sleep: async () => undefined
  }
  return { updater: new Updater(deps), store, calls, fetched, notes, changes, clock, set: (over) => Object.assign(flags, over) }
}

/** Lets the update that `start` left running finish. */
const settle = () => new Promise((r) => setTimeout(r, 5))

test('check: the newest tag, its release notes, and an ETag so an unchanged answer costs nothing', async () => {
  const w = world({ release: { body: '## Fixes\n- one', html_url: 'https://github.com/ngoohebi/orca-auto-handoff/releases/tag/v0.9.0' } })
  const state = await w.updater.check()
  assert.equal(state.latest, '0.9.0')
  assert.equal(state.available, true)
  assert.equal(state.notes, '## Fixes\n- one')
  assert.equal(state.install.kind, 'git')
  assert.equal(state.command, 'orca plugin update ngoohebi.oah')
  assert.equal(w.fetched[0]!.headers['User-Agent'], 'oah-update-check')
  assert.ok(w.changes.some((c) => c.checking), 'the panel sees the check running')
  w.clock.now += 60_000
  await w.updater.check(true)
  assert.equal(w.fetched.at(-1)!.headers['If-None-Match'], '"e1"')
  assert.equal(w.updater.state().latest, '0.9.0', '304 keeps what was known')
  // "Check now" at most every 30 s.
  const before = w.fetched.length
  await w.updater.check(true)
  assert.equal(w.fetched.length, before)
})

test('check: no release notes links to what changed; GitHub refusing falls back to git; offline keeps the last answer', async () => {
  const plain = world()
  assert.equal((await plain.updater.check()).notesUrl, 'https://github.com/ngoohebi/orca-auto-handoff/compare/v0.8.1...v0.9.0')

  const limited = world({ tags: 403 })
  assert.equal((await limited.updater.check()).latest, '0.9.1')
  assert.ok(limited.calls.some((c) => c[0] === 'git' && c[1] === 'ls-remote'))

  const offline = world({ tags: 0, store: { latest: '0.9.0', checkedAt: 1 }, exec: (file) => (file === 'git' ? { code: 128, stdout: '' } : undefined) })
  const state = await offline.updater.check()
  assert.equal(state.latest, '0.9.0')
  assert.match(state.error ?? '', /Could not check for updates/)
  assert.equal(offline.store.value.failures, 1)

  const current = world({ tags: ['v0.8.1'] })
  const same = await current.updater.check()
  assert.equal(same.available, false)
  assert.equal(same.notesUrl, undefined)
})

test('reminder: one notification per version, none for a skipped one, none with checks off', async () => {
  const w = world()
  await w.updater.tick()
  await w.updater.tick()
  assert.deepEqual(w.notes, ['OAH 0.9.0 is available'])

  const skipped = world({ store: { latest: '0.9.0', checkedAt: Date.now() + 1e12, skipped: '0.9.0' } })
  skipped.clock.now = Date.now()
  await skipped.updater.tick()
  assert.deepEqual(skipped.notes, [])

  const off = world()
  off.set({ checkEnabled: false })
  await off.updater.tick()
  assert.deepEqual(off.notes, [])
  assert.equal(off.fetched.length, 0, 'no check at all')
})

test('later and skip: the reminder hides for a day; a skipped version stays skipped until unskipped', async () => {
  const w = world()
  await w.updater.check()
  assert.equal(w.updater.later().remindAt, w.clock.now + 24 * HOUR)
  assert.equal(w.updater.skip().skipped, '0.9.0')
  assert.equal(w.updater.unskip().skipped, undefined)
})

test('update now: runs orca plugin update; the new daemon finishes it and logs it', async () => {
  const w = world()
  await w.updater.check()
  const started = await w.updater.start('user')
  assert.equal(started.run?.phase, 'running')
  assert.equal(started.run?.to, '0.9.0')
  await settle()
  assert.deepEqual(w.calls.find((c) => c[2] === 'update'), ['/orca', 'plugin', 'update', 'ngoohebi.oah', '--json'])
  assert.ok(w.calls.some((c) => c[2] === 'restart'), 'asks Orca to restart the plugin when it did not')
  assert.ok(w.store.value.pending, 'still pending until the new version runs')

  // The new version's daemon starts.
  const after = world({ version: '0.9.0', store: w.store.value })
  after.updater.resumeAfterRestart()
  const s = after.updater.state()
  assert.equal(s.run?.phase, 'done')
  assert.equal(after.store.value.pending, undefined)
  assert.deepEqual(s.log[0], { at: after.clock.now, from: '0.8.1', to: '0.9.0', result: 'updated', by: 'user' })
})

test('update now: approval needed shows the command and blocks the automatic update of that version', async () => {
  const w = world({
    exec: (_file, args) =>
      args[1] === 'update'
        ? { code: 3, stdout: JSON.stringify({ ok: false, error: { code: 'approval_required', message: 'needs approval', data: { command: 'orca plugin update ngoohebi.oah --approve ap1-new' } } }) }
        : undefined
  })
  await w.updater.check()
  await w.updater.start('user')
  await settle()
  const s = w.updater.state()
  assert.equal(s.run?.phase, 'approval')
  assert.equal(s.run?.approveCommand, 'orca plugin update ngoohebi.oah --approve ap1-new')
  assert.equal(w.store.value.autoBlocked, '0.9.0')
  assert.equal(w.store.value.pending, undefined)
  assert.equal(s.log[0]!.result, 'approval')
  assert.ok(!w.calls.some((c) => c.includes('--approve')), 'never approves by itself')
})

test('update now: a failure says why; nothing newer is said as such; a pending update that never arrives fails', async () => {
  const failing = world({ exec: (_f, args) => (args[1] === 'update' ? { code: 1, stdout: JSON.stringify({ ok: false, error: { code: 'git_auth_failed', message: 'cannot read github.com' } }) } : undefined) })
  await failing.updater.check()
  await failing.updater.start('user')
  await settle()
  assert.equal(failing.updater.state().run?.phase, 'failed')
  assert.equal(failing.updater.state().run?.message, 'git_auth_failed: cannot read github.com')

  const same = world({ exec: (_f, args) => (args[1] === 'update' ? { code: 0, stdout: JSON.stringify({ ok: true, result: { version: '0.8.1' } }) } : undefined) })
  await same.updater.check()
  await same.updater.start('user')
  await settle()
  assert.equal(same.updater.state().run?.phase, 'unchanged')

  const stuck = world({ store: { latest: '0.9.0', pending: { from: '0.8.1', to: '0.9.0', startedAt: 0, by: 'user' } } })
  stuck.clock.now = PENDING_TIMEOUT + 1
  stuck.updater.resumeAfterRestart()
  assert.equal(stuck.updater.state().run?.phase, 'failed')
  assert.equal(stuck.store.value.pending, undefined)
})

test('automatic update: off by default; when on, only quiet, away and an hour after the release', async () => {
  const w = world()
  await w.updater.tick()
  assert.ok(!w.calls.some((c) => c[2] === 'update'), 'off by default')

  w.set({ autoUpdate: true })
  await w.updater.tick()
  assert.ok(!w.calls.some((c) => c[2] === 'update'), 'just seen: waits an hour')

  w.clock.now += AUTO_SOAK
  w.set({ quiet: false })
  await w.updater.tick()
  assert.ok(!w.calls.some((c) => c[2] === 'update'), 'a hand-off is running')

  w.set({ quiet: true, idleMs: 0 })
  await w.updater.tick()
  assert.ok(!w.calls.some((c) => c[2] === 'update'), 'the user is here')

  w.set({ idleMs: AUTO_AWAY })
  await w.updater.tick()
  await settle()
  assert.ok(w.calls.some((c) => c[2] === 'update'))
  assert.equal(w.store.value.pending?.by, 'auto')
})

test('automatic update: never for a folder install; a folder update copies the folder when it holds a newer version', async () => {
  const w = world({ folderVersion: '0.9.0', tags: ['v0.8.1'], exec: (_f, args) => (args[1] === 'list' ? { code: 0, stdout: LIST('local-path', 'local.oah', '/repo') } : undefined) })
  w.set({ autoUpdate: true })
  await w.updater.tick()
  w.clock.now += AUTO_SOAK
  await w.updater.tick()
  assert.ok(!w.calls.some((c) => c[2] === 'update'))
  const s = w.updater.state()
  assert.equal(s.install.kind, 'folder')
  assert.equal(s.folderVersion, '0.9.0')
  assert.equal(s.available, true)
  assert.equal((await w.updater.start('user')).run?.to, '0.9.0')
})
