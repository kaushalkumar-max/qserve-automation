// Real QServe app (Flutter web build at /app/) - driver + runner for the dashboard.
// The web build exposes Flutter's accessibility layer (flt-semantics): labels to read, tappable areas to tap,
// and real inputs. Taps use the smallest tappable area under a label; typing goes into Flutter's own editing box.
// Same step names as the simulator (sim.js blockSteps), so existing test cases run here unchanged.
import { StepFailed, serverTargets, normalizeSteps, blockSteps, retailerName, catalogueFor, brandIn, liveSchemes, qpsWork, qpsProblem, qpsLine, qpsPlan, liveOrdersNote, portalAdmin, retailerPlan, portalLastYear, portalWspSlot, portalCopy, portalReport, portalOrderModule, ratingCartCheck, omLiveNote, rtbDumpCheck } from "./sim.js";

import { tsleep as wsleep, tidyRun } from "./wtimer.js";
import { tradeshow } from "./tradeshow.js";
import { TS_BLOCKS, isTs } from "./tradeshow-steps.js";
import { bugCheck } from "./bugs.js";
import { showPlay } from "./shows.js";
import { isPlay } from "./show-steps.js";
import { isBug } from "./bug-steps.js";
import { tagScanner } from "./tag-scan.js";
import { readExport, dashboardExcel, compare, compareGrades, listDiff, total, lineCount, toBase64, XLSX_TYPE } from "./cart-export.js";
const sleep0 = (ms) => wsleep(ms);   // keeps its pace in a background tab
const sleep = sleep0;
// pop-ups that only say the app is busy (or that a step went fine) - wait through these
const PROGRESS = /Logging in|Fetching|Saving|Submitting|Syncing|Loading|Please wait|Saved Successfully|Uploading|Processing/i;
// polls (150 ms) before typing into a focused box; tuned on the 8.10 web build (lower = faster booking)
let FOCUS_WAIT = 4;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];


