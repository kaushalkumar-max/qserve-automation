// The phone around the app: internet off / on / weak / slow, the app closed and opened again with everything a phone keeps, and a
// second phone. The app itself is not touched: this only plays the phone and the wifi.
// Tradeshow tests get all of it (phoneEnv: per phone, frame.__qBoot is called by the app's page before the app starts). The
// Internet switch on the dashboard uses the internet part only (handNet). For every other test the internet is simply there.
import { wsleep } from "./wtimer.js";

// what a phone would send over the internet. The app's own files (/app/..., the simulator's /app-assets/...) are part of the
// installed app, and the test log (supabase) is ours: both always work.
const path = (u, base) => { try { const x = new URL(String(u), base || location.origin); return { host: x.host, path: x.pathname, same: x.origin === location.origin }; } catch { return { host: "", path: String(u), same: false }; } };
const outside = (u, base) => { const p = path(u, base); if (/supabase\.co$/.test(p.host) || /^(blob|data|about):/i.test(String(u))) return false; return !(p.same && /^\/app(-assets)?(\/|$)/.test(p.path)); };
const isCall = (p) => /\/api\//i.test(p);

export function phoneEnv(frame) {
  if (frame.__qPhone) return frame.__qPhone;
  if (frame.remote) return (frame.__qPhone = tabletPhone(frame));
  const P = phone(frame, false); frame.__qBoot = P.boot;
  return (frame.__qPhone = P);
}

// A real tablet as the phone of a test: it is closed and opened for real and keeps what a tablet keeps. Its internet, its clock and
// the client's settings are what they are: tests that bend them are for the Real app (onTablet in show-steps.js says which are not)
function tabletPhone(frame) {
  const T = frame.remote, w = frame.contentWindow, calls = [], no = (t) => { throw new Error(`the ${t} of a tablet cannot be changed by a test - run this one on the Real app`); };
  w.MutationObserver ||= class { observe() {} disconnect() {} }; w.document ||= { documentElement: null };
  return {
    frame, calls, given: {}, give: {}, rules: [], held: [], live: new Set(), offline: false, sync: true, clock: 0,
    prefs: { set() {}, get(k) { const v = T.prefs?.[String(k).replace(/^flutter\./, "")]; return v == null ? undefined : JSON.stringify(v); } },
    wipe() { calls.length = 0; }, autoSave() {}, boot() {}, kept: () => 1, internet(x) { if (x !== "on") no("internet"); }, cut() { no("internet"); },
    close: () => T.close(),
    // the app saves by itself right after it is opened: counted as one call that takes some seconds
    async open() { await T.open(); calls.push({ path: "/api/Order/Save", at: Date.now(), ms: 9000, end: 200 }); },
    release() { delete frame.__qPhone; },
  };
}

// The internet switch beside the phone, for testing by hand: the phone stays as it is (its login, its cart), only its internet
// goes off and on. arm() is called when no test runs, so what the app is loading at that moment is cut too.
export function handNet(frame) {
  const P = phone(frame, true), start = (w) => { w.__qHand = true; P.boot(w); };
  const H = {
    arm() {
      try { const w = frame.contentWindow; if (frame.__qPhone || w.__qHand || !w.document.body) return; start(w); if (P.offline) w.dispatchEvent(new w.Event("offline")); } catch { /* a page of another site */ }
    },
    off: () => P.offline,
    set(on) { H.arm(); P.internet(on ? "on" : "off"); if (!on) frame.__qBoot = start; else if (frame.__qBoot === start) delete frame.__qBoot; },   // opened again without internet: off from the first line
  };
  return H;
}

