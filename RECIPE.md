# Dagu Sidebar

A native Herdr workspace with Spaces and Agents on the left, terminals in the middle, and a **toggleable Dagu panel** in the same right-hand area as Files, Changes, Git and Linear. Dagu lists workflow schedules and recent results. A play icon becomes an in-place Confirm button before a manual start; a bottom status line shows the DAG directory resolved from Dagu config and offers an open-folder icon. Codex usage stays below the optional panel.

![Dagu Sidebar](preview.png)

## What you see

All sizes are logical pixels at zoom 1. The image is a privacy-cropped **native Herdr screenshot with labelled sample workflows**, not evidence of live runs. The settings thumbnail is a separate schematic at `layouts/dagu-sidebar.svg`.

- **Left, 268px** (limits 44–480): a 46px brand/window-drag strip; equally weighted Spaces and Agents lists, each minimum 90px; a 69px settings/machine footer.
- **Centre:** a 42px tab/window-controls strip, real terminal panes, and a 28px workspace status strip. Work-area inset/gaps are 8px; terminal padding is [14,12]. Pane headers are always visible at 30px. Pane frames have 8px gaps, 10px radius, 1px borders and accent focus borders, including a single pane.
- **Right, 368px** (limits 280–900): an initially hidden, weighted panel stack; an 8px gap; a 278px Codex usage card (minimum 260px). The stack shows **one** of Files, Changes, Git, Linear or Dagu, never Dagu beside another panel. With the stack hidden, Codex remains at the bottom and the upper area is empty.
- Add a **Dagu toolbar toggle** beside the other panel buttons. Only show this toggle in layouts whose panel stack contains Dagu. The old layout must not acquire a dead button.
- **Dagu card:** 10px corners, 1px border, 43px heading with a workflow-node mark, “Dagu”, refresh, external-open and close icons. A 30px connection/demo line and two 30px tab buttons precede a scrolling body. The bottom status line is 32px tall.
- **Workflow rows:** bold 13px names with an 11px labelled status; a 12px schedule; then a **fixed 27px footer**. Its last-run link is 12px, accent-coloured, underlined and followed by a 10px external-link mark. Reserve a **112×23px feedback slot beside the time**, before the outlined **28×27px play-icon button**. The slot is empty when idle and never creates another line. Titles, schedules and feedback truncate with tooltips, keeping row height unchanged across neutral, confirmation, requesting, requested, failed and unknown states. Disabled demo times stay muted and non-linking.
- **In-place confirmation:** in that same row, replace play with a small cancel-cross icon plus **Confirm**. Replace the timestamp temporarily with “Run once with defaults?”. Keep every other workflow and the scroll position visible. In demo, show “Sample · no run sent” and a visibly disabled Confirm button.
- **Recent runs:** name, labelled result, start age, duration when known and an eight-character run ID. Empty/unavailable history has explicit text.
- **DAG location status line:** `DAGs · <resolved path>`, truncated with the full path in a tooltip; a small refresh-interval indicator; a folder-icon button. Its tooltip includes the update time. No directory configured/resolved is not presented as a valid path.
- **Codex usage:** a 42px heading, Refresh, two remaining-quota bars with reset times and an update/error footer.
- Inherit fonts and theme. Use semantic `background`, `canvas`, `chrome`, `border`, `foreground`, `muted`, `dim`, `accent`, `working`, `blocked` and `done` colours rather than hard-coding the dark screenshot. Dagu body type is 13px, secondary type 11–12px and the status line 10px.

## How it behaves

