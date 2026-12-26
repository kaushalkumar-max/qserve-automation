// A sleep that keeps its pace in a background tab. Chrome slows timers in hidden tabs (1 s, then once a minute after
// 5 minutes), which made long tests crawl when their tab was not in front. Timers in a dedicated worker are not
// slowed that way, so the tests wait on the worker's clock.
let worker = null, seq = 0;
const waiting = new Map();
function start() {
  try {
    const src = "const t=new Map();onmessage=(e)=>{const [id,ms]=e.data;t.set(id,setTimeout(()=>{t.delete(id);postMessage(id);},ms));};";
    worker = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
    worker.onmessage = (e) => { const r = waiting.get(e.data); if (r) { waiting.delete(e.data); r(); } };
  } catch { worker = null; }
}
export function wsleep(ms) {
  if (!worker) start();
  if (!worker) return new Promise((r) => setTimeout(r, ms));
  return new Promise((r) => { const id = ++seq; waiting.set(id, r); worker.postMessage([id, Math.max(0, ms | 0)]); });
}

// ---------- "Stop test" ----------
// The test that plays has a sign of its own. When it is stopped, every wait of it ends at once with Stopped, and the driver presses
// nothing any more (guard). While the test puts back what it changed (tidyRun), waiting and pressing work again.
export class Stopped extends Error { constructor() { super("stopped by hand"); this.name = "Stopped"; } }
let run = null;
export const startRun = () => (run = { on: false, tidy: false, waits: new Set() });
export const runToken = () => run;
export const tidyRun = (t = run) => { if (t) t.tidy = true; };
export const isStopped = (t = run) => !!(t && t.on && !t.tidy);
export function guard(t) { if (isStopped(t)) throw new Stopped(); }
export function stopRun(t = run) { if (!t || t.on) return false; t.on = true; if (!t.tidy) for (const f of [...t.waits]) f(); return true; }
// the sleep of a test. After the stop it still takes a moment before it fails: a loop that tries again must not hold up the page
export function tsleep(ms, t = run) {
  if (!t) return wsleep(ms);
  if (isStopped(t)) return wsleep(25).then(() => { throw new Stopped(); });
  return new Promise((ok, no) => {
    const halt = () => { t.waits.delete(halt); no(new Stopped()); };
    t.waits.add(halt); wsleep(ms).then(() => { t.waits.delete(halt); if (isStopped(t)) no(new Stopped()); else ok(); });
  });
}
// the answer of a server, for a test that may be stopped meanwhile: the server ends its work, the test does not wait for it
export function orStop(p, t = run) {
  if (!t || t.tidy) return p;
  return new Promise((ok, no) => {
    const halt = () => { t.waits.delete(halt); no(new Stopped()); }; if (t.on) return void wsleep(25).then(halt, halt);
    t.waits.add(halt); p.then((v) => { t.waits.delete(halt); ok(v); }, (e) => { t.waits.delete(halt); no(e); });
  });
}
