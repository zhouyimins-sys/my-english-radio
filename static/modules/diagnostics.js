/* Playback & Voice Ring-Buffer Diagnostics (no keys, no private transcripts) */

const MAX_EVENTS = 350;
const events = [];
const metrics = {
  switchSamplesMs: [],
  pageGapSamplesMs: [],
  unexpectedInterruptions: 0,
  lastSwitchStartTs: 0,
  lastEndedTs: 0,
};

export function logDiag(event, extra = {}, audioEl = null) {
  const entry = {
    ts: new Date().toISOString(),
    event,
    visibility: typeof document !== "undefined" ? document.visibilityState : "unknown",
    ...extra,
  };
  if (audioEl) {
    entry.currentTime = Number((audioEl.currentTime || 0).toFixed(2));
    entry.duration = Number((audioEl.duration || 0).toFixed(2));
    entry.readyState = audioEl.readyState;
    entry.networkState = audioEl.networkState;
    entry.paused = audioEl.paused;
    entry.seeking = audioEl.seeking;
    if (audioEl.error) {
      entry.errorCode = audioEl.error.code;
    }
  }
  events.push(entry);
  if (events.length > MAX_EVENTS) {
    events.splice(0, events.length - MAX_EVENTS);
  }
}

export function markSwitchStart() {
  metrics.lastSwitchStartTs = performance.now();
}

export function markTrackEnded() {
  metrics.lastEndedTs = performance.now();
}

export function markPlayingStarted() {
  const now = performance.now();
  if (metrics.lastSwitchStartTs > 0) {
    const dt = Math.round(now - metrics.lastSwitchStartTs);
    if (dt >= 0 && dt < 120000) {
      metrics.switchSamplesMs.push(dt);
      if (metrics.switchSamplesMs.length > 50) metrics.switchSamplesMs.shift();
    }
    metrics.lastSwitchStartTs = 0;
  }
  if (metrics.lastEndedTs > 0) {
    const gap = Math.round(now - metrics.lastEndedTs);
    if (gap >= 0 && gap < 60000) {
      metrics.pageGapSamplesMs.push(gap);
      if (metrics.pageGapSamplesMs.length > 50) metrics.pageGapSamplesMs.shift();
    }
    metrics.lastEndedTs = 0;
  }
}

export function markUnexpectedInterruption() {
  metrics.unexpectedInterruptions += 1;
}

export function exportDiagnosticsJson() {
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  const payload = {
    exportedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    summary: {
      totalEvents: events.length,
      avgSwitchToPlayingMs: avg(metrics.switchSamplesMs),
      avgPageGapMs: avg(metrics.pageGapSamplesMs),
      unexpectedInterruptions: metrics.unexpectedInterruptions,
    },
    events,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `my-english-radio-diag-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
