// lab: runs the checks of the known bugs on the dashboard's own phone (preview only, never shipped)
import { idDriver } from "/realid.js";
import { realDriver } from "/realapp.js";
import { bugCheck } from "/bugs.js";
import { BUGS } from "/bug-steps.js";
const zz = (ms) => new Promise((r) => setTimeout(r, ms));
const W = window.W = { res: {}, now: "", log: [], on: false, BUGS, zz };
document.querySelector('#phoneMode [data-mode="real"]').click(); await zz(1500);
W.frame = document.querySelector("#simFrame"); W.d = idDriver(W.frame, realDriver(W.frame));
W.live = (code) => fetch("/api/portal-live?retailer=" + encodeURIComponent(code) + "&portal=" + (window.__qPortal || "debug")).then((r) => r.json());
W.one = async (id) => {
  const steps = [], t0 = Date.now(); let end = "ok";
  const step = async (name, fn) => { const a = Date.now(); W.now = `${id} ${steps.length + 1}: ${name}`; try { const r = await fn(); steps.push({ ok: 1, name, note: r && r.note, s: Math.round((Date.now() - a) / 1000) }); return r; } catch (e) { steps.push({ ok: 0, name, note: String(e.message || e), at: String(e.stack || "").split("\n").slice(1, 4).map((x) => x.trim().replace(/https?:\/\/[^/]+/, "")).join(" < "), s: Math.round((Date.now() - a) / 1000) }); throw e; } };
  try { await bugCheck({ frame: W.frame, d: W.d, live: W.live, say: (t) => { W.said = t; } }).run(id, step, { mode: (W.modes || {})[id] }); } catch (e) { const m = String(e.message || e); end = /^App bug: /.test(m) ? "BUG" : "ERR"; W.err = m; }
  W.res[id] = { end, steps, s: Math.round((Date.now() - t0) / 1000), at: new Date().toTimeString().slice(0, 8) }; return W.res[id];
};
W.go = async (ids) => { if (W.on) return "busy"; W.on = true; W.stop = false; (async () => { for (const id of ids) { if (W.stop) break; await W.one(id); } W.on = false; W.now = "idle"; })(); return "started " + ids.length; };
W.line = (id) => { const r = W.res[id]; if (!r) return id + " not run"; const l = r.steps[r.steps.length - 1] || {}; return `${r.end} ${id} ${r.s}s [${r.steps.length}] ${String(l.note || "").slice(0, 170)}`; };
W.sum = (ids = Object.keys(W.res), from = 0) => `${W.on ? "RUNNING " + W.now : "idle"}\n` + ids.slice(from).map(W.line).join("\n");
W.full = (id) => (W.res[id]?.steps || []).map((s, i) => `${i + 1}. ${s.ok ? "ok" : "NO"} ${s.s}s ${s.name} -> ${s.note || ""}${s.at ? " @ " + s.at : ""}`).join("\n");
W.wait = async (ms = 9000) => { const t = Date.now(); while (W.on && Date.now() - t < ms) await zz(200); return W.now; };
W.scr = () => { const s = W.d.read(); return `[${s.route.kind || ""} ${s.route.name || ""}] ` + s.texts().join(" | ").slice(0, 700) + (s.toast ? " ## " + s.toast : ""); };
export default W;
