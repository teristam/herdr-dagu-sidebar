import test from "node:test";
import assert from "node:assert/strict";
import { STATUS, age, demoSnapshot, duration, runUrl, scheduleInfo, statusInfo, workflowUrl } from "./model.js";

const now = Date.parse("2026-12-10T12:00:00Z");
test("uses every Dagu status label, never infers success from numbers", () => {
  assert.equal(Object.keys(STATUS).length, 9);
  for (const label of Object.keys(STATUS)) assert.notEqual(statusInfo(label).label, "Unknown");
  for (const value of [undefined, null, 4, "future_status", "__proto__", "constructor"]) assert.equal(statusInfo(value).label, "Unknown");
  assert.equal(statusInfo("not_started").label, "Never run");
  assert.equal(statusInfo("waiting").label, "Waiting");
});
test("describes schedules without pretending to calculate next runs", () => {
  assert.equal(scheduleInfo([]).label, "Manual · no schedule");
  assert.equal(scheduleInfo([{expression:"0 2 * * *"}]).label, "Daily · 02:00");
  assert.equal(scheduleInfo([{expression:"30 9 * * 1-5"}]).label, "Weekdays · 09:30");
  assert.equal(scheduleInfo([{expression:"*/15 * * * *"}]).label, "Every 15 min");
  assert.equal(scheduleInfo([{expression:"CRON_TZ=Asia/Tokyo 0 2 * * *"}]).label, "CRON_TZ=Asia/Tokyo 0 2 * * *");
  assert.equal(scheduleInfo([{expression:"0 25 * * *"}]).label, "0 25 * * *");
  assert.equal(scheduleInfo([{at:"2026-12-11T09:00:00+08:00"}]).label, "Once · 2026-12-11T09:00:00+08:00");
  assert.equal(scheduleInfo(["@hourly"], true).label, "Paused · Every hour");
  const calendar = scheduleInfo([{expression:"@daily",calendar:"office",businessDays:[-1],profile:"night"},"@hourly"]);
  assert.equal(calendar.label, "Daily · midnight · calendar · profile night +1");
  assert.match(calendar.tooltip, /business days: -1/);
});
test("handles missing and future times; times are not a made-up run", () => {
  assert.equal(age("", now), "Never");
  assert.equal(age("-", now), "Never");
  assert.equal(age(new Date(now - 90_000).toISOString(), now), "1m ago");
  assert.equal(age(new Date(now + 90_000).toISOString(), now), "just now");
  assert.equal(duration({startedAt:"",finishedAt:""}), null);
  const startedAt = new Date(now - 125_000).toISOString();
  assert.equal(duration({startedAt, statusLabel:"running"}, now), "2m 5s");
  assert.equal(duration({startedAt, statusLabel:"failed"}, now), null);
  assert.equal(duration({startedAt,finishedAt:new Date(now - 5_000).toISOString()}, now), "2m 0s");
});
test("encodes workflow, run, and workspace identifiers in links", () => {
  assert.equal(workflowUrl("https://dagu.test/prefix",{name:"hello/world", workspace:"team one"}),
    "https://dagu.test/prefix/dags/hello%2Fworld?workspace=team%20one");
  assert.equal(workflowUrl("https://dagu.test",{name:"display",fileName:"file"}),
    "https://dagu.test/dags/file");
  assert.equal(runUrl("https://dagu.test",{name:"a/b",dagRunId:"x?y"}),
    "https://dagu.test/dag-runs/a%2Fb/x%3Fy");
});
test("sample data is explicit, deterministic, and separate from live workflows", () => {
  const snapshot = demoSnapshot(now);
  assert.equal(snapshot.demo, true);
  assert.equal(snapshot.workflows.length, 6);
  assert.equal(snapshot.workflows.at(-1).latestRun.dagRunId, "");
  assert.equal(snapshot.workflows.at(-1).schedule.length, 0);
  assert.equal(snapshot.runs[0].statusLabel, "running");
  assert.equal(snapshot.workflows[4].suspended, true);
});
