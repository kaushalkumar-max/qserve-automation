// A real tablet as the phone of a test. "QServe Test" (tabletport/) is the QServe app as it is, with a small part beside it that
// opens a line to our server, tells what is on the screen and presses the app's own buttons when a test asks for it. This page
// opens the same line. No cable, nothing to type: the tablet writes itself into a list when it is opened, this page looks there.
//
// The tests do not know the difference: frame looks like the frame of the web build (the same IDs, the same "qtest" functions,
// see realid.js). Nothing in the app is changed for a test, so a test that needs faked settings, another clock or no internet
// runs in the web build.
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";
import { wsleep } from "./wtimer.js";

const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
const bytesOf = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const through = async (u, S) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(S)).arrayBuffer());
const unpack = async (s) => new TextDecoder().decode(await through(bytesOf(s), new DecompressionStream("gzip")));
const PART = 150000, WIDTH = 412;                                    // the longest message · the width every screen is told in, as on a phone
const EMPTY = JSON.stringify({ v: 2, route: { kind: "", name: "", first: true, settled: false }, lists: [], nodes: [] });
const rest = (path, o = {}) => fetch(`${SUPABASE_URL}/rest/v1/${path}`, { cache: "no-store", ...o, headers: { apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json", ...(o.headers || {}) } });

export function tabletLink(onChange = () => {}) {
  // who drives: this browser . this connection. The same browser may take over from its own older page, nobody else during a test
  const house = (() => { let h = ""; try { h = localStorage.getItem("qtabletme") || ""; if (!h) localStorage.setItem("qtabletme", h = Math.random().toString(36).slice(2, 10)); } catch { /* private window */ } return h || Math.random().toString(36).slice(2, 10); })();
  let me = `${house}.0`;
  const T = {
    code: "", state: "off",                                          // off · looking · on · lost (it was there) · busy (another dashboard tests on it)
    list: [], info: null, mem: null, top: 0, series: [], crash: null, fell: null, away: false, cam: 0, up: 0, heard: 0,
    n: 0, json: EMPTY, shape: null, idle: false, net: 0, tags: 0, factor: 1, H: 870,
  };
  let ws = null, want = false, joined = false, ref = 0, no = 0, sentAt = 0, partNo = 0;
  let pending = [], sent = 0, waiters = new Map(), ups = [], order = Promise.resolve(), closedSeq = 0, taking = false, awaited = false;
  const parts = new Map(), topic = () => `realtime:qserve-tablet-${T.code}`;
  const change = () => { try { onChange(T); } catch { /* only the picture */ } };
  const setState = (s) => { if (T.state !== s) { T.state = s; change(); } };
  T.live = () => T.state === "on" && Date.now() - T.heard < 16000;
  T.driving = () => pending.length > 0;
  T.silent = () => (closedSeq || awaited || !T.heard ? 0 : Date.now() - T.heard);   // no sign of life for this long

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
    for (let k = 1, unseen = 0; ; k++) {
      await wsleep(1000); if (!want) continue;
      // nobody looks at this page and no test runs: the tablet need not send its screen. It is dialled again when somebody comes back
      if (document.hidden && !window.__qTesting && !pending.length && !awaited) { unseen ||= Date.now(); if (Date.now() - unseen > 60000) { if (ws) { const w = ws; ws = null; joined = false; w.close(); setState("looking"); } continue; } } else unseen = 0;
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
    const id = ++no; pending.push({ id, c: [id, op, ...a] });
    if (pending.length - sent === 1) queueMicrotask(flush);          // everything a test asks in one go travels together
    return id;
  }
  const ask = (op, ...a) => new Promise((ok) => { waiters.set(cmd(op, ...a), ok); });

  // The app is a new one (it was gone) and does not know the numbers of our commands: they start again at 1. What was asked of the
  // old one is dropped, it was meant for a screen that is not there any more
  function afresh(keep) {
    const old = pending, w = waiters; me = `${house}.${Date.now().toString(36)}`; no = 0; sent = 0; pending = []; waiters = new Map();
    for (const x of old) { if (keep) { const id = ++no; pending.push({ id, c: [id, ...x.c.slice(1)] }); if (w.has(x.id)) waiters.set(id, w.get(x.id)); } else w.get(x.id)?.(null); }
    if (pending.length) flush();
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
    if (p.busy) { if (p.k === me) setState("busy"); return; }
    if (p.need) { if (p.k === me && pending.length) { const i = pending.findIndex((x) => x.id === p.need); if (i >= 0) { sent = i; flush(); } else if (p.need < pending[0].id) afresh(true); } return; }
    T.heard = Date.now();
    if (p.hi) { T.info = p.hi; T.away = false; if (p.hi.app) T.app = p.hi.app; exits(p.hi.exits); }
    if (p.up != null && p.up !== T.up) {
      const was = T.up; T.up = p.up; T.json = EMPTY; T.n = 0;
      if (was && !awaited) { T.fell = { at: Date.now(), mem: T.mem }; afresh(false); }   // nobody asked for it: the app has closed by itself and is open again
    }
    if (T.state !== "on" && !(T.state === "busy" && p.k !== me)) { closedSeq = 0; T.state = "on"; change(); }
    if (p.tg != null) T.tags = p.tg;
    if (p.mem) { T.mem = p.mem; T.top = Math.max(T.top, p.mem.used || 0); T.series.push([Date.now(), p.mem.used || 0, p.mem.free || 0, p.mem.files || 0, p.mem.threads || 0]); if (T.series.length > 4000) T.series.shift(); }
    if (p.z) show(await unpack(p.z), p.n);
    T.idle = !!p.i; T.net = p.q || 0; if (p.bg && !T.away) T.awayAt = Date.now(); T.away = !!p.bg;
    done(p);
    if (p.bye) { T.json = EMPTY; T.idle = false; }
    ups = ups.filter((f) => !f());
    if (p.z || p.mem || p.hi || p.bg != null) change();
  }
  // why Android ended the app the last time - told once, when it was not the test that closed it
  function exits(l) {
    const e = (l || [])[0]; if (!e || e.ours || !/memory|crash|responding|resources|killed|other/.test(e.why) || Date.now() - e.at > 3600000) return;
    if (T.crash?.at !== e.at) { T.crash = e; T.crashNew = true; }
  }
  const WHY = { "low memory": "the tablet ran out of memory", "native crash": "the app itself crashed (native crash)", crash: "the app itself crashed", "not responding": "the app froze", "too many resources": "the app used too much of the tablet" };
  T.lastExit = () => { const l = T.info?.exits?.[0]; return l && !l.ours ? l : null; };
  T.crashWhy = () => { const l = T.lastExit(); return !l ? "Android gives no reason" : WHY[l.why] || (l.why === "closed by hand" ? "it was closed by hand" : `Android ended the app (${l.why})`); };
  T.crashText = (e = T.crash) => (e ? `${{ "low memory": "Android closed the app because the tablet ran out of memory", "native crash": "the app crashed (native crash)", crash: "the app crashed", "not responding": "Android closed the app because it did not respond any more", "too many resources": "Android closed the app because it used too much of the tablet", killed: "Android ended the app", other: "Android ended the app" }[e.why] || e.why} at ${new Date(e.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })}${e.pss ? `, it used ${Math.round(e.pss / 1024)} MB` : ""}${e.text ? ` (${String(e.text).slice(0, 140)})` : ""}` : "");
  // every screen is told in the width of a phone, so that the tests find a tablet's page as they know it
  function show(text, n) {
    const j = JSON.parse(text), [w, h] = j.size || [WIDTH, 870], f = WIDTH / w; T.factor = f; T.H = Math.round(h * f); T.n = n;
    for (const x of j.nodes) for (const k of ["x", "y", "w", "h", "cy"]) x[k] = Math.round(x[k] * f);
    T.shape = j; T.json = JSON.stringify(j);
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
      showItem: (l, i) => { cmd("show", +l, +i); return null; }, toEnd: (l) => { cmd("end", +l); return null; }, back: () => ask("back"), scrollBy: (dy) => ask("by", dy / T.factor), speed: () => {},
      idle: () => T.live() && !T.driving() && T.idle && T.net === 0,
    },
    // a new picture: after everything that was asked has been done and drawn
    requestAnimationFrame: (cb) => { const last = pending.length ? pending[pending.length - 1].id : 0; (async () => { if (!last) await wsleep(16); else while (T.live() && pending.length && pending[0].id <= last) await wsleep(12); cb(performance.now()); })(); return 0; },
    sessionStorage: store, atob: (s) => window.atob(s), __qLoginWatch: true, __qlogin: null, __qexport: null, document: null,
  };
  const frame = Object.assign(new EventTarget(), { remote: T, contentWindow: win, contentDocument: null, parentElement: null, style: { cssText: "" }, __loadedAt: 0 });
  T.frame = frame;

  // ---------- fingers and camera ----------
  T.touch = (l) => ask("touch", ...l.map(([ms, what, x, y]) => [ms, what, x / T.factor, y / T.factor]));
  T.stroke = (x0, y0, x1, y1) => T.touch([[0, "down", x0, y0], ...Array.from({ length: 10 }, (_, i) => [16, "move", x0 + (x1 - x0) * (i + 1) / 10, y0 + (y1 - y0) * (i + 1) / 10]), [30, "up", x1, y1]]);
  T.show = (codes, look = 1000) => { T.cam = Date.now(); T.tags = codes.length; cmd("tags", codes, look); };   // what the camera is going to see
  T.camera = () => cmd("camera");                                    // the camera belongs to the person in front of it again
  T.freshPrefs = async () => { T.prefs = (await ask("prefs")) || {}; return T.prefs; };
  T.ask = ask; T.cmd = cmd;
  T.picture = async (scale = 0.7) => { const r = await Promise.race([ask("shot", scale), wsleep(15000)]); return r && r.png ? `data:image/png;base64,${r.png}` : null; };
  T.log = async () => { const r = await Promise.race([ask("log"), wsleep(8000)]); return r && r.gz ? JSON.parse(await unpack(r.gz)) : []; };

  // ---------- the app closed and opened ----------
  const upAgain = (was, ms) => new Promise((ok, bad) => { let over = false; ups.push(() => { if (over) return true; if (T.up !== was && T.shape && T.json !== EMPTY && JSON.parse(T.json).nodes.length) { over = true; ok(); return true; } return false; }); wsleep(ms).then(() => { if (!over) { over = true; bad(new Error("the app on the tablet did not open again")); } }); });
  // the app's own login link: it opens the login page of the portal instead of asking for the QR code. ID and password are typed there
  const link = () => `qserve://login?portalUrl=${encodeURIComponent(window.__qPortal === "qa" ? "https://qa.qartsolutions.com" : "https://debug.qartsolutions.com")}&username=0&password=0`;
  async function ready() {
    if (closedSeq) await open();
    if (T.live()) return; for (let k = 0; k < 40 && !T.live(); k++) { if (k % 3 === 0) send({ hi: 1 }); await wsleep(500); }
    if (!T.live()) throw new Error("the tablet does not answer. Open QServe Test on the tablet and check its internet");
  }
  async function restart(o = {}) {
    await ready(); const was = T.up, up = upAgain(was, 90000); up.catch(() => {}); taking = false; awaited = true;
    cmd("restart", { wipe: !!o.wipe, cache: !!o.cache, ...(o.login === false ? {} : { link: link() }) }); try { await up; T.fell = null; } finally { awaited = false; }
  }
  T.restart = restart;
  async function load() { T.top = 0; T.series = []; await restart({ wipe: true }); }
  T.close = async () => {
    await ready(); const seq = Date.now(); cmd("restart", { close: true, seq });
    for (let k = 0; k < 40 && T.json !== EMPTY; k++) await wsleep(100); closedSeq = seq; await wsleep(900);
  };
  // the word a closed tablet waits for. o = { wipe, cache, link }
  T.word = async (seq, o = {}) => { const r = await rest("tablet_wake?on_conflict=code", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ code: T.code, seq, env: { order: o }, at: new Date().toISOString() }) }); if (!r.ok) throw new Error("the tablet could not be told to open the app: " + r.status); };
  async function open(o) { const was = T.up, up = upAgain(was, 90000); up.catch(() => {}); awaited = true; try { await T.word(closedSeq, o); await up; T.fell = null; } finally { closedSeq = 0; awaited = false; } }
  T.open = open;

  // ---------- for the dashboard ----------
  // the tablets that have opened QServe Test, the newest first
  T.find = async () => { try { const r = await rest("tablets?select=code,model,android,app,state,seq,seen&order=seen.desc&limit=6"); if (r.ok) T.list = await r.json(); } catch { /* no internet */ } return T.list; };
  T.driver = (base) => ({ ...base, load, stroke: T.stroke, Win: () => win, D: () => null });
  T.connect = (code) => { code = String(code || "").replace(/\D/g, ""); if (code.length !== 6) return false; T.stop(); me = `${house}.${Date.now().toString(36)}`; T.code = code; want = true; T.heard = 0; T.info = null; T.crash = null; setState("looking"); dial(); return true; };
  T.stop = () => { want = false; const w = ws; ws = null; if (w) w.close(); joined = false; pending = []; sent = 0; waiters.clear(); no = 0; T.json = EMPTY; T.shape = null; T.up = 0; T.fell = null; closedSeq = 0; setState("off"); };
  T.take = async () => {                                             // a run starts: this dashboard drives the tablet now
    if (T.state === "busy") { taking = true; T.state = "on"; }
    await ready(); const r = await Promise.race([ask("env", {}).then(() => "ok"), (async () => { for (let k = 0; k < 40; k++) { await wsleep(200); if (T.state === "busy") return "busy"; } return "none"; })()]); taking = false;
    if (r === "busy") throw new Error("another dashboard is testing on this tablet at the moment"); if (r === "none") throw new Error("the tablet does not carry out commands. Close QServe Test and open it again");
  };
  return T;
}