- The existing Spaces/Agents and tab controls remain live. Agent **working** uses the working colour and a native rotating spinner; **blocked** and **done** use their semantic coloured indicators; **idle** is muted. Click agents to focus them. Preserve shipped pinning, grouping, rail, context menus and navigation rather than inventing a second agent model.
- Dagu is **hidden until enabled**. Clicking its toolbar button selects/shows it, clicking it again hides the shared panel, and its close icon hides the panel. Clicking Files/Git/etc. replaces Dagu in that same stack. Remember each space's panel choice using the existing tab-strip mechanism.
- Dagu's result states are separate from agent states: not_started → Never run; running → Running plus native spinner; succeeded → Succeeded; failed → Failed; aborted → Aborted; queued → Queued; partially_succeeded → Partial; waiting → Waiting; rejected → Rejected. Unknown labels stay Unknown. Never infer success from numeric codes.
- Refresh on mount and every 30 seconds, without overlapping reads. Pause when the app window is hidden and resume on return. An already-created mod can keep polling gently while its stack child is hidden. Preserve the last good snapshot on failure, labelled Stale with an error; a history-only failure must not look like empty history.
- Load at most 12 workflows by last run descending, with Dagu's pinned-first ordering, and eight runs from the last seven days. The Workflows count is the server total, not the number loaded. “Latest” does not mean recently edited files. Surface a warning if Dagu falls back to name sorting above its sorting limit.
- No schedule means “Manual · no schedule”. Translate only common unambiguous daily/weekday/interval expressions; preserve complex cron, timezone prefixes and one-off timestamps verbatim. Show extra-schedule counts and calendar/profile context; prefix suspended schedules with Paused. Do not invent next-fire times or silently change recurring timezones.
- Workflow name/schedule clicks open the workflow; its last-run age/duration links to its latest run (including workspace); recent-run clicks open that run; the external icon opens the dashboard. Never-run/armed-confirmation text is not a link. Play/Confirm are sibling controls, not nested inside the workflow link.
- Play only **arms that row**. Its accessible name is “Run <name>”. Confirm's tooltip names the server, default parameters/profile and unchanged schedule; paused schedules explain that a manual run can still start. Cancel or Escape disarms without sending anything. Arming another row moves confirmation there. A refresh disarms an invalid, missing or newly active target.
- Only Confirm sends a start. Prevent double clicks while pending and disable play for invalid/running/queued/waiting workflows. Request singleton execution, a fresh UUID and no wait-for-completion. Omit parameter/profile overrides. Do not change schedules or stop existing runs.
- Keep the list and selected tab visible while starting and refreshing in the background: no switch back to “Reading your workflows”. Show compact Requesting… and then **Run requested**, not Succeeded, in the reserved footer slot beside that workflow's last-run time, never in an extra line or top banner. Failures show Start failed or Outcome unknown; full messages remain in tooltips. The acknowledgement links to its requested run. Store feedback per workflow so another request does not move it to the wrong row; denied/uncertain messages and inspect links stay in their own rows too. Permission denial is not a reason to try another key/local CLI. On an ambiguous outcome, preserve the known run ID, block another start for that workflow in this view instance and never automatically retry. Inspect Dagu before reconnecting/reloading and retrying.
- The folder icon opens the resolved **existing local directory** in the OS file manager, only after a click. Disable it for remote servers, unresolved/missing directories and demo data. Never turn a remote path into a local Explorer target.
- With Dagu focused, R refreshes and Escape cancels the armed row. Add no global keybindings. The palette offers refresh, demo and return-to-live commands.
- Demo is explicitly labelled and stops live polling. Its workflow/run links do nothing and Confirm/folder opening are disabled. Do not leave the installed view in demo after review.

## Built from

Use native gpui-kit/gpui-base builders, **not HTML, CSS, Node APIs or a webview**. The bundle is one folder with `RECIPE.md`, `README.md`, `preview.png`, `THIRD_PARTY.md`, `LICENSE`, `layouts/` and `mods/`. Include offline tests but no generated type files, private state or binaries.

Retain these node IDs: the tab strip addresses them.

```text
root row, canvas, system titlebar hidden
├─ sidebar column, chrome
│  ├─ brand [workspace-chrome]
│  ├─ sidebar-lists column
│  │  ├─ spaces [spaces]
│  │  └─ agents [agents]
│  └─ sidebar-footer [workspace-chrome, props.footer=true]
└─ work column
   ├─ tabs [tabs-graph]
   ├─ work-body row
   │  ├─ main [tab=active, pane header mod=pane]
   │  └─ right-sidebar column
   │     ├─ right-sidebar-upper column
   │     │  └─ panel column, hidden, minimum 120px
   │     │     └─ panel-body stack, active=files
   │     │        ├─ files [files]
   │     │        ├─ changes [changes]
   │     │        ├─ graph [git-graph]
   │     │        ├─ linear [linear, props.panel=true, props.panelId=panel]
   │     │        └─ dagu [dagu-sidebar, props.panelId=panel]
   │     └─ codex-usage [codex-usage]
   └─ status [workspace-status]
```

