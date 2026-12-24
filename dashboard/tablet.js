// A real tablet as the phone of a test. "QServe Test" (tabletport/) is the real app with a small test part inside: it opens a line
// to our server under a six digit number, tells what is on its screen and presses its own buttons when a test asks for it. This
// page opens the same line. No cable: both only need the internet.
//
// The tests do not know the difference: frame() looks like the frame of the web build (the same IDs, the same "qtest" functions,
// see realid.js), and its __qPhone plays the phone (phone-env.js) - only that here the app itself does it.
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";
import { giverOf } from "./phone-env.js";
import { wsleep } from "./wtimer.js";

const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
const bytesOf = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const through = async (u, S) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(S)).arrayBuffer());
const pack = async (t) => b64(await through(new TextEncoder().encode(t), new CompressionStream("gzip")));
const unpackBytes = (s) => through(bytesOf(s), new DecompressionStream("gzip"));
const unpack = async (s) => new TextDecoder().decode(await unpackBytes(s));
const PART = 150000, WIDTH = 412;                                    // the longest message · the width every screen is told in, as on a phone
const LOGIN = /\/Login\/Login(_2)?$/i;
const EMPTY = JSON.stringify({ v: 2, route: { kind: "", name: "", first: true, settled: false }, lists: [], nodes: [] });

