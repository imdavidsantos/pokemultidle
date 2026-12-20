const script = (fps) => `
(() => {
  const w = window;
  const FPS = ${fps};
  if (!w.__pmFps) {
    if (!FPS) return;
    const state = {
      interval: 0,
      orig: w.requestAnimationFrame,
      origCancel: w.cancelAnimationFrame,
    };
    const pending = new Map();
    let nextId = 1;
    const slotOf = (t) => Math.floor(t / state.interval);

    w.requestAnimationFrame = (cb) => {
      const id = nextId++;
      const born = state.interval ? slotOf(performance.now()) : 0;
      const run = (ts) => {
        if (!pending.has(id)) return;
        if (state.interval && slotOf(ts) <= born) {
          pending.set(id, state.orig.call(w, run));
          return;
        }
        pending.delete(id);
        cb(ts);
      };
      pending.set(id, state.orig.call(w, run));
      return id;
    };
    w.cancelAnimationFrame = (id) => {
      const real = pending.get(id);
      if (real !== undefined) {
        state.origCancel.call(w, real);
        pending.delete(id);
      }
    };
    w.__pmFps = state;
  }
  w.__pmFps.interval = FPS > 0 ? 1000 / FPS : 0;
})()
`;

export function aplicarLimiteFps(webview, fps) {
  try {
    if (typeof webview?.executeJavaScript !== 'function') return Promise.resolve();
    return webview.executeJavaScript(script(fps)).catch(() => { });
  } catch {
    return Promise.resolve();
  }
}
