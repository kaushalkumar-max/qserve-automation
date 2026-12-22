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