Root: 1px border-coloured divider, terminal padding [14,12], traffic lights [12,16], title “Dagu Sidebar”, thumbnail `layouts/dagu-sidebar.svg`. The sidebar/work columns disable internal resizing; the right sidebar remains draggable.

**Dagu mod:** `mods/dagu-sidebar/main.js` default-exports a View. Use `theme`, `appHome`, `checking`, `exec`, `nextCommand`, `props`, `run`, `window`, focus handles and `cx.open_url`. Read Herdr's actual `props()` as well as init props. Instance state owns the snapshot, active tab, demo/error/loading, armed workflow, pending start, per-workflow feedback map and uncertain-name set. Every timer/task uses its callback's own `cx`. A generation token prevents late live responses replacing demo. Guard helpers/timers during `checking()`. Animate the spinner with `.spin(900)`, never an animation timer.

Supported props: `server`, `keyEnv` (default DAGU_API_KEY), `python` (default python), `workspace`, `refreshMs` (minimum 15000), `demo`, `panelId`, `daguBin`, `daguHome`, `daguConfig`. Server defaults to DAGU_URL or http://localhost:8080. The standard-library Python helpers read only named process environment entries, with same-name Windows HKCU Environment fallback for an already-running GUI. Never put a key in props, argv, shared state, URLs or output.

- **Watched-folder safety:** launch every panel Python entrypoint as `python -B <script> ...`. Ordinary Python imports create `__pycache__` files; Herdr watches those writes and reloads the whole view, losing the loaded snapshot. Git-ignore is not a watcher exclusion. Cover metadata, start and folder helpers, not just one.
- **Metadata:** `read_dagu.py`, process timeout 18s, performs parallel authenticated GETs to `/api/v1/dags?page=1&perPage=12&sort=lastRun&order=desc` and `/api/v1/dag-runs?limit=8&fromDate=<seven-days-ago-unix-seconds>`, with optional workspace. Project only display metadata from `dag`, `latestDAGRun`, `pagination`, `dagRuns`. Drop inputs, env, logs and schedule parameter overrides. Requests time out after six seconds; responses are capped at 2 MiB. REST is deliberate: the inspected live MCP read summaries omitted schedule metadata.
- **Directory:** `dagu_location.py` runs `dagu --context local config`, with matching `--dagu-home`/`--config` when needed, under a four-second bound. Parse **only the `DAGs directory:` line**; do not request `--values` or expose stdout/stderr. Find the binary on PATH or the Windows Program Files/Dagu installation. For that Windows service, read its neighbouring `dagu-service.xml` only for DAGU_HOME/DAGU_DAGS_DIR/DAGU_CONFIG so the CLI matches the service rather than an unrelated user home. Explicit props can select another installation/config. For a remote URL, do not run local config at all.
- **Folder click:** `open_folder.py` independently revalidates loopback server, absolute existing directory and no UNC/network path. Use `os.startfile(path,'explore')` on Windows, `open` on macOS or `xdg-open` on Linux, without a shell. It never reads the API key.
- **Confirmed start:** `trigger_dagu.py --name <logical DAG name> --confirm --server <displayed server>`, process bound 30s. Initialize MCP, send notifications/initialized, then **one** dagu_execute tools/call with `{action:'start',name,dagRunId:<uuid>,singleton:true,wait:false}`. Omit params/profile; close the session with DELETE. No dagu_change, credential escalation or local execution fallback. Errors are fixed safe messages, not raw bodies/request dumps.
- All network helpers accept HTTPS or loopback HTTP, reject URL credentials/query/fragment and refuse redirects.

