import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Catch inverted percentages, fabricated post-reset values, and missing-limit coercion.
const source = await readFile(new URL('./usage.js', import.meta.url), 'utf8');
const { windowInfo, selectLimits } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const now = 1_800_000_000_000;
const window = { usedPercent: 81, windowDurationMins: 10080, resetsAt: now / 1000 + 3600 };
assert.equal(windowInfo(window, 'Secondary', now).remaining, 19);
assert.equal(windowInfo(window, 'Secondary', now).label, 'Weekly');
assert.equal(windowInfo({ ...window, usedPercent: 0, windowDurationMins: 300 }, 'Primary', now).remaining, 100);
assert.equal(windowInfo({ ...window, windowDurationMins: 300 }, 'Primary', now).label, '5-hour');
assert.equal(windowInfo({ ...window, windowDurationMins: 60 }, 'Primary', now).label, '1-hour');
assert.equal(windowInfo({ ...window, usedPercent: 101 }, 'Primary', now).remaining, 0);
assert.equal(windowInfo({ ...window, usedPercent: null }, 'Primary', now).remaining, null);
assert.equal(windowInfo({ ...window, resetsAt: now / 1000 - 1 }, 'Primary', now).remaining, null);
assert.equal(windowInfo(null, 'Primary', now).remaining, null);
assert.equal(selectLimits({ rateLimitsByLimitId: { codex: { primary: window } } }).primary, window);
assert.equal(selectLimits({ rateLimits: { secondary: window } }).secondary, window);
assert.throws(() => selectLimits({}), /unavailable/i);
console.log('Codex usage display checks passed.');