export function realDriver(frame) {
  const D = () => frame.contentDocument;
  const Win = () => frame.contentWindow;
  // ---- the web test build's bridge (lib/qtest_bridge.dart + window.qtest): when present, taps run the widget's own
  // handler, typing goes straight into the box's controller, values are read from the app, and short waits end as
  // soon as the app is idle. Without it (older builds) everything falls back to the accessibility layer.
  const T = () => { try { return Math.max(0, +(Win().parent.__qTop) || 0); } catch { return 0; } };   // status bar (safe area) height
  const QB = () => { try { const q = Win()?.qtest; return q && q.ready() ? q : null; } catch { return null; } };
  let bridgeSpeed = false;
  const inside = (n, x, y) => x >= n.x - 1 && x <= n.x + n.w + 1 && y >= n.y - 1 && y <= n.y + n.h + 1;
  const smallest = (list) => list.sort((a, b) => a.w * a.h - b.w * b.h)[0] || null;
  function bridgeAt(kind, x, y) {
    const q = QB(); if (!q) return null;
    const list = q.scan().filter((n) => n.kind === kind);
    const hit = smallest(list.filter((n) => inside(n, x, y)));
    if (hit || kind !== "input") return hit;
    // a text box's accessibility area is the whole field; its editing area is a line inside it: take the nearest
    const d = (n) => Math.hypot(n.x + n.w / 2 - x, n.y + n.h / 2 - y);
    const near = list.sort((a, b) => d(a) - d(b))[0];
    return near && d(near) < 40 ? near : null;
  }
  // every .click() on a tappable accessibility node goes through the bridge: the real widget's onTap / onPressed
  function hookClicks() {
    const W = Win(); if (!W || !W.HTMLElement || W.__qclick || !QB()) return;      // a tablet has no page of its own
    const orig = W.HTMLElement.prototype.click;
    W.HTMLElement.prototype.click = function () {
      try {
        if (this.tagName === "FLT-SEMANTICS" && this.hasAttribute("flt-tappable")) {
          const r = this.getBoundingClientRect(), n = bridgeAt("button", r.left + r.width / 2, r.top + r.height / 2);
          if (n && n.enabled && W.qtest.press(n.id)) return;
        }
      } catch { /* fall back to the accessibility click */ }
      return orig.apply(this, arguments);
    };
    W.__qclick = true;
    if (!bridgeSpeed) { try { W.qtest.speed(0.1); bridgeSpeed = true; } catch { /* old build */ } }   // animations 10x faster
  }
  // the real value of a text box (the accessibility input can read empty while the box shows a pre-filled number)
  function valOf(inp) {
    if (!inp) return "";
    const r = inp.getBoundingClientRect(), n = bridgeAt("input", r.left + r.width / 2, r.top + r.height / 2);
    return n && n.value != null ? String(n.value) : inp.value;
  }
  // short waits (UI settling) end when the app is idle; long ones are deliberate and stay as they are
  async function sleep(ms) {
    const q = QB();
    if (!q || !q.waitIdle || ms > 2000 || ms < 120) return sleep0(ms);
    hookClicks();
    await sleep0(60);
    await q.waitIdle(ms - 60);
  }
  const nodes = () => [...(D()?.querySelectorAll("flt-semantics") || [])];
  const own = (e) => [...e.childNodes].filter((c) => c.nodeType === 3 || c.tagName === "SPAN").map((c) => c.textContent).join("");
  const label = (e) => (own(e) || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
  const box = (e) => e.getBoundingClientRect();
  const texts = () => nodes().map(label).filter(Boolean);
  const has = (re) => texts().some((t) => (re instanceof RegExp ? re.test(t) : t === re));
  const find = (text, exact = true) => nodes().find((e) => { const l = label(e); return text instanceof RegExp ? text.test(l) : exact ? l === text : l.includes(text); }) || null;
  const tappables = () => nodes().filter((e) => e.hasAttribute("flt-tappable"));
  const H = () => Win()?.innerHeight || 800;
  // the home tab, whatever its summary shows ("Quantity Summary" or "No Summary Data")
  const onHome = () => has("Quantity Summary") || has("Scan Multiple QR Code") || has(/No Summary Data/i);

  async function waitFor(fn, ms, what) {
    const end = Date.now() + ms;
    while (Date.now() < end) { semantics(); const v = fn(); if (v) return v; await sleep(250); }
    throw new StepFailed(`${what} did not appear within ${Math.round(ms / 1000)}s` + (texts().length ? ` (screen: ${texts().slice(0, 6).join(" / ").slice(0, 160)})` : ""));
  }
  // Flutter builds the accessibility layer only after its placeholder is clicked once
  function semantics() { const p = D()?.querySelector("flt-semantics-placeholder"); if (p) p.click(); hookClicks(); }
  function tapAt(cx, cy) {
    const t = tappables().filter((e) => { const q = box(e); return q.width > 0 && q.left <= cx && q.right >= cx && q.top <= cy && q.bottom >= cy; })
      .sort((a, b) => { const A = box(a), B = box(b); return A.width * A.height - B.width * B.height; })[0];
    if (!t) throw new StepFailed(`nothing to tap at ${Math.round(cx)},${Math.round(cy)}`);
    t.click();
  }
  function tapEl(e) { const r = box(e); tapAt(r.left + r.width / 2, r.top + r.height / 2); }
  // bring an element that sits below/above the phone screen into view, the way a finger scrolls the sheet
  async function reveal(e) {
    if (!e || !e.isConnected) return e;
    const vh = H(), r0 = box(e);
    if (r0.top >= 40 + T() && r0.bottom <= vh - 10) return e;
    for (let p = e.parentElement; p && p.tagName; p = p.parentElement) {
      if (p.scrollHeight > p.clientHeight + 4) {
        const pr = p.getBoundingClientRect();
        p.scrollTop += (r0.top + r0.height / 2) - (Math.max(pr.top, 0) + Math.min(pr.height, vh) / 2);
        p.dispatchEvent(new (Win().Event)("scroll"));
        await sleep(350);
        const r1 = box(e); if (r1.top >= 40 + T() && r1.bottom <= vh - 10) return e;
      }
    }
    // fallback: drag the screen with a finger
    const r = box(e), up = r.top > vh;
    await stroke(Win().innerWidth / 2, up ? vh * 0.75 : vh * 0.3, Win().innerWidth / 2, up ? vh * 0.3 : vh * 0.75);
    await sleep(700);
    return e;
  }
  // a tap as pointer events on the element itself (the other way Flutter's accessibility layer takes a tap)
  function pressEl(e) {
    const r = box(e), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const t = tappables().filter((n) => { const q = box(n); return q.width > 0 && q.left <= x && q.right >= x && q.top <= y && q.bottom >= y; })
      .sort((a, b) => { const A = box(a), B = box(b); return A.width * A.height - B.width * B.height; })[0] || e;
    const ev = (k) => t.dispatchEvent(new (Win().PointerEvent)(k, { bubbles: true, cancelable: true, composed: true, pointerId: 11, pointerType: "mouse",
      isPrimary: true, clientX: x, clientY: y, button: 0, buttons: k === "pointerdown" ? 1 : 0 }));
    ev("pointerdown"); ev("pointerup"); t.dispatchEvent(new (Win().MouseEvent)("click", { bubbles: true, clientX: x, clientY: y }));
  }
  // tap and confirm the effect; a tap that did not land is tried again another way
  async function tapUntil(getEl, ok, what, tries = 4, wait = 3500) {
    for (let i = 0; i < tries; i++) {
      let e = getEl(); if (!e) { if (ok()) return true; await sleep(800); continue; }
      { const r = box(e); if (r.top < 40 || r.bottom > H() - 10) { await reveal(e); await sleep(250); e = getEl() || e; } }
      // the screen can be mid-update (the dashboard shares this browser thread): a missed tap is just another try
      try { if (i % 2 === 0) tapEl(e); else pressEl(e); } catch { await sleep(800); continue; }
      const end = Date.now() + wait;
      while (Date.now() < end) { if (ok()) return true; await sleep(200); }
    }
    if (ok()) return true;
    throw new StepFailed(`tapping ${what} did nothing (screen: ${texts().slice(0, 5).join(" / ").slice(0, 140)})`);
  }
  async function tap(text, ms = 15000, exact = true) { const e = await waitFor(() => find(text, exact), ms, `"${text}"`); tapEl(e); await sleep(300); }
  // the top-left back arrow of a pushed page (tab pages have none there: then nothing happens)
  // the top-left back arrow: click its accessibility button (works on pages where a pointer tap at 20,20 does not,
  // e.g. the Detailed Brand Report), else tap there; a sheet/dialog is closed with its Dismiss first
  const back = async () => {
    try {
      const dis = find("Dismiss"); if (dis) { dis.click(); await sleep(900); return true; }
      const b = tappables().filter((e) => { const q = box(e); return q.width > 0 && q.left <= 24 && q.top <= 24 + T() && q.right >= 16 && q.bottom >= 16 + T() && q.width <= 80; })
        .sort((x, y) => box(x).width * box(x).height - box(y).width * box(y).height)[0];
      if (b) b.click(); else tapAt(20, 28 + T());
    } catch { return false; }
    await sleep(1200); return true;
  };
  // the bottom bar = the lowest row of small buttons ON SCREEN. A long cart table runs below the screen: its tappable
  // cells (option counts) used to be taken for tabs, and "Catalogue" then opened a Detailed Brand Report.
  const navButtons = () => {
    const c = nodes().filter((e) => e.getAttribute("role") === "button" && e.hasAttribute("flt-tappable") && box(e).top > H() * 0.8 && box(e).width < 120 && box(e).width > 0 && box(e).bottom <= H() + 2 && !/^\d[\d,]*$/.test(label(e)));
    if (!c.length) return [];
    const bottom = Math.max(...c.map((e) => box(e).bottom));
    return c.filter((e) => bottom - box(e).bottom < 14).sort((a, b) => box(a).x - box(b).x);
  };

  async function typeInto(input, value) {
    // bridge: straight into the box's controller (+ its onChanged), then confirm the box holds it
    if (QB() && input) {
      const r = box(input), n = bridgeAt("input", r.left + r.width / 2, r.top + r.height / 2);
      if (n && QB().setText(n.id, String(value))) {
        await sleep(150);
        const after = bridgeAt("input", r.left + r.width / 2, r.top + r.height / 2);
        if (!after || String(after.value) === String(value)) return;
      }
    }
    { const r = box(input); if (r.top < 40 + T() || r.bottom > H() - 10) await reveal(input); }
    // Flutter either edits in the focused accessibility input itself, or opens its own hidden editing box
    // (the app needs ~1.5 s after focus to connect its keyboard; a value set earlier is dropped when focus moves on)
    // A real tap gesture on the app surface focuses the field the way a finger does (a DOM focus alone is not enough).
    // The tap goes to the field's own accessibility element (it sits on top of the app), then focus + click.
    let ed = null;
    for (let i = 0; i < 3 && !ed; i++) {
      Win().focus();
      const r = box(input), x = r.left + 20, y = r.top + r.height / 2;
      const ev = (t) => input.dispatchEvent(new (Win().PointerEvent)(t, { bubbles: true, cancelable: true, composed: true, pointerId: 9, pointerType: "mouse",
        isPrimary: true, clientX: x, clientY: y, button: 0, buttons: t === "pointerdown" ? 1 : 0 }));
      ev("pointerdown"); await sleep(50); ev("pointerup");
      input.focus(); input.dispatchEvent(new (Win().MouseEvent)("click", { bubbles: true, clientX: x, clientY: y }));
      for (let k = 0; k < 12 && !ed; k++) {
        await sleep(150);
        // the focused accessibility input is usable once the app has attached its keyboard (FOCUS_WAIT polls, 150 ms each)
        ed = D().querySelector("input.flt-text-editing, textarea.flt-text-editing") || (D().activeElement === input && k >= FOCUS_WAIT ? input : null);
      }
      if (!ed) { pointer("pointerdown", x, y, "mouse"); await sleep(60); pointer("pointerup", x, y, "mouse"); await sleep(1500); if (D().activeElement === input) ed = input; }
    }
    if (!ed) throw new StepFailed("couldn't type into a text box on screen");
    ed.focus();
    const proto = ed.tagName === "TEXTAREA" ? Win().HTMLTextAreaElement.prototype : Win().HTMLInputElement.prototype;
    const setv = (v) => Object.getOwnPropertyDescriptor(proto, "value").set.call(ed, v);
    if (ed.value) {   // 8.10 pre-fills the size ratios: clear the box first, or "1" + "1" becomes "11"
      try { ed.setSelectionRange(0, ed.value.length); } catch { /* number boxes */ }
      setv(""); ed.dispatchEvent(new (Win().InputEvent)("input", { bubbles: true, inputType: "deleteContentBackward" }));
      await sleep(200);
    }
    setv(String(value));
    try { ed.setSelectionRange(String(value).length, String(value).length); } catch { /* number boxes */ }
    ed.dispatchEvent(new (Win().InputEvent)("input", { bubbles: true, inputType: "insertText", data: String(value) }));
    await sleep(200);
    D().activeElement?.blur?.(); await sleep(120);
  }
  function pointer(type, x, y, kind = "touch") {
    const host = D().querySelector("flutter-view") || D().querySelector("flt-glass-pane") || D().body;
    host.dispatchEvent(new (Win().PointerEvent)(type, { bubbles: true, cancelable: true, composed: true, pointerId: kind === "touch" ? 7 : 9, pointerType: kind, isPrimary: true,
      clientX: x, clientY: y, buttons: type === "pointerup" ? 0 : 1, button: 0, pressure: type === "pointerup" ? 0 : 0.5 }));
  }
  async function stroke(x0, y0, x1, y1) {
    pointer("pointerdown", x0, y0);
    for (let i = 1; i <= 12; i++) { await sleep(16); pointer("pointermove", x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12); }
    pointer("pointerup", x1, y1); await sleep(120);
  }
  // With the accessibility layer on, Flutter turns scrolling of its scrollable containers into scroll actions
  // (wheel events are ignored). Scroll the biggest one on screen by most of its height.
  function scrollDown() {
    // the web test build: scroll the screen's main list/grid itself (exact, and it says whether it moved)
    const q = QB();
    if (q && q.scrollBy) { const r = q.scrollBy(Math.round(H() * 0.6)); if (r) return !!r.moved; }
    const sc = nodes().filter((e) => { const s = Win().getComputedStyle(e); return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 4; })
      .sort((a, b) => b.clientHeight - a.clientHeight)[0];
    if (!sc) return false;
    const before = sc.scrollTop;
    sc.scrollTop = before + Math.round(sc.clientHeight * 0.8);
    sc.dispatchEvent(new (Win().Event)("scroll"));
    return sc.scrollTop > before;
  }
  const wheel = () => scrollDown();
  // a message box the app shows (title + text), if any
  // the app's pop-up answer (topmost first). Not answers: the 8.10 start-up QR panel (it stays underneath the
  // login page in the web build) and the "Welcome Back!" login sheet.
  const NOT_ANSWER = /Scan QR Code here|Scan QR from gallery|INNOVATION \| AUTOMATION|Welcome Back!/;
  function dialogText() {
    const dlgs = nodes().filter((e) => ["Dialog", "Alert"].includes(label(e)) || e.getAttribute("role") === "dialog" || e.getAttribute("role") === "alertdialog");
    for (const dlg of dlgs.reverse()) {
      let box = dlg, inside = [];
      // an "Alert" title can be its own node: climb until the message is inside too
      for (let k = 0; k < 6 && box; k++, box = box.parentElement) {
        inside = [box, ...box.querySelectorAll("flt-semantics")].map(label).filter((t) => t && t !== "Dismiss");
        if (inside.length > 1) break;
      }
      const t = inside.join(" · ");
      // 8.10's signature pad is itself a pop-up ("Clear · Submit") - it is the form, not the app's answer
      const sigPad = /\bClear\b/.test(t) && /\bSubmit\b/.test(t) && inside.length <= 5;
      if (t && !NOT_ANSWER.test(t) && !sigPad) return t;
    }
    return "";
  }

  async function load() {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new StepFailed("the real app did not load")), 120000);
      frame.onload = () => { clearTimeout(t); res(); };
      frame.src = "/app/?t=" + Date.now();
    });
    await waitFor(() => has("Welcome Back!") || null, 90000, "the app's login screen");
  }

  async function login(code, pw) {
    if (!has("Welcome Back!")) await load();
    // the two login fields, top to bottom (the password box turns into a text box when its eye icon is on)
    const fields = () => [...D().querySelectorAll("flt-semantics input")].sort((a, b) => box(a).top - box(b).top);
    const codeBox = () => fields()[0] || null;
    const passBox = () => fields()[1] || null;
    await waitFor(() => codeBox() && passBox(), 20000, "login form");
    await sleep(5000); // the 8.10 app needs a few seconds after start-up before its online check says "connected"
    await typeInto(codeBox(), code);
    await sleep(600);
    if (valOf(codeBox()) !== String(code)) { await typeInto(codeBox(), code); await sleep(600); }
    if (valOf(codeBox()) !== String(code)) throw new StepFailed("the retailer code did not stay in the login form");
    await typeInto(passBox(), pw);
    await sleep(600);
    if (valOf(passBox()).length !== String(pw).length) { await typeInto(passBox(), pw); await sleep(600); }
    if (valOf(passBox()).length !== String(pw).length) throw new StepFailed("the password did not stay in the login form");
    if (valOf(codeBox()) !== String(code)) throw new StepFailed("the retailer code was lost when the password was typed");
    // 8.09 says LOGIN; 8.10 (oldCode) has a "Welcome Back!" sheet with a "Login" button - the sheet itself is not an error
    const BTN = /^log ?in$/i;
    const answer = () => { const m = dialogText(); return m && !/Welcome Back!/.test(m) ? m : ""; };
    await tapUntil(() => find(BTN), () => !find(BTN) || !!answer() || has(/Logging in|Fetching/i), "Login", 4, 4000);
    // home = "Quantity Summary"; anything else that shows up is the app's answer
    const end = Date.now() + 120000;
    let offlineRetries = 0;
    while (Date.now() < end) {
      semantics();
      if (onHome()) break;
      let msg = answer();
      // start-up online check not ready yet: OK, wait, press Login again (as a person would)
      if (msg && /No Internet Connection/i.test(msg) && offlineRetries < 3) {
        offlineRetries++;
        const ok = find(/^OK$/i); if (ok) await tapEl(ok);
        await sleep(4000);
        const b = find(BTN); if (b) await tapEl(b);
        await sleep(1500);
        continue;
      }
      if (msg && !PROGRESS.test(msg)) throw new StepFailed("login: the app said " + msg.slice(0, 200));
      await sleep(400);
    }
    if (!onHome()) throw new StepFailed("login: the home screen did not appear within 120s");
    await sleep(800);
    const title = nodes().map(label).filter(Boolean);
    return title[0] || "";
  }

  // bottom tabs: 0 Home · 1 Catalogue · 2 Scan · 3 Reports · 4 Cart - each is confirmed by what it shows
  const TAB_SIGN = { 0: () => onHome(), 1: () => !!find(/ \d+ options$/) || has("Catalogue"), 3: () => true, 4: () => !!find(/^Total Qty:/) || has("Your Cart") };
  async function tab(i) {
    // pages pushed on top (product grid, booking page) have no bottom bar - go back to the tabs
    for (let k = 0; k < 6 && navButtons().length < 5; k++) { await back(); if (navButtons().length < 5 && k >= 2) { try { tapAt(20, 20); } catch { /* */ } await sleep(1000); } }
    if (navButtons().length < 5) await waitFor(() => navButtons().length >= 5 || null, 5000, "the bottom tabs").catch(() => {});
    for (let attempt = 0; attempt < 6; attempt++) {
      let n = navButtons();
      // fallback: something else is on top (a pushed page, a sheet, a report opened by mistake) - back out and retry
      if (n.length < 5) { await back(); await sleep(600); n = navButtons(); }
      if (n.length < 5) { if (attempt < 5) { await sleep(800); continue; } throw new StepFailed(`the bottom tabs are not on screen (screen: ${texts().slice(0, 5).join(" / ").slice(0, 120)})`); }
      if (attempt % 2 === 0) n[i].click(); else tapEl(n[i]);
      const end = Date.now() + 3000;
      while (Date.now() < end) { if (TAB_SIGN[i]?.()) return; await sleep(200); }
      // landed somewhere else (no bottom bar now = a page opened instead of the tab): go back before the next try
      if (navButtons().length < 5) await back();
    }
    if (!TAB_SIGN[i]?.()) throw new StepFailed(`the ${["Home", "Catalogue", "Scan", "Reports", "Cart"][i]} tab did not open`);
  }
  // cart totals, read every way the screen offers (8.09 and 8.10 lay the header out differently):
  //  1. the "Total Qty: N" header (own text, accessibility label or the whole text of the node)
  //  2. if the header can't be read: the sum of each brand table's "Total :" row
  const numOf = (t) => +(String(t).match(/[\d,]+(?:\.\d+)?/)?.[0] || "0").replace(/,/g, "");
  function readHeader(re) {
    for (const e of nodes()) {
      for (const t of [label(e), e.getAttribute("aria-label") || "", (e.textContent || "").replace(/\s+/g, " ")]) {
        const m = t.match(re); if (m) return numOf(m[1]);
      }
    }
    return null;
  }
  function readTables() {
    const cells = nodes().filter((e) => e.getAttribute("role") === "cell").map(label);
    let qty = 0, options = 0, amount = 0, found = false;
    // a brand's "Total :" row: options · qty · amount
    cells.forEach((c, i) => { if (/^Total\s*:?$/.test(c) && cells[i + 2] != null) { found = true; options += numOf(cells[i + 1]); qty += numOf(cells[i + 2]); amount += numOf(cells[i + 3] || 0); } });
    if (found) return { qty, options, amount };
    // 8.10: the table is tappable labels, not cells - read each "Total :" row by position (options · qty · amount)
    for (const t of nodes().filter((e) => /^Total\s*:$/.test(label(e)))) {
      const y = box(t).top;
      const row = nodes().filter((e) => e !== t && /^[\d,]+(\.\d+)?$/.test(label(e)) && Math.abs(box(e).top - y) < 6).sort((a, b) => box(a).left - box(b).left).map((e) => numOf(label(e)));
      if (row.length >= 2) { found = true; options += row[0]; qty += row[1]; amount += row[2] || 0; }
    }
    return found ? { qty, options, amount } : null;
  }
  async function cartTotals() {
    await tab(4);
    await waitFor(() => readHeader(/Total\s*Qty\s*:?\s*([\d,]+)/i) != null || readTables() || (has("Your Cart") && (find("SAVE") || find("CONFIRM ORDER"))), 15000, "cart");
    await sleep(600);
    // earlier orders (Open Portal) can arrive a few seconds after login - give an empty-looking cart time to fill
    if (readHeader(/Total\s*Qty\s*:?\s*([\d,]+)/i) == null && !readTables())
      await waitFor(() => readHeader(/Total\s*Qty\s*:?\s*([\d,]+)/i) != null || readTables(), 10000, "cart totals").catch(() => {});
    const head = readHeader(/Total\s*Qty\s*:?\s*([\d,]+)/i), tbl = readTables();
    const amt = readHeader(/Total\s*Amt\s*:?\s*([\d,]+(?:\.\d+)?)/i);
    if (head == null && !tbl) return { qty: 0, amount: 0, options: 0, empty: true, how: "no totals on screen" };
    const qty = head != null ? head : tbl.qty;
    const how = head != null ? (tbl && tbl.qty !== head ? `header ${head}, tables ${tbl.qty}` : "header") : "brand tables";
    return { qty, amount: amt != null ? amt : (tbl ? tbl.amount : 0), options: tbl ? tbl.options : 0, how };
  }
  async function brands() {
    await tab(1);
    await waitFor(() => find(/ options$/), 15000, "catalogue brands");
    return nodes().map(label).filter((t) => / \d+ options$/.test(t));
  }
  async function openBrand(brand) {
    const list = await brands();
    const want = String(brand).toLowerCase();
    let row = list.find((t) => t.toLowerCase().startsWith(want + " ")) || list.find((t) => t.toLowerCase().startsWith(want));
    // "Collection" (the simulator's name for the third brand) = the biggest brand that is not Men / Women
    if (!row && want === "collection") row = list.filter((t) => !/^(mens?|womens?)\b/i.test(t)).sort((a, b) => (+(b.match(/(\d+) options$/) || [])[1] || 0) - (+(a.match(/(\d+) options$/) || [])[1] || 0))[0];
    if (!row) throw new StepFailed(`no "${brand}" brand in this retailer's catalogue (has: ${list.map((t) => t.replace(/ \d+ options$/, "")).join(", ")})`);
    await tapUntil(() => find(row), () => productTiles().length > 0, `the ${row.replace(/ \d+ options$/, "")} brand`, 6, 5000);
    return row.replace(/ \d+ options$/, "");
  }
  // product grid tiles: a tappable area holding a picture with "NAME PRICE"
  //  (the "NAME PRICE" label sits on a child, marked as a picture or not)
  const tileLabel = (e) => [...e.querySelectorAll("flt-semantics")].find((c) => / \d+(\.\d+)?$/.test(label(c)) && !/^Add to cart$/i.test(label(c)));
  // (a product's own page - "N Options (Tap to book)" - is not the grid, even though its picture has a price too)
  const productTiles = () => (find(/Options \(Tap to book\)/) || sheetOpen()) ? [] : tappables().filter((e) => (!label(e) || /M(?:S)?RP:?\s*[\d.]+$/i.test(label(e)) || /^[\w-]+$/.test(label(e))) && (tileLabel(e) || /M(?:S)?RP:?\s*[\d.]+$/i.test(label(e))))
    .filter((e) => box(e).height > 80 && box(e).width > 80 && box(e).top >= 60 + T() && box(e).top < H() - 40)
    .sort((a, b) => box(a).top - box(b).top || box(a).left - box(b).left);
  const tileName = (e) => label(tileLabel(e) || e);  // 8.09 "NAME 75" · 8.10 "CODE MRP: 75"
  // a tile's identity for "already opened": names repeat (8.09 shows "NAME PRICE", and many products share a name), so
  // the web test build adds where the tile sits in the scrolled grid (cy = its top in the grid's content, the same
  // wherever the grid is scrolled) and its column. Without the bridge: the name alone.
  function tileKey(e) {
    const name = tileName(e), q = QB(); if (!q) return "tile:" + name;
    const b = box(e), cx = b.left + b.width / 2, cyS = b.top + b.height / 2;
    const n = smallest(q.scan().filter((x) => x.kind === "button" && x.cy != null && inside(x, cx, cyS) && x.w > 60 && x.h > 60));
    return n ? `tile:${name}@${n.x}@${n.cy}` : "tile:" + name;
  }
  // every tile on screen with its key, from one scan (the grid loop needs them all at once)
  function tileKeys(tiles) {
    const q = QB(); const list = q ? q.scan().filter((x) => x.kind === "button" && x.cy != null && x.w > 60 && x.h > 60) : [];
    return tiles.map((e) => { const name = tileName(e); if (!list.length) return "tile:" + name;
      const b = box(e), n = smallest(list.filter((x) => inside(x, b.left + b.width / 2, b.top + b.height / 2)));
      return n ? `tile:${name}@${n.x}@${n.cy}` : "tile:" + name; });
  }

  const overallQty = () => { const t = texts().find((x) => /^Overall qty:\s*\d+/.test(x)); return t ? +t.match(/\d+/)[0] : null; };
  // the option tiles on a product's own page: label "CODE CODE PRICE" (picture + code + MRP)
  // (a booked option carries its quantity after the price: "CODE CODE PRICE QTY")
  const pageOptions = () => tappables().map((e) => ({ el: e, m: label(e).match(/^(\S+)\s+\1\s+[\d.]+(?:\s+(\d+))?$/) })).filter((x) => x.m)
    .map((x) => ({ el: x.el, code: x.m[1], booked: !!x.m[2] })).sort((a, b) => box(a.el).top - box(b.el).top || box(a.el).left - box(b.el).left);
  // the booking sheet that opens on a product
  // (an option already in the cart opens with "Update" instead of "Add to cart")
  const sheetOpen = () => !!(find(/^Add to cart$/i) || find(/^Update( Cart)?$/i));
  // the option code on the booking sheet: the value next to its first detail label. Each portal names that label
  // itself (debug "Option", QA "PC9"; MRP/"MSRP", Color/"ColorFamily"), so it is found by place: the label column
  // that holds the price row (a value starting with ₹), and the row just above that price row.
  function sheetOption() {
    const valueRight = (o) => { const y = box(o).top;
      const v = nodes().filter((e) => e !== o && Math.abs(box(e).top - y) < 6 && box(e).left > box(o).left && label(e)).sort((a, b) => box(a).left - box(b).left)[0];
      return v ? label(v) : ""; };
    const o = find("Option"); if (o) { const v = valueRight(o); if (v) return v; }
    if (!sheetOpen()) return "";
    const price = nodes().filter((e) => /^₹\s*[\d.,]+$/.test(label(e))).sort((a, b) => box(a).top - box(b).top)[0];
    if (!price) return "";
    const py = box(price).top;
    const pLabel = nodes().filter((e) => e !== price && Math.abs(box(e).top - py) < 6 && box(e).left < box(price).left && label(e)).sort((a, b) => box(b).left - box(a).left)[0];
    if (!pLabel) return "";
    const lx = box(pLabel).left;
    const above = nodes().filter((e) => Math.abs(box(e).left - lx) < 8 && box(e).top < py - 4 && box(e).top > py - 80 && label(e)).sort((a, b) => box(b).top - box(a).top)[0];
    return above ? valueRight(above) : "";
  }
  const sizeBoxes = () => [...D().querySelectorAll("flt-semantics input")].filter((e) => e.type !== "password");
  // one offer-month row of the sheet: its "−" and "+" buttons and the sets it shows (the sizes are multiplied by it)
  function monthRow(m) {
    const y = box(m).top + box(m).height / 2;
    const btns = tappables().filter((e) => e.getAttribute("role") === "button" && Math.abs(box(e).top + box(e).height / 2 - y) < 20 && box(e).left > box(m).right)
      .sort((a, b) => box(a).left - box(b).left);
    const num = nodes().filter((e) => /^\d+$/.test(label(e)) && Math.abs(box(e).top + box(e).height / 2 - y) < 20 && box(e).left > box(m).right)[0];
    return { minus: btns.length > 1 ? btns[0] : null, plus: btns[btns.length - 1] || null, value: num ? +label(num) : null };
  }
  // an offer month is whatever the retailer's season calls it ("July", "Aw26", "SS27-Drop1"...): a text on the sheet with
  // "-", a number and "+" on its own row to the right. A month name is accepted as before.
  const NOT_MONTH = /^(Total:?|Add to cart|Update( cart)?|Double Digit|Triple Digit|Option|MRP|WSP|Color|Dismiss|Remark|Save|Saved|See Ratio|Deselect)$/i;
  function isMonth(e) {
    const l = label(e);
    if (!l) return false;
    if (MONTHS.includes(l)) return true;
    if (l.length > 24 || /^[\d.₹\s]+$/.test(l) || NOT_MONTH.test(l) || !sheetOpen() || e.querySelector("input")) return false;
    const r = monthRow(e);
    return r.value != null && !!r.minus && !!r.plus && r.minus !== r.plus;
  }
  const monthLabels = () => nodes().filter(isMonth).sort((a, b) => box(a).top - box(b).top);
  // set the first month to `sets` and every other month to 0 - by reading the number, never by counting taps
  // (8.10 pre-fills the sets from the last booking: blind "+" taps doubled them)
  async function setMonths(sets) {
    const ms = monthLabels(); if (!ms.length) return false;
    for (let i = 0; i < ms.length; i++) {
      const want = i === 0 ? sets : 0;
      for (let k = 0; k < 12; k++) {
        const r = monthRow(ms[i]); if (r.value == null || r.value === want) break;
        const b = r.value < want ? r.plus : r.minus; if (!b) break;
        await reveal(b); b.click(); await sleep(300);
      }
    }
    return true;
  }
  function monthPlus() {
    const m = nodes().find(isMonth);
    if (!m) return null;
    const y = box(m).top + box(m).height / 2;
    return tappables().filter((e) => e.getAttribute("role") === "button" && Math.abs(box(e).top + box(e).height / 2 - y) < 20 && box(e).left > box(m).right)
      .sort((a, b) => box(b).left - box(a).left)[0] || null;
  }
  // the number shown with "Total:" (right of it or just under it). Size names can be numbers too (Women 23, 24…), so
  // a size box's own label never counts, and the closest number to the "Total:" label wins.
  function sheetTotal(from) {
    const tl = (from ? [from] : nodes().filter((e) => /^Total:?$/.test(label(e)))).sort((a, b) => box(b).top - box(a).top)[0];
    if (!tl) return null;
    const t = box(tl);
    const isBox = (e) => !!e.querySelector("input") || !!e.closest("flt-semantics")?.querySelector(":scope > input");
    const cand = nodes().filter((e) => e !== tl && /^\d+$/.test(label(e)) && !isBox(e)).map((e) => ({ e, r: box(e) }))
      .filter(({ r }) => r.top >= t.top - 6 && r.top <= t.bottom + 40 && Math.abs(r.left - t.left) < 140)
      .map((x) => ({ ...x, d: Math.abs(x.r.top - t.top) + Math.abs(x.r.left - t.right) * 0.5 }))
      .sort((a, b) => a.d - b.d)[0];
    return cand ? +label(cand.e) : null;
  }

  async function bookOne(sizes, pcs, sets, seen = new Set()) {
    const T0 = Date.now(), tm = (s) => { try { if (Array.isArray(globalThis.__bookTrace)) globalThis.__bookTrace.push(s + " " + (Date.now() - T0)); } catch { /* */ } };
    await waitFor(() => sheetOpen() || null, 15000, "booking sheet"); tm("sheet");
    // the sheet slides up: wait until its option code and size boxes are on screen
    await waitFor(() => (sheetOption() && sizeBoxes().length) || null, 15000, "size boxes on the booking sheet");
    await sleep(150); tm("boxes");
    const option = sheetOption();
    const boxes = sizeBoxes();
    if (!boxes.length) throw new StepFailed(`${option}: the booking sheet has no size boxes`);
    // already booked = picked earlier in this test, or the sheet offers "Update" instead of "Add to cart"
    // (8.10 pre-fills every size ratio with 1, so a filled box alone means nothing)
    if (seen.has(option) || find(/^Update/i)) return { option, skipped: true };
    // a new option opens with 0 sets in every offer month (8.10); sets already above 0 = this option is in the cart
    // (a Booking retailer's sheet still says "Add to cart" for it) - booking it again would only replace its line
    { const inCart = monthLabels().map((m) => monthRow(m).value).filter((v) => v != null);
      if (inCart.some((v) => v > 0) && nodes().filter((e) => /^Add to cart$/i.test(label(e))).length <= 1) return { option, skipped: true, inCart: true }; }
    // Layout 2 (some retailers): one section per offer month, each with its own size boxes, "Total: N" and "Add to Cart"
    const adds = nodes().filter((e) => /^Add to cart$/i.test(label(e))).sort((a, b) => box(a).top - box(b).top);
    if (adds.length > 1) {
      const months = nodes().filter((e) => MONTHS.includes(label(e)) || isMonth(e)).sort((a, b) => box(a).top - box(b).top);
      const m0 = months[0], m1 = months[1];
      const inSec = (e) => box(e).top > box(m0).top && (!m1 || box(e).top < box(m1).top);
      const secBoxes = () => sizeBoxes().filter(inSec).sort((a, b) => box(a).top - box(b).top || box(a).left - box(b).left);
      const sb = secBoxes();
      if (!sb.length) throw new StepFailed(`${option}: no size boxes under ${label(m0)}`);
      const n = Math.min(sizes, sb.length);
      // fast path: 8.10 pre-fills the first month from the last booking of this brand + category. When the first n boxes
      // already hold the pcs, the rest are empty and the app's own Total agrees, there is nothing to type: just Add.
      const t0 = () => { const t = nodes().filter((e) => /^Total:\s*\d+/.test(label(e))).sort((a, b) => box(a).top - box(b).top)[0]; if (t) return +label(t).match(/\d+/)[0];
        const tl = nodes().filter((e) => /^Total:?$/.test(label(e))).sort((a, b) => box(a).top - box(b).top)[0]; return tl ? sheetTotal(tl) : null; };
      tm("layoutB");
      // the month's own Total already equal to what is asked = the pre-filled boxes are right: don't touch them
      const pre = t0() === n * pcs;
      if (!pre) {
        // change only the boxes that differ (clear first, so "1" + "1" never becomes "11")
        for (let i = 0; i < n; i++) if (String(valOf(secBoxes()[i])) !== String(pcs)) await typeInto(secBoxes()[i], pcs);
        for (let i = n; i < secBoxes().length; i++) if (+valOf(secBoxes()[i]) > 0) await typeInto(secBoxes()[i], 0);
        if (t0() !== n * pcs) for (let i = 0; i < n; i++) if (valOf(secBoxes()[i]) === "") await typeInto(secBoxes()[i], pcs);
      }
      const want = n * pcs;
      // each month's "Total: N" and "Add to Cart" come in month order (the first ones belong to the first month)
      const total0 = () => { const t = nodes().filter((e) => /^Total:\s*\d+/.test(label(e))).sort((a, b) => box(a).top - box(b).top)[0]; if (t) return +label(t).match(/\d+/)[0];
        const tl = nodes().filter((e) => /^Total:?$/.test(label(e))).sort((a, b) => box(a).top - box(b).top)[0]; return tl ? sheetTotal(tl) : null; };
      for (let k = 0; k < 10 && total0() !== want; k++) await sleep(300);
      if (total0() != null && total0() !== want) {   // retype once - a pre-filled ratio may not have counted
        for (let i = 0; i < n; i++) await typeInto(secBoxes()[i], pcs);
        for (let k = 0; k < 10 && total0() !== want; k++) await sleep(300);
      }
      const shown = total0(); tm("typedB total " + shown + "/" + want);
      if (shown != null && shown !== want) throw new StepFailed(`${option}: ${label(m0)} shows ${shown} pcs, expected ${want} (${n} size(s) × ${pcs})`);
      // tap THIS month's "Add to Cart" only. Once it is added it turns into "Update cart" and the next "Add to Cart" on the
      // sheet is the next month's - re-finding "the first Add to Cart" on a retry would book that month too (extra pcs).
      const addEl = nodes().filter((e) => /^Add to cart$/i.test(label(e))).sort((a, b) => box(a).top - box(b).top)[0];
      const updates = () => nodes().filter((e) => /^Update( cart)?$/i.test(label(e))).length;
      const upd0 = updates();
      const added = () => !sheetOpen() || updates() > upd0 || !addEl || !addEl.isConnected || !/^Add to cart$/i.test(label(addEl)) || has(/Added|Saved Successfully|Updated/i);
      await tapUntil(() => (addEl && addEl.isConnected && /^Add to cart$/i.test(label(addEl)) ? addEl : null), added, `Add to Cart (${label(m0)})`, 6, 1500).catch(() => {});
      // the sheet closes by itself after an add: let it, so the next "back" does not leave the product grid too
      for (let k = 0; k < 10 && sheetOpen(); k++) await sleep(200);
      tm("addedB open=" + sheetOpen());
      if (!added()) throw new StepFailed(`${option}: Add to Cart did nothing - the sheet shows ${sizeBoxes().filter(inSec).map((b) => valOf(b) || "·").join("/")} in the size boxes` +
        (dialogText() ? ` · the app said: ${dialogText().slice(0, 120)}` : "") + " (a size box may hold a value the app does not allow)");
      return { option, pcs: shown ?? want, sizes: n, month: label(m0) };
    }
    const n = Math.min(sizes, boxes.length);
    // fast path as above: pre-filled boxes that already match, and a Total that agrees (sets are added below)
    tm("layoutA");
    // set the offer month FIRST, then look: if the app's Total already equals what the step asks for, the pre-filled
    // boxes are right - add to cart without touching them. Otherwise change only the boxes that differ.
    // (a pre-filled box can read empty to the script even when it shows a number, so the Total is the judge)
    const hasMonth = await setMonths(sets);
    const want = n * pcs * (hasMonth ? sets : 1);
    await sleep(250);
    let preT = sheetTotal();
    for (let k = 0; k < 4 && preT !== want; k++) { await sleep(250); preT = sheetTotal(); }
    if (preT !== want) {
      const bx = () => sizeBoxes();
      for (let i = 0; i < n; i++) if (String(valOf(bx()[i])) !== String(pcs)) await typeInto(bx()[i], pcs);
      for (let i = n; i < bx().length; i++) if (+valOf(bx()[i]) > 0) await typeInto(bx()[i], 0);
      // boxes that read empty but still count (pre-filled): the Total says so - type those too
      if (sheetTotal() !== want) for (let i = 0; i < n; i++) if (valOf(bx()[i]) === "") await typeInto(bx()[i], pcs);
    }
    tm("typed pre=" + (preT === want));
    // the total can lag behind the boxes: wait for it, and type the sizes once more if it still disagrees
    let shown = sheetTotal();
    for (let k = 0; k < 10 && shown != null && shown !== want; k++) { await sleep(300); shown = sheetTotal(); }
    if (shown != null && shown !== want) {
      for (let i = 0; i < n; i++) await typeInto(sizeBoxes()[i], pcs);
      for (let i = n; i < sizeBoxes().length; i++) if (+valOf(sizeBoxes()[i]) > 0) await typeInto(sizeBoxes()[i], 0);
      for (let k = 0; k < 10 && sheetTotal() !== want; k++) await sleep(300);
      shown = sheetTotal();
    }
    tm("total " + shown + "/" + want);
    if (shown != null && shown !== want) throw new StepFailed(`${option}: booking sheet shows ${shown} pcs, expected ${want} (${n} size(s) × ${pcs} × ${hasMonth ? sets : 1} set(s))`);
    await tapUntil(() => find(/^Add to cart$/i), () => !sheetOpen(), "Add to cart", 6, 1500).catch(() => {});
    tm("added");
    if (sheetOpen()) throw new StepFailed(`${option}: Add to cart did nothing - the size boxes show ${sizeBoxes().map((b) => valOf(b) || "·").join("/")}` +
      (dialogText() ? ` · the app said: ${dialogText().slice(0, 120)}` : "") + " (a size box may hold a value the app does not allow)");
    return { option, pcs: shown ?? want, sizes: n };
  }

  // the top-left back arrow of a pushed page, if there is one
  const backButton = () => tappables().filter((e) => { const q = box(e); return q.width > 0 && q.left <= 20 && q.right >= 20 && q.top <= 20 + T() && q.bottom >= 20 + T(); })
    .sort((x, y) => box(x).width * box(x).height - box(y).width * box(y).height)[0] || null;
  // back to the product grid from a booking card or a product's own page - each step confirmed
  // a confirmation the app shows when a sheet with typed values is closed ("Do you still want to continue?" Yes/No):
  // when the test is leaving the sheet on purpose, the answer is Yes
  async function answerLeave() {
    const msg = texts().join(" ");
    if (!/continue\?|discard|are you sure|unsaved|changes will be lost/i.test(msg)) return false;
    const yes = find(/^(Yes|OK|Continue|Discard|Leave)$/i); if (!yes) return false;
    tapEl(yes); await sleep(700); return true;
  }
  async function closeToGrid() {
    for (let k = 0; k < 10; k++) {
      if (productTiles().length) return true;
      if (await answerLeave()) continue;
      if (sheetOpen()) {
        // give a closing sheet a moment first; then prefer the sheet's own Dismiss (back would leave the grid if the
        // sheet closed in between)
        for (let w = 0; w < 5 && sheetOpen(); w++) await sleep(200);
        if (!sheetOpen()) continue;
        await tapUntil(() => (sheetOpen() ? find("Dismiss") || backButton() : null), () => !sheetOpen(), "Dismiss", 3, 3000).catch(() => {});
        continue;
      }
      if (find(/Options \(Tap to book\)/)) {
        await tapUntil(backButton, () => productTiles().length > 0 || !find(/Options \(Tap to book\)/), "back to the products", 3, 4000).catch(() => {});
        continue;
      }
      await sleep(800);   // the screen is still changing
    }
    return productTiles().length > 0;
  }

  // "Mens | 2 Option | Non-Core": the count in the Detailed Brand Report's header. The middle word is the portal's own
  // name for an option ("Option" on debug, "PC9" on QA), so it is read by its place between the bars.
  function hdrOptions() {
    for (const x of texts()) { const m = x.match(/^[^|]+\|\s*(\d+)\s+[^|]+\|/); if (m) return +m[1]; }
    return null;
  }
  /* ---------- cart: delete options (Detailed Brand Report: trash button per row, checked by the "N Option" count) ---------- */
  const backArrow = () => tappables().filter((e) => { const q = box(e); return q.top <= 8 + T() && q.bottom > T() && q.left <= 8 && q.width <= 64; })[0] || null;
  async function goBackOnce() { const b = backArrow(); if (b) { tapEl(b); await sleep(1200); return true; } return false; }
  // categories in the cart: their name cell + the tappable "options" cell on the same row
  function cartCategoryCells(brand) {
    const cells = nodes().filter((e) => e.matches("[flt-tappable]") && /^\d+$/.test(label(e)));
    // the category name is plain text on one portal and the link itself on another (QA): take the row either way
    const seenN = new Set(), names = nodes().filter((e) => /^[A-Za-z].*-.+/.test(label(e)) && !/total/i.test(label(e)))
      .filter((e) => { const k = label(e) + "@" + Math.round(box(e).top / 8); if (seenN.has(k)) return false; seenN.add(k); return true; });
    return names.filter((n) => !brand || brand === "Any" || label(n).toLowerCase().startsWith(String(brand).toLowerCase().replace(/s?$/, "")))
      .map((n) => ({ name: label(n), cell: cells.filter((c) => Math.abs(box(c).top + box(c).height / 2 - (box(n).top + box(n).height / 2)) < 20).sort((a, b) => box(a).left - box(b).left)[0] || (n.matches("[flt-tappable]") ? n : null) }))
      .filter((x) => x.cell);
  }
  // every option in the cart with its quantity, read from each category's Detailed Brand Report (10 rows a page)
  async function cartOptionQtys() {
    const out = [];
    await tab(4); await sleep(800);
    const n = cartCategoryCells("Any").length;
    for (let c = 0; c < n; c++) {
      await tab(4); await sleep(700);
      const cat = cartCategoryCells("Any")[c]; if (!cat) break;
      tapEl(cat.cell);
      await waitFor(() => hdrOptions() != null || null, 8000, "the category's options").catch(() => {});
      await sleep(800);
      for (let pg = 0; pg < 60; pg++) {
        const head = nodes().find((e) => label(e) === "Qty");
        const qx = head ? box(head).left + box(head).width / 2 : null;
        for (const r of nodes().filter((e) => /^(\S+) \1$/.test(label(e)))) {
          const code = label(r).split(" ")[0], y = box(r).top + box(r).height / 2;
          const q = nodes().filter((e) => e.matches("[flt-tappable]") && /^\d+$/.test(label(e)) && Math.abs(box(e).top + box(e).height / 2 - y) < 26)
            .sort((a, b) => (qx == null ? box(a).left - box(b).left : Math.abs(box(a).left + box(a).width / 2 - qx) - Math.abs(box(b).left + box(b).width / 2 - qx)))[0];
          if (!out.some((o) => o.code === code)) out.push({ code, qty: q ? +label(q) : null, category: cat.name });
        }
        const range = texts().find((t) => /^\d+[–-]\d+ of \d+$/.test(t));
        const m = range && range.match(/[–-](\d+) of (\d+)/);
        if (!m || +m[1] >= +m[2]) break;
        const nx = find("Next page"); if (!nx) break;
        const before = range; tapEl(nx);
        await waitFor(() => (texts().find((t) => /^\d+[–-]\d+ of \d+$/.test(t)) !== before) || null, 5000, "next page").catch(() => {});
        await sleep(400);
      }
      await goBackOnce();
    }
    return out;
  }
  async function removeOptions(count, brand) {
    // Detailed Brand Report: each row = option label, Category, Qty, MRP and a trash button (off to the right; the
    // semantics click works without swiping). A page refills to 10 rows after a delete, so the proof is the header's
    // "N Option" going down by one, not the number of trash buttons.
    let removed = 0, pcs = 0; const gone = [];
    const hdrN = hdrOptions;
    for (let round = 0; round < 60 && (count === 0 || removed < count); round++) {
      await tab(4); await sleep(700);
      const cats = cartCategoryCells(brand);
      if (!cats.length) break;
      tapEl(cats[0].cell);
      await waitFor(() => hdrN() != null || null, 8000, "the category's options").catch(() => {});
      await sleep(600);
      for (let k = 0; k < 400 && (count === 0 || removed < count); k++) {
        const n0 = hdrN(); if (!n0) break;
        // a row's option: "CODE CODE" (picture + link) or just "CODE", under the table's header row
        const headTop = Math.max(0, ...nodes().filter((e) => /^(Category|Qty)$/.test(label(e))).map((e) => box(e).top));
        const row = nodes().filter((e) => /^(\S+)( \1)?$/.test(label(e)) && /-/.test(label(e)) && /\d/.test(label(e)) && box(e).top > headTop)
          .sort((a, b) => box(a).top - box(b).top || label(b).length - label(a).length)[0];
        if (!row) break;
        const y = box(row).top + box(row).height / 2;
        const same = (e) => Math.abs(box(e).top + box(e).height / 2 - y) < 26;
        const head = nodes().find((e) => label(e) === "Qty");
        const qtyCell = nodes().filter((e) => e.matches("[flt-tappable]") && /^\d+$/.test(label(e)) && same(e))
          .sort((a, b) => head ? Math.abs(box(a).left - box(head).left) - Math.abs(box(b).left - box(head).left) : box(a).left - box(b).left)[0];
        // the trash icon: in the web test build every button of the row is known, also the ones off to the right of the
        // table - try the row's unlabelled buttons from the right; otherwise the row's right-most unlabelled tap target
        const gone1 = () => { const n = hdrN(); return (n == null || n < n0) || null; };
        const confirmDel = async () => { const y1 = find(/^(Yes|Delete|OK|Confirm|Remove)$/i); if (y1 && /delete|remove|sure|continue/i.test(texts().join(" "))) { tapEl(y1); await sleep(500); return true; } return false; };
        const tries = [];
        const q = QB();
        const rowBtns = () => (q ? q.scan().filter((n) => n.kind === "button" && Math.abs(n.y + n.h / 2 - y) < 26) : []);
        const isBin = (n) => n.icon === "delete" || /^[\ue000-\uf8ff]$/.test(String(n.label || "").trim());   // older builds: the icon is the label
        if (q) {
          for (const n of rowBtns().filter(isBin).sort((a, b) => b.x - a.x).slice(0, 2)) tries.push(() => q.press(n.id));
          tries.push(() => { const n = rowBtns().filter((n) => !/[A-Za-z0-9]/.test(n.label || "")).sort((a, b) => b.x - a.x)[0]; if (n) q.press(n.id); });
        }
        const sem = nodes().filter((e) => e.matches("[flt-tappable]") && !label(e) && same(e)).sort((a, b) => box(b).left - box(a).left);
        for (const e of sem) { tries.push(() => e.click()); tries.push(() => tapEl(e)); }
        if (!tries.length) throw new StepFailed(`no trash button on the row of ${label(row).split(" ")[0]}`);
        let ok = null;
        for (const t of tries.slice(0, 5)) {
          t(); await sleep(400); await confirmDel();
          ok = await waitFor(gone1, 4000, "the option to go").catch(() => null);
          if (ok) break;
          if (!hdrN()) { const b = backButton(); if (b) { tapEl(b); await sleep(800); } }   // the wrong button opened a page: come back
          if (!hdrN()) break;
        }
        if (!ok && gone1()) ok = true;
        if (!ok) throw new StepFailed(`the trash icon of ${label(row).split(" ")[0]} did not remove it (the list still shows ${n0}; screen: ${texts().slice(0, 12).join(" / ").slice(0, 200)})`);
        removed++; pcs += qtyCell ? +label(qtyCell) || 0 : 0; gone.push(label(row).split(" ")[0]);
        await sleep(300);
        if (hdrN() == null) break;   // the category is empty: the app went back to the cart
      }
      if (hdrN() != null) await goBackOnce();
    }
    return { removed, pcs, options: gone };
  }

  /* ---------- Reports: Size at Category / Size at Fit - select options for one size, Edit Size, Save Changes ---------- */
  async function openReport(re) {
    await tab(3); await sleep(1000);
    let el = null;
    for (let i = 0; i < 10 && !el; i++) { el = find(re); if (!el) { scrollDown(); await sleep(700); } }
    if (!el) throw new StepFailed(`no "${re.source}" report in the Reports tab`);
    await reveal(el);
    await tapUntil(() => find(re), () => !find(re) || has(/ \/ /), `the ${label(el)}`, 3, 4000);
    await sleep(1500);
  }
  async function sizeEdit(kind, size, options, value) {
    const re = kind === "Size at Fit" ? /^Size.*Fit/i : /^Size.*Categ/i;
    await openReport(re);
    // the first size row of the first group (or the size asked for)
    const sizeRows = () => nodes().filter((e) => e.matches("[flt-tappable]") && label(e) && !/^\d+$/.test(label(e)) && box(e).left < Win().innerWidth * 0.4 && box(e).top > 120 + T());
    const row = (size ? sizeRows().find((e) => label(e).trim().toLowerCase() === String(size).trim().toLowerCase()) : null) || sizeRows().sort((a, b) => box(a).top - box(b).top)[0];
    if (!row) throw new StepFailed(`${kind}: no size rows on the report (empty cart?)`);
    const theSize = label(row).trim();
    await tapUntil(() => row.isConnected ? row : null, () => has(/Edit Size/), `size ${theSize}`, 3, 4000);
    await sleep(800);
    const boxes = () => nodes().filter((e) => e.getAttribute("role") === "checkbox").sort((a, b) => box(a).top - box(b).top);
    const rows = boxes().slice(1);
    if (!rows.length) throw new StepFailed(`${kind} ${theSize}: no options listed`);
    const pick = options && options < rows.length ? rows.slice(0, options) : rows;
    if (pick.length === rows.length) { tapEl(boxes()[0]); await sleep(600); }
    else for (const c of pick) { tapEl(c); await sleep(250); }
    const ticked = boxes().slice(1).filter((c) => c.getAttribute("aria-checked") === "true").length;
    if (!ticked) throw new StepFailed(`${kind} ${theSize}: no option could be ticked`);
    // quantities of the ticked options before the edit (Qty column, same row as the checkbox)
    const qtyOf = (c) => { const t = box(c).top + box(c).height / 2; const q = nodes().filter((e) => /^\d+$/.test(label(e)) && Math.abs(box(e).top + box(e).height / 2 - t) < 14).sort((a, b) => box(b).left - box(a).left)[0]; return q ? +label(q) : 0; };
    const oldQty = boxes().slice(1).filter((c) => c.getAttribute("aria-checked") === "true").reduce((a, c) => a + qtyOf(c), 0);
    const edit = () => find(/^Edit Size/);
    await tapUntil(edit, () => has(/for \d+ options?/i), "Edit Size", 3, 4000);
    const inp = await waitFor(() => nodes().map((e) => e.querySelector(":scope > input")).filter(Boolean)[0] || null, 6000, "the size box");
    if (String(value).length >= 2) { const dd = find(/^Double Digit$/); if (dd && String(value).length === 2) { tapEl(dd); await sleep(300); } }
    await typeInto(inp, value);
    await tapUntil(() => find(/Save Changes/), () => !has(/for \d+ options?/i), "Save Changes", 3, 5000);
    await sleep(1200);
    return { size: theSize, ticked, oldQty, value: +value, kind };
  }

  async function confirmOrder() {
    await tab(4);
    const btn = await waitFor(() => find("SAVE") || find("CONFIRM ORDER"), 15000, "SAVE button");
    const how = label(btn);
    // tap once and let the app work, however long the server takes; tap again only if the app sits idle without
    // having moved on (no call in flight, no progress message) - a second tap while it saves would save twice
    await tapPatiently(() => find("SAVE") || find("CONFIRM ORDER"), () => !!find("Submit"), how);
    await sleep(600);
    const W = Win().innerWidth, Hh = H();
    await stroke(W * 0.25, Hh * 0.35, W * 0.6, Hh * 0.55);
    await stroke(W * 0.3, Hh * 0.55, W * 0.7, Hh * 0.3);
    await tapPatiently(() => find("Submit"), () => !find("Submit") || has(/submitted successfully/i) || (!!dialogText() && !PROGRESS.test(dialogText())), "Submit");
    // the app's own answer, however long it takes: "submitted successfully", or the message it shows
    const t0 = Date.now();
    for (;;) {
      semantics();
      if (has(/submitted successfully/i)) return { how, seconds: Math.round((Date.now() - t0) / 1000) };
      const msg = dialogText();
      if (msg && !PROGRESS.test(msg)) throw new StepFailed("submit: the app said " + msg.slice(0, 200));
      if (Date.now() - t0 > 1800000) throw new StepFailed("submit: the app showed no answer in 30 minutes");
      await sleep(500);
    }
  }
  async function logoutAfterSubmit() {
    await waitFor(() => find("Logout"), 1800000, "Logout button");
    await tapPatiently(() => find("Logout"), () => has("Welcome Back!"), "Logout");
  }
  // tap, then wait for the app however long it takes. Busy = a server call in flight or a progress message on
  // screen. Only when the app has been idle for 10 s without the expected result is the button tapped again (5 at most).
  async function tapPatiently(get, done, what) {
    const busy = () => { try { return (Win().__qnet || 0) > 0; } catch { return false; } } ;
    for (let taps = 0; taps < 5; taps++) {
      const el = await waitFor(() => get() || (done() ? "done" : null), 1800000, what);
      if (el === "done") return;
      tapEl(el);
      let idleSince = Date.now(); const t0 = Date.now();
      for (;;) {
        await sleep(400); semantics();
        if (done()) return;
        const msg = dialogText();
        if (busy() || (msg && PROGRESS.test(msg))) idleSince = Date.now();
        if (Date.now() - idleSince > 10000) break;           // idle, nothing happened: tap again
        if (Date.now() - t0 > 1800000) throw new StepFailed(`${what}: the app showed no answer in 30 minutes`);
      }
    }
    throw new StepFailed(`${what}: tapped 5 times, the app did not move on`);
  }

  // ---- Rating / RTB (8.10) ----
  const gradeButtons = () => nodes().filter((e) => /^[A-J]$/.test(label(e)) && box(e).width >= 50 && box(e).width <= 90 && box(e).height >= 50 && box(e).top > 300)
    .filter((e, i, a) => a.findIndex((x) => Math.abs(box(x).left - box(e).left) < 4 && Math.abs(box(x).top - box(e).top) < 4) === i)
    .sort((a, b) => box(a).top - box(b).top || box(a).left - box(b).left);
  const gradeShown = () => { const g = nodes().find((e) => /^Grade:$/.test(label(e))); if (!g) return null; const y = box(g).top;
    const v = nodes().find((e) => /^[A-J]$/.test(label(e)) && Math.abs(box(e).top - y) < 14 && box(e).left > box(g).right - 2); return v ? label(v) : ""; };
  async function tapGrade(g) {
    const el = gradeButtons().find((e) => label(e) === g);
    if (!el) throw new StepFailed(`no grade ${g} on the sheet (grades: ${gradeButtons().map(label).join(", ") || "none"})`);
    el.click(); await sleep(500);
  }
  async function addFromSheet() {
    const add = () => nodes().find((e) => /^Add to cart$/i.test(label(e)) && e.hasAttribute("flt-tappable")) || find(/^Add to cart$/i);
    await tapUntil(add, () => !sheetOpen() || null, "Add to cart", 4, 2500);
  }
  async function openDrawer() {
    for (let k = 0; k < 3 && !has("Navigation menu"); k++) {
      const b = tappables().filter((e) => box(e).top < 120 + T() && box(e).bottom > T() && box(e).left < 80 && box(e).width > 0 && box(e).width < 70)[0];
      if (b) b.click(); else tapAt(28, 80 + T());
      await sleep(1000);
    }
    if (!has("Navigation menu")) throw new StepFailed("the menu did not open");
  }
  // the Rating to Qty Conversion page: accordions "Brand: X | Category: Y"; open one -> table Size x grades + Save
  async function rtbConfigure(brandWord, count, valueOf) {
    await tab(0); await openDrawer();
    const item = nodes().find((e) => label(e) === "Rating to Qty Conversion");
    if (!item) throw new StepFailed('the menu has no "Rating to Qty Conversion" (only RTB retailers have it)');
    await tapUntil(() => item, () => has(/^\* Fill the size ratio/) || null, "Rating to Qty Conversion", 3, 4000);
    const heads = () => nodes().filter((e) => /^Brand: .+ \| Category: /.test(label(e)) && e.hasAttribute("flt-tappable"));
    let brand = null;
    const all = heads().map(label);
    const brands = [...new Set(all.map((t) => t.match(/^Brand: (.+?) \|/)[1]))];
    const w = String(brandWord).toLowerCase();
    brand = brands.find((x) => x.toLowerCase() === w) || brands.find((x) => x.toLowerCase().startsWith(w)) ||
      (w === "collection" ? brands.filter((x) => !/^(mens?|womens?|pack test)$/i.test(x)).slice(-1)[0] : null);
    if (!brand) throw new StepFailed(`no ${brandWord} categories on the page (brands: ${brands.join(", ")})`);
    const cats = all.filter((t) => t.startsWith(`Brand: ${brand} |`)).map((t) => t.split("| Category: ")[1]);
    const done = {};
    for (const [ci, cat] of cats.slice(0, count).entries()) {
      const head = () => heads().find((e) => label(e) === `Brand: ${brand} | Category: ${cat}`);
      await reveal(head()); head().click(); await sleep(1200);
      // the open table: its column heads (A B C D) and size rows sit under this header, up to its Save
      const h = head(); const top = box(h).bottom;
      const save = nodes().filter((e) => label(e) === "Save" && box(e).top > top).sort((a, b) => box(a).top - box(b).top)[0];
      if (!save) throw new StepFailed(`${cat}: the table did not open`);
      const bottom = box(save).top;
      const colHeads = nodes().filter((e) => /^[A-J]$/.test(label(e)) && box(e).top > top && box(e).top < bottom).sort((a, b) => box(a).left - box(b).left);
      const grades = [...new Set(colHeads.map(label))];
      const sizeLabels = nodes().filter((e) => box(e).left < 90 && box(e).top > (colHeads[0] ? box(colHeads[0]).bottom : top) && box(e).top < bottom && label(e) && !/^(Size|Save|Copy Last|Double Digit|Triple Digit)$/.test(label(e)));
      const inputs = [...D().querySelectorAll("flt-semantics input")].filter((e) => box(e).top > top && box(e).top < bottom);
      const table = {};
      for (const sz of sizeLabels) {
        const y = box(sz).top + box(sz).height / 2, size = label(sz);
        for (const gh of colHeads) {
          const g = label(gh), cx = box(gh).left + box(gh).width / 2;
          const inp = inputs.find((x) => Math.abs(box(x).top + box(x).height / 2 - y) < 22 && box(x).left <= cx && box(x).right >= cx - 4);
          if (!inp) continue;
          const v = valueOf(g, grades.indexOf(g), ci);
          await typeInto(inp, v);
          (table[g] ||= {})[size] = v;
        }
      }
      if (!Object.keys(table).length) throw new StepFailed(`${cat}: could not find the size boxes of the table`);
      await reveal(save); save.click(); await sleep(1500);
      done[`${brand}|${cat}`] = table;
    }
    return { brand, done, cats };
  }
  // open an option by its code with the app's own "Search by product code" box on Home (no grid scrolling)
  async function openByCode(codeText) {
    await tab(0);
    const q = QB();
    const field = q ? q.scan().find((n) => n.kind === "input" && /search by product code/i.test(`${n.label} ${n.hint}`)) : null;
    if (field) { q.setText(field.id, String(codeText)); q.submit(field.id); }
    else {
      const inp = [...D().querySelectorAll("flt-semantics input")].find((e) => /search by product code/i.test(e.getAttribute("aria-label") || ""));
      if (!inp) throw new StepFailed('no "Search by product code" box on Home');
      await typeInto(inp, codeText);
    }
    await sleep(1200);
    const hit = () => sheetOpen() || gradeButtons().length || find(/Options \(Tap to book\)/) ||
      productTiles().find((t) => tileName(t).split(/\s+/)[0] === String(codeText) || tileName(t).startsWith(String(codeText)));
    const r = await waitFor(() => hit() || null, 15000, `the search result for ${codeText}`);
    if (r && r.tagName) await tapUntil(() => (r.isConnected ? r : null), () => sheetOpen() || gradeButtons().length || find(/Options \(Tap to book\)/) || null, `product ${codeText}`, 3, 5000);
    return true;
  }
  return { stroke, bridge: QB, valOf, openByCode, tab, cartOptionQtys, overallQty, gradeButtons, gradeShown, tapGrade, addFromSheet, openDrawer, rtbConfigure, setMonths, sheetTotal, typeInto, setFocusWait: (n) => { FOCUS_WAIT = n; }, pageOptions, removeOptions, sizeEdit, openReport, reveal, D, Win, nodes, label, texts, has, find, tap, tapEl, tapAt, tapUntil, pressEl, back, wheel, scrollDown, waitFor, sleep, load, login, cartTotals, brands, openBrand,
    productTiles, tileName, tileKey, tileKeys, bookOne, answerLeave, sheetOpen, closeToGrid, confirmOrder, logoutAfterSubmit, dialogText, semantics, apiCalls: () => [] };
}

