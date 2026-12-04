# OAH (Orca Auto Hand-off) v0.13.0

**Hit a rate limit? Auto-switch to your next account and keep working.**

OAH is an **Orca plugin** that pools your managed accounts per service (**Claude, Codex and Antigravity**) and automatically hands off sessions when an account hits a rate limit or runs low while you are away. Claude stays Claude, Codex stays Codex: a session always keeps its provider.

Product page: <https://oah8-leh.github.io/oah/>

---

## Install

1. **Add accounts in Orca:** Open **Orca → Settings → AI Provider Accounts** and sign in to at least two accounts for a service (e.g., two Claude or Codex accounts).
2. **Install & approve OAH:**

   ```sh
   orca plugin install oah8-leh/oah
   ```

   Orca lists the requested capabilities and prints the exact approval command (`orca plugin install oah8-leh/oah --approve ap1-…`). Run that command to enable the plugin.
   *(The panel's **Update** tab tells you when a new version is out and updates OAH for you. Orca lists the plugin as `oah8-leh.oah` and puts that key in front of each notification. To install from a local checkout, run `orca plugin install . --json` and approve with the printed fingerprint. An install made from the old address (`ngoohebi/orca-auto-handoff`) keeps its key `ngoohebi.oah` and keeps updating, since GitHub forwards the old address; to get the new key, run `orca plugin uninstall ngoohebi.oah` and install again as above. Your accounts, settings and history are kept, since they live in `~/.orca/oah`.)*
3. **Open the OAH panel:** Click the **OAH** gauge icon in Orca's right sidebar. Everything works out of the box with **Auto · Early when away**, **Live quota** on, and **Claude status line** on — no configuration needed.

---

## How It Works

### Same-Service Account Pooling & Hand-off
- **Claude (exact resume):** Cools down the limited account, selects the next healthy Claude account (`orca account select`), safely closes the old pane, resumes the exact same session (`agent.resume`), types `"Continue."` (only after a limit or API error interruption), restores plain unsent text via bracketed paste, and adopts the new pane into a real tab. If the resume fails after the old pane closed (for example the next account's sign-in expired), OAH tries the same account again, then up to two other accounts, before giving up.
- **Codex and Antigravity (exact resume, summary as fallback):** At a real limit (or when you click **Early hand off**), OAH resumes the same session on the next account by its ID (`agent.resume`): Orca's session ID for the tab when it has one; else the ID from Orca's Agent Session History, taken only when exactly one session of that agent runs in the workspace, so it cannot be another tab's; otherwise OAH ends the agent with `/exit` and reads the resume line it prints (`codex resume <id>`, `agy --conversation=<id>`). If no ID is printed, or the new account cannot open the session, it falls back to the summary hand-off below. If both fail after the agent was ended, the notification gives the command to resume it by hand. Turn this off with `exact_resume` to always use the summary.
- **Summary hand-off (the fallback for Codex and Antigravity):** when a session cannot be resumed by its ID, OAH hands it off into a new session with a structured summary (≤4,096 chars) laid out like Orca's own **Hand off to agent** prompt: the stop reason, session title and Orca task, branch, the session's **last user prompt** and **last assistant update** (read with `orca agent list`/`read`; nudges like `Continue.` or `cont` are skipped), `git status`, `git diff --stat`, and the newest terminal output to fill the rest. It marks the quoted context as reference data only (not instructions), and tells the new agent to check the workspace first, then continue, or say the task is done and wait. The old pane closes only once the new session has the summary. If the new session stops on a trust or sign-in prompt, the old pane stays open and OAH asks you to answer the prompt instead of launching again.
- **Chats (Orca's chat view):** A Claude, Codex or Antigravity chat starts each turn on the account Orca has selected, so OAH only changes the selection (`orca account select`): it never closes, resumes or types into a chat. When the selected account runs low or is used up while a chat is in use, OAH selects the next account. With **Early when away** it does this while you are working too, because a running turn is not interrupted: it finishes on the old account and the next message uses the new one. With **At limit** it waits until the account is used up. A chat that already stopped at a limit is continued by Orca itself (its **auto-continue** setting, on by default, sends "Continue where you left off." about 10 s after the selection changed). OAH finds chats with `orca agent list`; a chat counts as in use while it is working or changed in the last hour (the last day once the account is used up). Antigravity chats signed in with an API key keep the account they started on and wait for its reset.
- **Who restarts terminal sessions (`terminal_handoff`):** By default OAH does, as described above. Set to **Orca** (experimental: OAH cannot see what Orca restarts, so it goes by what Orca lists), OAH only selects the next account for Claude and Antigravity terminal sessions and leaves the restart to Orca, which does it only when Orca's own setting *When you switch accounts while Claude is running in terminals* (Settings → AI Provider Accounts) is **Always restart**; otherwise sessions stay where they are. Orca's restart does not continue work a limit interrupted, puts back no unsent text and does not retry. Because every change of the selected account then restarts the running terminal sessions, OAH makes none while one of them is in the middle of a turn. Other services, and hand-offs you start by hand, still use OAH.
- **At a limit, the session moves at once:** when another account has room, a session that hit a limit is handed off right away, also when its own account resets in a few minutes or the next account has little room left. Only early and idle hand-offs hold back: they leave a session where it is when the account it would leave resets within 5 minutes, because a hand-off re-reads the whole conversation.
- **When every account is used up:** Sessions wait for the earliest reset and continue automatically (or stop if *When everything is used up* is set to *Stop*). If a waiting session's own account resets first, it continues right where it is.
- **Hold an account out:** **Hold out** on an account's row in the Accounts tab (or `oah hold <account>`) takes it out of rotation: nothing OAH decides picks it, be it a hand-off, the account for new sessions and chats, an idle or expiring-quota move, the way back in Custom order, or `oah next`. The account keeps its row, its place in the order and its sign-in, and handing off to it by hand still works (**Early hand off**, `oah use <account>`). A session that runs on it leaves when the account runs out, like any other, and is not taken off it for another reason. When only a held-out account has room, sessions wait for the accounts in rotation, and the notice says which account is held out. **Put back** (or `oah unhold <account>`) ends it. An account you add later is in rotation: the held-out ones are kept in `~/.orca/oah/config.json` (`heldOut`), by account.

### Several Sessions at a Limit at Once
- **Spread over the accounts (Auto):** sessions moved onto an account in the last minute count as sessions already there when Auto projects each account's runway, so the next session of a burst goes to the account with the most room left after them.
- **First messages one after another (both modes):** the second session resumed on the same account within a minute waits 15 s before its first message (`Continue.`), the third 30 s, and so on (at most 60 s), so they do not all start a turn in the same second. The wait runs after the hand-off, without holding up the other sessions, and the usual checks (a turn already running, unsent text in the box) come after it.

### Direct Live Quota (on by default)
Orca is the primary source of usage (OAH reads Orca's local socket in ~1 ms, using stale-only refreshes within Orca's throttles). Because Orca only polls the active account while you are using Orca, **Live quota** fills missing or stale readings (>15 min for Claude, >10 min for other services) directly from each provider using the sign-in Orca already saved:

| Provider | Direct Quota Source | Notes |
|---|---|---|
| **Claude** | OAuth profile check → Anthropic usage API | If a saved sign-in is expired, OAH runs Claude Code's own `claude -p /usage` for that profile (at most every 15 min) so Claude Code renews it. OAH never writes the Keychain. |
| **Codex** | Direct Codex usage API per managed profile | Verified by account ID; gates on `ordinaryUsageAllowed` (ignoring the `codex_bengalfox` Spark bucket). |
| **Antigravity** | Google identity check → Cloud Code quota API | Direct check for the account signed in on this Mac; falls back to Orca's cached readings for other saved profiles. The Gemini 5h bucket is the session window; the Claude/GPT pool is shown as the model window, so a full Claude/GPT pool alone does not mark the account as used up, under any `model_window_policy`. |

Turn **Live quota** off in Settings if you prefer usage strictly from Orca.

### Smart Forecasting & 3-State Circuit Breaker
- **Auto (`smart`) vs. Custom Order (`my-order`):**
  - *Auto* ranks accounts by projected runway (2-sample burn rate + nested whole-window projection `usedPercent / elapsedFraction` with a 5% minimum elapsed guard), spends expiring weekly quota (`>15%` left, `<48h` to reset) first, and avoids flapping (`leftLow`). A monthly quota counts too: it uses the weekly low threshold, and History names the month when it is the reason.
  - *Custom order* follows your arrow-arranged ranking and switches back to higher-priority accounts once they recover.
- **Formal 3-State Circuit Breaker (`closed` / `open` / `half_open`):** Cooldowns open the circuit; after expiry, seats enter `half_open` and stay behind healthy `closed` seats until a clean turn completes (or **End cooldown** resets it).
- **A model's own weekly limit (`model_window_policy`):** Some models have a weekly limit of their own (Claude Fable), often the first one hit. OAH treats it as that model used up on one account, not as the account used up:
  - **It counts only for a session that runs that model.** OAH knows the model from the Claude status line (its script notes each session's model ID) and from the limit message, which names it. A session on another model, or one whose model is not known (a chat, the status line off, a paired server, Codex, Antigravity), is never moved, kept waiting, or kept off an account because of it. The account for new sessions and chats is not changed for it either.
  - **Where such a session goes:** to an account known to have room for that model, then to one not known to be full in it. At a limit of the account itself, when neither exists, to any account with room.
  - **The setting says what changes first when it runs out.** `fallback-model` (*Change the model*, the default): at the limit, the next model in `model_fallback` on the same account; with none set or left, an account with room for that model. `rotate` (*Change the account*): an account with room for that model, early like the weekly limit (*Early when away*) and at the limit; `model_fallback` only when no account has room. `ignore`: model limits are not read, and a session that hits one is handled as with `fallback-model`. When nothing has room, the session waits for that model's reset.
  - **The account stays in use.** A model's limit message no longer cools the account: it notes that model as used up there until its reset (the Accounts tab says "Fable is used up here; other models still work", and **End cooldown** clears it). Every model's window is kept and shown as its own bar.

### Quiet 4-Tab Orca Panel
- **Fits any sidebar width:** In a narrow sidebar, usage bars keep a readable track and their readings, account actions and waiting-session buttons wrap to the next line instead of squeezing, and only the tab strip scrolls sideways. In a wide sidebar, services and the main settings sit side by side in columns, and the panel stops at a readable width (960 px).
- **Minimal header:** The global switch sits alone on the first line (`OAH (Orca Auto Hand-off) v0.13.0`), with current state, reading age, and refresh icon directly below.
- **Accounts:** Monochrome, hairline-divided rows with one-line service headers, status beside each account name, and right-aligned actions (**Early hand off**, **End cooldown**, **Hold out** / **Put back**). **Early hand off** moves the on-screen session and keeps automatic hand-off ON. The focused service follows tab switches within ~1 second.
- **History:** Entries grouped by day (failed hand-offs highlighted in danger tone).
- **Settings:** 6 core settings up front, grouped **Advanced** fine-tuning below, and explicit **Save / Undo** buttons for typed values.
- **Update:** Installed and latest version, **Check now**, the release notes, **Update now**, **Remind me later** and **Skip this version**, the update switches, and a log of recent updates. The bottom of Settings and Update links the website, source and issues.

### Updates
- **Checks (`update_check`, on by default):** OAH looks for a newer `vX.Y.Z` release tag on GitHub every 12 hours (with an ETag, so an unchanged answer costs nothing; `git ls-remote` when GitHub's API refuses). A new version shows once as an Orca notification, as a reminder above the panel's tabs, and as **Update · new** on the tab.
- **Update now:** runs `orca plugin update <plugin key>`. Orca restarts the plugin and the daemon with the new code; the Update tab then says **Updated 0.8.1 → 0.9.0**. A folder install gets **Re-copy from folder** (pull the newest code into the folder first); a development plugin is reloaded with `orca plugin dev reload`.
- **Automatic update (`auto_update`, off by default):** installs a new version by itself an hour after it is released, while no hand-off is running, held or waiting and you have been away from Orca for 10 minutes. Failed tries come back after 1 h, 6 h and 24 h, then are left to you. Installs from GitHub or a catalog only.
- **Approval:** a version that asks Orca for more access (new capabilities, settings, commands or panels) is never installed by itself. Orca answers `approval_required`; the Update tab shows the exact `orca plugin update … --approve …` command to run, so you see what it asks for first.

### Session Safety & Global Claude Status Line
- **Session-on-screen care (`active_terminal`):** `ask` (default: asks in the panel, waits while you are using Orca, then counts down: you count as using Orca for 60 s after your last activity, and the countdown lasts 20 s), `wait` (wait for tab switch), or `now`. A `careful` setting from 0.9 reads as `ask`.
- **Jobs in the session's tab (`protect_background_jobs`, on by default):** a hand-off closes the session's tab, and with it whatever else runs there. Before closing it, OAH looks at the tab's processes (`ps`, by Orca's terminal handle; `lsof` for listening ports). When something you started there still runs (a dev server, a build, a watcher), a limit does not close the tab: the session waits, you are told once, and the panel offers **Hand off anyway** or **Don't hand off**. It hands off by itself once the job ends. Early and idle hand-offs simply leave such a session alone. The agent's own tools don't count, except a server it started that listens on a port. Tabs on a paired Orca server are not looked at.
- **Waiting sessions, your call:** a session held for unsent text that cannot go along (a pasted image, queued messages, a service that starts anew) offers **Keep text in History and hand off**: it hands off only while the input box still holds the text shown, and the text is kept with the History entry to copy. Any session waiting at a limit offers **Wait here for reset**: it stops looking for another account and continues where it is once its own account resets.
- **Heads-up before your next prompt:** the session on screen is never handed off early by itself (unless *Session on screen* is *Move right away* and you are away). When its turn ends on an account that is nearly used up (by the early hand-off settings, also while you are at Orca), the Accounts tab shows "*account* is nearly used up (…). Hand this session off to *next account* before your next prompt?" with **Hand off** (the same early hand-off as the account's button) and **Dismiss**, and the Claude status line marks that pane's row with `▲ low: hand off in OAH`. No notification, and nothing moves by itself. It goes away when the next turn starts, when the session is handed off, when the account is no longer low, or when dismissed (until the next turn).
- **Move back:** for 10 minutes after a hand-off, History offers **Move back** on the newest one, which moves the session back to the account it left (unless that account is cooling, or the session is mid-turn).
- **Unsent draft guard:** Reads the input box twice before closing; aborts if typing is in progress, restores plain text (≤4,000 chars) unsent on Claude, and parks panes with queued messages or pasted images.
- **Global Claude status line (`console_statusline`, on by default):** One switch in Settings shows live multi-account usage bars at the bottom of Claude Code across every workspace on this computer (~40 ms), in Orca terminals only (Claude started from another terminal shows just your own status line), keeping any existing status line above OAH's rows and matching launcher config dirs (such as ClaudeBar) automatically.
- **Instant `StopFailure` hook:** Optional zero-regex Claude limit trigger for Terminal and Chat sessions. When the hook sends only a folder, OAH acts only if exactly one Claude pane runs in that worktree.
- **Sessions parked at a limit** keep waiting through `/clear` or `/compact`, which give the session a new ID.
- **Always a way back:** when a hand-off fails after the old session was closed (Claude) or ended to read its ID (Codex, Antigravity), the notification and History give the command that resumes it by hand (`claude --resume <id>`, `codex resume <id>`, `agy --conversation=<id>`), with the session ID.
- **Banners are checked:** a limit banner with no reset time, on an account whose live reading shows plenty of room (under 90 %), is looked at again at the next tick (≤30 s) before an account is cooled or a pane closed, so text that only looks like a banner (tool output quoting a limit) moves nothing once the session goes on. A reset time, Claude's own `⚠ Usage limit reached` warning or the `StopFailure` hook confirm a limit at once.
- **Notifications name the service:** Orca shows each one as `<plugin key>: <service>` (for example `oah8-leh.oah: Claude`), with what happened below it. Orca adds the plugin key itself; a notice about no single service is titled `Notice`.
- **Sleep-safe countdowns:** a countdown for the session on screen that ran out while the computer slept starts over when it wakes, instead of handing the session off the moment the lid opens.
- **Sessions Orca has no record of** (e.g. started with another launcher's login, such as ClaudeBar): at a limit OAH leaves the tab open, finds the session itself (from the Claude status line, or the tab's `claude` process), copies its transcript to the active account, and shows the one command that resumes it there: `cd <folder> && CLAUDE_CONFIG_DIR=<active account> command claude --resume <session id>` (naming the account, so a launcher's `claude` shell function cannot send it to another login).

---

## Settings

All settings are in the **OAH** panel's **Settings** tab (stored in `~/.orca/oah/config.json`):

### Core Settings
| Setting | Key | Default | Choices | What it does |
|---|---|---|---|---|
| **Pick the next account** | `pick` | `smart` | `smart`, `my-order` | Auto (runway + expiring quota) vs. Custom order |
| **When to hand off** | `timing` | `early` | `early`, `at-limit` | Early when away (Claude) vs. At limit only |
| **When everything is used up** | `when_all_used` | `wait` | `wait`, `stop` | Wait for earliest reset vs. Stop |
| **Session on screen** | `active_terminal` | `ask` | `ask`, `wait`, `now` | Extra care for the session currently shown in Orca |
| **Live quota** | `direct_quota` | `true` | boolean | Fill missing/stale Orca readings directly from providers |
| **Claude status line** | `console_statusline` | `true` | boolean | Show multi-account usage rows in Claude Code across workspaces |
| **Check for updates** | `update_check` | `true` | boolean | Look for a new OAH version every 12 h and remind once per version (Update tab) |
| **Update automatically** | `auto_update` | `false` | boolean | Install new versions by itself while quiet and away (Update tab) |

### Advanced Settings
| Key | Default | Range / Choices | Purpose |
|---|---|---|---|
| `away_minutes` | `10` | `0–240` min | Inactivity before early hand-offs start (`0` = always) |
| `early_minutes` | `10` | `1–120` min | Runway horizon before handing off early |
| `early_percent_left` | `1` | `0–50` % | Fixed 5h floor regardless of pace (`0` = pace only) |
| `idle_minutes` | `15` | `0–1440` min | Idle hand-off threshold (`0` = never) |
| `switch_cooldown_minutes` | `5` | `0–240` min | Minimum interval between automatic early switches |
| `active_countdown_seconds` | `20` | `10–3600` s | Countdown duration before moving an on-screen session |
| `active_presence_seconds` | `60` | `10–3600` s | How long activity counts as being at Orca |
| `active_reminder_minutes` | `10` | `0–1440` min | One reminder when an on-screen session waits this long (`0` = none) |
| `exact_resume` | `true` | boolean | Resume Codex/Antigravity sessions by ID (Orca's, the one in Orca's Agent Session History, or the one printed after `/exit`), summary hand-off as fallback |
| `terminal_handoff` | `oah` | `oah` / `orca` | Who restarts terminal sessions: OAH (close, resume, continue), or Orca's own restart after OAH selects the account (Claude and Antigravity; needs Orca's **Always restart**) |
| `restore_unsent_text` | `true` | boolean | Restore plain unsent text via bracketed paste (Claude) |
| `protect_background_jobs` | `true` | boolean | Keep a session whose tab runs a job you started (dev server, build) until you say **Hand off anyway** or the job ends; early hand-offs leave it alone |
| `auto_message` | `Continue.` | text | First message typed after a limit/API error interruption |
| `max_api_retries` | `6` | `0–50` | Fibonacci-backoff retries on 5xx / overloaded errors |
| `model_fallback` | empty | `claude=sonnet,haiku` | Models to switch to on the same account when a model hits its own limit, in order |
| `model_window_policy` | `fallback-model` | `fallback-model`, `rotate`, `ignore` | What changes when a model's own weekly limit (Fable) runs out for a session that uses it: the model first, the account first (early too), or nothing until its limit message |
| `default_cooldown_minutes` | `60` | `1–1440` min | Cooldown when a limit banner omits a reset time |
| `poll_interval_seconds` | `60` | `15–3600` s | Background Orca usage poll cadence |
| `skip_shell_wrappers` | `true` | boolean | Start agents with `command claude` / `command codex` / … so a shell function or alias of the same name (e.g. ClaudeBar's **In use**) can't override the account Orca chose. A custom **Command** set in Orca is left alone |
| `orca_cli_path` | empty | path | Custom `orca` CLI binary path if not auto-detected |

---

## Permissions & Privacy

- **Credentials stay with Orca and provider CLIs:** OAH never writes the macOS Keychain, never creates accounts, and never copies subscription tokens into its own config.
- **Owner-only local storage (`~/.orca/oah/`):** Directory mode `0700`, files mode `0600`.
- **Session history, titles only:** OAH asks Orca for the list of past agent sessions (`history:read`) to find the ID of a Codex or Antigravity session to resume. It gets each session's ID, agent, workspace and title, never the conversation.
- **No shell interpolation:** Runs external CLIs (`orca`, `claude`, `git`) via argument arrays only.

## Known Limitations

- A hand-off closes the old pane, which stops whatever runs in it. OAH holds the hand-off for a job you started there (`protect_background_jobs`), but not for panes on a paired Orca server (their processes are not visible from this computer), when the setting is off, or after **Hand off anyway**.
- Codex and Antigravity are resumed by ID only at real limits or by hand (never as early/idle advice).
- Only Claude, Codex and Antigravity are handed off. Other agents Orca runs (OpenCode, Devin and the rest) are left alone.
- Antigravity direct quota checks apply to the account signed in on this Mac; other saved profiles fall back to Orca's cached readings.
- Scroll position is not preserved across pane hand-offs.
- The Claude console status line is a POSIX `sh` script (macOS/Linux/WSL).
- OAH knows which model a session runs only for Claude terminal sessions on this computer with the Claude status line on, and from a model's own limit message. For any other session a model's weekly window plays no part until that message appears. Its pace is known for the fullest model window of an account only; another model's window is judged by its level (99 %).
- `skip_shell_wrappers` covers agents Orca *launches*; Orca doesn't run plugin launch hooks for sessions it *resumes* (Claude hand-offs, restored tabs), so a shell wrapper such as ClaudeBar's **In use** can still pick the account there. It also needs a shell with a `command` builtin (zsh, bash, fish, sh), so it doesn't apply on Windows.

## Develop

```sh
npm run test:cli                 # standalone Node tests
npm run test:plugin              # full test suite via `orca plugin test`
npm run typecheck                # strict TypeScript check (zero npm deps)
npm run validate                 # validates orca-plugin.json
orca plugin check . --json       # renders the panel against the real worker
```

## License

MIT — see [LICENSE](LICENSE).

---

## CLI (Optional)

You never need the command line for everyday use in Orca. Under the hood, OAH runs a lightweight local background helper (`oahd` on `~/.orca/oah/oahd.sock`) so state and timers survive panel closes and reloads. For scripts, automation, or headless `orca serve` hosts, the optional **`oah` CLI** (`bin/oah`, `--json` on every command) exposes the same engine:

| Command | Arguments / Flags | What it does |
|---|---|---|
| `oah` / `oah status` | `[--json]` | Show accounts, 5h/day/week usage, runway, cooldowns, circuit state, and waiting sessions |
| `oah active` | `[service] [--json]` | Print active account(s) with key and circuit state for scripts and external agents |
| `oah refresh` | `[--json]` | Refresh usage, then show status |
| `oah use` | `<account> [--force]` | Select `<account>` and hand off the on-screen session (`--force` overrides non-portable unsent text) |
| `oah handoff` / `oah next` | `[service] [--json]` | Hand off the focused workspace session, or select the next healthy account for new launches |
| `oah pause` / `oah resume` | `[--json]` | Turn global automatic hand-off off or on (`oah service <svc> on\|off` per service) |
| `oah clear` / `oah order` | `<account>` / `up\|down` | End cooldown & reset circuit breaker, or reorder Custom order |
| `oah hold` / `oah unhold` | `<account>` | Hold an account out of rotation (automatic hand-offs skip it; `oah use` still works), or put it back |
| `oah pin` / `oah unpin` / `oah pins` | `<id> <account>` | Pin a workspace or terminal ID to one account, remove a pin, or list pins |
| `oah now` / `oah notnow` / `oah cancel` | `<terminalId>` | Answer a waiting on-screen hand-off |
| `oah history` | `[--limit 50] [--json]` | Show recent hand-off history |
| `oah config` | `[get [key]] \| set <k> <v>` | Read or update `~/.orca/oah/config.json` (aliases: `oah settings`, `oah set`) |
| `oah statusline` | `[status\|install\|remove]` / `antigravity\|codex` | Check, enable, or disable the Claude status line, or print the Antigravity or Codex footer |
| `oah event` | `stop-failure [--session <id>]` | Instant Claude Code `StopFailure` hook trigger |
| `oah sync` | `export \| import <file>` | Export or import portable config JSON |
| `oah session` / `oah daemon` | `start\|stop\|restart\|status\|logs` | Persistent NDJSON stdio session and `oahd` lifecycle control |

The Orca plugin and a separately installed `oah` share one `oahd`. A running daemon of the same version is kept, whichever copy started it; it is replaced after a version change or when its files are gone.

### Antigravity and Codex status lines

Both footers use Claude's account row layout with aligned quota bars and percentages. They read OAH's cached quotas in the same account order as the panel. `▶` marks the account in use (or, when none is known to be in use, the one new sessions start on), the same rule as the panel and `oah status`. `n/a` marks unknown quotas, and `held out` (as on the Claude status line) an account held out of rotation. Use the absolute path to `oah` if the agent cannot find it on `PATH`.

- **Antigravity CLI** runs `oah statusline antigravity` as its `statusLine.command`. Set `stack_with_default` to `true` in `~/.gemini/antigravity-cli/settings.json` to keep the built-in line above OAH's quota rows. If you already use a custom status line, make its script run `oah statusline antigravity` after printing its own output.
- **Codex CLI** registers the footer with `codex mcp add oah-statusline -- oah statusline codex`. Enable **Custom status line** in `/experimental`, restart Codex, and select **OAH account quotas** under **Choose a status line provider** in `/statusline`. For a profile with its own `CODEX_HOME`, register the provider in that profile too.
