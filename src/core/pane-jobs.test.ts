import assert from 'node:assert/strict'
import test from 'node:test'
import { isAgentCommand, isInteractiveShell, jobName, paneJobs, parseListening, parseProcesses } from './pane-jobs.ts'

const T1 = 'term_2e86229e-7b77-482f-b94d-5fcc3a7cfcfd'
const T2 = 'term_9c1d3b7a-0000-4000-8000-000000000002'
/** When the processes below started (`ps lstart`), and that time in ms. */
const STARTED = 'Sat Nov 28 16:19:14 2026'
const START = Date.parse(STARTED)
/** A minute after they started: none of them is young. */
const NOW = START + 60_000

/** A `ps eww -o pid=,ppid=,lstart=,command=` line: the start time, the command, then the environment. */
const ps = (pid: number, ppid: number, command: string, env: Record<string, string> = { ORCA_TERMINAL_HANDLE: T1 }, started = STARTED) =>
  `${String(pid).padStart(5)} ${String(ppid).padStart(5)} ${started}     ${command} ${Object.entries(env).map(([k, v]) => `${k}=${v}`).join(' ')}`

const ENV = { TERM: 'xterm-256color', ORCA_TERMINAL_HANDLE: T1, HOME: '/Users/me', PATH: '/usr/bin:/bin' }

/** A pane: its login shell (100), Claude in it (200) and Claude's tools under it. */
const pane = (...more: string[]) =>
  parseProcesses(
    [
      ps(1, 0, '/sbin/launchd', {}),
      ps(50, 1, '/Applications/Orca.app/Contents/MacOS/Orca', {}),
      ps(100, 50, '-zsh', ENV),
      ps(200, 100, 'claude --resume 3400f9d3-f91d-459a-9903-00f6d8ef5782', ENV),
      ...more
    ].join('\n')
  )

test('pane jobs: the shell and the agent alone are no job', () => {
  assert.deepEqual(paneJobs(pane(), T1, NOW, new Set()), [])
  assert.equal(isInteractiveShell('-zsh TERM=xterm'), true)
  assert.equal(isInteractiveShell('/bin/bash -il'), true)
  assert.equal(isInteractiveShell('bash build.sh'), false)
  assert.equal(isInteractiveShell('sh -c npm run dev'), false)
  assert.equal(isAgentCommand('node /usr/local/lib/node_modules/@openai/codex/bin/codex.js resume x'), true)
  assert.equal(isAgentCommand('/opt/homebrew/bin/agy --conversation=1'), true)
  assert.equal(isAgentCommand('node vite'), false)
})

test('pane jobs: what the user started in the shell counts; only the top of it is named', () => {
  const all = pane(
    ps(300, 100, '/usr/local/bin/node /usr/local/bin/npm run dev', ENV),
    ps(301, 300, 'sh -c vite', ENV),
    ps(302, 301, 'node /repo/node_modules/.bin/vite', ENV)
  )
  assert.deepEqual(paneJobs(all, T1, NOW, new Set()), [{ pid: 300, command: 'node /usr/local/bin/npm run dev' }])
  // Another pane's processes are not this one's.
  assert.deepEqual(paneJobs(all, T2, NOW, new Set()), [])
})

test('pane jobs: what the agent started is part of the session, unless it listens on a port', () => {
  const all = pane(ps(400, 200, '/bin/zsh -c npm test', ENV), ps(401, 400, 'node /repo/node_modules/.bin/jest', ENV), ps(500, 200, 'node /repo/node_modules/.bin/next dev', ENV))
  assert.deepEqual(paneJobs(all, T1, NOW, new Set()), [], 'its tools are not jobs')
  assert.deepEqual(paneJobs(all, T1, NOW, new Set([500])), [{ pid: 500, command: 'node /repo/node_modules/.bin/next dev' }], 'a dev server it left running is')
})

test('pane jobs: a process younger than 5 s is a helper, not a job', () => {
  // Started 58 s after the others: 2 s before now.
  const young = 'Sat Nov 28 16:20:12 2026'
  const all = pane(ps(600, 100, 'git status', ENV, young), ps(601, 100, 'tail -f log.txt', ENV))
  assert.equal(all.find((p) => p.pid === 600)?.startedMs, NOW - 2_000)
  assert.deepEqual(paneJobs(all, T1, NOW, new Set()).map((j) => j.pid), [601])
})

test('pane jobs: a wrapper that runs the agent is not a job; the name leaves the environment out and is cut', () => {
  const all = parseProcesses([ps(100, 1, '/bin/zsh -c command claude', ENV), ps(200, 100, 'claude', ENV), ps(300, 1, `python3 -m http.server 8000 ${'x'.repeat(80)}`, ENV)].join('\n'))
  const jobs = paneJobs(all, T1, NOW, new Set())
  assert.deepEqual(jobs.map((j) => j.pid), [300])
  assert.equal(jobs[0]!.command.length, 60)
  assert.ok(jobs[0]!.command.startsWith('python3 -m http.server 8000 x'))
  assert.ok(!jobs[0]!.command.includes('ORCA_TERMINAL_HANDLE'))
  assert.equal(jobName('/usr/bin/tail -f /var/log/system.log TERM=xterm ORCA_TERMINAL_HANDLE=term_x'), 'tail -f /var/log/system.log')
})

test('pane jobs: listening pids come from lsof -Fp', () => {
  assert.deepEqual([...parseListening('p123\nf4\nn*:3000\np456\n')], [123, 456])
})
