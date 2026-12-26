// The real app by element (web test build, bridge version 2).
// Every button, box, tile, table row and icon is read straight from the app with its own ID and pressed by that ID,
// on screen or not. Nothing is aimed at by position, and a list is never scrolled by guess: item N is brought up by
// its number. Every press is confirmed by what the app shows afterwards, and repeated only when the app sat idle.
// Older web builds (no version 2 bridge) keep the accessibility-layer driver in realapp.js.
import { StepFailed, noReport } from "./sim.js";
import { tsleep as wsleep, runToken, isStopped, guard } from "./wtimer.js";

const num = (t) => +(String(t ?? "").match(/[\d,]+(?:\.\d+)?/)?.[0] || "0").replace(/,/g, "");
// messages that only say the app is busy
const PROGRESS = /Logging in|Logging out|Fetching|Saving|Submitting|Syncing|Loading|Please wait|Uploading|Processing|Requesting|Downloading|Preparing/i;
const ADD = /^(Add to cart|Update( cart)?)$/i;
// a grade: one of the client's own rating list (QA has P, A+, A, B, D), else A to J, P or a letter with + / -
const isGrade = (t) => (window.__qGrades || []).includes(t) || /^(?:[A-J]|P|[A-Z][+-])$/.test(t || "");
const short = (t, n = 160) => String(t || "").replace(/\s+/g, " ").trim().slice(0, n);

// ---------- one reading of the screen ----------
class Screen {
  constructor(raw, H, why = "") {
    this.H = H; this.why = why; this.route = raw.route || {}; this.lists = raw.lists || []; this.all = raw.nodes || [];
    this.nodes = this.all.filter((n) => !n.over);                       // the page itself (toasts are kept apart)
    this.toast = this.all.filter((n) => n.over && n.kind === "text").map((n) => n.label).join(" ");
    // a button of a table cell belongs to the row of the text in it, an icon to the row of its line
    const T = this.nodes.filter((n) => n.table != null && n.row != null);
    for (const n of this.nodes) if (n.table != null && n.row == null) {
      const mid = n.y + n.h / 2, own = T.find((x) => x.table === n.table && x.kind === "text" && x.x >= n.x - 1 && x.x + x.w <= n.x + n.w + 1 && x.y >= n.y - 1 && x.y + x.h <= n.y + n.h + 1);
      const line = own || T.find((x) => x.table === n.table && Math.abs(x.y + x.h / 2 - mid) < Math.max(8, n.h / 2));
      if (line) { n.row = line.row; if (own) n.col = own.col; }
    }
  }
  texts() { return this.nodes.filter((n) => n.kind === "text").map((n) => n.label); }
  text(re) { return this.nodes.find((n) => n.kind === "text" && re.test(n.label)) || null; }
  has(re) { return this.nodes.some((n) => n.kind !== "input" && re.test(n.label)); }
  buttons(re, f) { return this.nodes.filter((n) => n.kind === "button" && n.enabled && re.test(n.label) && (!f || f(n))); }
  btn(re, f) { return this.buttons(re, f).sort((a, b) => a.w * a.h - b.w * b.h)[0] || null; }
  icon(name, f) { return this.nodes.find((n) => n.kind === "button" && n.enabled && n.icon === name && (!f || f(n))) || null; }
  inputs(f) { return this.nodes.filter((n) => n.kind === "input" && (!f || f(n))); }
  line(n, tol = 14) { const m = n.y + n.h / 2; return this.nodes.filter((x) => x !== n && Math.abs(x.y + x.h / 2 - m) < tol); }
  item(li, i) { return this.nodes.filter((n) => n.list === li && n.item === i); }
  // the bottom bar: five tabs in a row at the foot of the phone
  nav() {
    const l = this.nodes.filter((n) => n.kind === "button" && n.table == null && n.list == null && n.w <= 110 && n.h <= 100 && n.y > this.H * 0.8 && n.y + n.h > this.H - 100).sort((a, b) => a.x - b.x);
    return l.length === 5 && this.route.kind !== "sheet" && this.route.kind !== "dialog" ? l : [];
  }
  busy() { return this.all.some((n) => n.kind === "text" && n.label.length < 60 && PROGRESS.test(n.label)); }
  // a message box of the app (the signature pad is a form, not a message)
  dialog() {
    if (this.route.kind !== "dialog" && this.route.kind !== "popup") return null;
    const text = this.texts().join(" · ");
    if (!text || (/\bClear\b/.test(text) && /\bSubmit\b/.test(text))) return null;
    return { text, buttons: this.nodes.filter((n) => n.kind === "button" && /[A-Za-z]/.test(n.label)) };
  }
  brief() { return short(this.texts().filter((t) => !/^\d{1,2}$/.test(t)).slice(0, 7).join(" / "), 170) || (this.all.length ? "no text" : `app not ready${this.why ? ": " + this.why : ""}`); }
  // the tables on the screen: rows of cells { text, btn, icons }
  tables(keep) {
    const by = new Map();
    for (const n of this.nodes) {
      if (n.table == null || n.row == null || (keep && !keep(n))) continue;
      if (!by.has(n.table)) by.set(n.table, { table: n.table, list: n.list, item: n.item, rows: [] });
      const t = by.get(n.table), r = (t.rows[n.row] ||= { cells: [], btns: [], icons: {} });
      if (n.kind === "text" && n.col != null) r.cells[n.col] = (r.cells[n.col] ? r.cells[n.col] + " " : "") + n.label;
      if (n.kind === "button" && n.enabled) { if (n.icon) r.icons[n.icon] = n; if (/[A-Za-z0-9]/.test(n.label)) r.btns.push(n); }
      if (n.kind === "button" && n.checked != null) r.check = n;
      if (n.kind === "input") (r.inputs ||= [])[n.col ?? 0] = n;
    }
    return [...by.values()].map((t) => ({ ...t, rows: t.rows.map((r) => r || { cells: [], btns: [], icons: {} }), head: (t.rows[0]?.cells || []).map((c) => c || "") }));
  }
}

