// Runs fn every `ms`, but only while the browser tab is visible.
// When the tab becomes visible again it refreshes once, then continues.
// Returns a function that stops everything.
export default function startPolling(fn, ms) {
  let timer = null;

  const start = () => {
    if (!timer) timer = setInterval(fn, ms);
  };
  const stop = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };
  const onVisibility = () => {
    if (document.hidden) {
      stop();
    } else {
      fn();
      start();
    }
  };

  if (!document.hidden) start();
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    stop();
    document.removeEventListener("visibilitychange", onVisibility);
  };
}