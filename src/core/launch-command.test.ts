import assert from 'node:assert/strict'
import test from 'node:test'
import { skipShellWrappers } from './launch-command.ts'

const mac = { platform: 'darwin', shell: '/bin/zsh' }

test('skipShellWrappers: puts command before each agent’s usual program', () => {
  assert.equal(skipShellWrappers('claude', 'claude', mac), 'command claude')
  assert.equal(
    skipShellWrappers('claude', "claude --plugin-dir '/x y/z' --dangerously-skip-permissions", mac),
    "command claude --plugin-dir '/x y/z' --dangerously-skip-permissions"
  )
  assert.equal(skipShellWrappers('codex', 'codex --yolo', mac), 'command codex --yolo')
  assert.equal(skipShellWrappers('antigravity', 'agy', mac), 'command agy')
  assert.equal(skipShellWrappers('opencode', 'opencode', mac), 'command opencode')
  assert.equal(skipShellWrappers('devin', 'devin', mac), 'command devin')
})

test('skipShellWrappers: keeps leading spaces and NAME=value before the program', () => {
  assert.equal(skipShellWrappers('claude', '  claude', mac), '  command claude')
  assert.equal(skipShellWrappers('codex', 'FOO=1 BAR=x codex -m o3', mac), 'FOO=1 BAR=x command codex -m o3')
})

test('skipShellWrappers: leaves other commands alone', () => {
  // Already bypassed, a path, or a Command the person set in Orca.
  assert.equal(skipShellWrappers('claude', 'command claude', mac), undefined)
  assert.equal(skipShellWrappers('claude', '/usr/local/bin/claude', mac), undefined)
  assert.equal(skipShellWrappers('claude', 'npx @anthropic-ai/claude-code', mac), undefined)
  assert.equal(skipShellWrappers('claude', 'myclaude', mac), undefined)
  assert.equal(skipShellWrappers('claude', 'claude-dev', mac), undefined)
  // A quoted or expanded assignment is not parsed.
  assert.equal(skipShellWrappers('claude', 'FOO="a b" claude', mac), undefined)
  // An agent OAH does not hand off, or the wrong agent's program.
  assert.equal(skipShellWrappers('cursor', 'cursor-agent', mac), undefined)
  assert.equal(skipShellWrappers('codex', 'claude', mac), undefined)
  assert.equal(skipShellWrappers('claude', '', mac), undefined)
})

test('skipShellWrappers: only where the shell has a command builtin', () => {
  assert.equal(skipShellWrappers('claude', 'claude', { platform: 'win32', shell: 'C:\\bash.exe' }), undefined)
  assert.equal(skipShellWrappers('claude', 'claude', { platform: 'darwin', shell: '/opt/homebrew/bin/nu' }), undefined)
  assert.equal(skipShellWrappers('claude', 'claude', { platform: 'linux', shell: '/usr/bin/pwsh' }), undefined)
  assert.equal(skipShellWrappers('claude', 'claude', { platform: 'linux', shell: '/usr/bin/fish' }), 'command claude')
  assert.equal(skipShellWrappers('claude', 'claude', { platform: 'linux', shell: '/bin/bash' }), 'command claude')
  // No SHELL: Orca's default POSIX shell.
  assert.equal(skipShellWrappers('claude', 'claude', { platform: 'linux' }), 'command claude')
})
