import { View, div, svg } from "gpui-kit";
import { Button, h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, nextCommand, props as modProps, run, theme, window } from "herdr";
import { age, demoSnapshot, duration, runUrl, scheduleInfo, statusInfo, workflowUrl } from "./model.js";

export default class DaguSidebar extends View {
  init(props, cx) {
    this.config = { ...(props ?? {}), ...(modProps() ?? {}) };
    this.snapshot = null;
    this.demo = this.config.demo === true;
    this.loading = false;
    this.error = null;
    this.tab = "workflows";
    this.confirming = null;
    this.starting = false;
    this.actions = new Map();
    this.folderError = null;
    this.unknownNames = new Set();
    this.handle = cx.focus_handle();
    this.lastAttempt = 0;
    this.wasVisible = true;
    this.interval = Math.max(15000, Number(this.config.refreshMs) || 30000);
    if (checking()) return;
    if (this.demo) this.snapshot = demoSnapshot();
    else this.refresh(cx);
    cx.timer.every(this.interval, cx => {
      if (window()?.visible === false) { this.wasVisible = false; return; }
      if (!this.demo) this.refresh(cx);
    });
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") this.handle.focus();
        if (command === "refresh") this.refresh(cx);
        if (command === "demo") this.setDemo(true, cx);
        if (command === "live") this.setDemo(false, cx);
        cx.notify();
      }
    });
  }

  setDemo(demo, cx) {
    if (this.starting) return;
    this.confirming = null;
    this.actions.clear();
    // Invalidate a pending live request so it cannot replace a newly selected demo.
    this.generation = (this.generation ?? 0) + 1;
    this.loading = false;
    this.demo = demo;
    this.error = null;
    this.snapshot = demo ? demoSnapshot() : null;
    if (!demo) this.refresh(cx);
    cx.notify();
  }

  refresh(cx) {
    if (this.loading || checking()) return;
    if (this.demo) { this.snapshot = demoSnapshot(); cx.notify(); return; }
    this.loading = true;
    this.lastAttempt = Date.now();
    const generation = this.generation ?? 0;
    cx.spawn(async cx => {
      try {
        // Herdr reloads on mod-folder writes; never create Python bytecode here.
        const args = ["-B", `${appHome()}/mods/dagu-sidebar/read_dagu.py`];
        if (this.config.server) args.push("--server", this.config.server);
        if (this.config.keyEnv) args.push("--key-env", this.config.keyEnv);
        if (this.config.workspace) args.push("--workspace", this.config.workspace);
        if (this.config.daguBin) args.push("--dagu-bin", this.config.daguBin);
        if (this.config.daguHome) args.push("--dagu-home", this.config.daguHome);
        if (this.config.daguConfig) args.push("--dagu-config", this.config.daguConfig);
        const result = await exec(this.config.python || "python", args, { timeout: 18000 });
        let data;
        try { data = JSON.parse(result.stdout); }
        catch { throw new Error("The Dagu helper returned no metadata. Check that Python 3 is available."); }
        if (result.code !== 0 || data.error) throw new Error(data.error || "Unable to read Dagu metadata.");
        if (!Array.isArray(data.workflows) || !Array.isArray(data.runs)) throw new Error("Unexpected Dagu metadata.");
        if (generation !== (this.generation ?? 0)) return;
        this.snapshot = data;
        if (this.confirming) {
          const current = data.workflows.find(w => w.name === this.confirming.name);
          this.confirming = current && !current.invalid && !["running", "queued", "waiting"].includes(current.latestRun?.statusLabel) ? current : null;
        }
        this.error = null;
      } catch (error) {
        if (generation !== (this.generation ?? 0)) return;
        // Exec exceptions may include local paths, but no token is ever passed in argv.
        this.error = String(error.message || error);
      } finally {
        if (generation === (this.generation ?? 0)) this.loading = false;
        cx.notify();
      }
    });
    cx.notify();
  }

  button(id, label, action, t, icon = null) {
    return Button.new(`dagu-${id}`).h(27).px(8).rounded(5).flex_none()
      .accessibility_label(label).text_size(12).text_color(t.muted)
      .border_1().border_color(t.border).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_click((_event, cx) => action(cx)).child(icon ? svg(`mods/dagu-sidebar/${icon}.svg`).size(14) : label);
  }

  status(run, t) {
    const info = statusInfo(run?.statusLabel);
    return h_flex().flex_none().items_center().gap(4).text_size(11).text_color(t[info.tone])
      .when(run?.statusLabel === "running", el => el.child(svg("mods/dagu-sidebar/spinner.svg").size(12).spin(900)))
      .when(run?.statusLabel !== "running", el => el.child(div().child(info.glyph)))
      .child(div().child(info.label));
  }

  open(url, cx) {
    if (!this.demo) cx.open_url(url);
  }

  openFolder(cx) {
    const folder = this.snapshot?.dagFolder;
    if (checking() || this.demo || !folder?.local || !folder?.available) return;
    this.folderError = null;
    cx.spawn(async cx => {
      try {
        const result = await exec(this.config.python || "python", [
          "-B", `${appHome()}/mods/dagu-sidebar/open_folder.py`, "--server", this.snapshot.server, "--folder", folder.path,
        ], { timeout: 6000 });
        const response = JSON.parse(result.stdout);
        if (result.code !== 0 || !response.opened) throw new Error();
      } catch { this.folderError = "Could not open the local DAG folder."; }
      cx.notify();
    });
  }

  workflowFeedback(workflow, t) {
    const action = this.actions.get(workflow.name);
    const inspect = action.run && action.kind !== "pending";
    const danger = action.kind === "error" || action.kind === "unknown";
    const label = action.kind === "pending" ? "Requesting…"
      : action.kind === "success" ? "Run requested"
      : action.kind === "unknown" ? "Outcome unknown" : "Start failed";
    const hint = `${action.message}${inspect ? `\nRun ${action.run.dagRunId}` : ""}`;
    return h_flex().id(`dagu-feedback-${workflow.name}`).w_full().h(23).min_w(0).gap(4).items_center()
      .text_size(11).text_color(danger ? t.ansi1 : t.muted).tooltip(hint)
      .when(action.kind === "pending", el => el.child(svg("mods/dagu-sidebar/spinner.svg").size(11).flex_none().text_color(t.working).spin(900)))
      .when(!inspect, el => el.child(div().min_w(0).truncate().child(label)))
      .when(Boolean(inspect), el => el.child(Button.new(`dagu-receipt-${workflow.name}`).flex_1().min_w(0).h(23).px(0).justify_start()
        .text_size(11).text_color(danger ? t.ansi1 : t.accent).hover(s => s.text_color(t.foreground))
        .accessibility_label(`View requested run for ${workflow.name}. ${action.message}`).tooltip(hint)
        .on_click((_event, cx) => this.open(runUrl(this.snapshot.server, action.run), cx))
        .child(h_flex().min_w(0).gap(3).items_center()
          .child(div().min_w(0).truncate().child(label))
          .child(svg("mods/dagu-sidebar/external.svg").size(9).flex_none()))));
  }

  workflowCard(workflow, index, t) {
    const run = workflow.latestRun;
    const schedule = scheduleInfo(workflow.schedule, workflow.suspended);
    const elapsed = duration(run);
    const last = run?.dagRunId
      ? `${age(run.startedAt || run.queuedAt)}${elapsed ? ` · ${elapsed}` : ""}` : "No runs yet";
    const active = ["running", "queued", "waiting"].includes(run?.statusLabel);
    const blocked = this.starting || workflow.invalid || active || this.unknownNames.has(workflow.name);
    const confirming = this.confirming?.name === workflow.name;
    return v_flex().w_full().min_w(0).py(5).rounded(7).gap(2)
      .child(Button.new(`dagu-workflow-${index}`).w_full().min_w(0).px(12).py(6).rounded(5)
        .text_color(t.foreground).hover(s => s.bg(t.hover))
        .accessibility_label(`Open ${workflow.name}. ${schedule.label}. ${statusInfo(run?.statusLabel).label}. ${last}`)
        .tooltip(this.demo ? "Sample data — links are disabled" : `${workflow.name}\n${workflow.description || "Open workflow in Dagu"}`)
        .on_click((_event, cx) => this.open(workflowUrl(this.snapshot.server, workflow), cx))
        .child(v_flex().w_full().min_w(0).gap(7)
          .child(h_flex().w_full().min_w(0).items_center().gap(8)
            .child(div().flex_1().min_w(0).font_semibold().text_size(13).truncate().child(workflow.name))
            .child(this.status(run, t)))
          .child(div().w_full().text_size(12).text_color(workflow.suspended ? t.blocked : t.muted)
            .truncate().tooltip(`${schedule.tooltip}\nRecurring times use Dagu's configured schedule timezone.`).child(schedule.label))))
      .child(h_flex().id(`dagu-footer-${index}`).w_full().h(27).flex_none().px(12).items_center().gap(8).text_size(11).text_color(t.dim)
        .when(!confirming && Boolean(run?.dagRunId), el => el
          .child(Button.new(`dagu-last-run-${index}`).flex_1().min_w(0).h(27).px(0).justify_start()
            .text_size(12).text_color(this.demo ? t.muted : t.accent).hover(s => s.text_color(t.foreground)).disabled(this.demo)
            .accessibility_label(`Open latest run for ${workflow.name}`)
            .tooltip(this.demo ? "Sample run — links are disabled" : `Open latest run · ${run.startedAt || run.queuedAt || run.dagRunId}`)
            .on_click((_event, cx) => this.open(runUrl(this.snapshot.server, {
              ...run, name: run.name || workflow.name, workspace: run.workspace || workflow.workspace,
            }), cx))
            .child(h_flex().min_w(0).gap(4).items_center()
              .child(div().min_w(0).truncate().when(!this.demo, el => el.border_b(1).border_color(t.accent)).child(last))
              .when(!this.demo, el => el.child(svg("mods/dagu-sidebar/external.svg").size(10).flex_none())))))
        .when(confirming || !run?.dagRunId, el => el
          .child(div().flex_1().min_w(0).truncate().tooltip(run?.startedAt || "No runs yet")
            .child(confirming ? this.demo ? "Sample · no run sent" : "Run once with defaults?" : workflow.invalid ? "Invalid definition" : last)))
        .when(confirming, el => el
          .child(this.button(`cancel-${index}`, "Cancel run", cx => { this.confirming = null; cx.notify(); }, t, "cancel").w(27).px(0)
            .accessibility_label(`Cancel run ${workflow.name}`).tooltip("Cancel — no workflow is started"))
          .child(this.button(`confirm-${index}`, "Confirm", cx => this.startConfirmed(cx), t)
            .disabled(Boolean(this.demo || blocked)).bg(this.demo || blocked ? t.raised : t.solid)
            .text_color(this.demo || blocked ? t.dim : t.solid_foreground).accessibility_label(`Confirm run ${workflow.name}`)
            .tooltip(this.demo ? "Sample data — starting is disabled"
              : `Start ${workflow.name} once on ${this.snapshot.server} with default parameters and profile. The schedule is unchanged.${workflow.suspended ? " Its schedule is paused; a manual run still starts now." : ""}`)))
        .when(!confirming, el => el
          .child(h_flex().id(`dagu-status-slot-${index}`).w(112).h(23).flex_none().min_w(0)
            .when(this.actions.has(workflow.name), el => el.child(this.workflowFeedback(workflow, t))))
          .child(this.button(`run-${index}`, "Run", cx => { this.confirming = workflow; this.handle.focus(); cx.notify(); }, t, "play").w(28).px(0)
            .disabled(Boolean(blocked)).text_color(blocked ? t.dim : t.accent).accessibility_label(`Run ${workflow.name}`)
            .tooltip(this.unknownNames.has(workflow.name) ? "Previous start outcome is unknown. Check the run in Dagu before reconnecting."
              : active ? "This workflow already has an active run." : "Start once with default parameters — confirmation required"))));
  }

  startConfirmed(cx) {
    const workflow = this.confirming;
    if (!workflow || this.demo || this.starting || workflow.invalid || ["running", "queued", "waiting"].includes(workflow.latestRun?.statusLabel) || this.unknownNames.has(workflow.name)) return;
    this.confirming = null;
    this.starting = true;
    this.actions.set(workflow.name, { kind: "pending", message: "Requesting run…" });
    cx.spawn(async cx => {
      try {
        const args = ["-B", `${appHome()}/mods/dagu-sidebar/trigger_dagu.py`, "--name", workflow.name, "--confirm", "--server", this.snapshot.server];
        if (this.config.keyEnv) args.push("--key-env", this.config.keyEnv);
        const result = await exec(this.config.python || "python", args, { timeout: 30000 });
        let receipt;
        try { receipt = JSON.parse(result.stdout); }
        catch { receipt = { error: "Start outcome unknown. Check Dagu before starting again.", uncertain: true }; }
        const success = result.code === 0 && receipt.accepted === true;
        this.actions.set(workflow.name, {
          kind: success ? "success" : receipt.uncertain ? "unknown" : "error",
          message: success ? "Run requested" : receipt.error || "Dagu did not accept this run.",
          run: receipt.run ? { ...receipt.run, workspace: workflow.workspace } : null,
        });
        if (receipt.uncertain) this.unknownNames.add(workflow.name);
      } catch {
        this.unknownNames.add(workflow.name);
        this.actions.set(workflow.name, { kind: "unknown", message: "Start outcome unknown. Check Dagu before starting again." });
      } finally {
        this.starting = false;
        this.refresh(cx);
        cx.notify();
      }
    });
    cx.notify();
  }

  runCard(run, index, t) {
    const elapsed = duration(run);
    return Button.new(`dagu-run-${index}`).w_full().min_w(0).px(12).py(11).rounded(7)
      .text_color(t.foreground).hover(s => s.bg(t.hover))
      .accessibility_label(`${run.name}. ${statusInfo(run.statusLabel).label}. ${age(run.startedAt || run.queuedAt)}`)
      .tooltip(this.demo ? "Sample data — links are disabled" : `${run.name}\nRun ${run.dagRunId}\n${run.startedAt || run.queuedAt}`)
      .on_click((_event, cx) => this.open(runUrl(this.snapshot.server, run), cx))
      .child(v_flex().w_full().min_w(0).gap(7)
        .child(h_flex().w_full().min_w(0).gap(8).items_center()
          .child(div().flex_1().min_w(0).text_size(13).font_semibold().truncate().child(run.name))
          .child(this.status(run, t)))
        .child(h_flex().w_full().items_center().text_size(11).text_color(t.dim)
          .child(div().flex_1().truncate().child(`${age(run.startedAt || run.queuedAt)}${elapsed ? ` · ${elapsed}` : ""}`))
          .child(div().child(this.demo ? "Sample run" : run.dagRunId.slice(0, 8)))));
  }

  render(cx) {
    const t = theme();
    const data = this.snapshot;
    const stale = Boolean(data && !this.demo && (this.error || Date.now() - Date.parse(data.updatedAt) > this.interval * 2));
    const serverName = data?.server?.replace(/^https?:\/\//, "") ?? "Dagu server";
    const updated = data?.updatedAt ? new Date(data.updatedAt).toTimeString().slice(0, 5) : null;
    const folder = data?.dagFolder;
    const folderLabel = folder?.path ? `DAGs · ${folder.path}` : folder?.local === false ? "DAGs · Remote server" : "DAGs · Config unavailable";
    const folderHint = this.demo ? "Sample location — folder opening is disabled."
      : folder?.available ? `Open DAG folder: ${folder.path}\nRead from Dagu config.`
      : folder?.local === false ? "The DAG folder is on a remote server; it cannot be opened locally."
      : "Could not resolve a local DAG folder from dagu config. Configure daguBin, daguHome or daguConfig to match the running server.";
    // Hidden-window polling pauses; resume on the first visible render, not via an animation timer.
    if (!checking() && !this.demo && window()?.visible !== false && (!this.wasVisible || Date.now() - this.lastAttempt > this.interval * 2)) {
      this.wasVisible = true;
      this.refresh(cx);
    }
    const tabButton = (id, label) => Button.new(`dagu-tab-${id}`).flex_1().h(30).rounded(5)
      .accessibility_label(label).text_size(12).font_semibold()
      .bg(this.tab === id ? t.selected : t.background).text_color(this.tab === id ? t.foreground : t.muted)
      .hover(s => s.bg(t.hover)).on_click((_event, cx) => { this.tab = id; cx.notify(); }).child(label);
    return v_flex().id("dagu-sidebar").size_full().min_w(0).min_h(0).rounded(10).overflow_hidden()
      .bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .track_focus(this.handle).on_key_down((event, cx) => {
        if (event.key === "escape" && this.confirming) { this.confirming = null; cx.notify(); cx.stop_propagation(); }
        if (event.key === "r" && !event.control && !event.alt && !event.platform) { this.refresh(cx); cx.stop_propagation(); }
      })
      .child(h_flex().h(43).flex_none().px(12).gap(8).items_center().border_b_1().border_color(t.border)
        .child(svg("mods/dagu-sidebar/dagu.svg").size(17).text_color(t.accent))
        .child(div().font_semibold().child("Dagu"))
        .child(div().flex_1())
        .child(this.button("refresh", "Refresh Dagu", cx => this.refresh(cx), t, "refresh").w(27).px(0).disabled(this.loading).tooltip(this.loading ? "Refreshing Dagu…" : "Refresh Dagu"))
        .child(this.button("open", "Open Dagu", cx => this.open(data.server, cx), t, "external").w(27).px(0).disabled(!data || this.demo).tooltip("Open Dagu dashboard"))
        .when(Boolean(this.config.panelId), el => el.child(this.button("close-panel", "Close Dagu", () => run("layout.hide", {id:this.config.panelId}), t, "cancel")
          .w(26).px(0).tooltip("Close Dagu panel"))))
      .child(h_flex().h(30).flex_none().px(14).gap(6).items_center().text_size(11)
        .child(div().size(5).rounded(3).bg(this.demo || stale ? t.blocked : data ? t.done : t.dim))
        .child(div().flex_1().min_w(0).truncate().text_color(this.demo || stale ? t.blocked : t.muted)
          .child(this.demo ? "DEMO · sample data, not your server" : `${stale ? "Stale" : data ? "Live" : "Connecting"} · ${serverName}`)))
      .child(h_flex().px(10).pb(8).gap(4).flex_none()
        .child(tabButton("workflows", `Workflows${data ? ` · ${data.total}` : ""}`))
        .child(tabButton("runs", "Recent runs")))
      .when(Boolean(this.error), el => el.child(div().px(14).py(8).text_size(12).text_color(t.ansi1)
        .child(`${data ? "Showing previous data. " : ""}${this.error}`)))
      .when(Boolean(this.folderError), el => el.child(div().px(14).pb(8).text_size(11).text_color(t.ansi1).child(this.folderError)))
      .when(Boolean(data?.warning), el => el.child(div().px(14).pb(8).text_size(11).text_color(t.blocked).child(data.warning)))
      .child(v_flex().id(`dagu-scroll-${this.tab}`).flex_1().min_h(0).min_w(0).px(4).pb(4).gap(2).overflow_y_scrollbar()
        .when(!data, el => el.child(v_flex().p(14).gap(8)
          .child(div().font_semibold().child(this.loading ? "Reading your workflows…" : "Connect to Dagu"))
          .child(div().text_size(12).text_color(t.muted).child("Uses DAGU_URL (default localhost:8080) and DAGU_API_KEY from your environment. Browsing never starts a workflow; Run requires confirmation."))))
        .when(Boolean(data) && this.tab === "workflows", el => el
          .children((data?.workflows ?? []).map((workflow, index) => this.workflowCard(workflow, index, t)))
          .when(data?.workflows.length === 0, el => el.child(div().p(14).text_color(t.muted).child("No workflows found in this workspace."))))
        .when(Boolean(data) && this.tab === "runs", el => el
          .when(Boolean(data?.runsWarning), el => el.child(div().p(14).text_color(t.ansi1).child(`Run history unavailable. ${data.runsWarning}`)))
          .when(!data?.runsWarning, el => el
            .children((data?.runs ?? []).map((run, index) => this.runCard(run, index, t)))
            .when(data?.runs.length === 0, el => el.child(v_flex().p(14).gap(6)
              .child(div().font_semibold().child("No recent runs"))
              .child(div().text_size(12).text_color(t.muted).child("No runs were returned for the past 7 days. Starting a workflow stays in Dagu.")))))))
      .child(h_flex().h(32).flex_none().px(12).gap(6).items_center().border_t_1().border_color(t.border).text_size(10).text_color(t.muted)
        .child(div().flex_1().min_w(0).truncate().tooltip(`${folderHint}\n${this.demo ? "Demo · live polling paused" : `${updated ? `Updated ${updated} · ` : ""}${Math.round(this.interval / 1000)}s refresh`}`).child(folderLabel))
        .child(div().flex_none().text_color(t.dim).tooltip(updated ? `Updated ${updated}` : "No live update yet").child(this.demo ? "Demo" : `${Math.round(this.interval / 1000)}s`))
        .child(this.button("folder", "Open DAG folder", cx => this.openFolder(cx), t, "folder").w(28).h(25).px(0)
          .disabled(Boolean(this.demo || !folder?.local || !folder?.available))
          .text_color(this.demo || !folder?.available ? t.dim : t.accent).tooltip(folderHint)));
  }
}