function phone(frame, hand) {
  const P = {
    prefs: new Map(), disk: new Map(),            // what the phone keeps when the app is closed: settings and login, products and cart
    offline: false, silent: false, delay: 0,      // wifi off · wifi on but no answer · slow
    sync: false,                                  // the app's own save every 5 minutes
    clock: 0,                                     // how far the phone's clock is off (ms)
    calls: [], live: new Set(), held: [], rules: [], win: null, weak: null, frame,
    give: { config: null }, given: {},             // a client setting for this test, see below
  };

  // ---------- a client setting for one test ----------
  // Pack buying, P20 and OTP change the app for every retailer of a portal. A test that needs one gets it on this phone only:
  // it is put into the server's answer to the app's login (Config), the portal's Client Config stays as it is.
  //   give.config = { otp: true, pack: true, p20: true }
  const GIVE = [
    [/\/api\/Login\/Login(_2)?$/i, () => P.give.config, (j, g) => {
      const c = j && j.Config; if (!c) return false;
      if (g.otp != null) { c.ShouldConfirmOrderWithOTP = !!g.otp; if (g.otp && !j.ConfigOTP) j.ConfigOTP = "4826"; }   // a portal without a numeric password gets one
      if (g.p20 != null) c.UseP20 = !!g.p20;
      if (g.pack != null) { c.Pack_Based_Buying = !!g.pack; c.AppSummaryOptions = { ...(c.AppSummaryOptions || {}), Pack_Based_Buying: !!g.pack }; }
      P.given = { ...g }; return true;
    }],
  ];
  //   give.answers = [[/GetProductsWithSizes$/i, (json) => { ...change it... }]]   any other answer of the server, for this phone only
  const giver = (url, base) => {
    const p = path(url, base).path, r = GIVE.find(([re, on]) => re.test(p) && on()), more = (P.give.answers || []).filter(([re]) => re.test(p)); if (!r && !more.length) return null;
    return (text) => { const j = JSON.parse(text); let changed = !!r && r[2](j, r[1]()); for (const [, fn] of more) changed = fn(j) !== false || changed; return changed ? JSON.stringify(j) : text; };
  };
  // the app reads the answer as bytes or as text: both say the same
  function giveTo(win, x, fn) {
    const XP = win.XMLHttpRequest.prototype, raw = Object.getOwnPropertyDescriptor(XP, "response").get; let text = null, bytes = null;
    const changed = (r) => { if (text == null) { const t = typeof r === "string" ? r : new win.TextDecoder().decode(r); try { text = fn(t); } catch (e) { console.error("test setting: " + (e && e.message)); text = t; } } return text; };
    Object.defineProperty(x, "response", { configurable: true, get() { const r = raw.call(x); if (x.readyState !== 4 || !r || (typeof r !== "string" && r.byteLength == null)) return r; if (typeof r === "string") return changed(r); return (bytes ||= new win.TextEncoder().encode(changed(r)).buffer); } });
    const rawText = Object.getOwnPropertyDescriptor(XP, "responseText").get;
    Object.defineProperty(x, "responseText", { configurable: true, get() { const t = rawText.call(x); return x.readyState === 4 && t ? changed(t) : t; } });
  }

  // ---------- the internet ----------
  function settle(c, end) { if (c.end == null) { c.end = end; c.ms = Date.now() - c.at; } P.live.delete(c); }
  function note(method, url) { const p = path(url); const c = { at: Date.now(), method: String(method || "GET").toUpperCase(), path: p.path, end: null }; if (isCall(p.path)) { P.calls.push(c); if (P.calls.length > 400) P.calls.shift(); } return c; }
  const rule = (c) => { const i = P.rules.findIndex((r) => r.left > 0 && r.when.test(c.path)); if (i < 0) return null; const r = P.rules[i]; if (r.skip > 0) { r.skip--; return null; } r.left--; r.hit = c; return r; };
  const after = (r) => { if (r.then === "off") P.internet("off"); if (r.done) r.done(); };

  function wire(win) {
    const base = () => { try { return win.document.baseURI; } catch { return location.origin + "/app/"; } };   // "assets/..." belongs to the app's own folder
    const XP = win.XMLHttpRequest.prototype, xo = XP.open, xs = XP.send, xh = XP.setRequestHeader, xa = XP.abort;
    const mine = (type) => { const e = new win.ProgressEvent(type); e.__q = true; return e; };
    XP.open = function (m, u) { this.__q = { m, u: String(u), h: [] }; this.__qdead = false; return xo.apply(this, arguments); };
    XP.setRequestHeader = function (k, v) { if (this.__q) this.__q.h.push([k, v]); return xh.apply(this, arguments); };
    XP.send = function (body) {
      const x = this, q = x.__q || { m: "GET", u: "", h: [] }, args = arguments;
      if (!outside(q.u, base())) return xs.apply(x, args);
      const c = note(q.m, q.u); c.sent = () => { try { return typeof body === "string" ? body : body && body.byteLength != null ? new win.TextDecoder().decode(body) : ""; } catch { return ""; } };
      // from now on the app hears only what we let through
      if (!x.__qguard) { x.__qguard = true; for (const t of ["readystatechange", "progress", "load", "loadend", "error", "abort", "timeout"]) x.addEventListener(t, (e) => { if (x.__qdead && !e.__q) e.stopImmediatePropagation(); }, true); }
      c.fail = (why) => { if (x.__qdead) return; settle(c, why || "no internet"); x.__qdead = true; try { xa.call(x); } catch { /* not sent */ } x.dispatchEvent(mine("error")); x.dispatchEvent(mine("loadend")); };
      const go = () => {
        if (x.__qdead) return;
        if (P.offline) return void wsleep(40).then(() => c.fail());
        x.addEventListener("loadend", (e) => { if (!e.__q) settle(c, x.status); });
        P.live.add(c); xs.apply(x, args);
      };
      const gv = giver(q.u, base()); if (gv) giveTo(win, x, gv);
      const r = rule(c);
      if (r && r.at === "before") { wsleep(30).then(() => { c.fail("cut before it was sent"); after(r); }); return; }
      if (r && r.at === "after") {                 // the server gets it and answers, the answer never reaches the phone
        const t = new win.XMLHttpRequest(); xo.call(t, q.m, q.u, true); for (const [k, v] of q.h) xh.call(t, k, v);
        t.addEventListener("loadend", () => { c.server = t.status; after(r); c.fail(`the server said ${t.status}, the answer was lost`); });
        P.live.add(c); xs.call(t, body); return;
      }
      if (P.silent) { P.live.add(c); P.held.push(go); return; }
      if (P.delay) { P.live.add(c); wsleep(P.delay).then(go); return; }
      go();
    };
    const f0 = win.fetch;
    win.fetch = function (r, o) {
      const url = typeof r === "string" ? r : (r && r.url) || String(r), args = arguments;
      if (!outside(url, base())) return f0.apply(win, args);
      const c = note((o && o.method) || (r && r.method), url), no = () => new win.TypeError("Failed to fetch");
      return new win.Promise((ok, bad) => {
        c.fail = (why) => { settle(c, why || "no internet"); bad(no()); };
        const go = () => { if (c.end != null) return; if (P.offline) return void wsleep(40).then(() => c.fail()); P.live.add(c); f0.apply(win, args).then((x) => { settle(c, x.status); ok(x); }, (e) => { settle(c, "failed"); bad(e); }); };
        const ru = rule(c);
        if (ru && ru.at === "before") { wsleep(30).then(() => { c.fail("cut before it was sent"); after(ru); }); return; }
        if (ru && ru.at === "after") { f0.apply(win, args).then((x) => { c.server = x.status; after(ru); c.fail(`the server said ${x.status}, the answer was lost`); }, () => c.fail()); return; }
        if (P.silent) { P.live.add(c); P.held.push(go); return; }
        if (P.delay) { P.live.add(c); wsleep(P.delay).then(go); return; }
        go();
      });
    };
  }
  // "on" · "off" (wifi off) · "silent" (wifi on, nothing comes back) · "slow" (every answer takes some seconds longer)
  P.internet = (how, ms = 6000) => {
    const was = P.offline || P.silent;
    P.offline = how === "off"; P.silent = how === "silent"; P.delay = how === "slow" ? ms : 0;
    const w = P.win, off = P.offline || P.silent;
    try { if (w) w.__qOffline = off; } catch { /* the app is closed */ }
    if (P.offline) for (const c of [...P.live]) { try { c.fail(); } catch { /* gone */ } }
    if (!P.silent) for (const go of P.held.splice(0)) { try { go(); } catch { /* gone */ } }
    // a phone tells its apps at once when the wifi goes off or on; a wifi without internet looks connected
    if (w && how !== "silent" && was !== off) { try { w.dispatchEvent(new w.Event(off ? "offline" : "online")); } catch { /* the app is closed */ } }
    if (P.shown) P.shown();
    frame.dispatchEvent(new CustomEvent("qnet", { detail: how }));   // the switch on the dashboard shows it
  };
  // a weak wifi: on for a few seconds, off for a few seconds, until it is switched on again
  P.weakWifi = (onMs = 7000, offMs = 5000) => {
    const me = (P.weak = { drops: 0, stop: false });
    (async () => { while (!me.stop) { await wsleep(onMs * (0.6 + Math.random() * 0.8)); if (me.stop) break; P.internet("off"); me.drops++; await wsleep(offMs * (0.6 + Math.random() * 0.8)); if (me.stop) break; P.internet("on"); } })();
    return me;
  };
  P.steady = () => { const n = P.weak ? P.weak.drops : 0; if (P.weak) P.weak.stop = true; P.weak = null; P.internet("on"); return n; };
  // the next call that matches is cut: "before" it leaves the phone, or "after" the server has handled it
  P.cut = (when, at, then = "off", skip = 0) => { const r = { when, at, then, skip, left: 1, hit: null }; r.wait = new Promise((ok) => { r.done = ok; }); P.rules.push(r); return r; };

  // by hand: a picture this phone has not shown yet does not arrive without internet either (the simulator writes its pictures
  // as HTML, the app sets their address)
  function pictures(win) {
    const I = win.HTMLImageElement.prototype, d = Object.getOwnPropertyDescriptor(I, "src"), seen = new Set(), doc = win.document;
    Object.defineProperty(I, "src", { ...d, set(u) { const a = String(u); if (P.offline && !seen.has(a) && outside(a, doc.baseURI)) { d.set.call(this, "data:,"); return; } seen.add(a); d.set.call(this, u); } });
    const wait = (el) => { if (el.nodeType !== 1) return; for (const i of [el, ...el.querySelectorAll("img[src]")]) if (i.tagName === "IMG" && !i.complete && outside(i.getAttribute("src"), doc.baseURI)) { i.setAttribute("data-later", i.getAttribute("src")); i.removeAttribute("src"); } };
    new win.MutationObserver((l) => { if (P.offline) for (const m of l) m.addedNodes.forEach(wait); }).observe(doc, { childList: true, subtree: true });
    P.shown = () => { try { if (P.offline) wait(doc.documentElement); else doc.querySelectorAll("img[data-later]").forEach((i) => { i.setAttribute("src", i.getAttribute("data-later")); i.removeAttribute("data-later"); }); } catch { /* the app is closed */ } };
  }

  // ---------- the phone's memory ----------
  function storage(win) {
    const real = win.sessionStorage, m = P.prefs, base = win.Storage.prototype;
    const api = { getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: (k) => { m.delete(String(k)); }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null };
    return new Proxy(real, {
      get(t, k) { if (k === "length") return m.size; if (typeof k === "string" && Object.prototype.hasOwnProperty.call(api, k)) return api[k]; if (typeof k === "string" && m.has(k)) return m.get(k); if (typeof k === "string" && !(k in base)) return undefined; const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; },
      set(t, k, v) { m.set(String(k), String(v)); return true; },
      has: (t, k) => m.has(String(k)) || k in base,
      deleteProperty(t, k) { m.delete(String(k)); return true; },
      ownKeys: () => [...m.keys()],
      getOwnPropertyDescriptor: (t, k) => (m.has(String(k)) ? { value: m.get(String(k)), writable: true, enumerable: true, configurable: true } : undefined),
    });
  }
  const table = (s, e) => { if (!P.disk.has(s)) P.disk.set(s, new Map()); const d = P.disk.get(s); if (!d.has(e)) d.set(e, new Map()); return d.get(e); };
  const disk = {
    put(s, e, j) { const t = table(s, e); for (const r of JSON.parse(j)) t.set(r[0], r); },
    remove(s, e, id) { table(s, e).delete(id); },
    clear(s, e) { table(s, e).clear(); },
    load(s) { const d = P.disk.get(s); return d ? JSON.stringify([...d].filter(([, t]) => t.size).map(([e, t]) => [e, [...t.values()]])) : ""; },
    has: (s) => P.disk.has(s),
    drop: (s) => P.disk.delete(s),
  };
  // how many records of a kind the phone holds (Products, OrderItem, Retailer ...)
  P.kept = (entity) => { let n = 0; for (const d of P.disk.values()) n += d.get(entity)?.size || 0; return n; };

  // called by the app's page as its very first line, every time the app is opened
  P.boot = (win) => {
    P.win = win; P.live.clear(); P.held.length = 0;
    win.__qOffline = P.offline || P.silent;
    try { Object.defineProperty(win.navigator, "onLine", { configurable: true, get: () => !P.offline }); } catch { /* fixed in this browser */ }
    if (hand) { wire(win); pictures(win); return; }              // everything else on the phone stays as it is
    win.__qSyncOn = P.sync;
    { const now = win.Date.now.bind(win.Date); win.Date.now = () => now() + P.clock; }
    const kept = storage(win); Object.defineProperty(win, "sessionStorage", { configurable: true, get: () => kept });
    win.qDisk = disk; wire(win);
  };
  P.autoSave = (on) => { P.sync = !!on; try { if (P.win) P.win.__qSyncOn = P.sync; } catch { /* the app is closed */ } };

  // ---------- the app ----------
  P.isOpen = () => { try { return /^\/app/.test(frame.contentWindow.location.pathname); } catch { return false; } };
  // the app is swiped away: what it was doing stops there and then
  P.close = async () => {
    P.win = null; P.live.clear(); P.held.length = 0;
    await new Promise((ok) => { const t = setTimeout(ok, 4000); frame.onload = () => { clearTimeout(t); ok(); }; frame.src = "about:blank"; });
    frame.onload = null;
    try { const d = frame.contentDocument; d.body.style.cssText = "margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#101426;color:#cfd4ee;font:600 17px/1.5 Inter,system-ui,sans-serif;text-align:center"; d.body.textContent = "The app is closed"; } catch { /* only for the eye */ }
  };
  P.open = async () => {
    await new Promise((ok, bad) => { const t = setTimeout(() => bad(new Error("the app's page did not load")), 90000); frame.onload = () => { clearTimeout(t); ok(); }; frame.src = "/app/?t=" + Date.now(); });
    frame.onload = null;
  };
  // a phone the app was never opened on
  P.wipe = () => { P.steady(); P.rules.length = 0; P.calls.length = 0; P.prefs.clear(); P.disk.clear(); P.clock = 0; P.sync = false; P.delay = 0; P.give = { config: null }; P.given = {}; };
  // the phone of every other test again
  P.release = () => { P.wipe(); delete frame.__qBoot; delete frame.__qPhone; };

  return P;
}
