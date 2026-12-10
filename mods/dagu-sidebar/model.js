export const STATUS = {
  not_started: { label: "Never run", tone: "muted", glyph: "○" },
  running: { label: "Running", tone: "working", glyph: "◌" },
  failed: { label: "Failed", tone: "ansi1", glyph: "×" },
  aborted: { label: "Aborted", tone: "muted", glyph: "■" },
  succeeded: { label: "Succeeded", tone: "done", glyph: "✓" },
  queued: { label: "Queued", tone: "accent", glyph: "◷" },
  partially_succeeded: { label: "Partial", tone: "blocked", glyph: "◐" },
  waiting: { label: "Waiting", tone: "blocked", glyph: "Ⅱ" },
  rejected: { label: "Rejected", tone: "ansi1", glyph: "×" },
};

export function statusInfo(label) {
  return Object.prototype.hasOwnProperty.call(STATUS, label) ? STATUS[label]
    : { label: "Unknown", tone: "muted", glyph: "?" };
}

export function age(value, now = Date.now()) {
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time <= 0) return "Never";
  const seconds = Math.max(0, Math.floor((now - time) / 1000));
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}

export function duration(run, now = Date.now()) {
  const start = Date.parse(run?.startedAt);
  const end = Date.parse(run?.finishedAt);
  if (!Number.isFinite(start) || start <= 0) return null;
  if (!Number.isFinite(end) && run?.statusLabel !== "running") return null;
  const seconds = Math.max(0, Math.floor(((Number.isFinite(end) ? end : now) - start) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`;
}

export function scheduleInfo(schedules, suspended = false) {
  const items = Array.isArray(schedules) ? schedules : [];
  const descriptions = items.map(item => {
    if (typeof item?.at === "string") return `Once · ${item.at}`;
    const expression = typeof item === "string" ? item : item?.expression;
    if (!expression) return null;
    // Only translate unambiguous common expressions. Preserve complex cron verbatim.
    const simple = {
      "@hourly": "Every hour", "@daily": "Daily · midnight",
      "@weekly": "Weekly · Sunday", "@monthly": "Monthly · day 1",
    };
    let text = Object.prototype.hasOwnProperty.call(simple, expression) ? simple[expression] : undefined;
    const fields = expression.trim().split(/\s+/);
    if (!text && fields.length === 5) {
      const [minute, hour, day, month, week] = fields;
      const hm = /^\d+$/.test(minute) && /^\d+$/.test(hour) &&
        Number(minute) < 60 && Number(hour) < 24
        ? `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}` : null;
      if (hm && day === "*" && month === "*" && week === "*") text = `Daily · ${hm}`;
      else if (hm && day === "*" && month === "*" && week === "1-5") text = `Weekdays · ${hm}`;
      else if (hour === "*" && day === "*" && month === "*" && week === "*" && /^\*\/[1-9]\d*$/.test(minute))
        text = `Every ${minute.slice(2)} min`;
    }
    text ??= expression;
    if (item?.calendar || item?.businessDays?.length) text += " · calendar";
    if (item?.profile) text += ` · profile ${item.profile}`;
    return text;
  }).filter(Boolean);
  const tooltip = items.map(item => typeof item === "string" ? item :
    [item.at || item.expression, item.calendar && `calendar: ${item.calendar}`,
      item.businessDays?.length && `business days: ${item.businessDays.join(", ")}`,
      item.profile && `profile: ${item.profile}`].filter(Boolean).join(" · ")).join("\n");
  return {
    label: `${suspended ? "Paused · " : ""}${descriptions[0] ?? "Manual · no schedule"}${descriptions.length > 1 ? ` +${descriptions.length - 1}` : ""}`,
    tooltip: tooltip || "No start schedule is configured.",
    scheduled: descriptions.length > 0,
  };
}

export function workflowUrl(server, workflow) {
  const workspace = workflow.workspace ? `?workspace=${encodeURIComponent(workflow.workspace)}` : "";
  return `${server}/dags/${encodeURIComponent(workflow.fileName || workflow.name)}${workspace}`;
}

export function runUrl(server, run) {
  const workspace = run.workspace ? `?workspace=${encodeURIComponent(run.workspace)}` : "";
  return `${server}/dag-runs/${encodeURIComponent(run.name)}/${encodeURIComponent(run.dagRunId)}${workspace}`;
}

export function demoSnapshot(now = Date.now()) {
  const ago = seconds => new Date(now - seconds * 1000).toISOString();
  const workflows = [
    ["daily-backup", [{ expression: "0 2 * * *" }], "succeeded", 720, 12, false],
    ["sync-analytics", [{ expression: "*/15 * * * *" }], "running", 43, null, false],
    ["nightly-tests", [{ expression: "0 23 * * *" }], "failed", 3900, 86, false],
    ["weekly-report", [{ expression: "0 9 * * 1-5" }], "waiting", 7200, null, false],
    ["archive-cleanup", [{ expression: "0 3 * * *" }], "succeeded", 8000, 4, true],
    ["release-check", [], "not_started", null, null, false],
  ].map(([name, schedule, statusLabel, since, elapsed, suspended], i) => ({
    name, fileName: name, description: "Synthetic preview workflow", schedule, suspended,
    latestRun: { name, dagRunId: since === null ? "" : `demo-${i}`, statusLabel,
      startedAt: since === null ? "" : ago(since),
      finishedAt: elapsed === null ? "" : ago(since - elapsed) },
  }));
  return {
    server: "http://localhost:8080", demo: true, total: workflows.length, workflows,
    dagFolder: {path:"/demo/dagu/dags",local:false,available:false},
    runs: workflows.filter(w => w.latestRun.dagRunId).map(w => w.latestRun)
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)),
    updatedAt: new Date(now).toISOString(), warning: null, runsWarning: null,
  };
}
