export function watchWhileVisible() {
  let stream: EventSource | undefined;
  function close() {
    stream?.close();
    stream = undefined;
  }
  function syncVisibility() {
    if (document.visibilityState === 'visible') {
      stream ??= new EventSource('/api/v1/dashboard/watch');
    } else {
      close();
    }
  }
  syncVisibility();
  document.addEventListener('visibilitychange', syncVisibility);
  window.addEventListener('pagehide', close);
  window.addEventListener('pageshow', syncVisibility);
  return () => {
    document.removeEventListener('visibilitychange', syncVisibility);
    window.removeEventListener('pagehide', close);
    window.removeEventListener('pageshow', syncVisibility);
    close();
  };
}
