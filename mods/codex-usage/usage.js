export function selectLimits(result) {
  const limits = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
  if (!limits || typeof limits !== "object") throw new Error("Codex usage limits are unavailable.");
  return limits;
}

export function windowInfo(window, fallback, now = Date.now()) {
  const minutes = window?.windowDurationMins;
  const label = minutes === 10080 ? "Weekly" : Number.isFinite(minutes) && minutes > 0
    ? (minutes % 60 === 0 ? `${minutes / 60}-hour` : `${minutes}-minute`) : fallback;
  const reset = typeof window?.resetsAt === "number" && Number.isFinite(window.resetsAt)
    ? new Date(window.resetsAt * 1000) : null;
  const expired = reset !== null && reset.getTime() <= now;
  const used = window?.usedPercent;
  const remaining = typeof used === "number" && Number.isFinite(used) && !expired
    ? Math.max(0, Math.min(100, 100 - used)) : null;
  const pad = n => String(n).padStart(2, "0");
  const resetText = expired ? "Reset passed · awaiting update" : reset
    ? `Resets ${reset.getMonth() + 1}/${reset.getDate()} at ${pad(reset.getHours())}:${pad(reset.getMinutes())}`
    : "Reset time unavailable";
  return { label, remaining, resetText };
}
