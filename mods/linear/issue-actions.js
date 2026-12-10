// Mouse-only issue actions: a pointer menu (role "issue-menu") whose item opens
// a separate confirmation dialog (role "branch-pr"). Nothing writes until the
// dialog's Create button is pressed.
import { div } from "gpui-kit";
import { h_flex, v_flex, Button, InputState, Input } from "gpui-base";
import { theme, notify, openOverlay, closeOverlay } from "herdr";
import { ask, job } from "./helper.js";
import { tones, tint, icon, MONO } from "./look.js";

export class BranchPR {
  constructor(version, p) {
    this.version = version;
    this.p = p;
    this.loading = this.busy = false;
    this.error = "";
    this.plan = this.result = null;
    this.base = InputState.new({ placeholder: "Base branch, e.g. dev" });
    this.base.on("change", (_e, cx) => cx.notify());
    // No Enter-to-submit or custom key handling; writes require the button.
  }

  get ready() { return !this.loading && !this.busy; }

  get canCreate() {
    return Boolean(this.plan) && this.ready && Boolean(this.base.value().trim());
  }

  request(op) {
    return {
      op, issue: this.p.issue.id, workspace: this.p.workspace,
      demo: this.p.demo || undefined,
      dirs: this.p.dirs ?? [], repo: this.plan?.repo,
    };
  }

  // Start from this dialog's own timer, not inside init: init runs within the
  // menu's click, and closing the menu would otherwise drop the helper call,
  // leaving "Checking…" forever.
  init(cx) {
    this.loading = true;
    cx.timer.after(50, (cx) => {
      this.loading = false;
      this.prepare(cx);
    });
  }

  prepare(cx) {
    if (this.loading || this.busy) return;
    this.loading = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        if (!this.p.demo && (this.p.authOn || null) !== (this.p.machine || null)) {
          throw new Error("This action needs Linear and GitHub CLI sign-in on the repository's machine.");
        }
        const base = this.base.value().trim();
        this.plan = await ask(this.version, { ...this.request("prepare-branch-pr"), base: base || undefined }, this.p.machine);
        if (!base) this.base.set_value(this.plan.base);
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      this.loading = false;
      cx.notify();
    });
  }

  create(cx) {
    if (!this.canCreate) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.result = await job(this.version, {
          ...this.request("create-branch-pr"), base: this.base.value().trim(),
          expectedRepository: this.plan.repository, expectedBranch: this.plan.branch,
        }, this.p.machine, cx);
        notify({ title: this.result.reused ? "Existing PR found" : "Draft PR created", body: this.result.pr?.url ?? this.result.note, level: "success" });
      } catch (e) {
        this.error = String(e?.message ?? e);
        notify({ title: "Branch & PR", body: this.error, level: "error" });
      }
      this.busy = false;
      cx.notify();
    });
  }

  render(cx) {
    const t = theme(), o = tones(t);
    const field = (label, value, mono = false) => v_flex().gap(4).min_w(0)
      .child(div().text_size(11.5).text_color(o.dim).child(label))
      .child(div().min_w(0).truncate().text_size(13).text_color(o.fg).when(mono, (el) => el.font_family(MONO))
        .tooltip(value ?? "").child(value ?? ""));
    const body = v_flex().id("branch-pr-body").flex_none().gap(12).min_w(0)
      .child(div().font_semibold().text_size(14).text_color(o.fg).child("Create branch & PR"))
      .child(field("Issue", `${this.p.issue.identifier} · ${this.p.issue.title}`));
    if (this.loading) body.child(h_flex().gap(8).items_center().text_color(o.muted)
      .child(icon("work", o.muted, 14).spin(900)).child("Checking Linear, repository and GitHub…"));
    if (this.plan) {
      body.child(field("Repository", this.plan.repository))
        .child(field("Local checkout", this.plan.repo, true))
        .child(field("Linear branch", this.plan.branch, true))
        .child(v_flex().gap(4)
          .child(div().text_size(11.5).text_color(o.dim).child("PR base branch"))
          .child(h_flex().h(34).px(10).rounded(6).border_1().border_color(o.line).bg(o.sunk)
            .child(Input.new(this.base).flex_1().disabled(this.busy || Boolean(this.result)).text_color(o.fg))))
        .child(div().text_size(12).line_height(1.5).text_color(o.muted)
          .child("This publishes committed work on the issue branch. If it has no commits ahead of the base, an empty kickoff commit is added. Your current checkout, staged changes and working files stay untouched."));
      if (this.plan.pr && !this.result) body.child(div().text_size(12).text_color(o.accent).child("An open PR already exists. It will be reused without changing its review state."));
    }
    if (this.busy) body.child(h_flex().gap(8).items_center().text_color(o.accent)
      .child(icon("work", o.accent, 14).spin(900)).child("Preparing branch and draft PR…"))
      .child(div().text_size(11.5).text_color(o.muted).child("This runs in the background. Leaving this view will not cancel a job already started."));
    if (this.error) body.child(div().text_size(12).text_color(o.fix).line_height(1.5).child(this.error));
    if (this.result) body.child(div().text_color(o.fg).child(this.result.reused ? "Existing PR reused" : "Draft PR created"))
      .child(div().text_size(12).text_color(o.accent).child(this.result.pr?.url ?? this.result.note));
    return body;
  }
}

const button = (o, id, label, click, { primary = false, disabled = false } = {}) => Button.new(id)
  .h(30).px(12).rounded(6).border_1().border_color(primary ? o.accent : o.line)
  .bg(primary ? tint(o.accent, 0.22) : o.raised).text_size(12.5).text_color(o.fg)
  .disabled(disabled).hover((s) => s.bg(primary ? tint(o.accent, 0.32) : o.sunk))
  .on_click((_e, cx) => click(cx)).child(label);

export class IssueActions {
  constructor(version) { this.version = version; }

  init(p, cx) {
    this.p = p;
    if (p.role === "branch-pr") {
      this.dialog = new BranchPR(this.version, p);
      this.dialog.init(cx);
    }
  }

  // From the menu: swap it for the confirmation dialog on the same issue.
  confirm() {
    const { overlay, role, ...rest } = this.p;
    closeOverlay(overlay);
    openOverlay({ mod: "linear", kind: "dialog", width: 520, height: 480, props: { ...rest, role: "branch-pr" } });
  }

  close() { closeOverlay(this.p.overlay); }

  render(cx) {
    const o = tones(theme());
    if (!this.dialog) {
      return v_flex().size_full().p(4).bg(o.surface)
        .child(h_flex().id("issue-menu-branch-pr").h(34).px(10).gap(8).items_center().rounded(6).cursor_pointer()
          .hover((s) => s.bg(o.raised)).on_click(() => this.confirm())
          .child(icon("branch", o.muted, 14))
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(o.fg).child("Create branch & PR…")));
    }
    const d = this.dialog;
    const done = Boolean(d.result);
    return v_flex().size_full().p(16).gap(12).bg(o.surface)
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().child(d.render(cx)))
      .child(h_flex().flex_none().gap(8).justify_end()
        .child(button(o, "branch-pr-cancel", done ? "Close" : "Cancel", () => this.close()))
        .when(!done, (el) => el.child(button(o, "branch-pr-create", "Create branch & PR", (cx) => d.create(cx), { primary: true, disabled: !d.canCreate }))));
  }
}
