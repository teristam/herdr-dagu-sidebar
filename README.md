# Dagu Sidebar for Herdr

Workflow schedules, latest results and recent runs beside your terminals. **Dagu opens from the same toolbar/panel stack as Files and Git**, not a permanent extra panel.

![Native Dagu panel with sample workflows](preview.png)

Privacy-cropped native screenshot, explicitly labelled demo data. Play becomes **Confirm in the same row**; it does not navigate away. The bottom line shows the DAG directory from Dagu config and an open-folder icon.

## Install

Tested on Herdr 0.1.21 / Dagu 2.28.1. Read your `~/.config/herdr-app/AGENTS.md` and [RECIPE.md](RECIPE.md) first.

1. Copy `layouts/dagu-sidebar.json`, its SVG and the `mods/` folders into your Herdr home. **Never overwrite existing names.** Reuse an identical installed dependency or rename new copies and all their references, asset paths and commands.
2. Have Python 3.10+ on Herdr's PATH. Configure **DAGU_API_KEY** privately in your environment; optionally **DAGU_URL** (default `http://localhost:8080`). Windows user environment entries work even if the GUI was already running. Never commit the key.
3. Check every copied mod, switch layout, then click **Dagu** in the top toolbar:

   ```sh
   herdr-app check ~/.config/herdr-app/mods/dagu-sidebar
   herdr-app do layout.switch '{"name":"dagu-sidebar"}'
   ```

The panel starts hidden, remembers its choice per space, and can be toggled off or replaced by Files/Changes/Git/Linear. Codex usage remains below it. Your old layout/keybindings stay intact; Ctrl+Shift+L switches layouts.

For **just the panel**, copy only `mods/dagu-sidebar` and add `{"mod":"dagu-sidebar"}` to a block in your own cloned layout. The included tab-strip integration is needed for the shared toolbar toggle.

## Features

- Up to 12 workflows by latest run (pinned first), with schedule and last-run status/duration. The last-run link is accent-coloured, underlined and marked with an external-link icon; it opens that exact run.
- Eight recent runs from the past seven days; 30-second refresh and honest stale/error states.
- Accessible play icons. Click one to replace it with **Confirm** and a cancel icon in that row. Uses default parameters/profile, a fresh run ID and singleton execution.
- Starts and refreshes run in the background without replacing the loaded list. Requesting/requested/error feedback sits beside the last-run time in a fixed-height footer, never in a top banner or extra line. Workflow rows do not grow or shift; full error details remain in tooltips.
- No automatic starts, stops, schedule changes or retries. An uncertain start blocks another attempt for that workflow in the current view instance.
- The resolved DAG-directory status line and folder icon open an existing local directory in Explorer/Finder/the native file manager.
- Workflow/run links open Dagu. Starts require **MCP run-control permission**; a read-only key can still browse.

## Configuration

Optional block props: `server`, `keyEnv`, `python`, `workspace`, `refreshMs` (minimum 15000), `demo`, `panelId`, `daguBin`, `daguHome`, `daguConfig`.

```json
{"mod":"dagu-sidebar","props":{"python":"python3","workspace":"default","panelId":"panel"}}
```

The location helper invokes **`dagu --context local config`** and extracts only `DAGs directory:`. It never requests `--values` or publishes other config output. On Windows it finds the installed binary and reads directory-only entries from its service XML to match that service's home. An interactive `dagu config` can otherwise point at a different, newly initialized user home. For a custom server launch, set `daguBin`/`daguHome`/`daguConfig` to match it. The folder icon is disabled for remote URLs, missing directories, unavailable config and demo data; paths are never guessed.

### Demo

```sh
herdr-app do tabs-graph.dagu
herdr-app do dagu-sidebar.demo
herdr-app do dagu-sidebar.live
```

Demo is labelled, pauses live polling and cannot start workflows or open folders. The first command toggles the panel: skip it if Dagu is already visible.

## Security and preserved panels

All panel Python helpers launch with `-B`: no bytecode caches are written into Herdr's watched mod folder, so Confirm does not hot-reload the panel. Dagu metadata uses authenticated REST GETs. Only an explicit row **Confirm** calls `dagu_execute` over MCP; no local workflow execution fallback. The key stays inside the Python process, never argv, output or UI state. Display data excludes inputs, env, logs and schedule parameter overrides. Remote URLs require HTTPS; loopback HTTP is supported. Redirects are refused. Folder opening validates an absolute existing local path and uses no shell. No real workflow was started as part of this build's verification.

This personal layout also includes source snapshots of existing mods, **not their private state**:

- **Codex usage:** a short-lived authenticated `codex app-server` reads quota metadata; no agent turn.
- **Git graph:** invokes Git, can modify repositories through explicit actions and checks GitHub for updates.
- **Linear:** invokes an authenticated helper and can modify issues/worktrees through existing actions. Unix may download its checksum-checked upstream helper. The Windows snapshot expects the separately installed local helper at `~/.local/share/herdr-linear/app/<version>-windows-local/herdr-linear.exe`; the original setup used the [Windows port](https://github.com/teristam/herdr-linear). Without it the optional Linear panel reports an error. **Dagu does not depend on it.**
- **Tab strip:** preserves existing controls and adds Dagu only to layouts containing its stack entry.

See [THIRD_PARTY.md](THIRD_PARTY.md). The Dagu config CLI should target an existing configured server: Dagu itself can initialize an empty home on first use.

## Verify / rebuild

[RECIPE.md](RECIPE.md) is the build-from-empty-folder brief.

```sh
npm test
python -B -m unittest discover -s mods/dagu-sidebar -p 'test_*.py' -v
python -B -m unittest discover -s mods/codex-usage -p 'test_*.py' -v
```

JS tests need Node 22.15+; Node/npm are not runtime dependencies. Tests use loopback mock servers and mocked config/file-manager boundaries, not your live Dagu key or paid workflows. Native review uses `herdr-app shot` and `herdr-app check`, not a browser: this is GPUI.