export function idDriver(frame, old) {
  const Win = () => frame.contentWindow;
  const byId = () => { try { const w = Win(); return !!(w.qtest && w.qtest.scan2 && w.qtestDart && w.qtestDart.scan2); } catch { return false; } };
  const run = runToken();                                             // "Stop test": from then on nothing is read or pressed any more
  const q = () => { guard(run); return Win().qtest; };
  const H = () => Win()?.innerHeight || 885;
  const net = () => { try { return Win().__qnet || 0; } catch { return 0; } };
  const idle = () => { try { return q().idle(); } catch { return true; } };
  const sleep = (ms) => wsleep(ms);
  const EMPTY = { route: { kind: "", name: "", first: true, settled: false }, lists: [], nodes: [] };
  let blind = 0, blindWhy = "";
  const read = () => {
    guard(run); let r = null;
    try { const t = Win().qtestDart.scan2(); r = JSON.parse(t); blind = 0; }
    catch (e) { blind++; blindWhy = String((e && (e.message || e)) || "").split("\n")[0].slice(0, 120); }
    last = new Screen(r || EMPTY, H(), r ? "" : blindWhy);
    const at = last.route; mark(`${at.kind || (last.nodes.length ? "?" : "EMPTY")}${at.name ? " " + at.name : ""}${at.first ? " (first)" : ""}${last.nav().length === 5 ? " tabs" : ""}`);
    return last;
  };
  // the last actions and screens: kept with a failed step, so its cause can be read afterwards
  let last = null; const hist = (window.__qhist = []), t00 = Date.now();
  function mark(x) { const p = hist[hist.length - 1]; if (p && p[1] === x) return; hist.push([((Date.now() - t00) / 1000).toFixed(1), x]); if (hist.length > 60) hist.shift(); }
  function press(id) { const n = last?.nodes.find((x) => x.id === id); mark(`press "${n ? String(n.label || "").slice(0, 30) || n.icon || n.kind : id}"`); q().press(id); }

  // Pace. A busy computer (other tabs, a tab in the background) can hold the app up for seconds: that time never counts
  // towards a limit, and after a press the app must have drawn new frames before its screen is judged.
  const slow = frame.remote ? 0.5 : 1, pause = async (ms) => { const t = performance.now(); await wsleep(ms); gone(); return Math.min(performance.now() - t, ms + 90) * slow; };   // the time that counts
  // a tablet: the app has closed by itself, or nothing is heard of it for minutes. No step waits any longer then
  function gone() { guard(run); const T = frame.remote; if (!T) return; if (T.fell) throw new StepFailed("the app closed by itself"); if (T.silent() > 200000) throw new StepFailed("the tablet does not answer"); }
  const drawn = (n = 1, max = 20000) => new Promise((res) => {
    let k = 0, over = false; const end = () => { if (!over) { over = true; res(); } }, w = Win();
    const step = () => { if (++k > n) end(); else if (!over) w.requestAnimationFrame(step); };
    try { w.requestAnimationFrame(step); } catch { end(); }
    wsleep(max).then(end, end);
  });
  async function until(fn, ms, what) {
    if (isStopped(run)) await wsleep(25);                             // a loop around it must not spin
    let left = ms, s = read();
    for (;;) {
      const v = fn(s); if (v) return v;
      if (left <= 0) throw new StepFailed(`${what} did not appear within ${Math.round(ms / 1000)}s (screen: ${s.brief()})`);
      left -= await pause(45); s = read();
    }
  }
  const soon = (fn, ms) => until(fn, ms, "it").catch(() => null);
  // wait until the app has nothing left to draw or fetch (at most ms)
  async function rest(ms = 1500) {
    await drawn(1);
    let left = ms, k = 0;
    while (left > 0) { left -= await pause(35); if (idle()) { if (++k >= 2) return true; } else k = 0; }
    return false;
  }
  // Press what find(s) names and see it work: done(s). While the app is busy (a server call, "Saving...") it is left
  // alone, however long that takes; a press is repeated only after the app sat idle without reacting.
  async function act(find, done, what, { tries = 4, wait = 2500, appear = 15000, longest = 1800000 } = {}) {
    for (let i = 0; i < tries; i++) {
      const n = await until((s) => (done(s) ? "done" : find(s)), appear, what);
      if (n === "done") return true;
      press(n.id); await drawn(1);
      const t0 = Date.now(); let calm = 0;
      for (;;) {
        const dt = await pause(45), s = read();
        if (done(s)) return true;
        if (net() > 0 || s.busy()) calm = 0; else calm += s.nodes.length ? dt : dt / 5;   // a page without anything on it is still loading
        if (calm > wait) break;
        if (Date.now() - t0 > longest) throw new StepFailed(`${what}: no answer from the app in ${Math.round(longest / 60000)} minutes (screen: ${s.brief()})`);
      }
    }
    throw new StepFailed(`${what}: pressed ${tries} times, the app did not react (screen: ${read().brief()})`);
  }
  // The phone's Back button, once: then the app gets the time it needs to draw what is underneath. It is never pressed on
  // a screen that is still empty - several presses in a row would close the home page itself.
  const shows = (s) => s.nodes.length > 0;
  async function goBack() {
    if (!shows(read())) await soon(shows, 20000);
    const r = await q().back(); mark(`BACK -> ${r}`); await drawn(2); await rest(900);
    if (r === "popped" && !shows(read())) await soon(shows, 20000);
    return r;
  }
  // an unexpected pop-up: answer it the harmless way (No / Cancel / OK) - "Yes" on "Do you still want to continue?" would
  // clear the option and leave for Home. Returns what it said.
  async function dismiss(s = read()) {
    const d = s.dialog(); if (!d) return null;
    if (PROGRESS.test(d.text) && d.text.length < 80) { await wsleep(300); return d.text; }
    const b = d.buttons.find((n) => /^(no|cancel|close|dismiss|later|not now|skip)$/i.test(n.label)) || d.buttons.find((n) => /^(ok|okay|got it|done)$/i.test(n.label));
    if (b) { press(b.id); await rest(900); } else await goBack();
    return d.text;
  }

  // ---------- login ----------
  const loginPage = (s) => s.inputs((n) => /password/i.test(n.label)).length > 0 && !!s.btn(/^log ?in$/i);
  // logged out: the web build goes back to the login page, the app on a tablet to its first page with the QR code
  const loggedOut = (s) => loginPage(s) || s.has(/^Scan QR Code here$/i);
  const HOME = /^(Quantity Summary|No Summary Data|Scan Multiple QR Code|Value Summary|Total Booking)/i;
  async function load() {
    for (let t = 0; ; t++) {                                          // a slow connection: the app is started again, up to 3 times
      try { await old.load(); break; } catch (e) { if (t >= 2) throw e; await wsleep(3000); }
    }
    if (byId()) await until((s) => loginPage(s), 60000, "the app's login form").catch(() => {});
    frame.__loadedAt = Date.now();
  }
  // on a login page that was started a few minutes ago at most
  const ready = () => { try { return byId() && Date.now() - (frame.__loadedAt || 0) < 600000 && loginPage(read()); } catch { return false; } };
  // the server's answer to the app's login - targets (last year's sales) and settings - kept as the app gets it
  function watchLogin() {
    const w = Win(); if (!w || w.__qLoginWatch) return; w.__qLoginWatch = true;
    const mine = (u) => /\/Login\/Login(_2)?(\?|$)/i.test(String(u || "")), keep = (t) => { try { const j = JSON.parse(t); if (j && (j.Targets || j.Config)) w.__qlogin = { targets: j.Targets || [], targetAt: j.Config?.ShowTargetReportAt || "", at: Date.now() }; } catch { /* not that answer */ } };
    const P = w.XMLHttpRequest.prototype, open = P.open, send = P.send;
    P.open = function (m, u) { this.__qurl = u; return open.apply(this, arguments); };
    P.send = function () {
      if (mine(this.__qurl)) this.addEventListener("load", () => { try {
        const r = this.response; if (typeof r === "string") keep(r); else if (r && r.byteLength != null) keep(new TextDecoder().decode(r)); else if (r && r.text) r.text().then(keep); else if (r) keep(JSON.stringify(r));
      } catch { /* read elsewhere */ } });
      return send.apply(this, arguments);
    };
    const f = w.fetch; if (f) w.fetch = function (i) { const p = f.apply(this, arguments); if (mine(i?.url || i)) p.then((r) => r.clone().text().then(keep)).catch(() => {}); return p; };
  }
  const loginInfo = () => { try { return Win().__qlogin || null; } catch { return null; } };
  async function login(code, pw) {
    if (!byId()) return old.login(code, pw);
    watchLogin(); try { Win().__qlogin = null; } catch { /* */ }
    if (!loginPage(read())) await load();
    const boxes = (s) => { const l = s.inputs().sort((a, b) => a.y - b.y); return { code: l.find((n) => /code/i.test(n.label)) || l[0], pass: l.find((n) => /password/i.test(n.label)) || l[1] }; };
    await until((s) => { const b = boxes(s); return b.code && b.pass; }, 30000, "the login form");
    await rest(3000);
    // both boxes must hold what was typed, twice in a row: the form can be redrawn while the app starts up
    const fill = async () => {
      let held = 0;
      for (let left = 25000; left > 0;) {
        const b = boxes(read());
        if (!b.code || !b.pass) { held = 0; left -= await pause(250); continue; }
        if (b.code.value === String(code) && b.pass.value === String(pw)) { if (++held >= 2) return true; await drawn(1); left -= await pause(100); continue; }
        held = 0; q().setText(b.code.id, String(code)); q().setText(b.pass.id, String(pw)); await drawn(1); left -= await pause(150);
      }
      return false;
    };
    const home = (s) => s.nav().length === 5, LIMITS = /grading limit shown in the table/i;
    let said = "", refused = 0;
    for (let t = 0; t < 6; t++) {
      if (!(await fill())) { if (t >= 2) throw new StepFailed(`the retailer code or password did not stay in the login form (screen: ${read().brief()})`); await load(); continue; }
      const n = read().btn(/^log ?in$/i); if (!n) { if (home(read())) break; await wsleep(500); continue; }
      press(n.id);
      let quiet = 0; const t0 = Date.now(); said = ""; await drawn(1);
      for (;;) {
        const dt = await pause(120), s = read();
        if (home(s)) break;
        const d = s.dialog();
        if (d && !(PROGRESS.test(d.text) && d.text.length < 80)) { said = d.text; break; }
        if (net() > 0 || s.busy()) quiet = 0; else quiet += dt;
        if (quiet > 15000) break;                                  // idle and still on the form: press again
        if (Date.now() - t0 > 600000) throw new StepFailed("login: the app showed no answer in 10 minutes");
      }
      if (home(read())) break;
      if (said) {
        await dismiss();
        // a Rating retailer with grade limits: the table of the limits comes right after the login, it is closed like a person does it
        if (LIMITS.test(said)) { said = ""; if (await soon((x) => home(x), 8000)) break; continue; }
        // the start-up online check or a server hiccup: a person presses Login again; anything else is the app's answer
        if (/No Internet|timed? ?out|try again|something went wrong|server|5\d\d|connection/i.test(said) && refused++ < 4) { await wsleep(2500); continue; }
        throw new StepFailed("login: the app said " + short(said, 200));
      }
    }
    if (!(await soon((x) => home(x) || (x.dialog() && LIMITS.test(x.dialog().text)), 3000))) throw new StepFailed(`login: the home screen did not appear (screen: ${read().brief()})`);
    await rest(8000); { const g = read().dialog(); if (g && LIMITS.test(g.text)) { await dismiss(); await rest(1500); } } justIn = Date.now();
    const s = read(); return (s.nodes.find((n) => n.kind === "text" && n.y < 140 && /[A-Za-z]{3}/.test(n.label)) || {}).label || "";
  }
  let justIn = 0;

  // ---------- tabs ----------
  const NAMES = ["Home", "Catalogue", "Scan", "Reports", "Cart"];
  const BRAND = /^(.+?)\s+([\d,]+)\s+options?$/i;
  const SHOWS = [
    (s) => s.has(HOME) || (!s.has(/^Your Cart$/) && !s.nodes.some((n) => n.kind === "button" && BRAND.test(n.label)) && !s.has(/^(Brand|Fit|MRP) Report$/)),
    (s) => s.nodes.some((n) => n.kind === "button" && BRAND.test(n.label)),
    () => true,
    (s) => s.nodes.some((n) => n.kind === "button" && / Report\b/i.test(n.label) && n.list != null),
    (s) => s.has(/^Your Cart$/),
  ];
  // back to the page with the five tabs, closing whatever is on top the way the phone's Back button does
  async function toTabs() {
    let empty = 0;
    for (let k = 0; k < 20; k++) {
      let s = read();
      if (s.nav().length === 5) return s;
      if (!shows(s)) { if (!(await soon(shows, 20000)) && ++empty >= 3) break; continue; }
      if (s.dialog()) { await dismiss(s); continue; }
      // the bar can be missing for a moment while the page is redrawn: only a page that stays without it is closed
      await drawn(2); await rest(400); s = read();
      if (s.nav().length === 5) return s;
      if (!shows(s) || s.dialog()) continue;
      const r = await goBack();
      if (r !== "popped") {
        const s2 = read(); if (s2.nav().length === 5) return s2;
        // no page to close: an in-app back arrow (Open Portal pages) or the page is still being built
        const a = s2.icon("back", (n) => n.y < 130 && n.x < 60); if (a) { press(a.id); await rest(900); } else await wsleep(400);
      }
    }
    throw new StepFailed(`the bottom tabs are not on screen (screen: ${read().brief()})`);
  }
  async function goTab(i) {
    for (let k = 0; k < 6; k++) {
      const s = await toTabs();
      if (SHOWS[i](s)) { await rest(400); return read(); }
      press(s.nav()[i].id);
      if (await soon((x) => x.nav().length === 5 && SHOWS[i](x), 5000)) { await rest(700); return read(); }
      const d = read(); if (d.dialog()) await dismiss(d);
    }
    throw new StepFailed(`the ${NAMES[i]} tab did not open (screen: ${read().brief()})`);
  }

  // ---------- cart ----------
  const headQty = (s) => { const t = s.text(/Total\s*Qty\s*:?\s*[\d,]+/i); return t && t.list == null ? num(t.label.replace(/^.*?Qty\s*:?/i, "")) : null; };
  const headAmt = (s) => { const t = s.text(/Total\s*Amt\s*:?\s*[\d,]+/i); return t && t.list == null ? num(t.label.replace(/^.*?Amt\s*:?/i, "")) : null; };
  // every brand of the cart with its category rows; a brand that is folded in is opened, one below the screen is brought up
  async function cartBrands() {
    let s = read(); const out = [];
    const li = () => { const x = read(); return x.lists.find((l) => !l.grid && l.count > 0 && x.nodes.some((n) => n.list === l.i && (n.table != null || /Total Qty/i.test(n.label) || (n.kind === "button" && n.w > 250)))) || null; };
    let L = li(); if (!L) return out;
    for (let i = 0; i < (L?.count ?? 0); i++) {
      s = read(); let it = s.item(L.i, i);
      if (!it.length) { q().showItem(L.i, i); await rest(500); s = read(); it = s.item(L.i, i); }
      if (!it.length) continue;
      if (!it.some((n) => n.table != null)) {
        const h = it.find((n) => n.kind === "button" && n.w > 200); if (!h) continue;
        press(h.id); await soon((x) => x.item(L.i, i).some((n) => n.table != null), 2500); s = read(); it = s.item(L.i, i);
        if (!it.some((n) => n.table != null)) continue;
      }
      const name = (it.find((n) => n.kind === "text" && n.table == null && /[A-Za-z0-9]/.test(n.label)) || {}).label || "";
      for (const t of s.tables((n) => n.list === L.i && n.item === i)) {
        const col = (re, d) => { const k = t.head.findIndex((h) => re.test(h)); return k < 0 ? d : k; };
        const cQ = col(/^Qty$/i, 2), cA = col(/amount|amt|value/i, 3), rows = [];
        t.rows.forEach((r, k) => {
          if (!k || !r.cells[0] || /^Total\s*:?$/i.test(r.cells[0])) return;
          rows.push({ brand: name, category: r.cells[0], options: num(r.cells[1]), qty: num(r.cells[cQ]), amount: num(r.cells[cA]), li: L.i, item: i, row: k, table: t.table });
        });
        out.push({ name, item: i, rows, options: rows.reduce((a, r) => a + r.options, 0), qty: rows.reduce((a, r) => a + r.qty, 0), amount: rows.reduce((a, r) => a + r.amount, 0) });
      }
      L = li() || L;
    }
    return out;
  }
  // The cart's totals. The page can show its old numbers for a moment after it opens, so a reading counts only when it
  // stays the same for a while; the number the test expects (expect) is accepted at once and waited for a few seconds.
  async function cartTotals({ expect = null } = {}) {
    if (!byId()) return old.cartTotals();
    await goTab(4);
    // totals on screen, or a cart that stays without any while the app has nothing left to load = empty
    // (the "Your Cart is Empty" picture has no text)
    const need = expect === 0 ? 900 : Date.now() - justIn < 20000 ? 3000 : 1500;
    let s = read(), last = headQty(s), quiet = 0, all = 0, n = 0;
    await drawn(1);
    for (;;) {
      const dt = await pause(70); s = read(); all += dt;
      if (s.nav().length !== 5) { await goTab(4); quiet = 0; n = 0; continue; }
      const v = headQty(s), rest0 = idle() && !s.busy() && net() === 0;
      if (v !== last || !rest0) { if (v !== last) n = 0; last = v; quiet = 0; } else { n++; quiet += dt; }
      if (v != null && expect != null && v === expect && n >= 2) break;
      if (v == null ? quiet > need : quiet > 800 && n >= 6 && (expect == null || v === expect || all > 6000)) break;
      if (all > 40000) break;
    }
    if (headQty(s) == null) return { qty: 0, amount: 0, options: 0, empty: true, brands: [], how: "the cart is empty" };
    const br = await cartBrands(); s = read();
    const qty = headQty(s) ?? br.reduce((a, b) => a + b.qty, 0), sum = br.reduce((a, b) => a + b.qty, 0);
    return { qty, amount: headAmt(s) ?? br.reduce((a, b) => a + b.amount, 0), options: br.reduce((a, b) => a + b.options, 0), brands: br.map((b) => ({ name: b.name, options: b.options, qty: b.qty })),
      how: br.length && sum !== qty ? `header ${qty}, tables ${sum}` : "header" };
  }
  // the cart of a Rating retailer: a column per grade and the number of options last. null = not such a cart
  async function ratingCart() {
    await goTab(4); await rest(600);
    const T = read().tables().filter((t) => t.head.slice(1, -1).some(isGrade)); if (!T.length) return null;
    let options = 0, rated = 0;
    for (const t of T) for (const r of t.rows.slice(1)) {
      if (!r.cells[0] || /^Total\s*:?$/i.test(r.cells[0])) continue;
      options += num(r.cells[t.head.length - 1]); t.head.forEach((h, i) => { if (i && i < t.head.length - 1 && isGrade(h)) rated += num(r.cells[i]); });
    }
    return { options, rated };
  }
  const brandMatch = (names, want) => {
    const w = String(want || "").trim().toLowerCase(), low = (x) => x.toLowerCase();
    return names.find((x) => low(x) === w) || names.find((x) => low(x).startsWith(w + " ")) || names.find((x) => low(x).startsWith(w)) || null;
  };
  // the list behind a category of the cart: "Mens | 13 Option | Non-Core", one row per option with its delete icon
  const listCount = (s) => { for (const t of s.texts()) { const m = t.match(/^[^|]+\|\s*(\d+)\s+[^|]+\|/); if (m) return +m[1]; } return null; };
  function listRows(s) {
    const t = s.tables().sort((a, b) => b.rows.length - a.rows.length)[0]; if (!t) return [];
    const cQ = t.head.findIndex((h) => /^Qty$/i.test(h));
    return t.rows.map((r, k) => ({ k, code: (r.cells[0] || "").split(" ")[0], category: r.cells[1] || "", qty: cQ >= 0 ? num(r.cells[cQ]) : null, bin: r.icons.delete || null, open: r.btns[0] || null })).filter((r) => r.k > 0 && r.code);
  }
  async function openCategory(c) {
    const find = (s) => {
      const L = s.lists.find((l) => l.i === c.li); if (L && !s.item(c.li, c.item).length) { q().showItem(c.li, c.item); return null; }
      const t = s.tables((n) => n.item === c.item).find((x) => x.rows.some((r) => r.cells[0] === c.category && r.btns.length));
      return t ? t.rows.find((r) => r.cells[0] === c.category && r.btns.length).btns.sort((a, b) => b.x - a.x).slice(-2)[0] : null;
    };
    await act(find, (s) => listCount(s) != null, `the ${c.category} options of the cart`, { tries: 4, wait: 3000 });
    await soon((s) => listRows(s).length > 0 || listCount(s) === 0, 4000);
  }
  async function removeOptions(count, brand, progress) {
    if (!byId()) return old.removeOptions(count, brand);
    let removed = 0, pcs = 0; const gone = [], other = [];
    for (let round = 0; round < 400 && (!count || removed < count); round++) {
      await goTab(4); await rest(500);
      const all = await cartBrands();
      const names = all.map((b) => b.name);
      let pick = all;
      if (brand && brand !== "Any") {
        let n = brandMatch(names, brand);
        if (!n && /^collection$/i.test(brand)) n = all.filter((b) => !/^(mens?|womens?)\b/i.test(b.name)).sort((a, b) => b.options - a.options)[0]?.name;
        pick = all.filter((b) => b.name === n);
      }
      const c = pick.flatMap((b) => b.rows).find((r) => r.options > 0); if (!c) break;
      await openCategory(c);
      for (let k = 0; k < 3000 && (!count || removed < count); k++) {
        const s = read(), n0 = listCount(s); if (!n0) break;
        const row = listRows(s)[0]; if (!row) { if (!(await soon((x) => listRows(x).length > 0 || !listCount(x), 3000))) break; continue; }
        const left = (x) => { const n = listCount(x); return n == null || n < n0; };
        const bin = (x) => listRows(x).find((r) => r.code === row.code)?.bin || null;
        if (!row.bin) throw new StepFailed(`${row.code} has no delete icon in the cart's list`);
        await act(bin, left, `delete ${row.code}`, { tries: 4, wait: 1500 }).catch(async (e) => {
          // another way a person has: open the option and book it down to 0
          if (!(await zeroOption(row.code).catch(() => false))) throw e;
          other.push(row.code);
        });
        removed++; pcs += row.qty || 0; gone.push(row.code);
        if (progress && removed % 5 === 0) progress(`deleted ${removed}${count ? ` of ${count}` : ""}`);
        if (other.includes(row.code)) break;                         // that way leaves the list: read the cart again
      }
      await toTabs();
    }
    await rest(600);
    return { removed, pcs, options: gone, ...(other.length ? { other } : {}) };
  }
  // delete an option through its booking sheet: every size empty, Add to cart, "Do you still want to continue?" - Yes
  async function zeroOption(code) {
    await act((s) => listRows(s).find((r) => r.code === code)?.open || null, (s) => !!sheetOf(s) || s.has(/Options \(Tap to book\)/), `open ${code}`, { tries: 2 });
    await sheetReady(code);
    const sh = sheetOf(read()); if (!sh) return false;
    for (const b of sh.boxes.filter((x) => x.enabled && +x.value > 0)) q().setText(b.id, "");
    await rest(400);
    const a = sheetOf(read()).adds[0]; if (!a) return false;
    press(a.id);
    const d = await soon((s) => s.dialog(), 3000);
    if (d) { const y = d.buttons.find((n) => /^yes$/i.test(n.label)); if (y) { press(y.id); await rest(2000); } }
    return true;
  }
  // every option in the cart with its quantity
  async function cartOptionQtys() {
    if (!byId()) return old.cartOptionQtys();
    await goTab(4); const out = [], cats = (await cartBrands()).flatMap((b) => b.rows);
    for (const c of cats) {
      await goTab(4); await openCategory(c);
      for (let pg = 0; pg < 100; pg++) {
        const s = read(); for (const r of listRows(s)) if (!out.some((o) => o.code === r.code)) out.push({ code: r.code, qty: r.qty, category: c.category });
        if (!(await nextRows())) break;
      }
      await toTabs();
    }
    return out;
  }
  // the next page of a long list; false = this was the last one
  async function nextRows() {
    const s = read(), range = s.text(/^\d+[–-]\d+ of \d+$/), m = range && range.label.match(/[–-](\d+) of (\d+)/), nx = s.icon("next"); if (!m || +m[1] >= +m[2] || !nx) return false;
    press(nx.id); return !!(await soon((x) => x.text(/^\d+[–-]\d+ of \d+$/)?.label !== range.label, 3000));
  }
  // one option of the cart by its code: the bin of its row. false = it is not in the cart
  async function removeOption(code) {
    await goTab(4);
    for (const c of (await cartBrands()).flatMap((b) => b.rows)) {
      await goTab(4); await openCategory(c);
      for (let pg = 0; pg < 100; pg++) {
        const s = read(), n0 = listCount(s), bin = (x) => listRows(x).find((r) => r.code === code)?.bin || null;
        if (listRows(s).some((r) => r.code === code)) { await act(bin, (x) => { const n = listCount(x); return n == null || n < n0; }, `delete ${code}`, { tries: 4, wait: 1500 }); await rest(800); await toTabs(); return true; }
        if (!(await nextRows())) break;
      }
      await toTabs();
    }
    return false;
  }

  // ---------- catalogue ----------
  const brandRows = (s) => s.nodes.filter((n) => n.kind === "button" && BRAND.test(n.label)).map((n) => { const m = n.label.match(BRAND); return { n, name: m[1].trim(), count: num(m[2]) }; });
  // the catalogue's brands with their number of products
  async function brandList() {
    await goTab(1);
    await until((s) => brandRows(s).length > 0, 45000, "the catalogue's brands"); await rest(700);
    const list = brandRows(read());
    const L = read().lists.find((l) => !l.grid && l.count > l.last + 1);   // brands further down
    if (L) for (let i = L.last + 1; i < L.count; i++) { q().showItem(L.i, i); await rest(300); for (const r of brandRows(read())) if (!list.some((x) => x.name === r.name)) list.push(r); }
    return list;
  }
  const notMenWomen = (list) => list.filter((r) => !/^(mens?|womens?)\b/i.test(r.name)).sort((a, b) => b.count - a.count);
  async function openBrand(want, keepFilter) {
    if (!byId()) { return old.openBrand(want); }
    const rows = brandRows, list = await brandList();
    let note = "", name = brandMatch(list.map((r) => r.name), want);
    const others = notMenWomen(list);
    if (!name && /^collection$/i.test(String(want))) name = others[0]?.name;      // the biggest brand that is not Men / Women
    if (!name) { const alt = list.slice().sort((a, b) => b.count - a.count)[0]; if (!alt) throw new StepFailed("the catalogue shows no brands"); name = alt.name; note = `"${want}" is not in this retailer's catalogue (it has ${list.map((r) => r.name).join(", ")}) - used ${name}`; }
    const total = list.find((r) => r.name === name).count;
    await act((s) => rows(s).find((r) => r.name === name)?.n || null, (s) => !!gridOf(s) || s.has(/No (core )?products found/i), `the ${name} brand`, { tries: 5, wait: 4000 });
    await rest(1200);
    // the app remembers a brand's filter until its own back arrow is pressed: a filter left from before is cleared first
    if (frame.remote) await frame.remote.freshPrefs(); if (!keepFilter && filterOn(name)) await filterBy("", null);
    return { name, total, note };
  }
  const filterOn = (name) => { try { const g = (k) => { const v = Win().sessionStorage.getItem("flutter." + k); return v == null ? null : JSON.parse(v); }; const f = g(name + "_filters"); return g("selected_brand") === name && f && Object.keys(JSON.parse(f)).some((k) => !/^(Brand|isCore)$/i.test(k)); } catch { return false; } };
  // the brand's product grid (two tiles a row), told apart from a product's own option grid
  const optionPage = (s) => !!s.text(/Options? \(Tap to book\)/i);
  function gridOf(s) {
    if (optionPage(s) || s.route.kind === "sheet" || s.route.kind === "dialog") return null;
    return s.lists.filter((l) => l.grid && l.vertical !== false && l.count > 0).sort((a, b) => b.count - a.count)[0] || null;
  }
  const tileBtn = (s, li, i) => s.item(li, i).filter((n) => n.kind === "button").sort((a, b) => b.w * b.h - a.w * a.h)[0] || null;
  // tile number i of the grid; pages of the brand load when the grid is at its very end
  async function tile(i, total) {
    let dry = 0;
    for (let k = 0; k < 400; k++) {
      let s = read(); const g = gridOf(s); if (!g) return { lost: true };
      const n = tileBtn(s, g.i, i);
      if (n && i >= g.first && i <= g.last) {
        if (!n.on) { q().showItem(g.i, i); await rest(400); s = read(); const g2 = gridOf(s), n2 = g2 && tileBtn(s, g2.i, i); if (n2) return { n: n2, li: g2.i, i, label: n2.label }; continue; }
        return { n, li: g.i, i, label: n.label };
      }
      if (i < g.count) { q().showItem(g.i, i); await rest(500); if (tileBtn(read(), g.i, i)) continue; await wsleep(120); if (++dry > 25) return { end: true, count: g.count }; continue; }
      const c0 = g.count; q().toEnd(g.i);
      const more = await soon((x) => { const y = gridOf(x); return y && y.count > c0 && (y.count > c0 + 1 || !!tileBtn(x, y.i, c0)); }, 5000);
      if (!more) { if ((total && c0 >= total) || ++dry >= 3) return { end: true, count: c0 }; } else dry = 0;
      await rest(300);
    }
    return { end: true };
  }

  // ---------- the booking sheet ----------
  // the option's code: the value beside the detail label just above the price (portals name that label themselves)
  function sheetCode(s) {
    const T = s.nodes.filter((n) => n.kind === "text");
    const right = (l) => T.filter((n) => n !== l && Math.abs(n.y - l.y) < 9 && n.x > l.x + 10).sort((a, b) => a.x - b.x)[0]?.label.trim() || "";
    const o = T.find((n) => /^Option$/i.test(n.label)); if (o && right(o)) return right(o);
    const price = T.filter((n) => /^₹\s*[\d.,]+$/.test(n.label)).sort((a, b) => a.y - b.y)[0];
    if (price) {
      const pl = T.filter((n) => Math.abs(n.y - price.y) < 9 && n.x < price.x).sort((a, b) => b.x - a.x)[0];
      const up = pl && T.filter((n) => Math.abs(n.x - pl.x) < 8 && n.y < pl.y - 4 && n.y > pl.y - 60).sort((a, b) => b.y - a.y)[0];
      if (up && right(up)) return right(up);
    }
    return T.map((n) => n.label.trim()).find((t) => /^[0-9A-Z]{3,}-[0-9A-Z-]{3,}$/i.test(t)) || "";
  }
  function sheetOf(s) {
    const marks = s.nodes.filter((n) => n.kind === "text" && ADD.test(n.label)).sort((a, b) => a.y - b.y);
    if (!marks.length) return null;
    const adds = s.nodes.filter((n) => n.kind === "button" && n.enabled && ADD.test(n.label)).sort((a, b) => a.y - b.y);
    const boxes = s.nodes.filter((n) => n.kind === "input" && !/remark|comment|note|search/i.test(n.label)).sort((a, b) => a.y - b.y || a.x - b.x);
    const grades = s.nodes.filter((n) => n.kind === "button" && isGrade(n.label)).sort((a, b) => a.y - b.y || a.x - b.x);
    // month rows: name, minus, number, plus
    const months = s.nodes.filter((n) => n.kind === "button" && (n.icon === "remove" || /^[-−–]$/.test(n.label))).map((m) => {
      const l = s.line(m), plus = l.filter((n) => n.kind === "button" && n.x > m.x && (n.icon === "add" || n.label === "+")).sort((a, b) => a.x - b.x)[0];
      const v = l.find((n) => n.kind === "text" && /^\d+$/.test(n.label) && n.x > m.x && (!plus || n.x < plus.x));
      const name = l.filter((n) => n.kind === "text" && n.x < m.x && /[A-Za-z0-9]/.test(n.label)).sort((a, b) => b.x - a.x)[0];
      return { name: name?.label || "", minus: m, plus, value: v ? +v.label : null, y: m.y };
    }).filter((m) => m.plus && m.value != null).sort((a, b) => a.y - b.y);
    const totals = s.nodes.filter((n) => n.kind === "text" && /^Total\s*:?(\s*\d+)?$/i.test(n.label)).sort((a, b) => a.y - b.y).map((t) => {
      if (/\d/.test(t.label)) return { y: t.y, value: num(t.label) };
      const v = s.nodes.filter((n) => n.kind === "text" && n !== t && /^\(?\d+\)?\d*$/.test(n.label) && n.y >= t.y - 6 && n.y <= t.y + t.h + 34 && Math.abs(n.x - t.x) < 90).sort((a, b) => Math.abs(a.y - t.y) + Math.abs(a.x - t.x) - Math.abs(b.y - t.y) - Math.abs(b.x - t.x))[0];
      return { y: t.y, value: v ? num(v.label) : null };
    });
    // sections: Open Portal sheets repeat boxes + Total + Add to Cart for every offer month
    const perMonth = !months.length && !grades.length;
    const sections = perMonth ? marks.map((m, k) => {
      const from = k ? marks[k - 1].y + 20 : 0, inIt = (n) => n.y > from && n.y <= m.y + 40;
      const bx = boxes.filter(inIt), top = bx[0]?.y ?? m.y;
      const head = s.nodes.filter((n) => n.kind === "text" && inIt(n) && n.y < top - 30 && /[A-Za-z]/.test(n.label) && !/digit/i.test(n.label) && n.x < 200).sort((a, b) => b.y - a.y)[0];
      return { name: head?.label || "", boxes: bx, total: totals.find((t) => inIt(t))?.value ?? null, add: adds.find((a) => Math.abs(a.y + a.h / 2 - m.y - m.h / 2) < 34) || null, booked: /^Update/i.test(m.label), mark: m };
    }) : [];
    const first = boxes[0]?.y ?? grades[0]?.y ?? marks[0].y;
    const badge = s.nodes.find((n) => n.kind === "text" && /^\(?\d+\)?\d*$/.test(n.label) && n.x < 150 && n.y < first - 60);
    const min = s.text(/Minimum Booking Required/i);
    // the grade shown with "Grade:" - beside it or under it, never one of the grade buttons
    const g = s.text(/^Grade\s*:/i), inBtn = (n) => grades.some((b) => n.x >= b.x - 1 && n.x <= b.x + b.w && n.y >= b.y - 1 && n.y <= b.y + b.h);
    const gv = g && ((g.label.match(/:\s*(\S{1,3})$/) || [])[1] || s.nodes.filter((n) => n.kind === "text" && isGrade(n.label) && !inBtn(n) && Math.abs(n.x - g.x) < 90 && n.y > g.y - 14 && n.y < g.y + 60).sort((a, b) => Math.abs(a.y - g.y) + Math.abs(a.x - g.x) - Math.abs(b.y - g.y) - Math.abs(b.x - g.x))[0]?.label || "");
    return { code: sheetCode(s), boxes, months, grades, totals, total: totals[0]?.value ?? null, adds, sections, perMonth, badge: badge ? num(badge.label) : 0,
      booked: marks.some((m) => /^Update/i.test(m.label)), min: min ? num(min.label) : 0, grade: g ? gv : null };
  }
  const sheetUp = (s) => { const x = sheetOf(s); return !!x && s.route.settled !== false && (x.boxes.length > 0 || x.grades.length > 0); };
  // the grey page is closed with the phone's Back button, once: what is underneath is all right
  async function closeGrey() { mark("grey page: BACK"); await q().back(); await drawn(2); await rest(900); await soon(shows, 8000); }
  // after a tile was pressed: the sheet opens by itself; when only the product's page shows, press its option
  async function sheetReady(code) {
    let spent = 0, dt = 0, page = 0, blank = 0, tried = 0;
    for (;;) {
      const s = read();
      if (sheetUp(s)) return true;
      const d = s.dialog(); if (d && !PROGRESS.test(d.text)) { const said = await dismiss(s); throw new StepFailed(`the app said: ${short(said, 120)}`); }
      // a grey page instead of the booking sheet: the app hit an error while building it. There is no text on it, often nothing at all
      const sheet = s.route.kind === "sheet", grey = sheet ? s.route.settled && !s.nodes.some((n) => n.kind === "text") : !blind && !s.all.length;
      if (grey && idle() && net() === 0) { blank += dt; if (blank > (sheet ? 4000 : 6000)) { await closeGrey(); return "blank"; } } else blank = 0;
      if (optionPage(s) && idle()) {
        page += dt;
        if (page > 1800) {
          const its = optionItems(s), title = s.nodes.filter((n) => n.kind === "text" && n.y < 110).map((n) => n.label.trim());
          const it = its.find((x) => x.code === code) || its.find((x) => title.includes(x.code)) || its.find((x) => !x.qty) || its[0];
          if (it && tried < 4) { tried++; press(it.btn.id); await drawn(1); page = 0; }
        }
      } else page = 0;
      if (net() === 0) spent += dt;                                   // a page that is still being fetched is not late
      if (spent > 30000) throw new StepFailed(`the booking sheet did not open (screen: ${s.brief()})`);
      dt = await pause(45);
    }
  }
  // the options on a product's own page: code, price and the pieces already booked
  function optionItems(s) {
    const L = s.lists.filter((l) => l.grid && l.count > 0).sort((a, b) => b.cols - a.cols)[0]; if (!L || !optionPage(s)) return [];
    const out = [];
    for (let i = Math.max(0, L.first); i <= L.last; i++) {
      const it = s.item(L.i, i), btn = it.filter((n) => n.kind === "button").sort((a, b) => b.w * b.h - a.w * a.h)[0]; if (!btn) continue;
      const T = it.filter((n) => n.kind === "text"), c = T.find((n) => /[A-Za-z-]/.test(n.label) && !/^MRP/i.test(n.label)) || T.sort((a, b) => b.label.length - a.label.length)[0]; if (!c) continue;
      const q0 = T.find((n) => n !== c && /^\(?\d+\)?\d*$/.test(n.label) && n.y < c.y - 20), g = T.find((n) => isGrade(n.label) && n.y < c.y - 20);
      out.push({ i, code: c.label.trim(), qty: q0 ? num(q0.label) : 0, grade: g?.label || "", btn });
    }
    return out;
  }
  // type size values and see them (and nothing else) in the boxes; a value with more digits switches the app's digit mode
  async function fillBoxes(pick, sizes, pcs) {
    const all = pick(sheetOf(read())); let boxes = all.filter((b) => b.enabled);
    if (!boxes.length) throw new StepFailed(all.length ? `every size of this option is switched off (${all.length} grey boxes)` : "the sheet of this option shows no size box");
    const n = Math.min(sizes, boxes.length), want = (i) => (i < n ? String(pcs) : "");
    const len = String(pcs).length;
    if (boxes[0].max != null && boxes[0].max < len) {
      const b = read().btn(len === 2 ? /^Double Digit$/i : /^Triple Digit$/i); if (b) { press(b.id); await soon((s) => (pick(sheetOf(s) || { boxes: [], sections: [] })[0]?.max ?? 9) >= len, 2000); }
      boxes = pick(sheetOf(read())).filter((x) => x.enabled);
    }
    const right = (b, i) => String(b.value ?? "") === want(i) || (want(i) === "" && +b.value === 0);
    for (let k = 0; k < 4; k++) {
      boxes = pick(sheetOf(read())).filter((x) => x.enabled);
      const bad = boxes.map((b, i) => [b, i]).filter(([b, i]) => !right(b, i)); if (!bad.length) return n;
      for (const [b, i] of bad) q().setText(b.id, want(i));
      await rest(300);
    }
    return n;
  }
  // sets of the first offer month (every other month 0), by the number shown - never by counting presses
  async function setMonths(sets) {
    for (let k = 0; k < 80; k++) {
      const m = sheetOf(read())?.months || []; if (!m.length) return false;
      const bad = m.map((x, i) => [x, i === 0 ? sets : 0]).find(([x, w]) => x.value !== w); if (!bad) return true;
      press((bad[0].value < bad[1] ? bad[0].plus : bad[0].minus).id); await rest(250);
    }
    return true;
  }
  // press Add to cart and see the sheet go. { closed } or what the app said
  async function pressAdd(find) {
    let blank = 0; const t0 = Date.now();
    for (let k = 0; k < 3; k++) {
      const s = read(); if (!sheetOf(s)) return { closed: true };
      const a = find(sheetOf(s)); if (!a) { await wsleep(200); continue; }
      press(a.id); await drawn(1);
      // The app saves first and then closes this page by itself, however long that takes. Pressed a second time meanwhile it
      // would close one page too many - in the end Home itself, which leaves an empty screen. So it is pressed again only
      // after the app sat idle on this page for 8 seconds.
      for (let calm = 0; calm < 8000;) {
        const dt = await pause(45), x = read();
        if (!shows(x)) { if ((blank += dt) > 20000) return { closed: true }; continue; }
        if (x.busy() && Date.now() - t0 < 600000) { calm = 0; continue; }
        if (x.dialog()) { const said = x.dialog().text; await dismiss(); return { said }; }
        if (!sheetOf(x)) { await drawn(1); return { closed: true }; }
        calm = net() > 0 ? 0 : calm + dt;
      }
    }
    return { stuck: true };
  }
  // book the option whose sheet is open. Returns { code, pcs, sizes } or { skip: why }
  async function bookSheet(sizes, pcs, sets, done, mem) {
    // what was typed, and that the app took the Add: whatever the screens do afterwards, this option counts as booked
    const typed = (code, pcs) => { if (mem) (mem.typed ||= {})[code] = pcs; }, added = (r) => { if (mem) mem.added = r; return r; };
    let sh = sheetOf(read()); const code = sh.code;
    if (done && done.has(code)) return { code, skip: "already handled in this test" };
    if (sh.badge > 0 || sh.booked || sh.months.some((m) => m.value > 0)) return { code, skip: "in the cart", inCart: true, qty: sh.badge };
    let n, want, note = "";
    if (sh.perMonth) {
      // Open Portal: the first month's own boxes, Total and Add to Cart. The app fills every month with the sizes last typed
      // for that month, and Add to Cart on one month sends all of them to the server (the cart counts only that month):
      // the other months are emptied first, as a careful person would do
      const others = (x) => (x?.sections || []).slice(1).flatMap((m) => (m.booked ? [] : m.boxes.filter((b) => b.enabled && +b.value > 0)));
      for (let k = 0; k < 5; k++) { const extra = others(sheetOf(read())); if (!extra.length) break; for (const b of extra) q().setText(b.id, ""); await rest(300); }
      const sec = (x) => x?.sections[0]?.boxes || [];
      const cnt = Math.min(sizes, sec(sh).filter((b) => b.enabled).length) || 1;
      let each = pcs; if (sh.min > cnt * pcs) { each = Math.ceil(sh.min / cnt); note = `needs at least ${sh.min} pcs`; }
      n = await fillBoxes(sec, sizes, each); want = n * each;
      const ok = await soon((s) => sheetOf(s)?.sections[0]?.total === want, 3000); sh = sheetOf(read());
      if (!ok) return { code, skip: `the sheet's Total shows ${sh?.sections[0]?.total}, not ${want}` };
      typed(code, want);
      const r = await pressAdd((x) => x.sections[0]?.add); if (!r.closed) return { code, skip: r.said ? `the app said: ${short(r.said, 90)}` : "Add to Cart did nothing" };
    } else {
      const cnt = Math.min(sizes, sh.boxes.filter((b) => b.enabled).length) || 1;
      let st = sets; if (sh.min > cnt * pcs * sets) { st = Math.ceil(sh.min / (cnt * pcs)); note = `needs at least ${sh.min} pcs`; }
      n = await fillBoxes((x) => x?.boxes || [], sizes, pcs);
      const hasMonth = await setMonths(st); want = n * pcs * (hasMonth ? st : 1);
      const ok = await soon((s) => sheetOf(s)?.total === want, 3000); sh = sheetOf(read());
      if (!ok) return { code, skip: `the sheet's Total shows ${sh?.total}, not ${want}` };
      typed(code, want);
      const r = await pressAdd((x) => x.adds[0]); if (!r.closed) return { code, skip: r.said ? `the app said: ${short(r.said, 90)}` : "Add to cart did nothing" };
    }
    return added({ code, pcs: want, sizes: n, note });
  }
  // back to the brand's grid from wherever the last option left the app
  async function toGrid() {
    for (let k = 0; k < 10; k++) {
      const s = read(); if (gridOf(s)) return true;
      if (!shows(s)) { if (!(await soon(shows, 20000))) return false; continue; }
      if (s.dialog()) { await dismiss(s); continue; }
      if (s.nav().length === 5) return false;                         // fell back to the tabs: the brand must be opened again
      await goBack(); await soon((x) => !!gridOf(x) || x.nav().length === 5 || !!x.dialog(), 1500);
    }
    return !!gridOf(read());
  }
  // Walk a brand's grid tile by tile in its own order - 1st, 2nd, 3rd ... - and never open a tile twice. fn() works on the
  // open sheet and says { ok } or { skip }. Anything unexpected on a tile is noted and the next tile is taken.
  async function walk(brand, count, mem, fn, progress, what = "booked", category = "") {
    let cat = String(category || "").trim(); if (/^(all|any)$/i.test(cat)) cat = "";
    let catNote = "";
    const open = async (name) => {
      const b = await openBrand(name, !!cat); if (!cat) return b;
      const f = await filterBy("Category", cat); if (f.none) { catNote = `${b.name} has no "${cat}" category (it has ${f.none.slice(0, 10).join(", ")}) - all of them were used`; cat = ""; return b; }
      return { ...b, total: 0, label: `${b.name} ${f.value}` };
    };
    let B = await open(brand); const key = B.name, spot = key + (cat ? "|" + cat : ""); mem.pos ||= {}; mem.done ||= new Set();
    const out = [], skipped = [], problems = []; let i = mem.pos[spot] || 0, bad = 0, end = false, lost = 0;
    const tileCode = (label) => (String(label).match(/^(\S*\d\S*-\S+)\s+M(?:S)?RP\b/i) || [])[1] || "";
    const t0 = await tile(i, B.total);
    if (t0.n && tileCode(t0.label) && !mem.cart) {
      mem.cart = new Set((await cartOptionQtys()).map((o) => o.code)); await toTabs(); await open(key);
    }
    while (out.length < count) {
      const t = await tile(i, B.total);
      if (t.lost) { if (++lost > 6) throw new StepFailed(`the ${key} products did not come back (screen: ${read().brief()})`); await toTabs(); await open(key); continue; }
      if (t.end) { end = true; break; }
      const known = tileCode(t.label); if (known && (mem.cart?.has(known) || mem.done.has(known))) { skipped.push({ code: known, skip: "in the cart", inCart: true }); i++; mem.pos[spot] = i; continue; }
      let r; mem.added = null;
      try {
        press(tileBtn(read(), t.li, i)?.id ?? t.n.id);
        const up = await sheetReady("");
        r = up === "blank" ? { skip: "opens an empty booking sheet (the app hit an error)", app: true } : await fn(t);
      } catch (e) { r = mem.added ? { ...mem.added, unsure: short(e.message || e, 110) } : { skip: short(e.message || e, 110) }; }
      i++; mem.pos[spot] = i; lost = 0;
      if (r.code) mem.done.add(r.code);
      if (r.skip) {
        if (r.inCart || /already handled/.test(r.skip)) skipped.push(r); else { problems.push({ ...r, code: r.code || t.label }); bad++; }
        if (bad >= 12) throw new StepFailed(`12 options in a row could not be ${what} - last: ${problems.slice(-3).map((p) => `${p.code}: ${p.skip}`).join(" | ")}`);
      } else { bad = 0; out.push(r); if (progress) progress(`${out.length} of ${count} options ${what}`); }
      if (!(await toGrid())) { await toTabs(); await open(key); }
    }
    return { brand: B.label || key, total: B.total, note: [B.note, catNote].filter(Boolean).join(" · "), out, skipped, problems, end };
  }
  // the brand page's Filter: tick a value of a facet (Category, Fit ...) and apply it. Returns { value } or { none: [values] }
  async function filterBy(facet, value) {
    const onPage = (s) => !!s.btn(/^Apply Filters?$/i);
    await act((s) => (gridOf(s) ? s.nodes.filter((n) => n.kind === "button" && n.y < 110 && n.x > 300 && !/[A-Za-z0-9]/.test(n.label)).sort((a, b) => b.x - a.x)[0] : null), onPage, "the filter page", { wait: 3000 });
    await rest(800);
    // what an earlier filter ticked is still ticked here: Clear All first, then only this value
    const c = await soon((s) => s.btn(/^Clear All$/i), 4000); if (c) { press(c.id); await rest(1000); await soon((s) => s.nodes.some((n) => n.checked != null) && !s.nodes.some((n) => n.checked), 6000); }
    if (value == null) { await act((s) => s.btn(/^Apply Filters?$/i), (s) => !onPage(s), "Apply Filters", { wait: 4000 }); await soon((s) => gridOf(s) || s.has(/No (core )?products found/i), 8000); await rest(1000); return { value: null }; }
    const f = read().btn(new RegExp("^" + facet + "$", "i")); if (f) { press(f.id); await rest(600); }
    const vals = () => { const s = read(); return s.lists.find((l) => !l.grid && s.nodes.some((n) => n.list === l.i && n.checked != null)) || null; };
    const seen = []; let hit = null; const want = String(value).trim().toLowerCase();
    const nameOf = (it) => (it.find((n) => n.kind === "text" && /[A-Za-z]/.test(n.label)) || it.find((n) => n.kind === "text") || {}).label || "";
    for (let i = 0; i < (vals()?.count || 0); i++) {
      const L = vals(); if (!read().item(L.i, i).length) { q().showItem(L.i, i); await rest(250); }
      const t = nameOf(read().item(vals().i, i)).trim(); if (t) seen.push({ i, t });
    }
    hit = seen.find((x) => x.t.toLowerCase() === want) || seen.find((x) => x.t.toLowerCase().includes(want)) || seen.find((x) => want.includes(x.t.toLowerCase()));
    if (!hit) { await goBack(); return { none: seen.map((x) => x.t) }; }
    const box = (s) => { const L = s.lists.find((l) => !l.grid && s.nodes.some((n) => n.list === l.i && n.checked != null)); if (!L) return null; const c = s.item(L.i, hit.i).find((n) => n.checked != null); if (!c) q().showItem(L.i, hit.i); return c || null; };
    if (!box(read())?.checked) await act(box, (s) => !!box(s)?.checked, `the ${hit.t} tick box`, { wait: 1500 });
    await act((s) => s.btn(/^Apply Filters?$/i), (s) => !onPage(s), "Apply Filters", { wait: 4000 });
    await soon((s) => gridOf(s) || s.has(/No (core )?products found/i), 8000); await rest(1200);
    return { value: hit.t };
  }
  // what a product's own page says about it: "Category" -> "Mens-Tops" (label on the left, value on its right)
  const detail = (s, re) => { const l = s.nodes.find((n) => n.kind === "text" && re.test(n.label) && n.x < 150 && n.y > 300); return l ? (s.line(l, 10).filter((n) => n.kind === "text" && n.x > l.x + 40).sort((a, b) => a.x - b.x)[0]?.label || "") : ""; };
  async function openTileAt(i, total) { const t = await tile(i, total); if (!t.n) return null; press(t.n.id); await sheetReady(""); return sheetOf(read()); }
  const closeSheet = async () => { if (read().route.kind === "sheet") { await goBack(); await soon((s) => s.route.kind !== "sheet", 1500); } };
  async function searchBrand(want) {
    const B = await openBrand(want), box = (s) => s.inputs((n) => /search/i.test(n.label))[0] || null;
    if (!box(read())) throw new StepFailed("the brand page has no search box");
    // the box finds what a tile says: the product's name (normal booking) or its option code (Open Portal)
    const named = (s, li, i) => (s.item(li, i).find((n) => n.kind === "text" && /[A-Za-z]/.test(n.label) && !/^MS?RP\b/i.test(n.label)) || {}).label || "";
    let t = await tile(3, B.total); if (!t.n) t = await tile(0, B.total);
    const term = t.n ? named(read(), t.li, t.i).trim() : ""; if (!term) throw new StepFailed(`no ${B.name} product to search for`);
    const before = gridOf(read())?.count || 0, has = (x) => x.toLowerCase().includes(term.toLowerCase());
    q().setText(box(read()).id, term);
    const g = await soon((s) => { const y = gridOf(s); return y && y.first === 0 && has(named(s, y.i, 0)) && (y.count !== before || y.count >= B.total) ? y : null; }, 10000);
    if (!g) throw new StepFailed(`searching "${term}" shows ${gridOf(read()) ? "other products" : "no product"}`);
    await rest(1000);
    const s = read(), y = gridOf(s), names = []; for (let i = Math.max(0, y.first); i <= y.last; i++) { const n = named(s, y.i, i); if (n) names.push(n); }
    const wrong = names.filter((n) => !has(n)); if (wrong.length) throw new StepFailed(`searching "${term}" also shows ${wrong.slice(0, 3).join(", ")}`);
    q().setText(box(read()).id, ""); await soon((x) => (gridOf(x)?.count || 0) >= Math.min(before, 10), 8000);
    const after = gridOf(read())?.count || 0; if (after < Math.min(before, 10)) throw new StepFailed("clearing the search did not bring the products back");
    await toTabs();
    return { term, results: y.count, note: `searched "${term}": ${y.count} product(s), all match · cleared: the products are back` };
  }
  async function filterBrand(want) {
    const B = await openBrand(want), brandOf = [];
    for (const i of [0, 7]) { const sh = await openTileAt(i, B.total); if (!sh) continue; await closeSheet(); const v = detail(read(), /^(Brand|Mens\/Womens)$/i); if (v) brandOf.push(v); await toGrid(); }
    const wrong = brandOf.find((v) => v.toLowerCase() !== B.name.toLowerCase()); if (wrong) throw new StepFailed(`a product under ${B.name} says its brand is ${wrong}`);
    const none = await filterBy("Category", "\u0000"), cat = (none.none || [])[0]; let part = "";
    if (cat) {
      await filterBy("Category", cat); const got = [];
      for (const i of [0, 3]) { const sh = await openTileAt(i, null).catch(() => null); if (!sh) continue; await closeSheet(); const v = detail(read(), /^Category$/i); if (v) got.push(v); await toGrid(); }
      const bad = got.find((v) => v.toLowerCase() !== cat.toLowerCase()); if (bad) throw new StepFailed(`filtered by ${cat}, a product of ${bad} shows`);
      part = ` · filtered by category ${cat}: only ${cat} shows`;
    }
    await toTabs();
    return { brand: B.name, total: B.total, note: `${B.name}: ${B.total} options, the products opened all belong to it${part}` };
  }

  // the option whose sheet is open is booked; afterwards the product's page must show its pieces (as a person would look)
  async function bookOpen({ sizes, pcs, sets }, mem) {
      const r = await bookSheet(sizes, pcs, sets, mem.done, mem);
      if (r.skip) return r;
      const all = (mem.overall ||= {}); let key = "", qty = null;       // each product's own "Overall qty", as last read
      const seen = await soon((s) => {
        if (gridOf(s)) return { grid: true };
        const its = optionItems(s), it = its.find((x) => x.code === r.code), o = s.text(/^Overall qty\s*:?\s*[\d,]+$/i);
        key = its[0]?.code || ""; qty = o ? num(o.label.replace(/^\D+/, "")) : null;
        if (it) return it.qty > 0 ? it : null;
        // a product with many options lists only the first dozen: its "Overall qty" must have grown by these pieces
        if (!key || qty == null) return null;
        return (all[key] == null ? qty >= r.pcs : qty === all[key] + r.pcs) ? { overall: qty } : null;
      }, 4000);
      if (key && qty != null) all[key] = qty; else if (key && all[key] != null) all[key] += r.pcs;
      if (!seen) return { ...r, unsure: "the app did not show its pieces" };
      if (seen.qty != null && seen.qty !== r.pcs) return { ...r, odd: seen.qty };
      return r;
  }
  // Book `count` options of a brand, tile by tile
  async function bookMany({ brand, category, options, sizes, pcs, sets }, mem, progress) {
    const one = () => bookOpen({ sizes, pcs, sets }, mem);
    const R = await walk(brand, options, mem, one, progress, "booked", category);
    // An option whose pieces the app did not show after "Add to cart": the cart's own list says whether it is in. One that
    // is not in is replaced by the next option of the brand.
    for (let round = 0; round < 5; round++) {
      const open = R.out.filter((x) => x.unsure); if (!open.length) break;
      if (progress) progress(`looking in the cart for ${short(open.map((x) => x.code).join(", "), 90)}`);
      const rows = await cartOptionQtys(), missing = [];
      for (const x of open) {
        const c = rows.find((o) => o.code === x.code);
        if (!c) { missing.push(x); continue; }
        if (c.qty != null && c.qty !== x.pcs) x.odd = c.qty;
        x.late = x.unsure; delete x.unsure;
      }
      R.out = R.out.filter((x) => !missing.includes(x));
      for (const x of missing) { R.problems.push({ code: x.code, skip: "was not in the cart after Add to cart" }); if (mem.typed) delete mem.typed[x.code]; }
      if (!missing.length) break;
      const M = await walk(brand, missing.length, mem, one, progress, "booked", category);
      R.out.push(...M.out); R.skipped.push(...M.skipped); R.problems.push(...M.problems); R.end = M.end;
      if (!M.out.length) break;
    }
    return R;
  }

  // ---------- scanning: the camera sees the codes of the test (tag-scan.js) ----------
  // list = [{ option, qr }]. One by one with the scan button of the bottom bar: the option's page and its sheet open by themselves
  async function scanBook(list, count, how, tags, mem, progress) {
    mem.done ||= new Set(); const out = (mem.out = []), problems = (mem.bad = []); let bad = 0;   // also there for whoever goes on after a crash
    for (const c of list) {
      if (out.length >= count) break; let r; mem.added = null;
      try {
        await toTabs(); await rest(300); if (!(await soon((s) => s.nav().length === 5, 5000))) await toTabs();
        tags.show(c.qr);
        await act((s) => s.nav()[2] || null, (s) => (shows(s) && s.nav().length !== 5) || !!s.dialog(), "the scan button", { wait: 8000 });
        const up = await sheetReady(c.option);
        r = up === "blank" ? { code: c.option, skip: "opens an empty booking sheet (the app hit an error)" } : await bookOpen(how, mem);
      } catch (e) { r = mem.added ? { ...mem.added, unsure: short(e.message || e, 110) } : { code: c.option, skip: short(e.message || e, 110) }; if (/tablet does not answer|app is closed|closed by itself/.test(r.skip || r.unsure || "")) { if (mem.added) { out.push(mem.added); mem.done.add(c.option); mem.done.add(mem.added.code); } throw e; } }
      mem.done.add(c.option); if (r.code) mem.done.add(r.code);
      if (r.skip) { if (r.inCart || /already handled/.test(r.skip)) continue; problems.push({ ...r, code: r.code || c.option }); if (++bad >= 12) throw new StepFailed(`12 options in a row could not be scanned and booked - last: ${problems.slice(-3).map((p) => `${p.code}: ${p.skip}`).join(" | ")}`); continue; }
      bad = 0; out.push(r); if (progress) progress(out.length);
    }
    await toTabs(); return { out, problems };
  }
  // Home > Scan Multiple QR Code: up to 30 codes one after the other, one sheet for all of them, Save. The options of a group have
  // the same sizes, so each of them gets what is typed
  async function scanGroup(group, { sizes, pcs, sets }, tags, mem) {
    await toTabs(); await goTab(0); await rest(500);
    await act((s) => s.btn(/Multiple QR/i), (s) => !!s.btn(/SCAN PRODUCTS/i), "Scan Multiple QR Code", { wait: 4000 });
    const ask = (s) => { const x = s.dialog(); return x && x.buttons.length && !(PROGRESS.test(x.text) && x.text.length < 80) ? x : null; };
    let left = group.slice(), seen = 0; const no = [];
    tags.show(...left.map((c) => c.qr));
    await act((s) => s.btn(/SCAN PRODUCTS/i), (s) => !!ask(s) || !s.btn(/SCAN PRODUCTS/i), "SCAN PRODUCTS", { wait: 9000 });
    while (left.length) {
      const g = await soon((s) => ask(s), 30000); if (!g) throw new StepFailed(`after ${seen} scans the app asks nothing (screen: ${read().brief()})`);
      const c = left.shift(), more = /scan more/i.test(g.text); if (more) seen++; else no.push(`${c.option}: ${short(g.text, 60)}`);
      const b = more ? g.buttons.find((x) => (left.length ? /^yes$/i : /^no$/i).test(x.label)) : g.buttons.find((x) => /^(cancel|ok|no)$/i.test(x.label)) || g.buttons[0];
      press(b.id); await soon((s) => !s.dialog() || s.dialog().text !== g.text, 6000);
      // a code the app does not take ends the row of scans: the next ones go on with "Rescan"
      if (!more && left.length) { tags.show(...left.map((x) => x.qr)); await act((s) => (seen ? s.btn(/^Rescan$/i) : s.btn(/SCAN PRODUCTS/i)), (s) => !!ask(s), seen ? "Rescan" : "SCAN PRODUCTS", { wait: 9000 }); }
      else if (more && left.length) await soon((s) => !!ask(s), 30000);
    }
    await rest(700); if (!seen) { await toTabs(); return { seen: 0, no }; }
    await act((s) => s.btn(/^(Book Now|Edit)$/i), (s) => !!sheetOf(s) && sheetOf(s).boxes.length > 0, "Book Now", { wait: 4000 }); await rest(600);
    const n = await fillBoxes((x) => x?.boxes || [], sizes, pcs), months = (sheetOf(read())?.months || []).length > 0; if (months) await setMonths(sets);
    await rest(300); const r = await pressAdd((x) => x.adds[0]); if (!r.closed) throw new StepFailed(r.said ? `the app said: ${short(r.said, 120)}` : "Add to cart did nothing on the sheet for all scanned options");
    await rest(700); const save = await soon((s) => s.btn(/^Save$/i), 8000); if (!save) throw new StepFailed(`the page of the scanned options has no Save (screen: ${read().brief()})`);
    press(save.id); await soon((s) => s.dialog() || !s.btn(/^Save$/i), 20000); await rest(900); const d = read().dialog(); if (d) await dismiss();
    await toTabs(); return { seen, no, each: n * pcs * (months ? sets : 1) };
  }

  // ---------- SAVE - sign - Submit - Logout ----------
  const pad = (s) => { const c = s.btn(/^Clear$/), u = s.btn(/^Submit$/); return c && u ? { clear: c, submit: u } : null; };
  const submitted = (s) => s.has(/submitted\s+successfully/i);
  async function sign() {
    const s = read(), p = pad(s), W = Win().innerWidth;
    const top = Math.max(120, ...s.nodes.filter((n) => n.kind === "text" && n.y < p.clear.y - 200).map((n) => n.y + n.h)) + 20, bot = Math.min(p.clear.y - 25, H() * 0.66), h = Math.max(60, bot - top);
    await old.stroke(W * 0.25, top + h * 0.25, W * 0.6, top + h * 0.7);
    await old.stroke(W * 0.3, top + h * 0.7, W * 0.7, top + h * 0.2);
    await rest(400);
  }
  async function confirmOrder(progress) {
    if (!byId()) return old.confirmOrder();
    const notes = [], SAVE = /^(SAVE|CONFIRM ORDER)$/i; let how = "SAVE";
    await goTab(4);
    how = (await until((s) => s.btn(SAVE), 15000, "the cart's SAVE button")).label;
    for (let turn = 0; turn < 5; turn++) {
      if (!pad(read()) && !submitted(read())) {
        await goTab(4);
        await act((s) => s.btn(SAVE), (s) => !!pad(s) || submitted(s) || !!s.dialog(), how, { wait: 8000, appear: 30000 });
        const d = read().dialog();
        if (d && !PROGRESS.test(d.text)) {
          await dismiss();
          if (/minimum order quantity/i.test(d.text)) throw new StepFailed(`${how}: the app said ${short(d.text, 220)}`);
          notes.push(`${how}: "${short(d.text, 90)}"`); await wsleep(3000); continue;
        }
      }
      if (submitted(read())) break;
      await rest(800); await sign();
      if (progress) progress("submitting - waiting for the app's answer");
      // the app saves the whole cart now, then confirms: wait for its answer, however long the server takes
      const t0 = Date.now(); let said = "";
      await act((s) => pad(s)?.submit, (s) => { if (submitted(s)) return true; const d = s.dialog(); if (d && !(PROGRESS.test(d.text) && d.text.length < 80)) { said = d.text; return true; } return false; }, "Submit", { tries: 5, wait: 10000 });
      if (submitted(read())) return { how, seconds: Math.round((Date.now() - t0) / 1000), notes };
      const d = read().dialog();
      if (d && /must ?buy/i.test(d.text)) { const b = d.buttons.find((n) => /bypass/i.test(n.label)); if (b) { press(b.id); if (await soon((s) => submitted(s) || (s.dialog() && !PROGRESS.test(s.dialog().text)), 1800000)) { if (submitted(read())) return { how, seconds: Math.round((Date.now() - t0) / 1000), notes: [...notes, "MustBuy: bypassed"] }; } continue; } }
      await dismiss();
      if (/no signature/i.test(said)) { const p = pad(read()); if (p) { press(p.clear.id); await rest(300); } continue; }
      // the app's own error (a server error, unsynced lines): it says to try again, so press Submit again like a person
      notes.push(`Submit ${turn + 1}: the app said "${short(said, 140)}"`);
      if (turn >= 4) break;
      await wsleep(5000);
    }
    if (submitted(read())) return { how, seconds: null, notes };
    throw new StepFailed(`the order was not submitted after ${notes.length} tries - ${short(notes.slice(-2).join(" · "), 230)}`);
  }
  async function logoutAfterSubmit() {
    if (!byId()) return old.logoutAfterSubmit();
    await until((s) => s.btn(/^Logout$/i), 1800000, "the Logout button");
    await act((s) => s.btn(/^Logout$/i), (s) => loggedOut(s), "Logout", { tries: 5, wait: 12000, appear: 60000 });
  }

  // ---------- different sizes, pieces and offer months ----------
  // Option number k of a test: 1 to 4 sizes with their own pieces, in 1 to 3 offer months with 1 or 2 sets - the way a buyer
  // fills an order, so that a mixed-up size or month shows. Returns what was typed: { sizes: { L: 3 }, months: { May: 1 } }
  async function mixSheet(k, mem) {
    let sh = sheetOf(read()); const code = sh.code;
    if (sh.badge > 0 || sh.booked || sh.months.some((m) => m.value > 0)) return { code, skip: "in the cart", inCart: true, qty: sh.badge };
    const on = sh.boxes.filter((b) => b.enabled), M = sh.months, sizes = {}, months = {};
    if (!on.length) return { code, skip: "every size of this option is switched off" };
    const n = 1 + (k % Math.min(4, on.length)), mn = Math.min(M.length, 1 + (k % 3));
    for (let j = 0; j < n; j++) sizes[on[(k + j) % on.length].label] = 1 + ((k * 5 + j * 3) % 9);
    for (let j = 0; j < mn; j++) months[M[(k + j) % M.length].name] = 1 + ((k + j) % 2);
    for (let t = 0; t < 5; t++) {
      const bad = (sheetOf(read())?.boxes || []).filter((b) => b.enabled && (+b.value || 0) !== (sizes[b.label] || 0)); if (!bad.length) break;
      for (const b of bad) q().setText(b.id, sizes[b.label] ? String(sizes[b.label]) : ""); await rest(250);
    }
    for (let t = 0; t < 60; t++) {
      const bad = (sheetOf(read())?.months || []).find((m) => m.value !== (months[m.name] || 0)); if (!bad) break;
      press((bad.value < (months[bad.name] || 0) ? bad.plus : bad.minus).id); await rest(200);
    }
    const sum = (o) => Object.values(o).reduce((x, v) => x + v, 0), want = sum(sizes) * (mn ? sum(months) : 1);
    const ok = await soon((s) => sheetOf(s)?.total === want, 3000); sh = sheetOf(read());
    if (!ok) return { code, skip: `the sheet's Total shows ${sh?.total}, not ${want}` };
    (mem.typed ||= {})[code] = want;
    const r = await pressAdd((x) => x.adds[0]); if (!r.closed) return { code, skip: r.said ? `the app said: ${short(r.said, 90)}` : "Add to cart did nothing" };
    return (mem.added = { code, pcs: want, typed: { sizes, months } });
  }
  async function mixMany({ brand, category, options }, mem, progress) {
    mem.mixNo ||= 0;
    return walk(brand, options, mem, async () => { const r = await mixSheet(mem.mixNo, mem); if (!r.skip) mem.mixNo++; return r; }, progress, "booked", category);
  }

  // ---------- one option by its code: Home > Search by product code > its row > the booking sheet ----------
  async function openOption(code) {
    await toTabs(); await goTab(0);
    await act((s) => s.btn(/^Search by product code/i), (s) => s.inputs().length > 0 && s.nav().length !== 5, "the search page", { wait: 3000 });
    const f = await until((s) => s.inputs()[0] || null, 6000, "the search box");
    q().setText(f.id, code); await drawn(2);
    const row = await soon((s) => s.btn(new RegExp("OP:\\s*" + code.replace(/[^\w-]/g, ".") + "\\b", "i")), 6000); if (!row) return false;
    press(row.id); await drawn(1); return true;
  }

  // ---------- several retailers in one app (menu > Add Retailers) ----------
  const addPage = (s) => s.has(/^\+\s*Add Retailer$/i);
  async function openRetailers() {
    if (addPage(read())) return;
    await openMenu(); await act((s) => s.btn(/^Add Retailers$/i), addPage, "Add Retailers", { wait: 3000 }); await rest(1200);
  }
  const homeArrow = async () => { await act((s) => s.nodes.filter((n) => n.kind === "button" && n.y < 130 && n.x < 60).sort((a, b) => a.x - b.x)[0], (s) => s.nav().length === 5, "the back arrow", { wait: 3000 }); await rest(800); };
  // the cards of that page: every retailer of this phone with its Total Quantity
  async function retailerCards() {
    await openRetailers();
    const L = () => read().lists.find((l) => !l.grid && l.count > 0), out = [];
    for (let i = 0; i < (L()?.count || 0); i++) {
      if (!read().item(L().i, i).length && i > (L().last ?? 0)) { q().showItem(L().i, i); await rest(400); }
      if (!read().item(L().i, i).some((n) => n.kind === "text")) continue;          // the gap between two cards
      await soon((s) => s.item(L()?.i, i).some((n) => /Total Quantity/i.test(n.label)), 10000);
      const it = read().item(L().i, i), T = it.filter((n) => n.kind === "text").map((n) => n.label.trim());
      out.push({ i, code: T.find((t) => /^[A-Z0-9]{3,12}$/i.test(t) && /\d/.test(t)) || "", name: T.find((t) => /[A-Za-z]{3}/.test(t) && !/Total Quantity|Save and Exit/i.test(t)) || "", qty: num(T.find((t) => /Total Quantity/i.test(t))) });
    }
    return out;
  }
  // tap a retailer's card: the app then shows that retailer's cart and reports
  async function switchRetailer(code) {
    const card = (await retailerCards()).find((c) => c.code === String(code)); if (!card) throw new StepFailed(`${code} is not one of the app's retailers`);
    const L = read().lists.find((l) => !l.grid && l.count > 0);
    if (!read().item(L.i, card.i).length) { q().showItem(L.i, card.i); await rest(400); }
    const n = read().item(L.i, card.i).filter((x) => x.kind === "button" && x.label.includes(String(code))).sort((a, b) => b.w * b.h - a.w * a.h)[0]; if (!n) throw new StepFailed(`${code}'s card cannot be tapped`);   // the card itself, never its "Save and Exit"
    press(n.id); await rest(1000); await homeArrow();
    if (!read().has(new RegExp("^" + code + "$"))) await goTab(0);
  }
  async function addRetailer(code, pw) {
    await openRetailers();
    await act((s) => s.btn(/^\+\s*Add Retailer$/i), (s) => loginPage(s), "+ Add Retailer", { wait: 4000 });
    const good = (s) => /logged in successfully/i.test(`${s.dialog()?.text || ""} ${s.toast}`);
    for (let t = 0; t < 4; t++) {
      for (let k = 0, held = 0; k < 60 && held < 2; k++) {
        const l = read().inputs().sort((x, y) => x.y - y.y), c = l.find((n) => /code/i.test(n.label)) || l[0], p = l.find((n) => /password/i.test(n.label)) || l[1];
        if (!c || !p) { await pause(200); continue; }
        if (c.value === String(code) && p.value === String(pw)) { held++; await drawn(1); continue; }
        held = 0; q().setText(c.id, String(code)); q().setText(p.id, String(pw)); await drawn(1); await pause(120);
      }
      const n = read().btn(/^log ?in$/i); if (n) press(n.id);
      let said = ""; await drawn(1);
      await soon((s) => { if (good(s)) return true; const d = s.dialog(); if (d && !(PROGRESS.test(d.text) && d.text.length < 80)) { said = d.text; return true; } return s.nav().length === 5 && !s.busy(); }, 90000);
      if (good(read()) || (!said && read().nav().length === 5)) { if (read().dialog()) await dismiss(); await rest(1500); return; }
      await dismiss();
      if (!/No Internet|timed? ?out|try again|something went wrong|server|5\d\d|connection/i.test(said)) throw new StepFailed(`adding ${code}: the app said ${short(said, 160)}`);
      await wsleep(2500);
    }
    throw new StepFailed(`${code} could not be added to the app (screen: ${read().brief()})`);
  }
  // the booking sheet with a column per retailer: { codes, sizes: [{ size, boxes }], totals, months: [{ name, cells: [{ value, plus, minus }] }], add }
  function multiSheet(s) {
    const add = s.btn(ADD), t = add && s.tables().find((x) => x.rows.filter((r) => (r.inputs || []).filter(Boolean).length > 1).length); if (!t) return null;
    const col = (r, c) => r.inputs?.[c] || null, cols = Math.max(...t.rows.map((r) => (r.inputs || []).length));
    const codes = []; for (let c = 1; c < cols; c++) codes.push((String(t.rows[0]?.cells[c] || "").match(/\b(?=[A-Z]*\d)[A-Z0-9]{3,12}\b/i) || [""])[0]);
    const sizes = t.rows.filter((r) => (r.inputs || []).filter(Boolean).length).map((r) => ({ size: String(r.cells[0] || "").trim(), boxes: codes.map((_, j) => col(r, j + 1)) }));
    const tot = t.rows.find((r) => /^Total$/i.test(String(r.cells[0] || "").trim())), low = Math.max(...s.nodes.filter((n) => n.table === t.table).map((n) => n.y + n.h));
    const cx = (n) => n.x + n.w / 2, cy = (n) => n.y + n.h / 2, T = s.nodes.filter((n) => n.kind === "text" && n.table == null && n.y > low - 4), B = s.nodes.filter((n) => n.kind === "button" && n.table == null && n.y > low - 40 && !/[A-Za-z0-9]/.test(n.label));
    const near = (v, up) => B.filter((b) => Math.abs(cx(b) - cx(v)) < 16 && (up ? cy(b) < cy(v) - 4 : cy(b) > cy(v) + 4) && Math.abs(cy(b) - cy(v)) < 70).sort((a, b) => Math.abs(cy(a) - cy(v)) - Math.abs(cy(b) - cy(v)))[0] || null;
    const months = T.filter((n) => n.x < 70 && /^[A-Za-z][A-Za-z0-9 .'-]{2,}$/.test(n.label.trim())).map((m) => ({ name: m.label.trim(), cells: T.filter((v) => /^\d+$/.test(v.label) && v.x > m.x + 24 && Math.abs(cy(v) - cy(m)) < 34).sort((a, b) => a.x - b.x).map((v) => ({ value: +v.label, plus: near(v, true), minus: near(v, false) })) })).filter((m) => m.cells.length === codes.length);
    return { codes, sizes, totals: codes.map((_, j) => num(tot?.cells[j + 1])), months, add };
  }
  // book options for all retailers of the phone, each with its own sizes, pieces and offer months: planOf(option no, retailer
  // no, sizes, months) -> { sizes, months } (both empty = this retailer leaves the option out). mem.multi[code][option] = what was typed
  async function multiMany(options, want, planOf, mem, progress) {
    mem.multi ||= {}; const out = [], problems = []; let bad = 0;
    for (const opt of options) {
      if (out.length >= want) break;
      try {
        if (!(await openOption(opt))) { problems.push({ code: opt, skip: "the app's search does not find it" }); continue; }
        const up = await soon((s) => multiSheet(s) || (s.dialog() && !PROGRESS.test(s.dialog().text) ? "said" : null), 12000);
        if (!up || up === "said") { const said = read().dialog()?.text || ""; if (said) await dismiss(); throw new StepFailed(said ? `the app said: ${short(said, 90)}` : "the booking sheet for all retailers did not open"); }
        await rest(500);
        let m = multiSheet(read()); const k = out.length, on = m.sizes.filter((z) => z.boxes.every((b) => b && b.enabled)).map((z) => z.size), plan = m.codes.map((_, j) => planOf(k, j, on, m.months.map((x) => x.name)));
        for (let t = 0; t < 5; t++) {
          m = multiSheet(read()); const wrong = m.sizes.flatMap((z) => z.boxes.map((b, j) => [b, plan[j].sizes[z.size] || 0])).filter(([b, v]) => b && b.enabled && (+b.value || 0) !== v); if (!wrong.length) break;
          for (const [b, v] of wrong) q().setText(b.id, v ? String(v) : ""); await rest(300);
        }
        for (let t = 0; t < 8; t++) {
          m = multiSheet(read()); let n = 0;
          for (const x of m.months) x.cells.forEach((c, j) => { const v = plan[j].months[x.name] || 0; for (let p = c.value; p < v && c.plus; p++) { q().press(c.plus.id); n++; } for (let p = c.value; p > v && c.minus; p--) { q().press(c.minus.id); n++; } });
          if (!n) break; await rest(350);
        }
        const sum = (o) => Object.values(o).reduce((x, v) => x + v, 0), T = plan.map((p) => sum(p.sizes) * sum(p.months));
        const ok = await soon((s) => { const x = multiSheet(s); return x && T.every((v, j) => x.totals[j] === v); }, 3000); m = multiSheet(read());
        if (!ok) throw new StepFailed(`the sheet's Total row shows ${m?.totals.join(", ")}, not ${T.join(", ")}`);
        press(m.add.id); await drawn(1);
        if (!(await soon((s) => !multiSheet(s), 20000))) throw new StepFailed("Add to cart did nothing");
        await rest(500); if (read().dialog()) { const said = read().dialog().text; await dismiss(); throw new StepFailed(`the app said: ${short(said, 90)}`); }
        m.codes.forEach((c, j) => { if (T[j]) (mem.multi[c] ||= {})[opt] = plan[j]; });
        out.push({ code: opt, pcs: T.reduce((x, v) => x + v, 0), each: T }); bad = 0; if (progress) progress(`${out.length} of ${want} options booked for ${m.codes.length} retailers`);
      } catch (e) { problems.push({ code: opt, skip: short(e.message || e, 120) }); if (++bad >= 6) throw new StepFailed(`6 options in a row could not be booked for all retailers - last: ${problems.slice(-2).map((p) => `${p.code}: ${p.skip}`).join(" | ")}`); }
    }
    await toTabs(); return { out, problems };
  }

  // ---------- Export cart ----------
  const openMenu = async () => {
    await goTab(0);
    await act((s) => s.nodes.filter((n) => n.kind === "button" && n.y < 150 && n.x < 45 && n.w < 70 && !/[A-Za-z0-9]/.test(n.label)).sort((a, b) => a.y - b.y)[0], (s) => s.has(/^(General Reports|Refresh)$/), "the menu", { wait: 2000 });
    await rest(700);
  };
  // the icon beside the version at the foot of the menu. A phone saves the Excel (in a ZIP) in its Download folder, the web
  // build hands it to the page. Returns { name, bytes }
  async function exportCart() {
    if (!byId()) throw new StepFailed("Export cart needs the current web build of the app");
    const was = Win().__qexport?.at || 0;
    await openMenu();
    const icon = (s) => { const v = s.text(/\d+\.\d+\.\d+\s*-\s*\d{4,}/); return v ? s.nodes.filter((n) => n.kind === "button" && n.x < v.x && Math.abs(n.y + n.h / 2 - v.y - v.h / 2) < 20).sort((a, b) => b.x - a.x)[0] : null; };
    const n = await until(icon, 8000, "the Export cart icon in the menu"); press(n.id);
    let x = null; for (let left = 60000; left > 0 && !x; left -= await pause(150)) x = Win().__qexport?.at > was ? Win().__qexport : null;
    if (!x) throw new StepFailed("Export cart was pressed, but the app made no Excel within a minute");
    await rest(600); await goBack(); await toTabs();
    return { name: x.name, bytes: new Uint8Array(x.bytes) };
  }

  // ---------- rating and RTB ----------
  async function rateMany({ brand, category, options }, mem, progress) {
    mem.rated ||= {}; let n = Object.keys(mem.rated).length;
    return walk(brand, options, mem, async () => {
      const sh = sheetOf(read()), code = sh.code;
      if (!sh.grades.length) throw new StepFailed("no grade buttons - this is not a Rating retailer");
      if (mem.rated[code]) return { code, skip: "already handled in this test" };
      if (sh.grade || sh.booked) return { code, skip: "in the cart", inCart: true };
      const g = sh.grades[n % sh.grades.length].label;
      await act((s) => sheetOf(s)?.grades.find((x) => x.label === g) || null, (s) => sheetOf(s)?.grade === g || sheetOf(s)?.grade == null, `grade ${g}`, { tries: 4, wait: 1500 });
      const r = await pressAdd((x) => x.adds[0]); if (!r.closed) return { code, skip: r.said ? `the app said: ${short(r.said, 90)}` : "Add to cart did nothing" };
      mem.rated[code] = g; n++; return { code, grade: g };
    }, progress, "rated", category);
  }
  // book by grade: the grade fills the sizes from the conversion table, then the sets. conf = { "Brand|Category": { grade: { size: ratio } } }
  // mix = every option in its own offer months (1 to 3 of them, 1 or 2 sets), else all sets in the first month
  async function rtbMany({ brand, options, sets, mix, category }, conf, mem, progress) {
    mem.rtb ||= {}; let n = Object.keys(mem.rtb).length;
    return walk(brand, options, mem, async () => {
      let sh = sheetOf(read()); const code = sh.code;
      if (!sh.grades.length) throw new StepFailed("no grade buttons - this is not an RTB retailer");
      if (mem.rtb[code]) return { code, skip: "already handled in this test" };
      if (sh.badge > 0 || sh.booked || sh.months.some((m) => m.value > 0)) return { code, skip: "in the cart", inCart: true };
      const g = sh.grades[n % sh.grades.length].label;
      press(sh.grades.find((x) => x.label === g).id); await rest(500);
      const months = {}, M = sh.months;
      if (mix && M.length) {
        for (let j = 0; j < Math.min(M.length, 1 + (n % 3)); j++) months[M[(n + j) % M.length].name] = 1 + ((n + j) % 2);
        for (let t = 0; t < 60; t++) { const bad = (sheetOf(read())?.months || []).find((m) => m.value !== (months[m.name] || 0)); if (!bad) break; press((bad.value < (months[bad.name] || 0) ? bad.plus : bad.minus).id); await rest(200); }
        sets = Object.values(months).reduce((a, v) => a + v, 0);
      } else { await setMonths(sets); if (M.length) months[M[0].name] = sets; }
      await rest(300);
      sh = sheetOf(read()); const total = sh?.total || 0;
      // the sizes stand in the sheet (an option can have fewer than its category); its table is the one with the same number at each of them
      const own = Object.fromEntries((sh?.boxes || []).filter((x) => String(x.label).trim()).map((x) => [String(x.label).trim(), num(x.value) || 0])), sum = (t) => Object.values(t).reduce((a, v) => a + v, 0), full = sum(own) > 0 && sum(own) * sets === total;
      const all = Object.entries(conf).filter(([, t]) => t[g]), match = all.find(([, t]) => full && Object.entries(own).every(([z, v]) => (t[g][z] || 0) === v)) || all.find(([, t]) => sum(t[g]) * sets === total);
      if (!total || !match) return { code, skip: "already handled in this test", why: "its category is not in the conversion table" };
      const r = await pressAdd((x) => x.adds[0]); if (!r.closed) return { code, skip: r.said ? `the app said: ${short(r.said, 90)}` : "Add to cart did nothing" };
      mem.rtb[code] = { grade: g, ratios: full ? own : match[1][g], sets, months, qty: total, category: match[0].split("|")[1] };
      n++; return { code, grade: g, pcs: total };
    }, progress, "booked", category);
  }

  // fill the Rating to Qty Conversion table of `count` categories of a brand: row = size, column = grade, then Save
  async function rtbConfigure(brandWord, count, valueOf) {
    if (!byId()) return old.rtbConfigure(brandWord, count, valueOf);
    const HEAD = /^Brand: (.+?) \| Category: (.+)$/, page = (s) => s.has(/^\* ?Fill the size ratio/i);
    const biggest = /^collection$/i.test(String(brandWord)) && !page(read()) ? notMenWomen(await brandList()).map((r) => r.name) : [];
    if (!page(read())) {
      await goTab(0);
      await act((s) => s.nodes.filter((n) => n.kind === "button" && n.y < 150 && n.x < 45 && n.w < 70 && !/[A-Za-z0-9]/.test(n.label)).sort((a, b) => a.y - b.y)[0], (s) => s.has(/^(General Reports|Refresh)$/), "the menu", { wait: 2000 });
      await rest(500);
      if (!read().btn(/^Rating to Qty Conversion$/)) throw new StepFailed('the menu has no "Rating to Qty Conversion" (only RTB retailers have it)');
      await act((s) => s.btn(/^Rating to Qty Conversion$/), page, "Rating to Qty Conversion", { wait: 4000 });
    }
    await rest(1500);
    const L = () => read().lists.find((l) => !l.grid && l.count > 2);
    const heads = [];
    for (let i = 0; i < (L()?.count || 0); i++) {
      if (!read().item(L().i, i).length) { q().showItem(L().i, i); await rest(300); }
      const h = read().item(L().i, i).find((n) => n.kind === "button" && HEAD.test(n.label)); if (h) { const m = h.label.match(HEAD); heads.push({ i, brand: m[1].trim(), category: m[2].trim() }); }
    }
    const names = [...new Set(heads.map((h) => h.brand))];
    let brand = brandMatch(names, brandWord);
    // "Collection" = the biggest brand that is not Men / Women, as in every other test
    if (!brand && /^collection$/i.test(brandWord)) brand = biggest.find((x) => names.includes(x)) || names.filter((x) => !/^(mens?|womens?)\b/i.test(x)).map((x) => [x, heads.filter((h) => h.brand === x).length]).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!brand) throw new StepFailed(`no ${brandWord} categories on the page (brands: ${names.join(", ")})`);
    const mine = heads.filter((h) => h.brand === brand), done = {};
    for (const [ci, h] of mine.slice(0, count).entries()) {
      const li = L().i, tab = (s) => s.tables((n) => n.list === li && n.item === h.i).find((t) => t.rows.some((r) => r.inputs)) || null;
      const head = (s) => { const n = s.item(li, h.i).find((x) => x.kind === "button" && HEAD.test(x.label)); if (!n) q().showItem(li, h.i); return n || null; };
      if (!tab(read())) await act(head, (s) => !!tab(s), h.category, { wait: 2500 });
      await rest(500);
      const table = {};
      for (let k = 0; k < 4; k++) {
        const t = tab(read()); let wrong = 0;
        t.rows.forEach((r, ri) => { if (!ri || !r.inputs) return; const size = r.cells[0];
          r.inputs.forEach((n, c) => { const g = t.head[c]; if (!n || !n.enabled || !isGrade(g)) return; const v = valueOf(g, c - 1, ci); (table[g] ||= {})[size] = v; if (String(n.value) !== String(v)) { q().setText(n.id, String(v)); wrong++; } }); });
        if (!wrong) break; await rest(400);
      }
      if (!Object.keys(table).length) throw new StepFailed(`${h.category}: the table has no boxes to fill`);
      const okMsg = (s) => /saved successfully/i.test(`${s.toast} ${s.route.kind === "dialog" ? s.texts().join(" ") : ""}`);
      await act((s) => s.item(li, h.i).find((n) => n.kind === "button" && /^Save$/.test(n.label)) || null, okMsg, `Save (${h.category})`, { wait: 5000 });
      await soon((s) => s.route.kind !== "dialog", 3500) || await goBack();
      done[`${brand}|${h.category}`] = table;
    }
    return { brand, done, cats: mine.map((h) => h.category) };
  }

  // ---------- Reports ----------
  // a report by the name of the building block -> what this client's app calls it (its settings can rename the field)
  const FIELD = { brand: "Brand", subcategory: "SubCategory", collection: "Collection", offermonth: "OfferMonth", gender: "Gender", fit: "Fit", color: "Color", mrp: "MRP", fabric: "Fabric", adshoot: "AdShoot", mood: "Mood" };
  const reportName = (name) => {
    const w = String(name || "Brand").toLowerCase(), rx = (x) => String(x).trim().replace(/[^\w\s]/g, ".").replace(/\s+/g, "\\s*");
    if (/fit/.test(w) && /size/.test(w)) return /^Size.*\bFit\b/i;
    if (/categ/.test(w) && /size/.test(w)) return /^Size.*\bCateg/i;
    const own = (window.__qHeaders || {})[FIELD[w.replace(/[^a-z]/g, "")]];
    return new RegExp("^(" + [own, name || "Brand"].filter(Boolean).map(rx).join("|") + ")", "i");
  };
  async function openReport(re, name) {
    if (!byId()) return old.openReport(re);
    await goTab(3); await rest(800);
    const L = () => read().lists.find((l) => !l.grid && l.count > 2);
    const all = []; let hit = null;
    for (let i = 0; i < (L()?.count || 0); i++) {
      if (!read().item(L().i, i).length && i > (L().last ?? 0)) { q().showItem(L().i, i); await rest(300); }
      const b = read().item(L().i, i).find((n) => n.kind === "button" && /[A-Za-z]/.test(n.label)); if (!b) continue;
      all.push(b.label); if (re.test(b.label)) { hit = { i, label: b.label }; break; }
    }
    if (!hit && !all.length) throw new StepFailed(`the Reports tab shows no reports (screen: ${read().brief()})`);
    if (!hit) throw noReport(name || String(re), all);
    await act((s) => { const n = s.item(L()?.i, hit.i).find((x) => x.kind === "button" && re.test(x.label)); if (!n && L()) q().showItem(L().i, hit.i); return n || null; },
      (s) => !s.nodes.some((n) => n.kind === "button" && n.list != null && n.item === hit.i && n.label === hit.label) && !(s.nav().length === 5 && SHOWS[3](s)), hit.label, { wait: 4000 });
    await rest(2500); await soon((s) => s.tables().length > 0 || s.has(/no data|no record|nothing/i), 4000);
    return hit.label;
  }
  // every group of the open report with its rows (folded groups are opened, groups below the screen brought up)
  async function reportGroups() {
    const out = []; let s = read();
    const L = s.lists.filter((l) => !l.grid && l.count > 0).sort((a, b) => b.count - a.count)[0];
    const add = (t, name, item) => { const cQ = t.head.findIndex((h) => /^(Total )?(Qty|Quantity)$/i.test(h)), cO = t.head.findIndex((h) => /^(Options?|PC9)$/i.test(h));
      const rows = t.rows.map((r, k) => ({ k, cells: r.cells.map((c) => String(c ?? "").trim()), name: r.cells[0] || "", options: cO >= 0 ? num(r.cells[cO]) : null, qty: cQ >= 0 ? num(r.cells[cQ]) : null })).filter((r) => r.k > 0 && r.name && !/^Total\s*:?$/i.test(r.name));
      out.push({ name, item, head: t.head, rows, qty: cQ >= 0 ? rows.reduce((a, r) => a + r.qty, 0) : null }); };
    if (!L || !s.nodes.some((n) => n.list === L.i)) { for (const t of s.tables()) add(t, "", null); return out; }
    // between two groups there can be an empty line, which counts as an item of the list: then only every second item is a group
    const on = (i) => read().item(L.i, i).length > 0, bring = async (i) => {
      for (let k = 0; !on(i) && k < 2; k++) { q().showItem(L.i, i); await soon(() => on(i), 1200); }
      // groups of very different heights: the list is moved by hand until the group is there
      for (let k = 0; !on(i) && k < 80; k++) { const l = read().lists.find((x) => x.i === L.i); if (!l) break; await q().scrollBy(Math.round(H() * (l.first != null && l.first > i ? -0.5 : 0.5))); await rest(180); }
      await rest(200); return on(i);
    };
    const gap = L.count > 2 && L.count % 2 === 1 && await bring(0) && !on(1) && await bring(2) && !on(1);
    for (let i = 0; i < L.count; i += gap ? 2 : 1) {
      if (!on(i) && !(await bring(i))) { if (gap) throw new StepFailed(`the report's group ${i / 2 + 1} of ${(L.count + 1) / 2} could not be brought on the screen`); continue; }
      s = read(); let it = s.item(L.i, i);
      if (!it.some((n) => n.table != null)) { const h = it.find((n) => n.kind === "button" && n.w > 200); if (!h) continue; press(h.id); await soon((x) => x.item(L.i, i).some((n) => n.table != null), 4000); s = read(); it = s.item(L.i, i); }
      const name = (it.find((n) => n.kind === "text" && n.table == null && /[A-Za-z0-9]/.test(n.label)) || {}).label || "";
      for (const t of s.tables((n) => n.list === L.i && n.item === i)) add(t, name, i);
    }
    return out;
  }
  // ---------- QPS report: one card per scheme in the server's order; opened, it shows the current quantity or value ----------
  async function qpsReport() {
    const L = () => read().lists.find((l) => !l.grid && l.count > 0) || null, STATE = /(\d+) milestones? completed, (\d+) left|Scheme completed|Scheme not unlocked/i;
    const up = await soon((s) => (s.has(STATE) ? "ok" : s.dialog() && !PROGRESS.test(s.dialog().text) ? s.dialog().text : s.text(/failed|error|exception/i)?.label || null), 45000);
    if (up !== "ok") throw new StepFailed(up ? `the QPS report says: ${short(up, 160)}` : `the QPS report shows no scheme (screen: ${read().brief()})`);
    await rest(800);
    const out = [], n = L().count;
    for (let i = 0; i < n; i++) {
      const it = () => read().item(L().i, i), head = () => it().filter((x) => x.kind === "button" && STATE.test(x.label)).sort((a, b) => a.w * a.h - b.w * b.h)[0] || null;
      if (!it().some((x) => x.kind === "text" && STATE.test(x.label))) { q().showItem(L().i, i); await soon(() => it().some((x) => x.kind === "text" && STATE.test(x.label)), 4000); await rest(300); }
      const T = it().filter((x) => x.kind === "text"), st = T.find((x) => STATE.test(x.label)); if (!st) { out.push({ i, name: "", status: "", levels: null, total: null, cur: null }); continue; }
      const name = (T.filter((x) => x !== st && x.y < st.y + 2 && /[A-Za-z0-9]/.test(x.label)).sort((a, b) => b.y - a.y)[0] || {}).label || "", m = st.label.match(STATE);
      const CUR = /^Current (Quantity|Value)\s*:/i, opened = () => it().find((x) => x.kind === "text" && CUR.test(x.label)) || null;
      if (!opened()) { const h = head(); if (h) { press(h.id); await soon(() => !!opened(), 4000); } }
      const c = opened(), cur = c ? parseFloat(c.label.replace(CUR, "").replace(/[₹,\s]/g, "")) : null;
      // the levels stand in a list of their own inside the opened card
      const s = read(), inner = c ? s.nodes.filter((x) => x.list != null && x.list !== L().i && x.y > c.y).sort((a, b) => a.y - b.y)[0] : null;
      const total = m[1] ? +m[1] + +m[2] : inner ? s.lists.find((l) => l.i === inner.list)?.count ?? null : null;
      out.push({ i, name: name.trim(), status: st.label.trim(), total, levels: m[1] ? +m[1] : /not unlocked/i.test(st.label) ? 0 : total, cur, by: c ? c.label.match(CUR)[1] : "" });
      if (c) { const h = head(); if (h) { press(h.id); await soon(() => !opened(), 2500); } }        // closed again: the next card moves up
    }
    return out;
  }

  // ---------- the cart's own list: open an option, give a size more pieces, save ----------
  async function cartEdit(count, add, progress) {
    if (!byId()) throw new StepFailed("editing sizes in the cart needs the current web build of the app");
    await goTab(4); const cats = (await cartBrands()).flatMap((b) => b.rows).filter((r) => r.options > 0), out = [];
    for (const c of cats) {
      if (out.length >= count) break;
      await goTab(4); await openCategory(c);
      const codes = listRows(read()).map((r) => r.code);
      for (const code of codes) {
        if (out.length >= count) break;
        if (listCount(read()) == null) { await toTabs(); await goTab(4); await openCategory(c); }
        await act((s) => listRows(s).find((r) => r.code === code)?.open || null, (s) => !!sheetOf(s) || s.has(/Options \(Tap to book\)/), `open ${code}`, { tries: 3 });
        await sheetReady(code);
        const part = (x) => (x?.perMonth ? x.sections[0] : x), sh = sheetOf(read()), p = part(sh), box = p.boxes.filter((b) => b.enabled);
        if (!box.length) throw new StepFailed(`${code}: its sheet shows no size to edit`);
        const free = box.findIndex((b) => !(+b.value > 0)), at = free >= 0 ? free : 0, was = p.total ?? 0, sets = sh.perMonth ? 1 : sh.months.reduce((a, m) => a + (m.value || 0), 0) || 1;
        const v = (+box[at].value || 0) + add, len = String(v).length;
        if (box[at].max != null && box[at].max < len) { const b = read().btn(len === 2 ? /^Double Digit$/i : /^Triple Digit$/i); if (b) { press(b.id); await rest(600); } }
        for (let k = 0; k < 4; k++) { const b = part(sheetOf(read())).boxes.filter((x) => x.enabled)[at]; if (String(b.value) === String(v)) break; q().setText(b.id, String(v)); await rest(300); }
        const want = was + add * sets; if (!(await soon((s) => part(sheetOf(s))?.total === want, 3000))) throw new StepFailed(`${code}: the sheet's Total shows ${part(sheetOf(read()))?.total}, not ${want} after +${add} in a size`);
        const r = await pressAdd((x) => (x.perMonth ? x.sections[0]?.add : x.adds[0])); if (!r.closed) throw new StepFailed(`${code}: ${r.said ? `the app said: ${short(r.said, 90)}` : "the edited sheet could not be saved"}`);
        out.push({ code, was, now: want }); if (progress) progress(`edited ${out.length} of ${count}`);
        await rest(600);
      }
      await toTabs();
    }
    return out;
  }

  // Size Wise report: open a size, tick options, Edit Size, new value, Save Changes. The report's own numbers before and after
  // say how many pieces the edit moved.
  async function sizeEdit(kind, size, options, value, progress) {
    if (!byId()) return old.sizeEdit(kind, size, options, value);
    const re = reportName(kind), want = String(size || "").trim().toLowerCase();
    await openReport(re, kind);
    const groups = await reportGroups();
    const g = groups.find((x) => x.rows.some((r) => (want ? r.name.trim().toLowerCase() === want : true) && r.qty > 0)) || groups.find((x) => x.rows.length);
    if (!g) throw new StepFailed(`${kind}: no size on the report (empty cart?)`);
    const row = g.rows.find((r) => (want ? r.name.trim().toLowerCase() === want : r.qty > 0)) || g.rows[0], theSize = row.name.trim();
    const listNo = () => read().lists.filter((l) => !l.grid && l.count > 0).sort((a, b) => b.count - a.count)[0]?.i;
    const cell = (s) => { const li = listNo(); if (g.item != null && !s.item(li, g.item).length) { q().showItem(li, g.item); return null; }
      const t = s.tables((n) => g.item == null || (n.list === li && n.item === g.item)).find((x) => x.rows.some((r) => r.cells[0] === row.name)); return t?.rows.find((r) => r.cells[0] === row.name)?.btns[0] || null; };
    await act(cell, (s) => !!s.text(/^Edit Size/), `size ${theSize}`, { wait: 3500 });
    await rest(1000);
    const grid = (s) => s.tables().find((t) => t.rows.some((r) => r.check)) || null;
    const T = grid(read()); if (!T) throw new StepFailed(`${kind} ${theSize}: no options to tick`);
    const total = num((read().text(/\|\s*\d+\s+\S+$/)?.label || "").match(/(\d+)\s+\S+$/)?.[1]) || row.options || T.rows.length - 1;
    const n = options && options < total ? options : 0;                  // 0 = every option
    let oldQty = 0, ticked = 0;
    if (!n) { await act((s) => grid(s)?.rows[0]?.check || null, (s) => !!grid(s)?.rows[0]?.check?.checked, "tick all options", { wait: 1500 }); oldQty = row.qty || 0; ticked = total; }
    else for (let pg = 0; pg < 60 && ticked < n; pg++) {
      const rows = grid(read()).rows.map((r, k) => ({ ...r, k })).filter((r) => r.k > 0 && r.check), cQ = T.head.findIndex((h) => /^Qty$/i.test(h));
      for (const r of rows) {
        if (ticked >= n) break;
        await act((s) => grid(s)?.rows[r.k]?.check || null, (s) => !!grid(s)?.rows[r.k]?.check?.checked, `tick ${r.cells[1] || r.k}`, { wait: 1500 });
        ticked++; oldQty += cQ >= 0 ? num(r.cells[cQ]) : 0;
      }
      if (ticked < n) { const nx = read().icon("next"); if (!nx) break; press(nx.id); await rest(700); }
    }
    const form = (s) => (s.route.kind === "sheet" || s.route.kind === "dialog") && s.btn(/Save Changes/i) ? s : null;
    await act((s) => s.btn(/^Edit Size/), (s) => !!form(s), "Edit Size", { wait: 3000 });
    const asked = num((read().text(/for \d+ options?/i)?.label || "").match(/for (\d+)/i)?.[1]); if (asked) ticked = asked;
    const len = String(value).length, box = (s) => s.inputs()[0] || null;
    if (box(read())?.max != null && box(read()).max < len) { const b = read().btn(len === 2 ? /^Double Digit$/i : /^Triple Digit$/i); if (b) { press(b.id); await soon((s) => (box(s)?.max ?? 9) >= len, 2000); } }
    for (let k = 0; k < 4 && String(box(read())?.value) !== String(value); k++) { q().setText(box(read()).id, String(value)); await rest(300); }
    if (String(box(read())?.value) !== String(value)) throw new StepFailed(`${kind} ${theSize}: the box did not take ${value}`);
    await act((s) => (form(s) ? s.btn(/Save Changes/i) : null), (s) => !form(s), "Save Changes", { wait: 5000 });
    await rest(2000); const d = read().dialog(); if (d && !PROGRESS.test(d.text)) await dismiss();
    // the same row of the report again: what the size holds now
    await toTabs(); await openReport(re, kind);
    const after = (await reportGroups()).filter((x) => x.name === g.name).flatMap((x) => x.rows).find((r) => r.name.trim() === theSize);
    const newQty = (after?.qty || 0) - ((row.qty || 0) - oldQty);      // the ticked options' pieces now
    await toTabs();
    return { size: theSize, group: g.name, ticked, oldQty, newQty, value: +value, kind };
  }

  return { ...old, ready, byId, read, until, soon, rest, drawn, goBack, act, dismiss, q, load, login, goTab, toTabs, cartTotals, ratingCart, cartBrands, removeOptions, removeOption, cartOptionQtys, scanBook, scanGroup, openCategory, openBrandById: openBrand, gridOf, tile, tileBtn, sheetOf, sheetReady, optionItems, bookSheet,
    walk, searchBrand, filterBrand, filterBy, bookMany, mixMany, mixSheet, openMenu, exportCart, openOption, openRetailers, retailerCards, switchRetailer, addRetailer, multiSheet, multiMany, homeArrow, rateMany, rtbMany, rtbConfigure, openReport, reportGroups, reportName, qpsReport, cartEdit, loginInfo, sizeEdit, confirmOrder, logoutAfterSubmit, loginPage, listCount, listRows, sleepReal: sleep };
}