**Other mods:** `tabs-graph` keeps tab selection, rename, reorder, new/close, context menus, window controls and per-space panel memory; add Dagu to that existing selection mechanism only when present. `git-graph` defaults to its graph view and uses props.role = menu/dialog/update/settings for overlays; retain its Git actions/confirmations. `linear` keeps its helper-backed panel and panelId props. `codex-usage` has no props: its Python helper reads limits through a short-lived Codex app-server, then closes its own process tree; refresh once a minute, never an agent turn. Preserve upstream MIT/icon notices.

Use shipped `spaces`, `agents`, `workspace-chrome`, `pane`, `workspace-status`, `files`, `changes`, menus and their assets from the installed Herdr version. Do not modify generated frame/type files. Dagu's workflow-node, play, cancel, folder, refresh, external-link and spinner SVGs are simple original native marks.

## Watch out

- Tested on Herdr 0.1.21 / Dagu 2.28.1. Read the target's AGENTS.md/types first. This is GPUI; rendered inspection uses `herdr-app shot`, not a browser.
- Runtime needs Python 3.10+; set `python:'python3'` where necessary. Node 22.15+ is only for offline JS tests.
- Match the running server's configuration. A Windows service's DAGU_HOME may differ from a plain interactive `dagu config`; do not substitute the user's newly initialized directory for the service's. For custom launches, provide daguBin/daguHome/daguConfig. Point at an existing server configuration: Dagu itself may initialize an empty home when its CLI is first run.
- The server API does not report its filesystem path. Remote locations are unavailable locally; the folder icon stays disabled rather than inventing a path.
- A read-only key can browse, not start. Manual starts require MCP execution permission on the same key. This build grants nothing and does not prove that live write permission exists.
- Manual start supports defaults only. Workflows needing missing inputs or explicit node binding belong in Dagu's UI. No stop, retry, schedule editor or parameter form is implemented.
- Listings are bounded, not all history. Uncertain-start guards reset on a mod/layout reload; UUID/singleton requests do not replace checking history.
- Codex needs its CLI/sign-in. Linear is optional: Unix provisioning may download a checksum-checked upstream helper; Windows expects the separately installed local helper documented in README. Git needs Git/repository access. None is required by the Dagu panel itself.
- Existing Git/Linear actions can run programs, use their authenticated services and write when chosen. Disclose that before installing. Folder detection additionally reads local service path configuration; it never returns credential entries.
- Never overwrite an existing layout/mod name. Reuse identical files or rename folders, every layout reference, assets, commands and self-opening overlays consistently. Never publish settings, click state, auth, caches, terminal text, user records or a full private screenshot.

## Done when

1. Every bundled mod passes `herdr-app check`; the live layout reports no errors.
2. Dagu is hidden by default. Its real toolbar button shows/hides it, close hides it, and Files/Git replace it in the same stack; the old layout has no dead Dagu button.
3. Actual server workflows appear with honest manual/never-run/empty/error states. Refresh and Recent runs work. The real local DAG directory is resolved from Dagu config, not hard-coded.
4. Native review at default and 280px right-sidebar widths shows usable scrolling/truncation/header icons. Play becomes Confirm plus cancel **in that row**; cancel sends nothing. During an isolated mock start and delayed refresh, the loaded list remains visible and feedback stays beside its own last-run time. Compare row positions across neutral/confirming/pending/requested/failed/unknown states: the next row must not move. Check at 280px too. Last-run time opens the exact latest run and is visibly accent-coloured, underlined and marked as a link.
5. Offline tests prove confirmation/demo/double-click guards, exactly one MCP start, permission failure, unknown-outcome protection, config-only directory extraction, shell-free local folder opening and zero helper writes inside an isolated mod folder. Test starts use a mock server, never a real workflow just for a screenshot.
6. `npm test` and both Python unittest discoveries pass. Run the installed design checker on changed UI files and inspect the resulting native screenshots.
7. Save the privacy-cropped labelled demo screenshot as preview.png, return the installed panel to live mode, and publish this folder to a public GitHub repo with topic **herdr-layout**.
