import { View, div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, exec, nextCommand, theme } from "herdr";
import { selectLimits, windowInfo } from "./usage.js";

export default class CodexUsage extends View {
  init(_props, cx) {
    this.limits = null;
    this.loading = false;
    this.error = null;
    this.updatedAt = null;
    this.handle = cx.focus_handle();
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(60000, cx => this.refresh(cx));
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") this.handle.focus();
        if (command === "refresh") this.refresh(cx);
        cx.notify();
      }
    });
  }

  refresh(cx) {
    if (this.loading) return;
    this.loading = true;
    cx.spawn(async cx => {
      try {
        const result = await exec("python", [`${appHome()}/mods/codex-usage/read_usage.py`], { timeout: 35000 });
        let data;
        try { data = JSON.parse(result.stdout); }
        catch { throw new Error("Unable to read Codex usage. Check that Python and Codex are installed."); }
        if (result.code !== 0 || data.error) throw new Error(data.error || "Codex could not read usage limits.");
        this.limits = selectLimits(data);
        this.updatedAt = Date.now();
        this.error = null;
      } catch (error) {
        this.error = String(error.message || error);
      } finally {
        this.loading = false;
        cx.notify();
      }
    });
    cx.notify();
  }

  usageRow(window, fallback, t) {
    const info = windowInfo(window, fallback);
    const color = info.remaining !== null && info.remaining <= 10 ? t.ansi1
      : info.remaining !== null && info.remaining <= 25 ? t.blocked : t.accent;
    return v_flex().w_full().gap(6)
      .child(h_flex().items_center().justify_between().gap(8)
        .child(div().text_color(t.muted).child(info.label))
        .child(div().font_semibold().child(info.remaining === null ? "Unavailable" : `${Math.round(info.remaining)}% left`)))
      .child(div().w_full().h(5).rounded(3).overflow_hidden().bg(t.raised)
        .when(info.remaining !== null, el => el.child(div().h_full().w(`${info.remaining}%`).rounded(3).bg(color))))
      .child(div().text_size(12).text_color(t.muted).child(info.resetText));
  }

  render() {
    const t = theme();
    const stale = this.updatedAt !== null && (Boolean(this.error) || Date.now() - this.updatedAt > 120000);
    const updated = this.updatedAt ? new Date(this.updatedAt).toTimeString().slice(0, 5) : null;
    return v_flex().id("codex-usage").size_full().min_w(0).min_h(0).rounded(10).overflow_hidden()
      .bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Codex usage"))
        .child(div().flex_1())
        .child(div().id("codex-usage-refresh").h(28).px(8).flex().items_center().rounded(6)
          .border_1().border_color(this.handle.is_focused() ? t.accent : t.border)
          .text_size(12).text_color(this.loading ? t.dim : t.muted).cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground)).track_focus(this.handle).tab_index(0)
          .tooltip("Refresh Codex account limits")
          .on_click((_event, cx) => this.refresh(cx))
          .on_key_down((event, cx) => {
            if (event.key === "enter" || event.key === "space" || event.key === " ") {
              cx.stop_propagation(); this.refresh(cx);
            }
          }).child(this.loading ? "Refreshing…" : "Refresh")))
      .child(v_flex().flex_1().min_h(0).px(14).py(12).gap(14)
        .when(!this.limits, el => el.child(div().text_color(t.muted)
          .child(this.loading ? "Loading account limits…" : "Usage unavailable. Sign in with codex login.")))
        .when(Boolean(this.limits), el => el
          .child(this.usageRow(this.limits.primary, "Primary", t))
          .child(this.usageRow(this.limits.secondary, "Secondary", t)))
        .when(this.limits?.spendControlReached === true, el => el.child(div().text_size(12).text_color(t.blocked)
          .child("Additional usage spend limit reached"))))
      .when(Boolean(this.error), el => el.child(div().px(14).pb(8).text_size(12).text_color(t.ansi1)
        .truncate().tooltip(this.error).child(`${this.limits ? "Stale · " : ""}${this.error}`)))
      .child(div().flex_none().px(14).py(8).border_t(1).border_color(t.border).text_size(12).text_color(stale ? t.blocked : t.muted).truncate()
        .child(updated ? `${stale ? "Stale · " : ""}Updated ${updated} · refreshes every minute` : "Local Codex account · refreshes every minute"));
  }
}
