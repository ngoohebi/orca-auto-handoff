// Agents Orca starts run in the person's shell, so a shell function or alias with the agent's name
// runs instead of the agent. Some account tools add one that sets CLAUDE_CONFIG_DIR or CODEX_HOME
// to their own pick (ClaudeBar's "In use" does), which overrides the account Orca chose for the
// pane. `command claude …` runs the program itself, skipping functions and aliases.

/** The program each agent OAH hands off starts with when Orca launches it unchanged. */
const AGENT_PROGRAMS: Record<string, readonly string[]> = {
  claude: ['claude'],
  codex: ['codex'],
  antigravity: ['agy', 'antigravity'],
  opencode: ['opencode'],
  devin: ['devin']
}

/** Shells where `command` is a builtin that skips functions and aliases. */
const SHELLS_WITH_COMMAND = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'mksh'])

/** `NAME=value` before the program, without quotes or spaces in it. */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=[^\s'"`$\\]*$/

/**
 * The launch command with `command` put before the agent's program, or `undefined` to leave it as
 * it is: an agent OAH does not hand off, a command that does not start with that agent's usual
 * program (a Command set in Orca's settings is the person's choice), Windows, or a shell without
 * a `command` builtin.
 */
export function skipShellWrappers(
  agent: string,
  command: string,
  env: { platform: string; shell?: string }
): string | undefined {
  const programs = AGENT_PROGRAMS[agent]
  if (!programs || env.platform === 'win32') return undefined
  const shell = env.shell?.split('/').pop()
  if (shell && !SHELLS_WITH_COMMAND.has(shell)) return undefined

  const lead = command.match(/^\s*/)![0]
  const words = command.slice(lead.length).split(/(\s+)/)
  let i = 0
  while (i < words.length && ASSIGNMENT.test(words[i])) i += 2
  if (!programs.includes(words[i] ?? '')) return undefined
  return lead + [...words.slice(0, i), 'command ', ...words.slice(i)].join('')
}