// the step types this phone can do; a test with any other step runs on the simulator instead (app.js)
export const REAL_STEPS = new Set(["login", "empty_cart", "book", "check_cart", "remove", "sync", "confirm", "logout", "search", "filter", "wait", "create_retailer", "use_retailer", "copy_order", "report",
  "live_orders", "portal_check", "app_report", "app_edit_size", "set_last_year", "set_wsp_slot", "open_portal", "op_check", "rate", "rtb_config", "rtb_book", "rating_portal", "rtb_portal", "order_module", "book_mix", "scan_book", "export_cart", "export_check", "add_retailer", "multi_book", "multi_mix", "multi_check", "multi_confirm", "multi_portal_check", "cart_edit", "qps_check", "qps_reach", "growth_check", "wsp_check", ...Object.keys(TS_BLOCKS), "bug"]);
// The test steps on the real app. env: { portalLive(code), caseName }
export async function runReal(step, d, code, pw, facts, rawSteps, env = {}) {
  const steps = normalizeSteps(rawSteps);
  if (!steps.length) throw new StepFailed("this test case has no steps");
  // checks of known bugs: each brings its own steps, its own retailer and its own phone (bugs.js)
  const bugs = steps.filter((x) => isBug(x.type)), plays = steps.filter((x) => isPlay(x.type)), own = { d, frame: env.frame, facts, live: env.portalLive, say: (t) => { try { if (env.progress) env.progress(t); } catch { /* only a message */ } } };
  if (bugs.length) { const C = bugCheck(own); for (const b of bugs) await C.run(b.id, step, b); return; }
  // whole situations of a tradeshow: the same way, each with its own new retailers (shows.js)
  if (plays.length) { for (const b of plays) await showPlay(own).run(b.id, step); return; }
  // a step that needs the app open, with no Log in before it, logs in inside its own row (rows stay aligned)
  const runStep = step;
  step = (n, fn) => runStep(n, async () => {
    let pre = "";
    if (st.pendingLogin) { st.pendingLogin = false; const l = await doLogin(true); pre = l.note + " · "; }
    const out = await fn();
    if (!pre) return out;
    if (out && typeof out === "object") return { ...out, warning: true, note: pre + (out.note || "") };
    return pre + (out ?? "");
  });
  const qr = { code, pw };
  const who = { code, pw };
  const switchTo = (r) => { st.multi = null; if (r.code !== who.code) { st.walk = {}; st.tried = {}; st.rated = {}; st.mix = null; st.gone = []; } who.code = r.code; who.pw = r.password; facts.retailer_code = r.code; facts.retailer_password = r.password; };
  const liveQty = (x) => (x ? (x.listed ? x.quantity : 0) : null);
  const st = { expected: 0, options: 0, loggedIn: false, op: false, lastQty: null, submitted: null, tried: {}, walk: {} };
  const byId = () => !!(d.byId && d.byId());                       // the web build tells every element by ID (realid.js)
  const say = (t) => { try { if (env.progress) env.progress(t); } catch { /* only a message */ } };

  // ---- Rating / RTB retailers (the real 8.10 sheets) ----
  // walk the brand's grid: every tile not seen yet, scrolling down when the screen's tiles are done
  async function eachTile(brand, want, fn) {
    await d.openBrand(brand); await d.sleep(800);
    const seen = new Set(); let done = 0, scrolls = 0, idle = 0;
    while (done < want && scrolls < 5000) {
      if (!d.productTiles().length) { await d.closeToGrid().catch(() => {}); if (!d.productTiles().length) { await d.openBrand(brand); await d.sleep(800); } }
      const tl = d.productTiles(), keys = d.tileKeys(tl);
      const ti = keys.findIndex((k) => !seen.has(k)), tile = ti >= 0 ? tl[ti] : null;
      if (!tile) {
        const before = keys.join("|"); let moved = false;
        for (let k = 0; k < 2 && !moved; k++) { const r = d.scrollDown(); await d.sleep(r ? 500 : 900); moved = d.tileKeys(d.productTiles()).join("|") !== before; }
        scrolls++; if (!moved && ++idle >= 2) break; continue;
      }
      idle = 0; const name = d.tileName(tile); seen.add(keys[ti]);
      try {
        await d.tapUntil(() => (tile.isConnected ? tile : null), () => d.gradeButtons().length > 0 || d.sheetOpen() || d.find(/Options \(Tap to book\)/) || null, `product "${name}"`, 3, 5000);
        if (await fn(name)) done++;
      } catch (e) { (st.skipped ||= []).push(`${name}: ${String(e.message || e).slice(0, 80)}`); }
      for (let k = 0; k < 3 && (d.sheetOpen() || d.gradeButtons().length); k++) { const x = d.find("Dismiss"); if (x) x.click(); await d.sleep(600); }
      await d.closeToGrid().catch(() => {});
    }
    return done;
  }
  const sheetCode = () => d.texts().find((t) => /^[0-9A-Z]{3,6}-[\w-]{3,}$/.test(t) && !/^(MRP|WSP)/.test(t)) || null;
  // what a walk over the grid came to: said in words, a warning for anything that was passed over
  function walkNotes(r, want, word) {
    const w = [];
    if (r.note) w.push(r.note);
    if (r.out.length < want) w.push(r.out.length ? `only ${r.out.length} more ${r.brand} options could be ${word} - all of them were` : `no ${r.brand} option was left to be ${word}`);
    if (r.problems.length) w.push(`${r.problems.length} option(s) passed over: ${r.problems.slice(0, 4).map((p) => `${p.code} (${p.skip})`).join("; ")}`);
    const min = r.out.filter((x) => x.note); if (min.length) w.push(`${min.length} option(s): ${min.slice(0, 3).map((x) => `${x.code} ${x.note}`).join("; ")}`);
    const odd = r.out.filter((x) => x.odd != null); if (odd.length) w.push(`${odd.length} option(s) show other pieces than typed: ${odd.slice(0, 4).map((x) => `${x.code} ${x.odd} instead of ${x.pcs}`).join("; ")}`);
    return w;
  }
  const listed = (codes) => codes.slice(0, 12).join(", ") + (codes.length > 12 ? ` ... and ${codes.length - 12} more` : "");
  async function rateById(b) {
    st.walk.rated = st.rated ||= {};
    const r = await d.rateMany({ brand: b.brand, category: b.category, options: b.options }, st.walk, say);
    if (!r.out.length) throw new StepFailed(`no option could be rated${r.problems.length ? `: ${r.problems.slice(-2).map((p) => `${p.code}: ${p.skip}`).join(" | ")}` : ""}`);
    const by = {}; r.out.forEach((x) => { by[x.grade] = (by[x.grade] || 0) + 1; });
    const w = walkNotes(r, b.options, "rated");
    return { rated: r.out.length, grades: by, ...(w.length ? { warning: true } : {}), note: `${r.out.length} ${r.brand} options rated · ` + Object.entries(by).map(([g, c]) => `${g}: ${c}`).join(", ") + (w.length ? ` · ⚠ ${w.join(" · ")}` : "") };
  }
  async function rtbBookById(b) {
    const conf = st.rtbConf || {}; if (!Object.keys(conf).length) throw new StepFailed("fill Rating to Qty Conversion first (rtb_config in this test)");
    const brand = Object.keys(conf)[0].split("|")[0];
    st.walk.rtb = st.rtbBooked ||= {};
    // only the categories of the table can be booked by grade: one after the other, with the brand's filter
    const r = { brand, out: [], problems: [], skipped: [], note: "" };
    for (const k of Object.keys(conf)) {
      const n = r.out.length; if (n >= b.options) break;
      const x = await d.rtbMany({ brand, category: k.split("|")[1], options: b.options - n, sets: b.sets, mix: /different/i.test(b.months || "") }, conf, st.walk, (t) => say(String(t).replace(/^(\d+) of \d+/, (m, v) => `${n + +v} of ${b.options}`)));
      r.out.push(...x.out); r.problems.push(...x.problems); r.skipped.push(...x.skipped); r.note ||= x.note;
    }
    const pcs = r.out.reduce((a, x) => a + x.pcs, 0), got = r.out.length;
    st.expected += pcs; st.bookedPcs = (st.bookedPcs || 0) + pcs; st.options += got; st.bookedOpts = (st.bookedOpts || 0) + got;
    if (!got) throw new StepFailed(`no option could be booked by grade${r.problems.length ? `: ${r.problems.slice(-2).map((p) => `${p.code}: ${p.skip}`).join(" | ")}` : ""}`);
    const cats = {}; r.out.forEach((x) => { const c = st.rtbBooked[x.code]?.category || "?"; cats[c] = (cats[c] || 0) + 1; });
    const w = walkNotes(r, b.options, "booked");
    return { booked: got, pcs, ...(w.length ? { warning: true } : {}), note: `${got} options booked by grade · ${pcs} pcs · ` + Object.entries(cats).map(([c, k]) => `${c}: ${k}`).join(", ") + (w.length ? ` · ⚠ ${w.join(" · ")}` : "") };
  }
  async function bookById(b) {
    const r = await d.bookMany({ brand: b.brand, category: b.category, options: b.options, sizes: b.sizes, pcs: b.pcs, sets: st.op ? 1 : b.sets }, st.walk, say);
    try { globalThis.__lastBook = r; } catch { /* */ }
    const got = r.out.length, pcs = r.out.reduce((a, x) => a + (x.odd ?? x.pcs), 0);
    r.out.forEach((x) => (st.walk.counted ||= new Set()).add(x.code));
    st.expected += pcs; st.options += got; st.bookedPcs = (st.bookedPcs || 0) + pcs; st.bookedOpts = (st.bookedOpts || 0) + got;
    if (!got && r.problems.length) throw new StepFailed(`no ${r.brand} option could be booked: ${r.problems.slice(-3).map((p) => `${p.code}: ${p.skip}`).join(" | ")}`);
    const w = walkNotes(r, b.options, "booked");
    return { brand: r.brand, booked: got, pcs, options: r.out.map((x) => x.code), ...(w.length ? { warning: true } : {}),
      note: `${r.brand}: ${got} option(s), ${pcs} pcs · ${listed(r.out.map((x) => x.code))}` + (r.skipped.length ? ` · ${r.skipped.length} already in the cart were passed over` : "") + (w.length ? ` · ⚠ ${w.join(" · ")}` : "") };
  }

  // ---- Export cart: options in different sizes and offer months, the app's Excel, and the dashboard's Excel after the logout ----
  async function bookMix(b) {
    if (!byId()) throw new StepFailed("booking different sizes and offer months needs the current web build of the app");
    if (st.op) throw new StepFailed("different offer months are booked at the venue only - this retailer is Open Portal");
    const r = await d.mixMany({ brand: b.brand, category: b.category, options: b.options }, st.walk, say);
    const got = r.out.length, pcs = r.out.reduce((a, x) => a + x.pcs, 0);
    r.out.forEach((x) => { (st.walk.counted ||= new Set()).add(x.code); (st.mix ||= {})[x.code] = x.typed; });
    st.expected += pcs; st.options += got; st.bookedPcs = (st.bookedPcs || 0) + pcs; st.bookedOpts = (st.bookedOpts || 0) + got;
    if (!got && r.problems.length) throw new StepFailed(`no ${r.brand} option could be booked: ${r.problems.slice(-3).map((p) => `${p.code}: ${p.skip}`).join(" | ")}`);
    const w = walkNotes(r, b.options, "booked"), T = r.out.map((x) => x.typed || { sizes: {}, months: {} });
    const sizes = [...new Set(T.flatMap((t) => Object.keys(t.sizes)))], months = [...new Set(T.flatMap((t) => Object.keys(t.months)))];
    return { brand: r.brand, booked: got, pcs, options: r.out.map((x) => x.code), ...(w.length ? { warning: true } : {}),
      note: `${r.brand}: ${got} option(s), ${pcs} pcs · sizes ${sizes.join(", ")} · offer months ${months.join(", ")}` + (w.length ? ` · ⚠ ${w.join(" · ")}` : "") };
  }
  // ---- options booked by scanning their QR codes, as at a tradeshow: one by one, or with Scan Multiple QR Code ----
  // The options come from all brands in a mixed order that is the same in every run, so that a crash can be repeated.
  const tablet = env.frame?.remote || null, tags = steps.some((x) => x.type === "scan_book") ? tagScanner(env.frame) : null;
  // Scanning on a tablet, as long as a day: when the app closes by itself it opens again, nobody logs out, and the test goes on with the
  // next option. Every crash is kept: after how many options, why, how much memory, and what is left of the cart (facts.crashes).
  const crashTime = (x) => new Date(x).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }), mb = (x) => `${Number(x).toLocaleString("en-US")} MB`;
  const crashLine = (c) => `App crashed after ${c.n} options${c.since < c.n ? ` (${c.since} since it was opened again)` : ""} at ${crashTime(c.at)}: ${c.why}.${c.used ? ` The app used ${mb(c.used)}${c.first ? `, ${mb(c.first)} when it was opened` : ""}.` : ""} ${c.state}.`;
  async function scanIt(b) {
    if (!byId()) throw new StepFailed("scanning needs the current web build of the app, or a tablet");
    const multi = /multi/i.test(b.how), mixed = /^mix/i.test(b.how), sizesOf = (p) => (p.AvailableSizes || []).map((x) => String(x?.Size ?? x?.size ?? x)).filter(Boolean);
    const inCart = new Set(st.expected > 0 ? (await d.cartOptionQtys()).map((x) => x.code) : []), have = new Set(), codes = new Set(); let list = [];
    // 9999 options = every one there is, of these brands. What is sold only as a whole set (P20) cannot be booked alone, so it is not scanned
    const all = b.options >= 9999, plain = (x) => String(x || "").trim().toLowerCase().replace(/'?s$/, ""), want = /^(all)?$/i.test(String(b.brands || "").trim()) ? [] : String(b.brands).split(",").map(plain);
    for (const p of await catalogueFor(who.code)) {
      if (/^true$/i.test(String(p.P20 || "").trim()) || plain(p.Brand) === "pack test" || (want.length && !want.includes(plain(p.Brand)))) continue;
      const qr = String(p.QRCode || "").trim(); if (!p.Option || !qr || p.Deactivated || have.has(p.Option) || codes.has(qr) || inCart.has(p.Option) || sizesOf(p).length < (all ? 1 : b.sizes)) continue;
      have.add(p.Option); codes.add(qr); list.push({ option: p.Option, qr, sizes: sizesOf(p).join("|") });
    }
    if (!list.length) throw new StepFailed(`no option of ${who.code} with a QR code is left to be scanned`);
    const goal = all ? list.length : b.options;
    let seed = 20261225; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
    const how = { sizes: b.sizes, pcs: b.pcs, sets: st.op ? 1 : b.sets }, mem = st.walk, problems = [], crashes = (facts.crashes ||= []), at = []; mem.done ||= new Set();
    let got = 0, pcs = 0, byOne = 0, byMany = 0, from = 0, first = tablet?.mem?.used || 0, stuck = 0;
    const look = (n) => { const m = tablet?.mem; if (m && (!at.length || n - at[at.length - 1][0] >= 50)) at.push([n, m.used]); };
    const tell = (n) => { look(n); say(`${n} of ${goal} options scanned and booked${tablet?.mem ? ` · the app uses ${mb(tablet.mem.used)}` : ""}${crashes.length ? ` · crashed ${crashes.length}×` : ""}`); };
    const count = (n, p, l) => { got += n; pcs += p; st.expected += p; st.options += n; st.bookedPcs = (st.bookedPcs || 0) + p; st.bookedOpts = (st.bookedOpts || 0) + n; for (const c of l) (mem.counted ||= new Set()).add(c); };
    const takeOnes = () => { const o = mem.out || []; problems.push(...(mem.bad || []).map((x) => `${x.code}: ${x.skip}`)); count(o.length, o.reduce((a, x) => a + (x.odd ?? x.pcs), 0), o.map((x) => x.code)); byOne += o.length; mem.out = []; mem.bad = []; };
    const isGone = () => tablet && (tablet.fell || !tablet.live());
    // the app has closed: wait until it is open again, read what is left, and be ready for the next option
    async function goOn() {
      const m = tablet.fell?.mem || tablet.mem || {}, c = { n: got, since: got - from, used: m.used, graphics: m.graphics, free: m.free, first, at: Date.now(), why: "", state: "" };
      say(`the app has closed after ${got} options. Waiting for it to open again`);
      for (let k = 0; k < (goal > 600 ? 900 : 240) && !(tablet.live() && tablet.fell); k++) { if (tablet.live() && k > 3) { await d.toTabs(); return; } await wsleep(1000); }   // only the internet was away
      const back = tablet.live() && tablet.fell; if (back) await wsleep(9000);
      const e = tablet.lastExit(); c.why = tablet.crashWhy(); if (e && Math.abs(e.at - c.at) < 900000) c.at = e.at; tablet.crashNew = false; crashes.push(c);
      if (!back) { c.state = "It did not open again by itself"; await env.crashed?.(crashes.map(crashLine)); throw new StepFailed(`App bug: ${crashLine(c)}`); }
      tablet.fell = null; c.state = "Opened again"; await env.crashed?.(crashes.map(crashLine)); say("the app is open again, looking what is left of the cart");
      await d.until((x) => x.nav().length === 5 || x.has(/^(Scan QR Code here|Welcome Back!)$/i), 90000, "a page of the app"); await d.rest(8000);
      const out = d.read().nav().length !== 5; if (out) await d.login(who.code, who.pw);
      const now = await d.cartTotals(), more = now.qty - st.expected, opts = now.options - st.options;
      c.state = `Opened again, ${out ? "he was logged out" : "still logged in"}, ${more >= 0 ? `the cart is complete (${now.qty} pcs)` : `${-more} of ${st.expected} pcs are missing in the cart`}`;
      if (more || opts) { got += opts; pcs += more; st.options = now.options; st.expected = now.qty; st.bookedPcs = (st.bookedPcs || 0) + more; st.bookedOpts = (st.bookedOpts || 0) + opts; }   // the option that was on its way
      await env.crashed?.(crashes.map(crashLine)); stuck = c.since < 3 ? stuck + 1 : 0; from = got; first = tablet.mem?.used || 0; at.length = 0;
      if (stuck >= 3) throw new StepFailed(`App bug: the app closes again at once - ${crashLine(c)}`);
    }
    const small = goal < 120, plan = multi ? [[true, 30]] : mixed ? [[false, small ? 8 : 50], [true, small ? 4 : 10]] : [[false, 1e9]];
    for (let k = 0, left = plan[0][1], bad = 0; got < goal;) {
      const open = list.filter((c) => !mem.done.has(c.option)); if (!open.length) break;
      const before = got, many = plan[k % plan.length][0], n = Math.min(left, goal - got);
      try {
        if (!many) { await d.scanBook(open, n, how, tags, mem, (x) => tell(got + x)); takeOnes(); }
        else {
          // options with the same sizes go together, the largest kinds first
          const by = new Map(); for (const c of open) { if (!by.has(c.sizes)) by.set(c.sizes, []); by.get(c.sizes).push(c); }
          const kinds = [...by.values()].sort((a, z) => z.length - a.length), group = (kinds.find((x) => x.length >= n) || kinds[0]).slice(0, n), all = group.map((c) => c.option);
          try {
            const r = await d.scanGroup(group, how, tags, mem); problems.push(...r.no); const no = new Set(r.no.map((x) => x.split(":")[0])), ok = all.filter((x) => !no.has(x));
            for (const x of all) mem.done.add(x); bad = ok.length ? 0 : bad + 1; if (ok.length) { count(ok.length, ok.length * r.each, ok); byMany += ok.length; tell(got); }
          } catch (e) { if (isGone() || /tablet does not answer/.test(String(e.message))) throw e; for (const x of all) mem.done.add(x); problems.push(`${all.length} options (${all[0]} ...): ${String(e.message || e).slice(0, 120)}`); bad++; if (bad >= 3) throw e; await d.toTabs(); }
          if (bad >= 3) break;
        }
        k++; left = plan[k % plan.length][1];
      } catch (e) {
        if (!many && mem.out) takeOnes();
        if (!isGone()) throw e;
        for (;;) { try { await goOn(); break; } catch (x) { if (x instanceof StepFailed && /^App bug/.test(x.message)) throw x; if (!isGone()) throw x; } }
        left = Math.max(1, left - (got - before));
      }
    }
    look(got + 50); const trend = at.length > 1 ? ` · memory of the app: ${at.map(([n, u]) => `${mb(u)} at ${Math.min(n, got)}`).filter((x, i, l) => i === 0 || i === l.length - 1 || i % Math.ceil(l.length / 6) === 0).join(", ")}` : "";
    if (!got) throw new StepFailed(`no option could be scanned and booked${problems.length ? `: ${problems.slice(-3).join(" | ")}` : ""}`);
    const w = [...(crashes.length ? [`the app crashed ${crashes.length} time${crashes.length > 1 ? "s" : ""} on the way`] : []), ...(got < goal ? [`only ${got} of ${goal} options could be scanned and booked`] : []), ...(problems.length ? [`${problems.length} passed over: ${problems.slice(0, 4).join("; ")}`] : [])];
    return { booked: got, pcs, ...(w.length ? { warning: true } : {}), note: `${got} options scanned ${mixed ? `(${byOne} one by one, ${byMany} with Scan Multiple)` : multi ? "with Scan Multiple QR Code" : "one by one"}, ${pcs} pcs${trend}${w.length ? ` · ⚠ ${w.join(" · ")}` : ""}` };
  }

  // ---- QPS, Growth % and WSP: the app's own report screens against the server's schemes, targets and prices and the cart ----
  const same = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
  const numIn = (x) => { const v = parseFloat(String(x ?? "").replace(/[₹,%\s]/g, "")); return isNaN(v) ? null : v; };
  // the targets the app got at login; without them, the rows this test uploaded itself
  const targets = () => { const t = d.loginInfo?.()?.targets; return t && t.length ? t : st.targets || []; };
  const targetFor = (brand, cat) => targets().find((t) => same(t.Brand, brand) && same(t.Category, cat)) || null;
  // the cart option by option: as typed in this test, or - with an earlier order in it - as the app's own cart lists say
  async function cartNow() {
    if (!st.catalogue || st.catalogue.code !== who.code) st.catalogue = { code: who.code, list: await catalogueFor(who.code) };
    const products = st.catalogue.list, by = new Map(products.map((p) => [p.Option, p])), typed = st.walk?.typed || {}, sum = Object.values(typed).reduce((a, n) => a + n, 0);
    let rows = Object.entries(typed).map(([code, qty]) => ({ code, qty })); if (sum !== st.expected) { rows = await d.cartOptionQtys(); await d.toTabs(); }
    const lines = rows.map((r) => ({ option: r.code, qty: r.qty, p: by.get(r.code) })).filter((r) => r.p && r.p.IsCore !== true && r.qty > 0);
    return { products, lines, inCart: Object.fromEntries(lines.map((l) => [l.option, l.qty])) };
  }
  // the scheme's card: the app lists the schemes in the server's order and shows their names
  const cardOf = (all, cards, sch) => { const i = all.indexOf(sch), name = sch.Name || sch.QPSCode; return cards[i] && same(cards[i].name, name) ? cards[i] : cards.find((c) => same(c.name, name)) || null; };
  async function qpsCards() { await d.openReport(d.reportName("QPS"), "QPS"); const c = await d.qpsReport(); await d.toTabs(); return c; }
  async function qpsList(b) {
    const code = String(b.scheme || "").trim(), all = await liveSchemes(), list = code ? all.filter((r) => String(r.QPSCode) === code) : all;
    if (code && !list.length) throw new StepFailed(`Manage QPS has no scheme "${code}" now (it has: ${all.map((r) => r.QPSCode).join(", ") || "none"}) - schemes change in the portal; leave the code empty to check every scheme`);
    if (!list.length) throw new StepFailed("Manage QPS has no scheme on this portal - add one in Config > Manage QPS");
    return { code, all, list };
  }
  async function qpsCheck(b) {
    const { code, all, list } = await qpsList(b), c = await cartNow(), cards = await qpsCards(), lines = [], bad = [];
    for (const sch of list) { const s = qpsWork(sch, c.products, c.inCart, targetFor), shown = cardOf(all, cards, sch), p = qpsProblem(s, shown, code ? b.levels : null); lines.push(qpsLine(s, shown)); if (p) bad.push(p); }
    if (cards.length !== all.length) bad.push(`the report shows ${cards.length} scheme(s), Manage QPS has ${all.length}`);
    if (bad.length) throw new StepFailed(bad.join(" | "));
    return { report: "QPS Report", schemes: list.map((r) => r.QPSCode), note: lines.join(" · ") };
  }
  // book enough of each scheme's products to unlock every level, one level at a time, and look at the report after each
  async function qpsReach(b) {
    const { all, list } = await qpsList(b), notes = [], bad = [], warn = [];
    for (const sch of list) {
      const now = async () => { const c = await cartNow(); return qpsWork(sch, c.products, c.inCart, targetFor); };
      let s0 = await now();
      if (!s0.groups.length) { warn.push(`${s0.code} "${s0.name}": no product carries this QPS code, so it can't be unlocked by booking`); continue; }
      if (s0.need == null) { notes.push(`${s0.code}: already completed (${s0.want} of ${s0.slabs.length})`); continue; }
      const g = s0.groups[0], start = s0.want; let booked = 0, rounds = 0;
      while (s0.need != null && rounds++ < 12) {
        const p = qpsPlan(s0, g.mrp), r = await book({ brand: g.brand, category: g.category, options: p.options, sizes: 2, pcs: p.pcs, sets: p.sets }); booked += r.pcs || 0;
        const s1 = await now(), shown = cardOf(all, await qpsCards(), sch), why = qpsProblem(s1, shown, null);
        if (why) { bad.push(why); break; }
        if (s1.want <= s0.want) { bad.push(`${s0.code}: booked ${r.pcs} pcs for level ${s0.want + 1}, still ${s1.want} level(s) - it needs ${s0.byQty ? Math.ceil(s0.need) : "₹" + s0.need.toFixed(2)}, have ${s1.curTxt}`); break; }
        s0 = s1;
      }
      notes.push(`${s0.code} "${s0.name}": ${start} → ${s0.want} of ${s0.slabs.length} level(s) with ${s0.curTxt} of ${g.category} (${booked} pcs booked)` + (s0.need == null ? " · completed" : ""));
    }
    if (bad.length) throw new StepFailed(bad.join(" | "));
    return { ...(warn.length ? { warning: true } : {}), note: notes.join(" · ") + (warn.length ? " · ⚠ " + warn.join(" · ") : "") };
  }
  async function growthCheck(b) {
    const c = await cartNow(), brand = brandIn(c.products, b.brand), cat = String(b.category || "").trim(), byBrand = (d.loginInfo?.()?.targetAt || st.targetAt) === "Brand";
    const label = await d.openReport(d.reportName("Target vs Booking"), "Target vs Booking"), G = await d.reportGroups(); await d.toTabs();
    // with "Show Target at" = Brand the app has one row per brand and takes the targets of the brand's first category only
    const t = byBrand ? targets().find((x) => same(x.Brand, brand)) : targetFor(brand, cat), what = byBrand ? brand : `${brand} / ${cat}`;
    if (!t) throw new StepFailed(`the target file has no ${what} row for this retailer - Growth % needs last year's sales there`);
    const g = G.find((x) => same(x.name, brand)) || G.find((x) => x.rows.some((r) => same(r.cells[0], byBrand ? brand : cat))), row = g?.rows.find((r) => same(r.cells[0], byBrand ? brand : cat));
    if (!row) throw new StepFailed(`${label} has no ${what} row (rows only show for categories with a target; it has ${G.map((x) => `${x.name}: ${x.rows.map((r) => r.name).join(", ")}`).join(" | ").slice(0, 160)})`);
    const at = (name) => { const i = g.head.findIndex((h) => h.trim().toLowerCase().startsWith(name)); return i >= 0 ? row.cells[i] : undefined; };
    const mine = c.lines.filter((l) => same(l.p.Brand, brand) && (byBrand || same(l.p.Category, cat))), qty = mine.reduce((a, l) => a + l.qty, 0), amt = mine.reduce((a, l) => a + l.qty * (+l.p.MRP || 0), 0);
    const ly = +t.LYSalesValue || 0, want = ly ? (((amt - ly) / ly) * 100).toFixed(2) : "-", shown = at("growth");
    if (shown === undefined) throw new StepFailed(`${label} has no Growth % column (it only shows when last year's sales value isn't 0; columns: ${g.head.join(", ")})`);
    if (at("qty") !== undefined && numIn(at("qty")) !== qty) throw new StepFailed(`${what}: the report shows ${at("qty")} pcs, the cart has ${qty}`);
    if (at("amount") !== undefined && Math.abs((numIn(at("amount")) ?? -1) - amt) > 0.5) throw new StepFailed(`${what}: the report shows amount ${at("amount")}, the cart is worth ₹${amt} at MRP`);
    if (at("ly value") !== undefined && Math.abs((numIn(at("ly value")) ?? -1) - ly) > 0.5) throw new StepFailed(`${what}: the report shows last year ${at("ly value")}, the target file has ₹${ly}`);
    if (String(shown) !== want && Math.abs((numIn(shown) ?? 1e9) - (numIn(want) ?? -1e9)) > 0.005) throw new StepFailed(`${what}: Growth % shows ${shown}, should be ${want} ((₹${amt} − ₹${ly}) ÷ ₹${ly} × 100)`);
    const exp = String(b.expect ?? "").trim();
    if (exp && !byBrand && !/work/i.test(exp) && Math.abs((numIn(shown) ?? 1e9) - (numIn(exp) ?? -1e9)) > 0.005) throw new StepFailed(`${what}: Growth % shows ${shown}, the test expected ${exp}`);
    return { report: label, brand, category: cat, qty, amount: amt, last_year: ly, growth: shown, note: `${what}: ${qty} pcs = ₹${amt} at MRP vs last year ₹${ly} → Growth ${shown}% = (${amt} − ${ly}) ÷ ${ly} × 100` };
  }
  async function wspCheck(b) {
    const pct = st.slotPending ? 0 : +b.pct || 0, c = await cartNow(); if (!c.lines.length) throw new StepFailed("nothing booked - the WSP report needs a cart");
    const label = await d.openReport(d.reportName("WSP"), "WSP"), G = await d.reportGroups(); await d.toTabs();
    const want = {}, bad = [], seen = []; let value = 0, cut = "";                             // brand | category | MRP -> pieces, WSP
    for (const l of c.lines) (want[`${String(l.p.Brand).trim()}|${String(l.p.Category).trim()}|${Math.trunc(+l.p.MRP || 0)}`.toLowerCase()] ||= { qty: 0, wsp: +l.p.WSP || 0, mrp: +l.p.MRP || 0, name: `${String(l.p.Brand).trim()} / ${String(l.p.Category).trim()}` }).qty += l.qty;
    for (const g of G) {
      const wi = g.head.findIndex((h) => /^WSP/i.test(h.trim())), qi = g.head.findIndex((h) => /^Qty/i.test(h.trim())); if (wi < 1) throw new StepFailed(`${label} has no WSP column (columns: ${g.head.join(", ")})`);
      for (const r of g.rows) {
        const k = `${g.name}|${r.cells[0]}|${Math.trunc(numIn(r.cells[wi - 1]) || 0)}`.trim().toLowerCase(), x = want[k], w = numIn(r.cells[wi]), n = numIn(r.cells[qi]);
        if (!x) { if (n) bad.push(`${k.replace(/\|/g, " / ")} shows ${n} pcs but nothing like it is in the cart`); continue; }
        seen.push(k); value += x.qty * x.wsp;
        if (n !== x.qty) bad.push(`${x.name}: ${n} pcs shown, the cart has ${x.qty}`);
        // the app keeps WSP as a whole number (319.60 -> 319): shown as it is, and said in the note
        const is = (v) => Math.abs((w ?? -1) - v) < 0.0051 || (w === Math.trunc(v + 1e-6) && (cut ||= `${w} for ${v}`));
        if (!is(x.wsp)) bad.push(`${x.name}: WSP ${r.cells[wi]} shown, the server's price for this retailer is ${x.wsp}`);
        if (pct > 0 && !is(Math.round(x.mrp * pct) / 100)) bad.push(`${x.name}: WSP ${w} is ${(w / x.mrp * 100).toFixed(1)}% of MRP ${x.mrp}, the test expected ${pct}%`);
      }
    }
    const missing = Object.keys(want).filter((k) => !seen.includes(k)); if (missing.length) bad.push(`not in the report: ${missing.map((k) => `${want[k].name} MRP ${want[k].mrp}`).join(", ")}`);
    if (pct > 0 && Object.values(want).some((x) => !(x.wsp > 0))) bad.push("WSP is 0 - this retailer's Country has no C1-C10 price in the product master");
    if (bad.length) throw new StepFailed(bad.slice(0, 3).join("; "));
    return { report: label, rows: seen.length, wsp_value: Math.round(value * 100) / 100, note: Object.values(want).slice(0, 3).map((x) => `${x.name} MRP ${x.mrp} → WSP ${x.wsp} (${(x.wsp / x.mrp * 100).toFixed(1)}%) × ${x.qty}`).join(" · ") + ` · total WSP value ₹${value.toFixed(2)}${cut ? ` · the app drops the paise of WSP (${cut})` : ""}` };
  }
  // open options from the cart's list, one size gets more pieces
  async function cartEdit(b) {
    const before = await d.cartTotals({ expect: st.expected }), out = await d.cartEdit(b.options, b.add, say); if (!out.length) throw new StepFailed("nothing in the cart to edit");
    const grew = out.reduce((a, x) => a + x.now - x.was, 0); st.expected = before.qty + grew; st.edited = (st.edited || 0) + grew;
    for (const x of out) { if (st.walk.typed?.[x.code] != null) st.walk.typed[x.code] = x.now; if (st.mix) delete st.mix[x.code]; }
    const t = await d.cartTotals({ expect: st.expected }); if (t.qty !== st.expected) throw new StepFailed(`the cart shows ${t.qty} pcs after the edit, expected ${st.expected} (${before.qty} before)`);
    return { edited: out.length, qty: t.qty, note: `${out.slice(0, 4).map((x) => `${x.code}: ${x.was} → ${x.now} pcs`).join(" · ")}${out.length > 4 ? ` · and ${out.length - 4} more` : ""} · cart ${before.qty} → ${t.qty} pcs` };
  }

  // ---- several retailers in one app: add them (menu > Add Retailers), book for all in the shared sheet ----
  async function addOne(b) {
    if (!byId()) throw new StepFailed("Add Retailers needs the current web build of the app");
    const all = (st.multi ||= [{ code: who.code, name: "", mix: {} }]);
    if (all.length >= 6) throw new StepFailed("6 retailers are already in the app - it takes no more");
    const r = await portalAdmin("create_retailer", { type: "Booking", name: b.name || retailerName(env.caseName, String(all.length + 1)) });
    await d.addRetailer(r.code, r.password);
    const cards = await d.retailerCards(); await d.homeArrow();
    if (!cards.some((c) => c.code === r.code)) throw new StepFailed(`${r.code} logged in, but Add Retailers shows ${cards.map((c) => c.code).join(", ")}`);
    all.push({ code: r.code, name: r.name, mix: {} }); (facts.retailers ||= []).push({ code: r.code, name: r.name });
    return { retailer: r.code, name: r.name, retailers: cards.length, note: `Created ${r.code} · ${r.name} in the portal and added it in the app - ${cards.length} retailers logged in` };
  }
  // the options the shared sheet is opened for: from every category of the brand in turn
  async function optionsOf(brand, category, count) {
    const all = (await catalogueFor(who.code)).filter((p) => !p.Deactivated && (p.AvailableSizesWithDeactivated || []).filter((z) => !z.IsDeactevated).length > 1), name = brandIn(all, brand);
    const done = new Set(Object.keys(st.multiDone || {})), list = all.filter((p) => p.Brand === name && !done.has(p.Option) && (!category || /^all$/i.test(category) || String(p.Category).trim().toLowerCase() === category.toLowerCase())), by = {};
    list.forEach((p) => (by[p.Category] ||= []).push(p.Option));
    const out = []; for (let i = 0; out.length < count && i < 5000; i++) { let any = false; for (const l of Object.values(by)) if (l[i]) { any = true; out.push(l[i]); } if (!any) break; }
    if (!out.length) throw new StepFailed(`${name || brand} has no option to book`);
    return { name, out };
  }
  async function multiBook(b, mix) {
    if (!st.multi || st.multi.length < 2) throw new StepFailed("only one retailer is in the app - add retailers first");
    const { name, out: codes } = await optionsOf(b.brand, b.category, b.options + 25);
    const plan = mix
      // retailer j on option k: its own sizes, pieces and months; one retailer in turn leaves the option out
      ? (k, j, sizes, months) => { if ((k + j) % st.multi.length === st.multi.length - 1) return { sizes: {}, months: {} };
          const i = k * 5 + j * 3, z = {}, m = {}; for (let x = 0; x < 1 + (i % Math.min(3, sizes.length)); x++) z[sizes[(i + x) % sizes.length]] = 1 + ((i * 2 + x * 3 + j) % 9);
          for (let x = 0; x < Math.min(months.length, 1 + (i % 2)); x++) m[months[(i + x) % months.length]] = 1 + ((k + x) % 2); return { sizes: z, months: m }; }
      : (k, j, sizes, months) => ({ sizes: Object.fromEntries(sizes.slice(0, b.sizes).map((z) => [z, b.pcs])), months: { [months[0]]: b.sets } });
    const mem = { multi: {} }, r = await d.multiMany(codes, b.options, plan, mem, say);
    for (const [c, l] of Object.entries(mem.multi)) { const x = st.multi.find((y) => y.code === c); if (!x) throw new StepFailed(`the booking sheet has a column for "${c}", which is not one of the test's retailers`); Object.assign(x.mix, l); }
    r.out.forEach((x) => { (st.multiDone ||= {})[x.code] = true; });
    if (!r.out.length) throw new StepFailed(`no option could be booked for all retailers: ${r.problems.slice(-2).map((p) => `${p.code}: ${p.skip}`).join(" | ")}`);
    const w = []; if (r.out.length < b.options) w.push(`only ${r.out.length} of ${b.options} options could be booked`); if (r.problems.length) w.push(`${r.problems.length} passed over: ${r.problems.slice(0, 3).map((p) => `${p.code} (${p.skip})`).join("; ")}`);
    return { booked: r.out.length, ...(w.length ? { warning: true } : {}), note: `${r.out.length} ${name} options for ${st.multi.length} retailers · ` + st.multi.map((x) => { const t = linesOf(x.mix); return `${x.code}: ${Object.keys(t).length} options, ${total(t)} pcs`; }).join(" · ") + (w.length ? ` · ⚠ ${w.join(" · ")}` : "") };
  }
  async function multiCheck() {
    if (!st.multi) throw new StepFailed("only one retailer is in the app - add retailers first");
    const cards = await d.retailerCards(); await d.homeArrow();
    const bad = st.multi.filter((x) => (cards.find((c) => c.code === x.code)?.qty ?? null) !== total(linesOf(x.mix)));
    if (bad.length) throw new StepFailed(bad.map((x) => `${x.code} shows ${cards.find((c) => c.code === x.code)?.qty ?? "no"} pcs, ${total(linesOf(x.mix))} were booked`).join("; "));
    st.expected = total(linesOf(st.multi.find((x) => x.code === who.code)?.mix || {}));
    return { retailers: cards.length, note: cards.map((c) => `${c.code}: ${c.qty} pcs`).join(" · ") };
  }
  async function multiPortal() {
    const want = st.multiSent || {}; if (!env.portalLive || !Object.keys(want).length) throw new StepFailed("nothing was submitted for several retailers in this test");
    const bad = [], out = [];
    for (const [c, exp] of Object.entries(want)) { let q = null; for (let i = 0; i < 6; i++) { q = liveQty(await env.portalLive(c).catch(() => null)); if (q === exp) break; await d.sleep(3000); } out.push(`${c}: ${q} pcs`); if (q !== exp) bad.push(`${c}: Live Orders ${q} pcs, the app booked ${exp} pcs`); }
    if (bad.length) throw new StepFailed(bad.join("; "));
    return { retailers: out.length, note: "Live Orders = app booking for every retailer · " + out.join(" · ") };
  }

  // what was typed in this test, as the lines the Excel must hold: { option: { qty, lines: { "May L": 3 } } }
  const linesOf = (mix) => Object.fromEntries(Object.entries(mix || {}).map(([o, t]) => { const lines = {}; let qty = 0;
    for (const [m, k] of Object.entries(t.months)) for (const [z, n] of Object.entries(t.sizes)) { lines[`${m} ${z}`] = n * k; qty += n * k; } return [o, { qty, lines }]; }));
  async function exportCart() {
    // several retailers: it is exported from any one of them, so not from the one that logged in first
    let from = who.code; if (st.multi && st.multi.length > 1) { from = st.multi[Math.floor(st.multi.length / 2)].code; await d.switchRetailer(from); st.expected = total(linesOf(st.multi.find((r) => r.code === from).mix)); }
    const t = await d.cartTotals({ expect: st.expected }), graded = !t.qty && d.ratingCart ? await d.ratingCart().catch(() => null) : null;
    const x = await d.exportCart(), all = await readExport(x.bytes), codes = Object.keys(all);
    st.export = { all, bytes: x.bytes };
    if (st.multi) return exportOfAll(x, all, codes, from, t);
    const file = env.upload ? await env.upload(`cart_export_${who.code}.xlsx`, toBase64(x.bytes), XLSX_TYPE).catch(() => null) : null;
    const mine = all[who.code]; if (!mine) throw new StepFailed(`the exported Excel has no sheet for ${who.code} (sheets: ${codes.join(", ") || "none"})`);
    const n = Object.keys(mine.active).length, pcs = total(mine.active), out = { file, filename: x.name, retailers: codes, options: n, pcs, deleted_rows: mine.deleted.length };
    const bad = [];
    if (pcs !== t.qty) bad.push(`the cart has ${t.qty} pcs, the export ${pcs}`);
    if (!graded && t.options && n !== t.options) bad.push(`the cart has ${t.options} options, the export ${n}`);
    const left = (st.gone || []).filter((o) => mine.active[o]); if (left.length) bad.push(`${left.length} deleted option(s) are still in the export as booked: ${left.slice(0, 4).join(", ")}`);
    const own = st.mix || (st.rtbBooked && Object.keys(st.rtbBooked).length && Object.values(st.rtbBooked).every((y) => y.months) ? Object.fromEntries(Object.entries(st.rtbBooked).map(([o, y]) => [o, { sizes: y.ratios, months: y.months }])) : null);
    const c = own ? compare(Object.fromEntries(Object.entries(mine.active).filter(([o]) => own[o])), linesOf(own), "what was typed") : null;
    if (c && c.diff.length) bad.push(`${c.diff.length} option(s) differ from what was typed: ${listDiff(c.diff)}`);
    if (st.rated && Object.keys(st.rated).length) { const g = compareGrades(mine.active, Object.entries(st.rated).map(([option, rating]) => ({ option, rating })), "what was rated"); if (g.diff.length) bad.push(`${g.diff.length} grade(s) differ: ${listDiff(g.diff)}`); }
    if (st.rtbBooked && Object.keys(st.rtbBooked).length) { const g = compareGrades(mine.active, Object.entries(st.rtbBooked).map(([option, y]) => ({ option, rating: y.grade })), "what was tapped"); if (g.diff.length) bad.push(`${g.diff.length} grade(s) differ: ${listDiff(g.diff)}`); }
    if (bad.length) throw Object.assign(new StepFailed(`the exported Excel is not the cart: ${bad.join(" · ")}`), { details: out });
    const what = pcs ? `${n} options, ${pcs} pcs` : `${n} rated options`;
    return { ...out, note: `Excel with ${codes.length} sheet(s) (${codes.join(", ")}) · ${what}${pcs ? ` in ${lineCount(mine.active)} size/month lines` : ""} = the cart${c ? " and what was typed" : ""}` +
      (mine.deleted.length ? ` · ${mine.deleted.length} option(s) with Deleted = TRUE left out` : " · no deleted rows") + (mine.empty.length ? ` · ${mine.empty.length} empty option(s) left out` : "") };
  }
  // the combined file: a sheet for every retailer of the app, each with that retailer's own order
  async function exportOfAll(x, all, codes, from, t) {
    const file = env.upload ? await env.upload("cart_export_all_retailers.xlsx", toBase64(x.bytes), XLSX_TYPE).catch(() => null) : null, bad = [], said = [];
    for (const r of st.multi) {
      const own = all[r.code]; if (!own) { bad.push(`no sheet for ${r.code}`); continue; }
      const c = compare(own.active, linesOf(r.mix), "what was typed");
      if (c.diff.length) bad.push(`${r.code}: ${c.diff.length} option(s) differ from what was typed - ${listDiff(c.diff)}`); else said.push(`${own.sheet}: ${Object.keys(own.active).length} options, ${total(own.active)} pcs`);
    }
    const more = codes.filter((c) => !st.multi.some((r) => r.code === c)); if (more.length) bad.push(`it also has sheets of ${more.join(", ")}`);
    if (all[from] && total(all[from].active) !== t.qty) bad.push(`${from}'s cart has ${t.qty} pcs, its sheet ${total(all[from].active)}`);
    const out = { file, filename: "cart_all_retailers.xlsx", retailers: codes, exported_from: from };
    if (bad.length) throw Object.assign(new StepFailed(`the exported Excel is not what was booked: ${bad.join(" · ")}`), { details: out });
    return { ...out, note: `Exported from ${from}: one Excel with ${codes.length} sheets, one per retailer, each = what was typed for it · ${said.join(" · ")}` };
  }
  // after the logout: the same order in the dashboard's own Excel, line by line
  async function exportCheck() {
    if (!st.export) throw new StepFailed("nothing was exported in this test (App: Export cart comes first)");
    if (st.loggedIn) throw new StepFailed("log out first - the dashboard has the order only after Submit");
    const said = [], bad = []; let file = null, filename = "", warn = false;
    for (const [code, x] of Object.entries(st.export.all)) {
      const n = Object.keys(x.active).length; if (!n) { said.push(`${code}: nothing booked`); continue; }
      if (!total(x.active)) {                                         // a Rating retailer: grades, no pieces
        let r = null, c = null;
        for (let i = 0; i < 4; i++) { r = await portalAdmin("rating_excel", { retailer: code }); c = compareGrades(x.active, r.rows, "the dashboard"); if (!c.diff.length) break; await d.sleep(4000); }
        if (c.diff.length) bad.push(`${code}: ${c.diff.length} difference(s) - ${listDiff(c.diff)}`); else said.push(`${code}: all ${c.same} options with the same grade`);
        continue;
      }
      let y = null, c = null;
      for (let i = 0; i < 5; i++) { y = await dashboardExcel(code); c = compare(x.active, y.active, "the dashboard"); if (!c.diff.length) break; await d.sleep(4000); }
      if (!file && env.upload) { file = await env.upload(y.filename || `${code}.xlsx`, y.base64, y.type).catch(() => null); filename = y.filename || `${code}.xlsx`; }
      if (c.diff.length) bad.push(`${code}: ${c.diff.length} difference(s) - ${listDiff(c.diff)}`);
      else { said.push(`${code}: ${n} options, ${total(x.active)} pcs, ${c.same} lines`); if (!c.sameNames) warn = true; }
    }
    if (bad.length) throw Object.assign(new StepFailed(`the export is NOT the same as the dashboard's Excel · ${bad.join(" · ")}`), { details: { file, filename } });
    return { file, filename, ...(warn ? { warning: true } : {}), note: `The export is correct: every option, size and offer month is the same in the dashboard's Excel · ${said.join(" · ")}` + (warn ? " · ⚠ the dashboard writes its offer months in another way, so they were compared by their pieces" : "") };
  }

  async function rate(b) {
    if (byId()) return rateById(b);
    st.rated ||= {};
    let n = 0;
    const got = await eachTile(b.brand, b.options, async () => {
      const grades = d.gradeButtons().map(d.label);
      if (!grades.length) throw new StepFailed("no grade buttons - is this a Rating retailer?");
      if (d.D().querySelector("flt-semantics input")) throw new StepFailed("the sheet has size boxes - a Rating retailer only grades");
      const opt = sheetCode() || "?";
      if (st.rated[opt]) return false;
      const g = grades[n % grades.length];
      await d.tapGrade(g);
      const shown = d.gradeShown();
      if (shown !== g) throw new StepFailed(`${opt}: tapped ${g}, the sheet shows "Grade: ${shown}"`);
      await d.addFromSheet();
      st.rated[opt] = g; n++; return true;
    });
    const by = {}; Object.values(st.rated).forEach((g) => { by[g] = (by[g] || 0) + 1; });
    if (got < b.options) throw new StepFailed(`rated ${got} of ${b.options} options` + (st.skipped?.length ? ` · skipped: ${st.skipped.slice(-3).join("; ")}` : ""));
    return { rated: got, grades: by, ...(st.skipped?.length ? { warning: true } : {}),
      note: `${got} options rated · ` + Object.entries(by).map(([g, c]) => `${g}: ${c}`).join(", ") + (st.skipped?.length ? ` · ⚠ ${st.skipped.length} skipped and replaced` : "") };
  }
  async function rtbConfig(b) {
    const r = await d.rtbConfigure(b.brand, b.categories, (g, gi, ci) => gi + 1 + (ci % 3));
    st.rtbConf = { ...(st.rtbConf || {}), ...r.done };
    await d.tab(0).catch(() => {});
    const n = Object.keys(r.done).length;
    if (n < b.categories) throw new StepFailed(`only ${n} ${r.brand} categories on the page, the test asked for ${b.categories}`);
    return { categories: n, note: `Saved ${n} ${r.brand} categories: ${Object.keys(r.done).map((k) => k.split("|")[1]).join(", ")} · ratios 1, 2, 3 ... in the order of the grades (+0/1/2 by category)` };
  }
  // book by grade: tap a grade (the sizes fill from the conversion table), set the sets, Add to cart.
  // An option of a category that is not in the table (Total stays 0) is closed and another one is taken.
  async function rtbBook(b) {
    if (byId()) return rtbBookById(b);
    const conf = st.rtbConf || {}; if (!Object.keys(conf).length) throw new StepFailed("fill Rating to Qty Conversion first (rtb_config in this test)");
    const brand = Object.keys(conf)[0].split("|")[0];
    st.rtbBooked ||= {}; let n = 0, pcs = 0;
    const got = await eachTile(brand, b.options, async () => {
      const grades = d.gradeButtons().map(d.label); if (!grades.length) throw new StepFailed("no grade buttons - is this an RTB retailer?");
      const opt = sheetCode() || "?"; if (st.rtbBooked[opt]) return false;
      const g = grades[n % grades.length];
      await d.tapGrade(g);
      await d.setMonths(b.sets); await d.sleep(400);
      const total = d.sheetTotal();
      const match = Object.entries(conf).find(([, t]) => t[g] && Object.values(t[g]).reduce((a, v) => a + v, 0) * b.sets === total);
      if (!total || !match) return false;   // a category not in the table: take another option
      await d.addFromSheet();
      st.rtbBooked[opt] = { grade: g, ratios: match[1][g], sets: b.sets, qty: total, category: match[0].split("|")[1] };
      n++; pcs += total; return true;
    });
    st.expected += pcs; st.bookedPcs = (st.bookedPcs || 0) + pcs; st.options += got;
    if (got < b.options) throw new StepFailed(`booked ${got} of ${b.options} options by grade (only options of the categories in the table can be booked)`);
    const cats = {}; Object.values(st.rtbBooked).forEach((x) => { cats[x.category] = (cats[x.category] || 0) + 1; });
    return { booked: got, pcs, note: `${got} options booked by grade · ${pcs} pcs · ` + Object.entries(cats).map(([c, k]) => `${c}: ${k}`).join(", ") };
  }
  async function ratingPortal() {
    const want = st.rated || {}; if (!Object.keys(want).length) throw new StepFailed("nothing was rated in this test");
    let r = null;
    for (let i = 0; i < 4; i++) { r = await portalAdmin("rating_excel", { retailer: who.code }); if (Object.keys(want).every((o) => r.rows.some((x) => x.option === o))) break; await d.sleep(4000); }
    const got = Object.fromEntries(r.rows.map((x) => [x.option, x.rating]));
    const missing = Object.keys(want).filter((o) => !(o in got)), wrong = Object.keys(want).filter((o) => o in got && got[o] !== want[o]);
    if (missing.length || wrong.length) throw new StepFailed(`rating Excel for ${who.code}: ` + [missing.length ? `${missing.length} rated option(s) missing (${missing.slice(0, 5).join(", ")})` : "",
      wrong.length ? `${wrong.length} with another grade (${wrong.slice(0, 5).map((o) => `${o}: app ${want[o]}, Excel ${got[o]}`).join("; ")})` : ""].filter(Boolean).join(" · "));
    return { rows: r.count, note: `Excel has all ${Object.keys(want).length} rated options with the same grades` };
  }
  async function rtbPortal() {
    const want = st.rtbBooked || {}; if (!Object.keys(want).length) throw new StepFailed("nothing was booked by grade in this test");
    return rtbDumpCheck(who.code, who.pw, want, st.rtbSyncedAt || 0, d.sleep);
  }

  async function book(b) {
    if (byId()) return bookById(b);
    const brand = await d.openBrand(b.brand);
    const seen = (st.tried[brand] ||= new Set());   // option codes already handled in this test
    let booked = 0, pcs = 0, scrolls = 0, idx = 0, idle = 0;
    const out = [], trace = [], odd = [];
    // an option the script can't book (a box that won't take typing, Add that does nothing, a tap that misses, an
    // unexpected screen) is not a reason to fail: close it, note it, and book another option instead.
    const problems = { list: [], consecutive: 0 };
    const sheetCode = () => { try { return d.texts().find((t) => /^[0-9A-Z]{4,6}-\d{3,5}$/.test(t)) || null; } catch { return null; } };
    async function skipOption(code, e, toGrid) {
      problems.list.push(`${code}: ${String(e && e.message || e).slice(0, 90)}`); problems.consecutive++;
      trace.push(`${code}: skipped (problem)`);
      if (problems.consecutive >= 8) throw new StepFailed(`8 options in a row could not be booked - last: ${problems.list.slice(-3).join(" | ")}`);
      for (let k = 0; k < 4 && (d.sheetOpen() || /continue\?/i.test(d.texts().join(" "))); k++) { if (await d.answerLeave()) continue; const x = d.find("Dismiss"); if (x) d.tapEl(x); await d.sleep(700); }
      if (toGrid) await d.closeToGrid().catch(() => {});
    }
    while (booked < b.options) {
      let tiles = d.productTiles();
      if (!tiles.length) { await d.closeToGrid(); tiles = d.productTiles(); }
      // backed out past the grid to the brand list: open the brand again (tiles already handled are skipped below)
      if (!tiles.length && d.find(/ \d+ options$/)) { await d.openBrand(b.brand); await d.sleep(800); tiles = d.productTiles(); idx = 0; idle = 0; trace.push("grid reopened"); }
      // always the first tile on screen not opened yet (top to bottom, left to right): strict grid order, even when
      // the grid comes back scrolled somewhere else after a product
      { const ks = d.tileKeys(tiles); const f = ks.findIndex((k) => !seen.has(k) && (k.includes("@") || !seen.has(String(k.slice(5)).split(/\s+/)[0]))); idx = f < 0 ? tiles.length : f; }
      if (idx >= tiles.length || idle >= tiles.length + 2) {
        // every tile on screen is done: scroll the grid down and start again from its top
        // scroll, then judge by what is on screen: the grid moved if the tiles changed (the scroll call's own answer is
        // not reliable on the 8.10 grid). Two scrolls that change nothing = the end of the brand.
        const names = () => d.tileKeys(d.productTiles()).join("|");
        const before = names();
        let moved = false;
        for (let tries = 0; tries < 2 && !moved && scrolls++ <= 5000; tries++) { const r = d.scrollDown(); await d.sleep(r ? 500 : 900); moved = names() !== before; }
        if (!moved) { trace.push(`end of the grid (tiles ${tiles.length})`); break; }
        // carry on from the first tile not handled yet
        idx = 0; idle = 0; continue;
      }
      const tile = tiles[idx];
      const tkey = d.tileKeys(tiles)[idx++];
      const tname = d.tileName(tile);
      if (seen.has(tkey) || (!tkey.includes("@") && seen.has(String(tname).split(/\s+/)[0]))) { idle++; continue; }
      // a tile is opened once per test, whatever happens on it (booked, already in the cart, skipped): the grid is
      // walked strictly in order - 1st, 2nd, 3rd ..., scroll, next - and never goes back to a tile it has opened
      // (a tile's name is the product code; its options can have longer codes, so the option code alone can't tell)
      seen.add(tkey);
      // the sheet can open empty: the app hit an error building it (grey screen). That is an app finding, not a
      // reason to stop - note it, close the sheet and book the next option.
      const broken = () => !!d.find("Dismiss") && !d.sheetOpen() && !d.find(/Options \(Tap to book\)/) && d.texts().filter((t) => !/^(Dialog|Dismiss)$/.test(t)).length === 0;
      try {
        await d.tapUntil(() => (tile.isConnected ? tile : null), () => d.find(/^Add to cart$/i) || d.find(/^Update/i) || d.find(/Options \(Tap to book\)/) || (broken() && d.sleep(2500).then(broken)), `product "${tname}"`, 4, 5000);
      } catch (e) { await skipOption(tname, e, true); seen.add(tkey); idle++; continue; }
      if (broken()) {
        (st.appIssues ||= []).push(`"${tname}" opens an empty booking sheet (the app hit an error)`);
        trace.push(`${tname}: empty sheet`); seen.add(tkey); idle++;
        const x = d.find("Dismiss"); if (x) d.tapEl(x);
        await d.sleep(1200); await d.closeToGrid();
        continue;
      }
      let r;
      try { r = await d.bookOne(b.sizes, b.pcs, b.sets, seen); }
      catch (e) { const code = (d.sheetOpen() && sheetCode()) || tname; await skipOption(code, e, true); seen.add(tkey); seen.add(String(code).split(/\s+/)[0]); idle++; continue; }
      problems.consecutive = 0;
      trace.push(`[${tkey.slice(5, 40)}] ${r.option || "?"}${r.skipped ? (r.inCart ? " in-cart" : " skipped") : ` ${r.pcs} pcs`}${d.find(/Options \(Tap to book\)/) ? " (page ov=" + d.overallQty() + ")" : ""}`);
      if (!r.skipped) { booked++; pcs += r.pcs; out.push(r.option); idle = 0; } else idle++;
      if (r.option) seen.add(r.option);
      // still on the product's own page ("N Options (Tap to book)"): book its other options from here, one after another,
      // instead of going back to the grid for each (much faster)
      for (let k = 0; k < 200 && booked < b.options && d.find(/Options \(Tap to book\)/); k++) {
        if (d.sheetOpen()) { await d.sleep(500); if (d.sheetOpen()) break; }
        const next = d.pageOptions().find((t) => !seen.has(t.code) && !t.booked);
        if (!next) break;
        await d.tapUntil(() => (next.el.isConnected ? next.el : null), () => d.sheetOpen(), `option ${next.code}`, 3, 4000).catch(() => {});
        if (!d.sheetOpen()) { seen.add(next.code); continue; }
        const ov0 = d.overallQty();
        let r2;
        try { r2 = await d.bookOne(b.sizes, b.pcs, b.sets, seen); }
        catch (e) { await skipOption(next.code, e, false); seen.add(next.code); continue; }
        problems.consecutive = 0;
        // the product page's "Overall qty" is the app's own count: use it, and note any option that got more or less
        await d.sleep(300);
        const ov1 = d.overallQty(), got = ov0 != null && ov1 != null ? ov1 - ov0 : null;
        if (!r2.skipped && got != null && got !== r2.pcs) { odd.push(`${r2.option}: app counted ${got} pcs, typed ${r2.pcs}`); r2.pcs = got; }
        trace.push(`  ${r2.option || next.code}${r2.skipped ? (r2.inCart ? " in-cart" : " skipped") : ` ${r2.pcs} pcs`} ov ${ov0}->${ov1}`);
        if (!r2.skipped) { booked++; pcs += r2.pcs; out.push(r2.option); idle = 0; }
        seen.add(r2.option || next.code);
        if (d.sheetOpen()) { const x = d.find("Dismiss"); if (x) d.tapEl(x); await d.sleep(500); await d.answerLeave(); }
      }
      await d.closeToGrid();
    }
    try { globalThis.__lastBook = { trace, out, problems: problems.list, odd }; } catch { /* */ }
    st.expected += pcs; st.options += booked; st.bookedPcs = (st.bookedPcs || 0) + pcs; st.bookedOpts = (st.bookedOpts || 0) + booked;
    if (booked < b.options) throw new StepFailed(`booked only ${booked} of ${b.options} ${brand} options (${pcs} pcs) · ${trace.slice(-8).join(", ")} · screen: ${d.texts().slice(0, 4).join(" / ").slice(0, 120)}`);
    const issues = trace.filter((t) => /empty sheet/.test(t));
    if (problems.list.length) issues.push(...problems.list);
    if (odd.length) issues.push(...odd.map((x) => x + " (odd quantity)"));
    return { brand, booked, pcs, options: out, ...(issues.length ? { warning: true } : {}), ...(odd.length ? { odd_quantities: odd } : {}),
      note: `${brand}: ${out.join(", ")} · ${pcs} pcs` + (issues.filter((t) => /empty sheet/.test(t)).length ? ` · ⚠ app problem: ${issues.filter((t) => /empty sheet/.test(t)).map((t) => t.replace(": empty sheet", "")).join(", ")} opened an empty booking sheet (grey screen) - skipped` : "") +
        (odd.length ? ` · ⚠ ${odd.length} option(s) got a different quantity than typed: ${odd.slice(0, 4).join("; ")}` : "") +
        (problems.list.length ? ` · ⚠ ${problems.list.length} option(s) skipped and replaced by others: ${problems.list.slice(0, 4).join("; ")}` : "") };
  }

  // ---- a retailer the test can work with: the one it names, or a new one when that is not possible on this portal ----
  const plan = retailerPlan(steps);
  let stepNo = 0;                                                  // the step being run (what follows decides what is needed)
  async function standIn(why) {
    const need = plan(stepNo), r = await portalAdmin("create_retailer", { type: need.type, name: retailerName(env.caseName) });
    switchTo(r);
    if (!qr.code) { qr.code = r.code; qr.pw = r.password; }          // it is this run's login retailer from now on
    facts.portal_before = { listed: false, quantity: 0, retailer: r.code, created: true }; facts.qty_before = { items: 0, units: 0, lines: [] };
    let did = "";
    if (need.openPortal) {
      // an Open Portal retailer = a submitted venue order, opened again by the ASM
      say(`preparing ${r.code}: venue order, then Open Portal`);
      await d.login(who.code, who.pw); st.op = false; await book({ brand: "Men", options: 2, sizes: 1, pcs: 1, sets: 1 });
      await d.confirmOrder(say); await d.logoutAfterSubmit();
      Object.assign(st, { expected: 0, options: 0, bookedPcs: 0, bookedOpts: 0, loggedIn: false, walk: {}, tried: {} });
      await portalAdmin("open_portal", { retailer: r.code }); did = ", booked and submitted a venue order and made it Open Portal";
    }
    return `⚠ ${why} - created ${need.type} retailer ${r.code}${did}, and the test uses that one`;
  }

  async function doLogin(added) {
    let made = ""; if (!who.code) made = (await standIn("no login retailer is set for this portal")) + " · ";
    if (env.frame?.remote && steps.some((x) => /^(set_last_year|qps_check|qps_reach|growth_check|app_report)$/.test(x.type))) { const x = await serverTargets(who.code, who.pw).catch(() => null); if (x) { st.targets = x.targets; st.targetAt = x.targetAt; } }
    const shown = await d.login(who.code, who.pw);
    const t = await d.cartTotals();
    st.expected = t.qty; st.options = t.options; st.loggedIn = true; st.loginCart = t.qty; st.bookedPcs = 0; st.deleted = 0; st.edited = 0;
    st.op = byId() ? !!d.read().btn(/^CONFIRM ORDER$/i) : !!d.find("CONFIRM ORDER"); st.catalogue = null;
    return { who: shown, retailer: who.code, cart: t.qty, ...(added || made ? { warning: true } : {}),
      note: made + (added ? "⚠ the test has no Log in step here - logged in first · " : "") + `as ${who.code} · cart ${t.qty} pcs${st.op ? " · Open Portal (CONFIRM ORDER)" : ""}`, ...(st.op ? { open_portal: true } : {}) };
  }
  // steps that happen inside the app need a logged-in retailer: if the test skipped "Log in" (e.g. a step was changed
  // to "Use another retailer" in the editor), log in first instead of failing on the login screen
  const IN_APP = new Set(["search", "filter", "empty_cart", "book", "check_cart", "remove", "app_report", "app_edit_size", "confirm", "logout", "rate", "rtb_config", "rtb_book", "book_mix", "scan_book", "export_cart", "add_retailer", "multi_book", "multi_mix", "multi_check", "multi_confirm", "cart_edit", "qps_check", "qps_reach", "growth_check", "wsp_check"]);
  // tradeshow tests: their own phone (internet switch, close and reopen, second phone); every other test never gets here
  const TS = steps.some((x) => isTs(x.type)) ? tradeshow({ d, frame: env.frame, st, who, facts, say, live: env.portalLive, doLogin, caseName: env.caseName, compare: steps.some((x) => x.type === "ts_same"),
    setDriver: (x) => { d = x; }, switchTo, sentAll: () => { if (st.multi) { st.multiSent = Object.fromEntries(st.multi.map((x) => [x.code, total(linesOf(x.mix))])); st.multi = null; } } }) : null;
  try {
  if (tags) { await tags.on(); if (!tablet) await d.load(); }          // the web build is opened with the test's codes in its scanner
  if (TS) await TS.begin();
  for (const b of steps) {
    const [name, second] = blockSteps(b);
    stepNo = steps.indexOf(b);
    if ((IN_APP.has(b.type) || (TS && TS.needsLogin(b.type))) && !st.loggedIn) st.pendingLogin = true;
    if (TS) await TS.before(b);
    switch (b.type) {
      case "login": await step(name, doLogin); break;
      case "book": await step(name, () => book(b)); break;
      case "book_mix": await step(name, () => bookMix(b)); break;
      case "scan_book": await step(name, () => scanIt(b)); break;
      case "cart_edit": await step(name, () => cartEdit(b)); break;
      case "qps_check": await step(name, () => qpsCheck(b)); break;
      case "qps_reach": await step(name, () => qpsReach(b)); break;
      case "growth_check": await step(name, () => growthCheck(b)); break;
      case "wsp_check": await step(name, () => wspCheck(b)); break;
      case "add_retailer": await step(name, () => addOne(b)); break;
      case "multi_book": await step(name, () => multiBook(b, false)); break;
      case "multi_mix": await step(name, () => multiBook(b, true)); break;
      case "multi_check": await step(name, () => multiCheck()); break;
      case "multi_portal_check": await step(name, () => multiPortal()); break;
      case "export_cart": await step(name, () => exportCart()); break;
      case "export_check": await step(name, () => exportCheck()); break;
      case "rate": await step(name, async () => { const r = await rate(b); if (st.omQty) st.omQty.lastRated = true; return r; }); break;
      case "rtb_config": await step(name, () => rtbConfig(b)); break;
      case "rtb_book": await step(name, () => rtbBook(b)); break;
      case "rating_portal": await step(name, () => ratingPortal()); break;
      case "rtb_portal": await step(name, () => rtbPortal()); break;
      case "check_cart": await step(name, async () => {
        // not a blind compare: re-read once, then test the explanations a person would think of
        let t = await d.cartTotals({ expect: st.expected });
        for (let i = 0; i < 2 && t.qty !== st.expected; i++) { await d.sleep(2000); await d.tab(0).catch(() => {}); t = await d.cartTotals({ expect: st.expected }); }
        if (t.qty === st.expected) return { qty: t.qty, options: t.options, amount: t.amount, note: `cart ${t.qty} pcs in ${t.options} option(s) = ${st.loginCart || 0} at login + ${st.bookedPcs || 0} booked${st.deleted ? ` - ${st.deleted} deleted` : ""}${st.edited ? ` ${st.edited > 0 ? "+" : "-"} ${Math.abs(st.edited)} by the size edit` : ""}` };
        // an option the app was slow to add was passed over as "not booked": the cart's own list names it, with the pieces typed
        const typed = st.walk?.typed || {};
        if (byId() && t.qty > st.expected && Object.keys(typed).length) {
          const rows = await d.cartOptionQtys().catch(() => []);
          const late = rows.filter((r) => typed[r.code] != null && !st.walk.counted?.has(r.code) && r.qty === typed[r.code]), more = late.reduce((a, r) => a + r.qty, 0);
          if (late.length && st.expected + more === t.qty) {
            late.forEach((r) => (st.walk.counted ||= new Set()).add(r.code));
            st.expected = t.qty; st.options += late.length; st.bookedPcs = (st.bookedPcs || 0) + more; st.bookedOpts = (st.bookedOpts || 0) + late.length;
            return { qty: t.qty, options: t.options, amount: t.amount, warning: true, note: `⚠ cart ${t.qty} pcs in ${t.options} option(s) = everything that was typed: ${late.map((r) => r.code).join(", ")} (${more} pcs) had been added too, the app only showed it late` };
          }
        }
        const booked = st.bookedPcs || 0, server = st.opBefore;
        const ideas = [
          [server != null && t.qty === server + booked, `the cart holds the open order's ${server} pcs + ${booked} booked = ${t.qty} - the login reading (${st.loginCart}) was taken before the earlier orders had loaded`],
          [t.qty === booked && (st.loginCart || 0) > 0, `the cart holds only the ${booked} pcs booked now - the ${st.loginCart} pcs that were in it at login are gone`],
          [t.qty > (st.loginCart || 0) && t.qty < st.expected, `the cart grew by ${t.qty - (st.loginCart || 0)} pcs, not ${booked} - an option booked now was already in the cart, and re-booking replaces it instead of adding`],
        ];
        const hit = ideas.find(([ok]) => ok);
        if (hit && !/are gone/.test(hit[1])) { const was = st.expected; st.expected = t.qty; return { qty: t.qty, options: t.options, amount: t.amount, warning: true, note: `⚠ cart ${t.qty} pcs, not the ${was} first worked out: ${hit[1]}` }; }
        const optsTxt = t.options ? ` in ${t.options} options` : "";
        // more pcs than options while every option was booked with 1 pc: open the cart's option lists and name them
        let named = "";
        if (t.options && t.qty > t.options && (st.bookedPcs || 0) === (st.bookedOpts || 0)) {
          const rows = await d.cartOptionQtys().catch(() => []);
          const odd = rows.filter((r) => r.qty > 1);
          if (odd.length) {
            named = ` · options holding more than 1 pc: ${odd.map((r) => `${r.code} (${r.qty})`).join(", ")}`; st.oddOptions = odd;
            // the extra pcs are fully accounted for by named options: carry on with the app's count, flagged
            if (odd.reduce((a, r) => a + r.qty - 1, 0) === t.qty - st.expected) { const was = st.expected; st.expected = t.qty;
              return { qty: t.qty, options: t.options, warning: true, odd_options: odd, note: `⚠ cart ${t.qty} pcs in ${t.options} options, not ${was}: ${odd.length} option(s) got more than the 1 pc typed - ${odd.map((r) => `${r.code} (${r.qty})`).join(", ")}` }; }
          }
          else if (rows.length) named = ` · read ${rows.length} options in the cart's lists, none above 1 pc`;
        }
        const more = t.options && t.qty > t.options && (st.bookedPcs || 0) === (st.bookedOpts || 0) ? ` · ${t.qty - t.options} pcs more than one per option - some options got more than the 1 pc typed` : "";
        throw new StepFailed(`cart shows ${t.qty} pcs${optsTxt} (read from ${t.how}), expected ${st.expected} = ${st.loginCart || 0} at login + ${booked} booked` + (named || more) +
          (server != null ? ` · the server had ${server} pcs before` : "") + (hit ? ` · likely: ${hit[1]}` : ""));
      }); break;
      case "confirm": case "multi_confirm":
      case "logout": {
        const t0 = { v: null };
        await step(name, async () => {
          const t = await d.cartTotals(byId() ? { expect: st.expected } : {}); t0.v = t;
          const r = await d.confirmOrder(say);
          if (st.multi) { st.multiSent = Object.fromEntries(st.multi.map((x) => [x.code, total(linesOf(x.mix))])); st.multi = null; }   // one Submit confirms every retailer of the app
          st.lastQty = t.qty; st.submitted = { code: who.code, qty: t.qty, op: st.op };
          const w = r.notes || []; let lo = "";
          if (st.deferPortal && env.portalLive) {
            st.deferPortal = false; let q = null;
            for (let i = 0; i < 8; i++) { q = liveQty(await env.portalLive(who.code).catch(() => null)); if (q === t.qty) break; await d.sleep(3000); }
            lo = q === t.qty ? ` · Live Orders ${q} pcs = submitted` : st.op ? await liveOrdersNote(who.code, who.pw, q, t.qty) : "";
            if (!lo) throw new StepFailed(`after Submit Live Orders shows ${q} pcs for ${who.code}, the app submitted ${t.qty} pcs`);
          }
          return { cart_qty: t.qty, amount: t.amount, ...(w.length ? { warning: true } : {}),
            note: `${r.how} → signed → Submit: "Booking has been submitted successfully" · ${st.multiSent ? `${Object.keys(st.multiSent).length} retailers, ${Object.values(st.multiSent).reduce((a, n) => a + n, 0)} pcs` : `${t.qty} pcs`}${r.seconds != null ? ` · the app took ${r.seconds}s` : ""}${lo}` + (w.length ? ` · ⚠ on the way: ${w.join(" · ")} - pressed again, then it went through` : "") };
        });
        if (b.type !== "logout") await step(second, () => d.logoutAfterSubmit());
        else await d.logoutAfterSubmit();
        st.loggedIn = false; st.expected = 0; st.options = 0; st.rtbSyncedAt = Date.now() - 5000; break;
      }
      case "empty_cart": await step(name, async () => {
        // delete every option in the cart (cart -> trash per option) and prove it: the cart itself must read 0
        let t = await d.cartTotals(), removed = 0, pcs = 0;
        for (let round = 0; round < 3 && t.qty > 0; round++) {
          const r = await d.removeOptions(0, "Any", say); removed += r.removed; pcs += r.pcs;
          await d.sleep(800); t = await d.cartTotals();
        }
        if (t.qty > 0) throw new StepFailed(`the cart still shows ${t.qty} pcs in ${t.options} option(s) after deleting ${removed}`);
        st.walk.typed = {}; st.walk.counted = new Set();
        st.expected = 0; st.options = 0; st.loginCart = 0; st.bookedPcs = 0; st.deleted = 0; st.edited = 0;
        return { removed, pcs, note: removed ? `emptied the cart: removed ${removed} option(s), ${pcs} pcs · cart now 0` : "cart already empty" };
      }); break;
      case "remove": await step(name, async () => {
        const want = +b.count || 0;
        const r = await d.removeOptions(want, b.brand || "Any", say);
        for (const c of r.options || []) { if (st.walk.typed) delete st.walk.typed[c]; st.walk.counted?.delete(c); if (st.mix) delete st.mix[c]; if (st.rtbBooked) delete st.rtbBooked[c]; (st.gone ||= []).push(c); }
        st.expected -= r.pcs; st.options -= r.removed; st.deleted = (st.deleted || 0) + r.pcs;
        // fewer in the cart than asked for: all of them are gone, which is said; options still listed would be a failure
        if (!r.removed || (want && r.removed < want)) {
          const left = (await d.cartTotals()).brands || [], w = String(b.brand || "Any").toLowerCase();
          const same = left.filter((x) => w === "any" || x.name.toLowerCase().startsWith(w) || (w === "collection" && !/^(mens?|womens?)/i.test(x.name))).reduce((a, x) => a + x.options, 0);
          if (same > 0) throw new StepFailed(`removed ${r.removed} of ${want || "all"} options, ${same} are still in the cart`);
          return { removed: r.removed, pcs: r.pcs, warning: true, note: r.removed ? `⚠ the cart had only ${r.removed} ${w === "any" ? "" : b.brand + " "}option(s), not ${want}: deleted all of them (${r.pcs} pcs)` : `⚠ there was nothing to delete - no ${w === "any" ? "" : b.brand + " "}option in the cart` };
        }
        return { removed: r.removed, pcs: r.pcs, note: `removed ${r.removed} option(s), ${r.pcs} pcs (cart → trash per option)${r.options.length ? " · " + r.options.slice(0, 5).join(", ") + (r.options.length > 5 ? "…" : "") : ""}` };
      }); break;
      case "app_report": await step(name, async () => {
        if (byId()) {
          // the report must open and its pieces must add up to the cart (reports without a Qty column: rows only)
          const label = await d.openReport(d.reportName(b.name), b.name);
          let g = await d.reportGroups(), sum = g.every((x) => x.qty != null) ? g.reduce((a, x) => a + x.qty, 0) : null;
          if (sum != null && sum !== st.expected) { await d.sleep(2000); g = await d.reportGroups(); sum = g.reduce((a, x) => a + (x.qty || 0), 0); }
          const rows = g.reduce((a, x) => a + x.rows.length, 0); await d.toTabs();
          if (!rows && st.expected > 0 && /brand|categ|fit|color|mrp|gender/i.test(label)) throw new StepFailed(`${label} opened empty, the cart has ${st.expected} pcs`);
          const off = sum != null && rows && sum !== st.expected && !/target|qps|must|core|recommend|bestsell|adshoot|mood/i.test(label);
          return { report: label, rows, qty: sum, ...(off ? { warning: true } : {}), note: `${label}: ${g.length} group(s), ${rows} row(s)` + (sum != null && rows ? (off ? ` · ⚠ its Qty adds up to ${sum} pcs, the cart has ${st.expected}` : sum === st.expected ? ` · Qty ${sum} pcs = cart` : ` · Qty ${sum} pcs`) : "") };
        }
        const re = /fit/i.test(b.name || "") ? /^Size.*Fit/i : /categ/i.test(b.name || "") ? /^Size.*Categ/i : new RegExp("^" + String(b.name || "Brand").replace(/[^\w ]/g, ".") , "i");
        await d.openReport(re);
        const rows = d.nodes().filter((e) => e.matches("[flt-tappable]") && d.label(e)).length;
        if (!rows) throw new StepFailed(`${b.name || "the report"} opened empty`);
        return { report: b.name, rows, note: `${b.name || "report"} opened · ${rows} row(s)` };
      }); break;
      case "app_edit_size": await step(name, async () => {
        const r = await d.sizeEdit(b.report || "Size at Category", b.size || "", +b.options || 0, b.value == null ? 1 : +b.value, say);
        if (r.newQty != null) {
          // the app's own report before and after; with 1 set (Open Portal) every ticked option must hold exactly the new value
          const moved = r.newQty - r.oldQty; st.expected += moved; st.edited = (st.edited || 0) + moved;
          if (st.op && r.newQty !== r.ticked * r.value) throw new StepFailed(`${r.kind}: size ${r.size} set to ${r.value} on ${r.ticked} option(s), but the report shows ${r.newQty} pcs for them, not ${r.ticked * r.value}`);
          if (r.value > 0 && r.newQty < r.ticked * r.value) throw new StepFailed(`${r.kind}: size ${r.size} set to ${r.value} on ${r.ticked} option(s), but the report shows only ${r.newQty} pcs for them`);
          return { ...r, delta: moved, note: `${r.kind} · ${r.group}: size ${r.size} set to ${r.value} on ${r.ticked} option(s) · ${r.oldQty} → ${r.newQty} pcs on the report` };
        }
        // each ticked option now holds the new value in that size (1 set per offer month after the venue)
        const delta = r.ticked * r.value - r.oldQty;
        st.expected += delta;
        return { ...r, delta, note: `${r.kind}: size ${r.size} set to ${r.value} on ${r.ticked} option(s) · cart ${delta >= 0 ? "+" : ""}${delta} pcs expected` };
      }); break;
      case "wait": await step(name, async () => { await d.sleep(b.seconds * 1000); return `${b.seconds}s`; }); break;
      case "sync": await step(name, async () => ({ note: "nothing to wait for: the app saves only with SAVE → sign → Submit, never in the background" })); break;
      case "use_retailer": await step(name, async () => {
        const need = plan(stepNo), portal = window.__qPortal === "qa" ? "QA" : "debug";
        const opOk = async (c) => !need.openPortal || (await portalAdmin("order_status", { retailer: c }).catch(() => ({}))).status === 2;
        if (!b.code || b.code === qr.code) {
          if (!qr.code) return { warning: true, note: await standIn("no login retailer is set for this portal"), retailer: who.code };
          switchTo({ code: qr.code, password: qr.pw });
          if (!(await opOk(qr.code))) return { warning: true, note: await standIn(`the login retailer ${qr.code} is not Open Portal on ${portal}, which this test needs`), retailer: who.code };
          return { retailer: qr.code, note: `the login retailer ${qr.code}` };
        }
        let r = null;
        try { r = await portalAdmin("find_retailer", { query: b.code }); }
        catch (e) { if (!/no retailer|not found|does not exist/i.test(e.message)) throw e; }
        if (!r) return { warning: true, note: await standIn(`retailer ${b.code} does not exist on the ${portal} portal`), retailer: who.code };
        if (!(await opOk(r.code))) return { warning: true, note: await standIn(`retailer ${r.code} is not Open Portal on ${portal}, which this test needs`), retailer: who.code };
        switchTo(r);
        facts.portal_before = env.portalLive ? await env.portalLive(r.code).catch(() => null) : null;
        facts.qty_before = null;
        return { retailer: r.code, note: `${r.type} retailer ${r.code} · ${r.name} · the next login uses it` };
      }); break;
      case "create_retailer": await step(name, async () => {
        const r = await portalAdmin("create_retailer", { type: b.rtype, name: b.name || retailerName(env.caseName), region: b.region });
        switchTo(r);
        facts.portal_before = { listed: false, quantity: 0, retailer: r.code, created: true };
        facts.qty_before = { items: 0, units: 0, lines: [] };
        return { retailer: r.code, name: r.name, type: r.type, note: `Created ${r.type} retailer ${r.code} · the next login uses it` };
      }); break;
      case "portal_check": await step(name, async () => {
        if (!env.portalLive) throw new StepFailed("the portal check isn't available here");
        const app = st.loggedIn ? (await d.cartTotals()).qty : st.lastQty;
        if (st.loggedIn && (st.bookedPcs || st.deleted || st.edited)) {   // changed since login and not saved yet
          st.deferPortal = true;
          return { retailer: who.code, app, note: `the cart (${app} pcs) is not saved yet - nothing is saved in the background, so Live Orders is compared right after the next Submit` };
        }
        if (app == null) throw new StepFailed("log in first - there is no app cart to compare with");
        let q = null;
        for (let i = 0; i < 5; i++) { q = liveQty(await env.portalLive(who.code)); if (q === app) break; await d.sleep(3000); }
        if (q !== app) {
          const lo = st.op ? await liveOrdersNote(who.code, who.pw, q, app) : ""; if (lo) return { retailer: who.code, app, portal: q, warning: true, note: `${who.code}: app ${app} pcs${lo}` };
          throw new StepFailed(`Live Orders shows ${q} pcs for ${who.code} but the app cart has ${app} pcs`);
        }
        return { retailer: who.code, app, portal: q, note: `${who.code}: app ${app} pcs = Live Orders ${q} pcs` };
      }); break;
      case "copy_order": await step(name, async () => {
        const to = b.to || who.code, from = b.from || qr.code;
        if (to === who.code) st.lastQty = null;
        return portalCopy(b, from, to, env);
      }); break;
      case "report": await step(name, () => portalReport(b, who.code, env)); break;
      case "set_last_year": await step(name, () => portalLastYear(b, who.code, st.loggedIn)); break;
      case "set_wsp_slot": await step(name, async () => { const r = await portalWspSlot(b, who.code, st.loggedIn); st.slotPending = !!r.pending; st.catalogue = null; return r; }); break;
      case "search": await step(name, () => d.searchBrand(b.brand)); break;
      case "filter": await step(name, () => d.filterBrand(b.brand)); break;
      case "live_orders": await step(name, async () => {
        const c = b.retailer || who.code;
        const x = await env.portalLive(c);
        return { retailer: c, quantity: liveQty(x), note: x.listed ? `${c}: ${x.quantity} pcs` : `${c} is not in Live Orders (0 pcs)` };
      }); break;
      case "open_portal": await step(name, async () => {
        if (st.loggedIn) throw new StepFailed("log out first - the ASM opens the order after the retailer has submitted");
        const r = await portalAdmin("open_portal", { retailer: who.code });
        facts.open_portal = { retailer: r.retailer, order_id: r.order_id, venue_qty: r.venue_qty };
        return { retailer: r.retailer, order_id: r.order_id, status: r.status_name, venue_qty: r.venue_qty, current_qty: r.current_qty,
          note: `${r.message} · ${r.retailer} order #${r.order_id} · venue ${r.venue_qty} pcs, current ${r.current_qty} pcs` };
      }); break;
      case "order_module": await step(name, () => {
        if (st.loggedIn) throw new StepFailed("log out first - the order must be submitted before it is changed in the portal, and the app reads it again at the next login");
        return portalOrderModule(b, who, st, say);
      }); break;
      case "op_check": await step(name, async () => {
        // Order status: 0 Open for Venue Booking (new, never logged in) · 1 Confirmed by Retailer at Venue (booked) ·
        // 2 Open for Post Venue Booking = Open Portal. Once Open Portal, it stays 2 - submitting does not change it.
        const submitted = b.expect === "Submitted", want = 2;
        let r = null;
        for (let i = 0; i < 5; i++) { r = await portalAdmin("order_status", { retailer: who.code }); if (r.status === want) break; await d.sleep(3000); }
        if (r.status !== want) throw new StepFailed(`${who.code}'s order is "${r.status_name}" (status ${r.status}), expected "Open for Post Venue Booking" (Open Portal)${submitted ? " - it stays open after the retailer submits" : ""}`);
        if (!submitted) {
          if (st.loggedIn && !st.op) throw new StepFailed("the order is open for post venue booking but the app's cart shows SAVE, not CONFIRM ORDER");
          let cart = null;
          st.opBefore = r.current_qty;
          if (st.loggedIn) {
            const t = await d.cartTotals(), graded = !t.qty && d.ratingCart ? await d.ratingCart() : null;
            if (graded) return ratingCartCheck(graded, who.code, r);
            cart = t.qty;
            st.opCartAtLogin = cart;
            // the real 8.10 app starts post-venue booking with an empty cart (the venue order stays on the server)
            // the phone app loads the earlier order at login. Fewer pcs than the server can be right (options taken out of
            // the product master are not loaded); none at all, when the server has some, is the bug the phone does not have.
            if (cart === 0 && r.current_qty > 0) throw new StepFailed(`the app cart is empty but ${who.code}'s open order has ${r.current_qty} pcs on the server - the earlier order was not loaded at login`);
            if (cart > r.current_qty) throw new StepFailed(`the app cart shows ${cart} pcs, more than the ${r.current_qty} pcs of ${who.code}'s open order on the server`);
          }
          return { retailer: who.code, order_id: r.order_id, status: r.status_name, current_qty: r.current_qty, ...(cart != null ? { app_cart: cart } : {}),
            note: `${who.code} order #${r.order_id}: ${r.status_name} · server current ${r.current_qty} pcs` + (cart != null ? (cart === r.current_qty ? ` · app cart ${cart} pcs = server` : ` · ⚠ app cart ${cart} of the server's ${r.current_qty} pcs - the rest are likely options no longer in the product master`) : "") };
        }
        const sub = st.submitted;
        if (!sub || sub.code !== who.code) throw new StepFailed("no submit in this test to check (log in, book and Log out first)");
        // the portal's current quantity for an Open Portal order = the post-venue cart the app submitted
        // (re-booking an option replaces it, it does not add to it)
        const wantQty = sub.qty;
        const how = `app submitted ${sub.qty} pcs`;
        for (let i = 0; i < 4 && r.current_qty !== wantQty; i++) { await d.sleep(3000); r = await portalAdmin("order_status", { retailer: who.code }); }
        // reasoning, not a blind compare: an option re-booked in another offer month keeps its earlier month's lines
        // (the phone shows both months), so the server may hold more than the app submitted - but never less, and
        // never more than the pcs that were already on the order before this test.
        const extra = r.current_qty - wantQty, before = st.opBefore || 0;
        let warn = "";
        if (extra < 0) throw new StepFailed(`the server's order has ${r.current_qty} pcs, fewer than the ${how} - pcs were lost on submit`);
        if (extra > 0) {
          if (extra > before) throw new StepFailed(`the server's order has ${r.current_qty} pcs, ${extra} more than the ${how}, and only ${before} pcs were on the order before`);
          warn = ` · ⚠ ${extra} pcs more than submitted: earlier offer-month lines of re-booked options stay on the order (as on the phone)`;
        }
        let live = null;
        if (env.portalLive) {
          for (let i = 0; i < 3; i++) { live = liveQty(await env.portalLive(who.code).catch(() => null)); if (live === r.current_qty || live === wantQty) break; await d.sleep(3000); }
          if (live != null && live < wantQty && !omLiveNote(st, who.code, live, r.current_qty)) throw new StepFailed(`Live Orders shows ${live} pcs for ${who.code}, less than the ${how}`);
        }
        const lo = omLiveNote(st, who.code, live, r.current_qty) || await liveOrdersNote(who.code, who.pw, live, r.current_qty);
        return { retailer: who.code, order_id: r.order_id, status: r.status_name, current_qty: r.current_qty, live_orders: live, ...(warn || lo ? { warning: true } : {}),
          note: `${who.code} order #${r.order_id}: ${r.status_name} · server ${r.current_qty} pcs · ${how}` + warn + (lo || (live != null ? ` · Live Orders ${live} pcs` : "")) };
      }); break;
      default:
        if (TS && isTs(b.type)) {
          await step(name, () => TS.run(b));
          if (TS.logsOut(b.type)) { await step(second, () => d.logoutAfterSubmit()); st.loggedIn = false; st.expected = 0; st.options = 0; }
          break;
        }
        await step(name, async () => { throw new StepFailed(`"${name}" is not available on the real app yet`); });
    }
    if (TS) TS.after(b);
  }
  // the work went on after every crash; that it crashed at all is what the test says in the end
  const cr = facts.crashes || [];
  if (cr.length) await step("The app stays open the whole time", async () => { throw new StepFailed(`App bug: the app crashed ${cr.length} time${cr.length > 1 ? "s" : ""}: ${cr.map((c, i) => `after ${c.n} options${i ? ` (${c.since} since it was opened again)` : ""}, ${c.why}`).join(" · ")}`); });
  } finally { tidyRun(); if (tags) tags.off(); if (TS) { await TS.end(); if (TS.left?.length) facts.left_open = TS.left; } }
}