export function tabletLink(onChange = () => {}) {
  // who drives: this browser . this connection. The same browser may take over from its own older page, nobody else during a test
  const house = (() => { let h = ""; try { h = localStorage.getItem("qtabletme") || ""; if (!h) localStorage.setItem("qtabletme", h = Math.random().toString(36).slice(2, 10)); } catch { /* private window */ } return h || Math.random().toString(36).slice(2, 10); })();
  let me = `${house}.0`;
  const T = {
    code: "", state: "off",                                          // off · looking · on · lost (it was there) · busy (another dashboard tests on it)
    info: null, mem: null, top: 0, crash: null, away: false, up: 0, heard: 0, note: "",
    n: 0, json: EMPTY, shape: null, idle: false, net: 0, tags: 0, calls: [], events: [], factor: 1, H: 870,
  };
  let ws = null, want = false, joined = false, ref = 0, no = 0, sentAt = 0, partNo = 0, toasts = [];
  let pending = [], sent = 0, waiters = new Map(), ups = [], order = Promise.resolve(), P = null, rules = new Map(), told = "", closedSeq = 0, taking = false;
  const parts = new Map(), topic = () => `realtime:qserve-tablet-${T.code}`;
  const change = () => { try { onChange(T); } catch { /* only the picture */ } };
  const setState = (s) => { if (T.state !== s) { T.state = s; change(); } };
  T.live = () => T.state === "on" && Date.now() - T.heard < 16000;
  T.driving = () => pending.length > 0;

  // ---------- the line (Supabase Realtime, broadcast only: nothing is stored) ----------
  function raw(p) { if (ws && joined) ws.send(JSON.stringify({ topic: topic(), event: "broadcast", payload: { type: "broadcast", event: "m", payload: p }, ref: String(++ref), join_ref: "1" })); }
  function send(p) {
    const m = { f: "d", k: me, ...p }, s = JSON.stringify(m); if (s.length < PART) return raw(m);
    const id = `${me}.${++partNo}`, n = Math.ceil(s.length / PART); for (let i = 0; i < n; i++) raw({ f: "d", k: me, p: [id, i, n], d: s.slice(i * PART, (i + 1) * PART) });
  }
  function dial() {
    if (!want || ws) return; joined = false; ref = 1;
    const w = (ws = new WebSocket(`${SUPABASE_URL.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${SUPABASE_PUBLISHABLE_KEY}&vsn=1.0.0`));
    w.onopen = () => w.send(JSON.stringify({ topic: topic(), event: "phx_join", payload: { config: { broadcast: { ack: false, self: false }, presence: { key: "" }, postgres_changes: [], private: false } }, ref: "1", join_ref: "1" }));
    w.onmessage = (e) => {
      if (w !== ws) return; let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.topic !== topic()) return;
      if (m.event === "phx_reply" && m.ref === "1") { joined = m.payload?.status === "ok"; if (joined) { send({ hi: 1 }); again(); } else w.close(); return; }
      if (m.event === "phx_error" || m.event === "phx_close") return w.close();
      if (m.event === "broadcast" && m.payload?.payload?.f === "t") { const p = m.payload.payload; order = order.then(() => heard(p)).catch((x) => console.error("tablet: " + (x && x.message || x))); }
    };
    w.onclose = () => { if (w !== ws) return; ws = null; joined = false; if (want) wsleep(1500).then(dial); };
  }
  // one clock for everything: signs of life, commands that got no answer, a tablet that is gone
  (async () => {
    for (let k = 1; ; k++) {
      await wsleep(1000); if (!want) continue;
      try {
        if (!ws) dial(); else if (joined && k % 20 === 0) ws.send(JSON.stringify({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(++ref) }));
        if (joined && (k % 25 === 0 || (T.state !== "on" && k % 5 === 0))) send({ hi: 1 });
        if (pending.length && Date.now() - sentAt > 3000) again();
        if (T.state === "on" && Date.now() - T.heard > 16000 && !closedSeq) setState("lost");
      } catch { /* dialled again */ }
    }
  })();
  function again() { if (!pending.length) return; sent = 0; flush(); }
  function flush() {
    const l = pending.slice(sent); if (!l.length || !joined) return;
    sent = pending.length; sentAt = Date.now(); send({ c: l.map((x) => x.c), ...(taking ? { take: 1 } : {}) });
  }

  // ---------- commands: carried out in order, each exactly once ----------
  function cmd(op, ...a) {
    patterns();
    const id = ++no; pending.push({ id, c: [id, op, ...a] });
    if (pending.length - sent === 1) queueMicrotask(flush);          // everything a test asks in one go travels together
    return id;
  }
  const ask = (op, ...a) => new Promise((ok) => { waiters.set(cmd(op, ...a), ok); });
  // the server's answers this test wants to see or to change: the tablet sends them here first
  function patterns() {
    const l = [LOGIN, ...(P ? giverOf(P).patterns() : [])].map((r) => [r.source, r.flags]), s = JSON.stringify(l); if (s === told) return l;
    told = s; const id = ++no; pending.push({ id, c: [id, "answers", l] }); if (pending.length - sent === 1) queueMicrotask(flush); return l;
  }

  // ---------- what the tablet says ----------
  function done(p) {
    if (p.a == null || p.k !== me) return;
    const l = pending.filter((x) => x.id <= p.a); if (!l.length) return;
    pending = pending.filter((x) => x.id > p.a); sent = Math.max(0, sent - l.length);
    for (const x of l) { const w = waiters.get(x.id); if (w) { waiters.delete(x.id); w(p.r?.[x.id] ?? null); } }
  }
  async function heard(p) {
    if (p.p) {                                                       // a long message comes in parts
      const [id, i, n] = p.p, l = parts.get(id) || Array(n).fill(null); l[i] = p.d; parts.set(id, l);
      if (l.includes(null)) return; parts.delete(id); return heard(JSON.parse(l.join("")));
    }
    if (p.busy) { if (p.k === me) { T.other = true; setState("busy"); } return; }
    if (p.need) { if (p.k === me) { const i = pending.findIndex((x) => x.id === p.need); if (i >= 0) { sent = i; flush(); } } return; }
    T.heard = Date.now();
    if (p.hi) { T.info = p.hi; T.away = false; if (p.hi.app) T.app = p.hi.app; exits(p.hi.exits); }
    if (p.up != null && p.up !== T.up) { const first = !T.up; T.up = p.up; T.json = EMPTY; T.n = 0; if (!first) T.calls.length = 0; }
    if (T.state !== "on" && !(T.state === "busy" && p.k !== me)) { closedSeq = 0; T.state = "on"; change(); }
    for (const [cno, method, path, end, ms] of p.c || []) {          // the app's calls to the server
      let c = T.calls.find((x) => x.no === cno); if (!c) { c = { no: cno, at: Date.now(), method, path, end: null }; T.calls.push(c); if (T.calls.length > 500) T.calls.shift(); }
      if (end != null) { c.end = end; c.ms = ms; }
    }
    for (const t of p.t || []) toasts.push(String(t.t || "").replace(/\s+/g, " ").trim().slice(0, 120));
    if (p.tg != null) T.tags = p.tg;
    if (p.mem) { T.mem = p.mem; T.top = Math.max(T.top, p.mem.used || 0); }
    if (p.z) show(await unpack(p.z), p.n);
    T.idle = !!p.i; T.net = p.q || 0; T.away = !!p.bg;
    if (p.hit) await hit(p.hit);
    if (p.x) win.__qexport = { name: p.x.name, at: Date.now(), bytes: await unpackBytes(p.x.z) };
    done(p);
    if (p.bye) { T.json = EMPTY; T.idle = false; }
    ups = ups.filter((f) => !f());
    if (p.ask) answer(p.ask);
    if (p.z || p.mem || p.hi) change();
  }
  // why Android ended the app the last time - told once, when it was not the test that closed it
  function exits(l) {
    const e = (l || [])[0]; if (!e || e.ours || !/memory|crash|responding|resources|killed|other/.test(e.why) || Date.now() - e.at > 3600000) return;
    if (T.crash?.at !== e.at) { T.crash = e; T.crashNew = true; }
  }
  T.crashText = (e = T.crash) => (e ? `${{ "low memory": "Android closed the app because the tablet ran out of memory", "native crash": "the app crashed (native crash)", crash: "the app crashed", "not responding": "Android closed the app because it did not respond any more", "too many resources": "Android closed the app because it used too much of the tablet", killed: "Android ended the app", other: "Android ended the app" }[e.why] || e.why} at ${new Date(e.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}${e.pss ? `, it used ${Math.round(e.pss / 1024)} MB` : ""}${e.text ? ` (${String(e.text).slice(0, 140)})` : ""}` : "");
  // every screen is told in the width of a phone, so that the tests find a tablet's page as they know it
  function show(text, n) {
    const j = JSON.parse(text), [w, h] = j.size || [WIDTH, 870], f = WIDTH / w; T.factor = f; T.H = Math.round(h * f); T.n = n;
    for (const x of j.nodes) for (const k of ["x", "y", "w", "h", "cy"]) x[k] = Math.round(x[k] * f);
    T.shape = j; T.json = JSON.stringify(j);
  }
  async function hit(h) {
    const r = rules.get(h.rule), c = T.calls.find((x) => x.no === h.no) || { no: h.no, at: Date.now(), method: "", path: "", end: "cut" }, body = await unpack(h.z);
    c.sent = () => body; if (h.server != null) c.server = h.server; if (!r) return;
    r.left = 0; r.hit = c; if (r.then === "off" && P) { P.offline = true; P.tell("off"); } if (r.done) r.done();
  }
  async function answer([id, path, z]) {
    const text = await unpack(z); let out = text;
    if (LOGIN.test(path)) { try { const j = JSON.parse(text); if (j && (j.Targets || j.Config)) win.__qlogin = { targets: j.Targets || [], targetAt: j.Config?.ShowTargetReportAt || "", at: Date.now() }; } catch { /* not that answer */ } }
    try { const g = P && giverOf(P).giver(path); if (g) out = g(text); } catch (e) { console.error("test setting: " + (e && e.message)); }
    send({ ans: [id, out === text ? null : await pack(out)] });
  }

  // ---------- the tablet looks like the web build's page ----------
  const store = { getItem: (k) => { const v = T.prefs?.[String(k).replace(/^flutter\./, "")]; return v == null ? null : JSON.stringify(v); } };
  const win = {
    get innerWidth() { return WIDTH; }, get innerHeight() { return T.H; },
    get __qnet() { return T.driving() || !T.live() ? 1 : T.net; },
    qtestDart: { scan2: () => { if (!T.live()) throw new Error(closedSeq ? "the app is closed" : "the tablet does not answer"); return T.json; } },
    qtest: {
      ready: () => true, scan2: () => JSON.parse(T.json), net: () => T.net,
      press: (id) => { cmd("press", T.n, id); return true; }, setText: (id, v) => { cmd("text", T.n, id, String(v)); return true; }, submit: (id) => { cmd("submit", T.n, id); return true; },
      showItem: (l, i) => { cmd("show", +l, +i); return null; }, toEnd: (l) => { cmd("end", +l); return null; }, back: () => ask("back"), scrollBy: (dy) => ask("by", dy / T.factor), speed: (f) => { cmd("speed", +f || 1); },
      idle: () => T.live() && !T.driving() && T.idle && T.net === 0,
    },
    // a new picture: after everything that was asked has been done and drawn
    requestAnimationFrame: (cb) => { const last = pending.length ? pending[pending.length - 1].id : 0; (async () => { if (!last) await wsleep(16); else while (T.live() && pending.length && pending[0].id <= last) await wsleep(12); cb(performance.now()); })(); return 0; },
    sessionStorage: store, atob: (s) => window.atob(s), __qLoginWatch: true, __qlogin: null, __qexport: null, document: null,
  };
  const frame = Object.assign(new EventTarget(), { remote: T, contentWindow: win, contentDocument: null, parentElement: null, style: { cssText: "" }, __loadedAt: 0 });
  T.frame = frame;

  // ---------- fingers ----------
  T.touch = (l) => ask("touch", l.map(([ms, what, x, y]) => [ms, what, x / T.factor, y / T.factor]));
  T.stroke = (x0, y0, x1, y1) => T.touch([[0, "down", x0, y0], ...Array.from({ length: 10 }, (_, i) => [16, "move", x0 + (x1 - x0) * (i + 1) / 10, y0 + (y1 - y0) * (i + 1) / 10]), [30, "up", x1, y1]]);
  T.listen = () => (toasts = []);
  T.freshPrefs = async () => { T.prefs = (await ask("prefs")) || {}; return T.prefs; };
  T.ask = ask; T.cmd = cmd;
  T.say = (t) => { if (T.live() && T.note !== t) { T.note = t; cmd("note", t); } };
  T.picture = async (scale = 0.7) => { const r = await Promise.race([ask("shot", scale), wsleep(15000)]); return r && r.png ? `data:image/png;base64,${r.png}` : null; };
  T.log = async () => { const r = await Promise.race([ask("log"), wsleep(8000)]); return r && r.gz ? JSON.parse(await unpack(r.gz)) : []; };
  T.events = async () => { const r = await Promise.race([ask("events"), wsleep(8000)]); return r && r.gz ? JSON.parse(await unpack(r.gz)) : []; };

  // ---------- the app closed and opened ----------
  const upAgain = (was, ms) => new Promise((ok, bad) => { let over = false; ups.push(() => { if (over) return true; if (T.up !== was && T.shape && T.json !== EMPTY && JSON.parse(T.json).nodes.length) { over = true; ok(); return true; } return false; }); wsleep(ms).then(() => { if (!over) { over = true; bad(new Error("the app on the tablet did not open again - open QServe Test on the tablet")); } }); });
  // what the phone is like when the app starts: portal, internet, its own saving, settings
  const envOf = () => { told = ""; const l = [LOGIN, ...(P ? giverOf(P).patterns() : [])].map((r) => [r.source, r.flags]); told = JSON.stringify(l);
    return { portal: window.__qPortal === "qa" ? "qa" : "debug", hold: !(P && P.sync), sync: !!(P && P.sync), answers: l, offline: !!P?.offline, silent: !!P?.silent, delay: P?.delay || 0, clock: P?.clock || 0, tags: !!P?.tags, text: P?.text || 0, prefs: P?.newPrefs() || {}, rules: P ? P.openRules() : [] }; };
  async function ready() {
    if (closedSeq) await open();
    if (T.live()) return; for (let k = 0; k < 20 && !T.live(); k++) { if (k % 3 === 0) send({ hi: 1 }); await wsleep(500); }
    if (!T.live()) throw new Error("the tablet does not answer. Open QServe Test on the tablet and check its internet");
  }
  async function restart(o = {}) {
    await ready(); const was = T.up, up = upAgain(was, 70000); taking = false;
    cmd("restart", { wipe: !!o.wipe, stash: o.stash || null, unstash: o.unstash || null, env: envOf() }); await up;
  }
  T.restart = restart;
  async function load() { const wipe = !P || P.fresh; if (P) P.fresh = false; T.top = 0; await restart({ wipe }); }
  async function close(o = {}) {
    await ready(); const seq = Date.now(); cmd("restart", { close: true, seq, stash: o.stash || null, unstash: o.unstash || null, wipe: !!o.wipe, env: envOf() });
    for (let k = 0; k < 40 && T.json !== EMPTY; k++) await wsleep(100); closedSeq = seq; await wsleep(900);
  }
  async function open() {
    const seq = closedSeq, was = T.up, up = upAgain(was, 90000);
    const r = await fetch(`${SUPABASE_URL}/rest/v1/tablet_wake?on_conflict=code`, { method: "POST", headers: { apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ code: T.code, seq, env: envOf(), at: new Date().toISOString() }) });
    if (!r.ok) throw new Error("the tablet could not be told to open the app: " + r.status);
    try { await up; } finally { closedSeq = 0; }
  }

  // ---------- the phone of a tradeshow test (the same functions as phone-env.js) ----------
  frame.phone = () => {
    const fresh = {}; let cut = 0, list = [], clock = 0;
    P = { remote: T, frame, fresh: false, offline: false, silent: false, delay: 0, sync: false, tags: false, text: 0, weak: null, calls: T.calls, give: { config: null }, given: {} };
    Object.defineProperty(P, "clock", { get: () => clock, set: (v) => { clock = v; if (T.live()) cmd("env", { clock: v }); } });
    P.newPrefs = () => { const o = {}; for (const [k, v] of Object.entries(fresh)) { o[k.replace(/^flutter\./, "")] = v; delete fresh[k]; } return o; };
    P.prefs = { set: (k, v) => { try { fresh[k] = JSON.parse(v); } catch { fresh[k] = v; } }, get: (k) => store.getItem(k), clear: () => {}, delete: () => {} };
    P.live = { get size() { return T.calls.filter((c) => c.end == null).length; } };
    P.tell = (how) => frame.dispatchEvent(new CustomEvent("qnet", { detail: how }));
    P.internet = (how, ms = 6000) => { P.offline = how === "off"; P.silent = how === "silent"; P.delay = how === "slow" ? ms : 0; if (!closedSeq) cmd("net", how, ms); P.tell(how); };
    P.weakWifi = (onMs = 7000, offMs = 5000) => { const w = (P.weak = { drops: 0, stop: false }); (async () => { while (!w.stop) { await wsleep(onMs * (0.6 + Math.random() * 0.8)); if (w.stop) break; P.internet("off"); w.drops++; await wsleep(offMs * (0.6 + Math.random() * 0.8)); if (w.stop) break; P.internet("on"); } })(); return w; };
    P.steady = () => { const n = P.weak ? P.weak.drops : 0; if (P.weak) P.weak.stop = true; P.weak = null; if (P.offline || P.silent || P.delay) P.internet("on"); return n; };
    P.cut = (when, at, then = "off", skip = 0) => { const r = { id: `${me}.${++cut}`, when, at, then, skip, left: 1, hit: null }; r.wait = new Promise((ok) => { r.done = ok; }); list.push(r); rules.set(r.id, r); if (!closedSeq) cmd("cut", r.id, [when.source, when.flags], at, then, skip); return r; };
    P.openRules = () => list.filter((r) => r.left > 0).map((r) => [r.id, [r.when.source, r.when.flags], r.at, r.then, r.skip]);
    P.rules = { get length() { return list.length; }, set length(v) { if (!v && list.length) { list = []; rules.clear(); if (!closedSeq) cmd("uncut"); } } };
    P.kept = (kind) => ask("kept", kind);
    P.autoSave = (on) => { P.sync = !!on; if (!closedSeq) cmd("env", { sync: P.sync, hold: !P.sync }); };
    P.isOpen = () => !closedSeq; P.close = close; P.open = open;
    P.stash = (name) => restart({ stash: name }); P.unstash = (name) => restart({ unstash: name });
    P.wipe = () => { P.steady(); P.rules.length = 0; T.calls.length = 0; clock = 0; P.sync = false; P.give = { config: null }; P.given = {}; for (const k of Object.keys(fresh)) delete fresh[k]; P.fresh = true; };
    P.release = () => { P.wipe(); P = null; delete frame.__qPhone; };
    return P;
  };

  // ---------- for the dashboard ----------
  T.driver = (base) => ({ ...base, load, stroke: T.stroke, Win: () => win, D: () => null });
  T.connect = (code) => { code = String(code || "").replace(/\D/g, ""); if (code.length !== 6) return false; T.stop(); me = `${house}.${Date.now().toString(36)}`; T.code = code; want = true; T.heard = 0; T.info = null; T.crash = null; setState("looking"); dial(); return true; };
  T.stop = () => { want = false; const w = ws; ws = null; if (w) w.close(); joined = false; pending = []; sent = 0; waiters.clear(); no = 0; told = ""; T.json = EMPTY; T.shape = null; T.up = 0; closedSeq = 0; setState("off"); };
  T.take = async () => {                                             // a run starts: this dashboard drives the tablet now
    if (T.state === "busy") { taking = true; T.state = "on"; }
    await ready(); const r = await Promise.race([ask("env", {}).then(() => "ok"), (async () => { for (let k = 0; k < 40; k++) { await wsleep(200); if (T.state === "busy") return "busy"; } return "none"; })()]); taking = false;
    if (r === "busy") throw new Error("another dashboard is testing on this tablet at the moment"); if (r === "none") throw new Error("the tablet does not carry out commands. Close QServe Test and open it again");
  };
  return T;
}
