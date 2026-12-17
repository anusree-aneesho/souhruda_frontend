// Runs fn about every `ms`, but only while the browser tab is visible.
//
// - Jitter: each wait is `ms` +/-15%, so many tabs opened together drift apart
//   instead of hitting the server at the same moment.
// - Idle slowdown: if the person has not touched the page for IDLE_AFTER_MS,
//   the wait is multiplied by IDLE_FACTOR. The first activity after that
//   refreshes once and goes back to the normal speed.
// - No overlap: the next wait starts only after fn (if async) has finished.
// - When the tab becomes visible again it refreshes once, then continues.
// Returns a function that stops everything.

const JITTER = 0.15;
const IDLE_AFTER_MS = 3 * 60 * 1000;
const IDLE_FACTOR = 4;
const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"];

export default function startPolling(fn, ms) {
  let timer = null;
  let running = false;
  let stopped = false;
  let lastActivity = Date.now();

  const isIdle = () => Date.now() - lastActivity > IDLE_AFTER_MS;

  const nextDelay = () => {
    const base = isIdle() ? ms * IDLE_FACTOR : ms;
    const jitter = 1 + (Math.random() * 2 - 1) * JITTER;
    return Math.round(base * jitter);
  };

  const run = async () => {
    if (stopped || document.hidden) return;
    try {
      await fn();
    } catch {
      // the caller handles its own errors; keep polling
    }
  };

  const schedule = () => {
    clearTimeout(timer);
    if (stopped || document.hidden) return;
    timer = setTimeout(async () => {
      await run();
      schedule();
    }, nextDelay());
  };

  const onActivity = () => {
    const wasIdle = isIdle();
    lastActivity = Date.now();
    if (wasIdle && !document.hidden) {
      // coming back after a quiet spell: refresh once, at normal speed again
      run();
      schedule();
    }
  };

  const onVisibility = () => {
    if (document.hidden) {
      clearTimeout(timer);
      timer = null;
    } else {
      lastActivity = Date.now();
      run();
      schedule();
    }
  };

  ACTIVITY_EVENTS.forEach((e) =>
    window.addEventListener(e, onActivity, { passive: true })
  );
  document.addEventListener("visibilitychange", onVisibility);
  schedule();

  return () => {
    stopped = true;
    clearTimeout(timer);
    timer = null;
    ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, onActivity));
    document.removeEventListener("visibilitychange", onVisibility);
  };
}