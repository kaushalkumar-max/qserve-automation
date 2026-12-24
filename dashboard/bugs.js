// Repeats the known bugs of the QServe app (Real app only), one check per bug, the way a person does it by hand: on the app's
// screen, with the brand "Hunt Test" of the debug portal. bug-steps.js has the list. The last step of a check says what must be
// true: it fails while the bug is in the app and passes once it is fixed.
// Nothing stays behind on the portal: the phone saves nothing by itself here, and where a check needs "Submit" the call is
// stopped before it leaves the phone, or an order that is already on the portal is sent once more as it is. Only no. 121 and 123
// submit, for retailers they have just made.
import { StepFailed, portalAdmin } from "./sim.js";
import { phoneEnv } from "./phone-env.js";
import { bugOf, WHO } from "./bug-steps.js";
import { wsleep } from "./wtimer.js";
import { tagScanner } from "./tag-scan.js";
import { inkOf } from "./ink.js";

const P1 = "HTPLAIN-001", P2 = "HTPLAIN-002", P3 = "HTPLAIN-003", ONE = { October: 1 }, TWO = { October: 1, November: 2 };
const SAVE = /\/Order\/Save$/i, CONFIRM = /\/Order\/ConfirmOrder$/i, PRODUCTS = /\/GetProductsWithSizes(V2)?$/i, CART_BTN = /^(SAVE|CONFIRM ORDER)$/i;
const BUSY = /Logging in|Fetching|Saving|Submitting|Syncing|Loading|Please wait/i, NONE = /No .*found|No Data|nothing found|no results?|not found/i;
const short = (t, n = 150) => String(t || "").replace(/\s+/g, " ").trim().slice(0, n);
const num = (t) => { const m = String(t ?? "").replace(/[,₹\s]/g, "").match(/-?\d+(\.\d+)?/); return m ? +m[0] : 0; };
const rx = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mid = (n) => n.y + n.h / 2;
const list = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(", ");

export function bugCheck({ frame, d, say = () => {}, facts = {}, live = null }) {
  const E = phoneEnv(frame), tags = tagScanner(frame), ink = inkOf(frame), pws = new Map(), EMPTY = new Set([WHO.A, WHO.B, WHO.RATING, WHO.MUST]); let toasts = [], eye = null, look = null;
  const read = () => d.read(), q = () => d.q(), rest = (ms = 1500) => d.rest(ms);
  const bug = (t) => new StepFailed("App bug: " + t), oops = (t) => new StepFailed(t);
  const texts = () => read().texts().join(" | ");
  const box = (s = read()) => { const g = s.dialog(); return g && !(BUSY.test(g.text) && g.text.length < 80) ? g : null; };
  const press = async (n, ms = 1500) => { q().press(n.id); await d.drawn(1); await rest(ms); };
  const tap = async (re, f, ms = 10000) => { const n = await d.until((s) => s.btn(re, f), ms, `the button ${String(re).replace(/[/^$\\i]/g, "")}`); await press(n); return n; };
  const until = (fn, ms, what) => d.until(fn, ms, what), soon = (fn, ms) => d.soon(fn, ms);

  // ---------- the phone and the login ----------
  // the app's short messages at the foot of the screen (they are gone after some seconds)
  function listen() {
    try { if (eye) eye.disconnect(); } catch { /* the page is gone */ }
    if (frame.remote) { toasts = frame.remote.listen(); return; }
    toasts = []; const w = frame.contentWindow;
    eye = new w.MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.nodeType === 1) for (const t of [n, ...n.querySelectorAll(".toastify")]) if (t.classList.contains("toastify")) toasts.push(short(t.innerText || t.textContent, 120)); });
    eye.observe(w.document.documentElement, { childList: true, subtree: true });
  }
  const told = () => [...new Set([box()?.text, read().toast, ...toasts.splice(0)].filter(Boolean))].join(" / ");
  async function hear(ms, re = /./) { const t0 = Date.now(), all = []; while (Date.now() - t0 < ms) { const t = told(); if (t) { all.push(t); if (re.test(t)) break; } await wsleep(80); } return [...new Set(all)].join(" / "); }
  // settings, products and looks this one phone gets with the server's answers; the portal is not changed
  function settings(g = {}) {
    const A = []; E.give.config = g.pack ? { pack: true } : null;
    if (g.config || g.app || g.web || g.heads || g.root) A.push([/\/api\/Login\/Login(_2)?$/i, (j) => {
      const c = j && j.Config; if (!c) return false;
      Object.assign(c, g.config || {}); if (g.app) c.AppSummaryOptions = { ...(c.AppSummaryOptions || {}), ...g.app };
      if (g.web) c.B2BCatalogPortalConfigs = { ...(c.B2BCatalogPortalConfigs || {}), ...g.web }; if (g.heads) c.CustomHeaders = { ...(c.CustomHeaders || {}), ...g.heads };
      Object.assign(j, g.root || {}); return true;
    }]);
    if (g.product) A.push([PRODUCTS, (j) => { (Array.isArray(j) ? j : j.Products || j.Data || []).forEach(g.product); return true; }]);
    if (g.looks) A.push([/\/GetLooks/i, g.looks]);
    if (g.see) A.push(...g.see);
    E.give.answers = A;
  }
  const pw = async (code) => { if (!pws.has(code)) pws.set(code, (await portalAdmin("find_retailer", { query: code })).password); return pws.get(code); };
  async function enter(code, g) {
    const p = await pw(code); E.wipe(); E.autoSave(false); settings(g); if (g?.mode) E.prefs.set("flutter.appType", JSON.stringify(g.mode)); await d.load(); listen();
    await d.login(code, p); facts.retailer_code = code; facts.retailer_password = p; await rest(1500);
    // these retailers start with an empty cart: what somebody has left there by hand is taken out on this phone
    if (EMPTY.has(code) && (await E.kept("OrderItem"))) { await d.removeOptions(0); await d.toTabs(); await d.goTab(0); await rest(800); }
    return `as ${code}`;
  }
  // his 11 options of Page Tees: missing ones are booked again on this phone
  async function eleven() { const all = Array.from({ length: 11 }, (_, i) => "HTPAGE-" + String(i + 1).padStart(3, "0")), has = new Set((await d.cartOptionQtys()).map((x) => x.code)); await d.toTabs(); for (const o of all) if (!has.has(o)) await book(o, { S: 1 }, ONE); await d.goTab(0); await rest(600); }
  // a retailer the app does not take as second one: what it says
  async function refused(code) {
    const p = await pw(code); await d.openRetailers(); await tap(/^\+\s*Add Retailer$/i); await until((s) => s.inputs().length > 1, 10000, "the login form"); const i = read().inputs().sort((a, b) => a.y - b.y); q().setText(i[0].id, code); q().setText(i[1].id, p); await rest(600);
    told(); q().press((await until((s) => s.btn(/^log ?in$/i), 8000, "Login")).id); const t = await hear(20000, /[a-z]{4}/i); if (box()) await d.dismiss(); await away(); return t;
  }
  async function second(code) { await d.addRetailer(code, await pw(code)); await d.toTabs(); return `${code} added`; }
  // a phone with another screen size
  function screen(w, h) {
    look ||= frame.style.cssText; const c = frame.parentElement, k = Math.min(1, (c.clientWidth || w) / w, (c.clientHeight || h) / h);
    Object.assign(frame.style, { width: w + "px", height: h + "px", transform: `scale(${k})`, transformOrigin: "0 0" });
  }
  // a finger on the glass (for holding an option); the numbers are the app's own
  function finger() {
    const w = frame.contentWindow, el = w.document.querySelector("flutter-view"), t0 = new w.PointerEvent("pointercancel", { pointerId: 99, clientX: 100, clientY: 100 });
    el.dispatchEvent(t0); const k = t0.offsetX > 0 ? t0.offsetX / 100 : 1;                 // a browser zoom of 120 % moves every made-up touch: measured here
    return (t, x, y, down) => el.dispatchEvent(new w.PointerEvent(t, { bubbles: true, cancelable: true, composed: true, pointerId: 7, pointerType: "touch", isPrimary: true, clientX: x / k, clientY: y / k, buttons: down ? 1 : 0, button: 0, pressure: down ? 0.5 : 0 }));
  }
  async function hold(x, y, ms = 1200) { if (frame.remote) { await frame.remote.touch([[0, "down", x, y], [ms, "up", x, y]]); return rest(900); } const ev = finger(); ev("pointerdown", x, y, true); await wsleep(ms); ev("pointerup", x, y, false); await rest(900); }
  // a real swipe from y0 to y1 (the page moves only if a finger can move it)
  async function swipe(x, y0, y1, x1 = x) {
    if (frame.remote) { await frame.remote.touch([[0, "down", x, y0], ...Array.from({ length: 12 }, (_, i) => [16, "move", x + (x1 - x) * (i + 1) / 12, y0 + (y1 - y0) * (i + 1) / 12]), [60, "up", x1, y1]]); return rest(900); }
    const ev = finger(); ev("pointerdown", x, y0, true); for (let i = 1; i <= 12; i++) { await wsleep(16); ev("pointermove", x + (x1 - x) * i / 12, y0 + (y1 - y0) * i / 12, true); } await wsleep(60); ev("pointerup", x1, y1, false); await rest(900); }
  // two real taps on one spot, as fast fingers do it
  async function tapTwice(n, gap = 150) {
    const x = n.x + n.w / 2, y = n.y + n.h / 2; if (frame.remote) { await frame.remote.touch([[0, "down", x, y], [45, "up", x, y], [gap, "down", x, y], [45, "up", x, y]]); return rest(2000); }
    const ev = finger(); for (let i = 0; i < 2; i++) { ev("pointerdown", x, y, true); await wsleep(45); ev("pointerup", x, y, false); if (!i) await wsleep(gap); } await rest(2000); }
  async function menu(re) { await d.toTabs(); await d.openMenu(); await tap(re); }

  // ---------- one option: search, sizes, months, Add to cart ----------
  const sheet = () => d.sheetOf(read());
  async function open(code) { await d.toTabs(); if (!(await d.openOption(code))) throw oops(`the app's search does not find ${code}`); const r = await d.sheetReady(code); await rest(1200); return r; }
  async function type(sizes, keep) {
    const long = Math.max(1, ...Object.values(sizes).map((v) => String(v).length)), b0 = sheet().boxes[0];
    if (b0.max != null && b0.max < long) { const b = read().btn(long === 2 ? /^Double Digit$/i : /^Triple Digit$/i); if (b) await press(b, 700); }
    const gone = Object.keys(sizes).filter((k) => !sheet().boxes.some((b) => b.label.trim() === k)); if (gone.length) throw oops(`${sheet().code} has no size ${gone.join(", ")}`);
    for (let t = 0; t < 4; t++) {
      let n = 0; for (const b of sheet().boxes) { const v = String(sizes[b.label.trim()] ?? (keep ? b.value || "" : "")); if (b.enabled && String(b.value || "") !== v) { q().setText(b.id, v); n++; } }
      if (!n) break; await rest(350);
    }
  }
  async function months(m) {
    for (const x of sheet().months.map((k) => k.name)) for (let i = 0; i < 40; i++) { const k = sheet().months.find((n) => n.name === x), v = m[x] || 0; if (!k || k.value === v) break; await press(k.value < v ? k.plus : k.minus, 250); }
    const gone = Object.keys(m).filter((k) => !sheet().months.some((n) => n.name === k)); if (gone.length) throw oops(`${sheet().code} has no offer month ${gone.join(", ")}`);
  }
  async function add() { toasts.length = 0; await press(sheet().adds[0], 1500); await wsleep(700); const g = box(); return g ? g.text : sheet() ? "nothing happens" : ""; }
  async function book(code, sizes, m = ONE) {
    await open(code); await type(sizes); await months(m); const t = sheet().total, said = await add();
    if (said) throw oops(`${code}: Add to cart says "${short(said, 90)}"`); say(`${code}: ${t} pcs`); return t;
  }
  // what the booking sheet shows: { sizes: { S: 3 }, months: { October: 1 }, total }
  const shown = () => { const x = sheet(); return { sizes: Object.fromEntries(x.boxes.filter((b) => +b.value).map((b) => [b.label.trim(), +b.value])), months: Object.fromEntries(x.months.filter((k) => k.value).map((k) => [k.name, k.value])), total: x.total }; };
  const words = (x) => (Object.keys(x.sizes).length ? `${list(x.sizes)} · ${list(x.months)}` : "no pieces");
  const inCart = async (code) => { const r = (await d.cartOptionQtys()).find((x) => x.code === code); await d.toTabs(); return r ? r.qty : null; };
  // the remark behind the button on top of the booking sheet; text = null only reads it
  async function remark(text) {
    const b = read().nodes.filter((n) => n.kind === "button" && n.w > 40 * (frame.remote?.factor || 1) && n.w < 56 && n.x > frame.contentWindow.innerWidth - 110).sort((a, z) => a.y - z.y)[0]; if (!b) throw oops("the booking sheet has no remark button");
    await press(b); const i = read().inputs().slice(-1)[0], was = String(i?.value || "");
    if (text != null) { q().setText(i.id, text); await rest(500); await tap(/^ok$/i); await rest(1000); }
    return was;
  }

  // ---------- several options at once: hold one, tick more, OK ----------
  const ticks = () => read().nodes.filter((n) => n.checked != null);
  async function pick(first, ...more) {
    await open(first); await d.goBack(); await until((s) => s.text(/Options? \(Tap to book\)/i) && !d.sheetOf(s), 8000, "the product's page"); await rest(1200);
    const t = read().nodes.find((n) => n.kind === "text" && n.label.trim() === first && n.y > 150 && n.h < 24); if (!t) throw oops(`${first} is not on its product's page`);
    await hold(t.x + t.w / 2, t.y - 50); if (!ticks().length) await hold(t.x + t.w / 2, t.y - 50, 1800);
    if (!ticks().some((n) => n.checked)) throw oops(`holding ${first} does not start choosing several options`);
    for (const c of more) { const it = d.optionItems(read()).find((x) => x.code === c); if (!it) throw oops(`${c} is not on the product's page`); await press(it.btn, 600); }
    await tap(/^OK$/); await until((s) => s.has(/Products? Selected/i) && s.inputs().length, 10000, "the sheet for several options"); await rest(900);
  }
  const chosen = () => num(read().text(/Products? Selected/i)?.label);
  async function several(size, pcs, sets) {
    const i = read().inputs().find((n) => n.label.trim() === size); if (!i) throw oops(`the sheet has no size ${size}`);
    for (const x of read().inputs()) if (x.id !== i.id && x.value) q().setText(x.id, ""); q().setText(i.id, String(pcs)); await rest(400);
    for (let k = 0; k < sets; k++) await press(read().btn(/^\+$/), 300);
    toasts.length = 0; await tap(/^Add to cart$/i); await rest(1500);
  }

  // ---------- two retailers on one phone ----------
  async function bookTwo(option, plan, note) {
    await d.toTabs(); if (!(await d.openOption(option))) throw oops(`the app's search does not find ${option}`);
    await until((s) => d.multiSheet(s), 15000, "the booking sheet for two retailers"); await rest(900); const M = () => d.multiSheet(read());
    for (let t = 0; t < 4; t++) { let n = 0; const m = M(); for (const z of m.sizes) z.boxes.forEach((b, j) => { const v = String(plan[m.codes[j]]?.sizes?.[z.size] ?? ""); if (b && b.enabled && String(b.value || "") !== v) { q().setText(b.id, v); n++; } }); if (!n) break; await rest(400); }
    for (let t = 0; t < 12; t++) { const m = M(); let hit = null; for (const x of m.months) x.cells.forEach((c, j) => { const v = plan[m.codes[j]]?.months?.[x.name] || 0; if (c.value !== v) hit ||= c.value < v ? c.plus : c.minus; }); if (!hit) break; await press(hit, 300); }
    if (note) await remark(note);
    const tot = M().totals, codes = M().codes; await press(M().add); if (!(await soon((s) => !d.multiSheet(s), 15000))) throw oops(`${option}: Add to cart did nothing`);
    await rest(1200); return Object.fromEntries(codes.map((c, j) => [c, tot[j]]));
  }

  // ---------- reports ----------
  const report = (name) => d.openReport(new RegExp("^" + rx(name) + "$", "i"), name);
  // a button of the page, wherever it is in the list
  async function seek(re, f) {
    const hit = () => read().nodes.find((n) => n.kind === "button" && re.test(n.label) && (!f || f(n)));
    for (let k = 0; k < 25; k++) { const h = hit(); if (h) return h; const l = read().lists.find((x) => x.vertical && !x.grid); if (!l) break; if (l.last < l.count - 1) q().showItem(l.i, Math.min(l.count - 1, l.last + 1)); else if (k) break; else q().toEnd(l.i); await rest(500); }
    return hit() || null;
  }
  async function row(re, f) { const n = await seek(re, f); if (!n) throw oops(`the report has no row ${String(re).replace(/[/^$\\i]/g, "")} (screen: ${read().brief()})`); await press(n, 2300); }
  // a row of a report with groups that fold (a month, a brand): the page behind it
  async function groupRow(group, name) {
    const l = () => read().lists.filter((x) => !x.grid && x.count > 0).sort((x, y) => y.count - x.count)[0], hit = (r) => name.test(r.cells.join(" "));
    const g = (await d.reportGroups()).find((x) => group.test(x.name) && x.rows.some(hit)); if (!g) throw oops(`the report has no such row (screen: ${read().brief()})`);
    const t = () => read().tables((n) => g.item == null || (n.list === l()?.i && n.item === g.item)).find((x) => x.rows.some((r, k) => k && hit(r)));
    if (!t()) { q().showItem(l().i, g.item); await rest(600); } const r = t()?.rows.find((x, k) => k && hit(x)), b = r && r.btns.slice().sort((x, y) => y.x - x.x)[0]; if (!b) throw oops(`the row of the report cannot be tapped (screen: ${read().brief()})`);
    await press(b, 2300); return g.rows.find(hit);
  }
  // the options a report's page lists, with their bins
  const optRows = () => { const s = read(); return s.nodes.filter((n) => n.kind === "button" && n.icon === "delete").map((b) => ({ bin: b, code: (s.nodes.filter((n) => n.kind === "button" && n !== b && /[A-Za-z]{2}.*\d/.test(n.label) && Math.abs(mid(n) - mid(b)) < 20).sort((x, y) => x.x - y.x)[0] || {}).label || "" })); };
  const listed = () => [...new Set(read().nodes.map((n) => String(n.label || "").trim()).filter((t) => /^HT[\w-]*\d$/.test(t)))];
  async function bin(code) { const r = await soon(() => optRows().find((x) => x.code === code) || null, 8000); if (!r) throw oops(`${code} has no bin on this page (screen: ${read().brief()})`); await press(r.bin, 1800); return box()?.text || ""; }
  // a report's rows as text: [{ name, cells, head }]
  const cells = () => read().tables().flatMap((t) => t.rows.slice(1).map((r) => ({ head: t.head, cells: r.cells.map((c) => String(c ?? "").trim()), btns: r.btns })));
  const col = (r, re) => { const k = r.head.findIndex((h) => re.test(h)); return k < 0 ? null : r.cells[k]; };
  // Size report > the size > tick the option > Edit Size. Returns { box: what the box holds after typing, said, closed }
  async function editSize(size, code, text, digits) {
    await report("Size Wise Report At Category"); const c = read().nodes.find((n) => /Core Shirts/.test(n.label)), y = c ? c.y : 0;
    await row(new RegExp("^" + rx(size) + "$"), (n) => n.y > y);
    const at = await soon((s) => s.nodes.find((n) => n.kind === "button" && n.label === code) || null, 8000); if (!at) throw oops(`the page of size ${size} does not list ${code} (screen: ${read().brief()})`);
    await press(read().nodes.filter((n) => n.kind === "button" && n.checked != null && Math.abs(n.y - at.y) < 20)[0], 700);
    await tap(/^Edit Size/i); await until((s) => s.btn(/Save Changes/i), 8000, "the Edit Size form"); await rest(700);
    if (digits === 2 && read().inputs()[0].max === 1) await tap(/^Double Digit$/i);
    q().setText(read().inputs()[0].id, text); await rest(500); const holds = String(read().inputs()[0].value ?? "");
    toasts.length = 0; q().press(read().btn(/Save Changes/i).id); const said = await hear(3500); const closed = !read().btn(/Save Changes/i);
    for (let k = 0; k < 3 && (box() || read().btn(/Save Changes/i)); k++) { if (box()) await d.dismiss(); else await d.goBack(); await rest(600); }
    await d.toTabs(); return { box: holds, said, closed };
  }

  // ---------- Submit ----------
  const pad = (s) => (s.btn(/^Clear$/) && s.btn(/^Submit$/) ? s : null), sent = (s) => s.has(/submitted\s+successfully/i);
  // SAVE and a signature. Returns "" when the signature stands, else what the app said
  async function sign() {
    await d.goTab(4); await rest(900); const b = await soon((s) => s.btn(CART_BTN), 8000); if (!b) return "the cart has no SAVE button";
    q().press(b.id); if (!(await soon((s) => pad(s) || box(s), 15000)) || !pad(read())) { const t = box()?.text || "SAVE does nothing"; if (box()) await d.dismiss(); return t; }
    await rest(900); const s = read(), c = s.btn(/^Clear$/), W = frame.contentWindow.innerWidth, top = Math.max(140, ...s.nodes.filter((n) => n.kind === "text" && n.y < c.y - 200).map((n) => n.y + n.h)) + 20, h = Math.max(60, Math.min(c.y - 25, frame.contentWindow.innerHeight * 0.66) - top);
    await d.stroke(W * 0.25, top + h * 0.25, W * 0.6, top + h * 0.7); await d.stroke(W * 0.3, top + h * 0.7, W * 0.7, top + h * 0.2); await rest(500); return "";
  }
  // Submit is pressed; the order never leaves the phone (both calls are stopped). What comes first: a question of the app or the order?
  async function submitStopped() {
    const no = await sign(); if (no) return { said: no };
    const a = E.cut(SAVE, "before", ""), c = E.cut(CONFIRM, "before", ""); q().press(read().btn(/^Submit$/).id);
    const w = await soon((s) => (a.hit || c.hit ? "sent" : box(s) ? "asked" : null), 25000), r = w === "asked" ? { asked: box().text } : w === "sent" ? { sent: true } : { said: "Submit does nothing" };
    if (r.sent) await soon(() => box(), 6000); r.done = () => { E.rules.length = 0; }; return { ...r, a, c };
  }
  async function away() { for (let k = 0; k < 6; k++) { if (box()) await d.dismiss(); else if (read().nav().length === 5) break; else await d.goBack(); await rest(500); } E.rules.length = 0; }

  // ---------- RTB ----------
  const RATIO = { A: 4, B: 3 };
  async function rtbPage() { await menu(/^Rating to Qty Conversion$/); await until((s) => s.has(/Fill the size ratio/i), 10000, "Rating to Qty Conversion"); await rest(1500); }
  async function rtbTable(category, back) {
    await rtbPage(); const re = new RegExp("Category: " + rx(category) + "$"), L = () => read().lists.find((l) => !l.grid && l.count > 2); let at = -1;
    for (let i = 0; i < (L()?.count || 0) && at < 0; i++) { if (!read().item(L().i, i).length) { q().showItem(L().i, i); await rest(300); } if (read().item(L().i, i).some((n) => n.kind === "button" && re.test(n.label))) at = i; }
    if (at < 0) throw oops(`Rating to Qty Conversion has no ${category}`);
    const head = () => read().item(L().i, at).find((n) => n.kind === "button" && re.test(n.label)), tab = () => { const li = L()?.i; return read().tables((n) => n.list === li && n.item === at).find((t) => t.rows.some((r) => r.inputs)) || null; };
    if (!tab()) { await press(head(), 1500); await until(() => tab(), 6000, `the table of ${category}`); }
    for (let t = 0; t < 5; t++) { const T = tab(); let n = 0; T.rows.forEach((r, k) => { if (!k || !r.inputs) return; r.inputs.forEach((b, c) => { const v = String(RATIO[String(T.head[c]).trim()] ?? 2); if (b && b.enabled && String(b.value) !== v) { q().setText(b.id, v); n++; } }); }); if (!n) break; await rest(500); }
    const sv = () => read().item(L().i, at).find((n) => n.kind === "button" && /^Save$/.test(n.label)); if (!sv()) { q().showItem(L().i, at); await rest(500); }
    q().press(sv().id); const ok = await soon((s) => /saved successfully/i.test(`${s.toast} ${s.texts().join(" ")}`), 6000); if (!ok) throw oops("Save on the table does not answer");
    if (back) return; await soon((s) => s.route.kind !== "dialog", 4000); await rest(600); await d.toTabs();
  }
  async function grade(code, g, m = ONE) {
    await open(code); const n = sheet().grades.find((x) => x.label === g); if (!n) throw oops(`${code} has no grade ${g}`); await press(n, 900); const s = shown();
    if (m) { await months(m); const said = await add(); if (said) throw oops(`${code}: Add to cart says "${short(said, 90)}"`); } return s;
  }

  // ---------- packs ----------
  async function packs(code, sizes, ms) {
    await open(code); for (const b of sheet().boxes) { q().setText(b.id, String(sizes[b.label.trim()] ?? 0)); await wsleep(60); } await rest(700);
    for (const m of ms) {
      const sv = () => { const t = read().nodes.find((n) => n.kind === "text" && n.label.trim() === m); return t && read().nodes.find((n) => n.kind === "button" && /^Saved?$/.test(n.label) && Math.abs(mid(n) - mid(t)) < 24); };
      if (!sv()) throw oops(`${code} has no "Save" for ${m}`); for (let k = 0; k < 3 && sv()?.label !== "Saved"; k++) { q().press(sv().id); await soon(() => sv()?.label === "Saved", 3000); } if (sv()?.label !== "Saved") throw oops(`"Save" at ${m} does nothing`); await rest(400);
    }
    await tap(/^Add to cart$/i); if (!(await soon((s) => !d.sheetOf(s), 15000))) throw oops("Add to cart did nothing"); await rest(1000);
  }

  // ---------- the search on Home and inside a brand, the filter page ----------
  async function homeSearch(t) {
    await d.toTabs(); await d.goTab(0); await tap(/^Search by product code/i); const i = await until((s) => s.inputs()[0] || null, 8000, "the search box"); q().setText(i.id, t); await rest(1500); await wsleep(1500);
    return read().nodes.filter((n) => n.kind === "button" && /OP:/.test(n.label)).map((n) => n.label);
  }
  const names = () => { const s = read(), g = d.gridOf(s); return g ? [...new Set(s.nodes.filter((n) => n.list === g.i && n.kind === "text" && /[A-Za-z]/.test(n.label) && !/^MS?RP\b/i.test(n.label) && n.y > 120).map((n) => n.label.trim()))] : []; };
  async function brandSearch(t) { const i = await until((s) => s.inputs()[0] || null, 8000, "the brand's search box"); q().setText(i.id, t); await rest(2000); await wsleep(1500); return d.gridOf(read())?.count || 0; }
  const filterPage = (s) => !!s.btn(/^Apply Filters?$/i);
  async function filterOpen(heading) {
    const b = read().nodes.filter((n) => n.kind === "button" && n.y < 110 && n.x > frame.contentWindow.innerWidth - 100 && !/[A-Za-z0-9]/.test(n.label)).sort((a, z) => z.x - a.x)[0]; if (!b) throw oops("the brand's page has no filter button");
    await press(b, 1500); await until(filterPage, 10000, "the filter page"); await rest(1200); if (heading) { await tap(new RegExp("^" + rx(heading) + "$", "i")); await rest(600); }
  }
  // the values of the open heading: [{ i, name, count, on }]
  async function values() {
    const L = () => { const s = read(); return s.lists.find((l) => !l.grid && s.nodes.some((n) => n.list === l.i && n.checked != null)); }, out = [];
    for (let i = 0; i < (L()?.count || 0); i++) { if (!read().item(L().i, i).length) { q().showItem(L().i, i); await rest(250); } const it = read().item(L().i, i), T = it.filter((n) => n.kind === "text").map((n) => n.label.trim()), c = it.find((n) => n.checked != null); if (c) out.push({ i, list: L().i, name: T[0] || "", count: T.slice(1).join(" "), on: c.checked }); }
    return out;
  }
  async function tick(v) { if (!read().item(v.list, v.i).length) { q().showItem(v.list, v.i); await rest(300); } await press(read().item(v.list, v.i).find((n) => n.checked != null), 1500); await wsleep(600); }
  const apply = async () => { await tap(/^Apply Filters?$/i); await soon((s) => !filterPage(s), 6000); await rest(2000); };
  async function coreOnly(on) {
    await d.toTabs(); await d.goTab(1); await rest(1000); const t = await soon((s) => s.text(/Core Products? only/i), 6000); if (!t) throw oops('the catalogue has no "Core Products only"');
    const sw = () => { const x = read().text(/Core Products? only/i); return x && read().nodes.filter((n) => n.kind === "button" && Math.abs(mid(n) - mid(x)) < 26).sort((p, r) => (p.checked == null) - (r.checked == null) || Math.abs(p.x + p.w / 2 - x.x) - Math.abs(r.x + r.w / 2 - x.x))[0]; }, b = sw(); if (!b) throw oops('"Core Products only" cannot be tapped');
    if (b.checked == null || b.checked !== on) await press(b, 1500);
  }

  // ---------- Refresh while the internet drops ----------
  async function refreshCut() {
    await d.toTabs(); await d.openMenu(); const r = E.cut(PRODUCTS, "before", "off"); toasts.length = 0; q().press((await until((s) => s.btn(/^Refresh$/i), 8000, "Refresh in the menu")).id);
    await Promise.race([r.wait, wsleep(90000)]); if (!r.hit) throw oops("Refresh did not ask the server for the products"); const said = await hear(12000);
    for (let k = 0; k < 4 && box(); k++) await d.dismiss(); E.internet("on"); E.rules.length = 0; await rest(3000);
    for (let k = 0; k < 4 && read().nav().length !== 5; k++) { await d.goBack(); await rest(600); }
    return said;
  }

  // ---------- Looks ----------
  // three groups 1, 2 and 10, made of the looks the portal sends
  const groups = (j) => { const G = Array.isArray(j.Looks) ? j.Looks : [j.Looks], all = G.flatMap((g) => g.LooksData || []), mk = (n, s) => ({ ...G[0], LooksGroupName: n, LooksGroupSeq: s, LooksData: all.filter((x) => String(x.LooksName).startsWith(n)) }); j.Looks = [mk("Winter", 1), mk("Party", 10), mk("Summer", 2)]; return true; };
  const LOOKS = { config: { ViewLooksBooking: true, LooksBookingOnGroupLevel: true }, web: { ViewLooksBooking: true, LooksBookingOnGroupLevel: true }, looks: groups };
  async function looksPage() { await d.toTabs(); await d.goTab(0); await rest(800); const b = read().nodes.filter((n) => n.kind === "button" && n.y < 150 && n.x > frame.contentWindow.innerWidth - 120).sort((a, z) => z.x - a.x)[0]; if (!b) throw oops("Home has no Looks button on top"); await press(b, 2500); }
  // the groups in the order of the page (a big card each, the list has to be scrolled)
  async function lookGroups() {
    const L = () => read().lists.find((l) => l.vertical && !l.grid && l.count > 0), name = (i) => (read().item(L().i, i).find((n) => n.kind === "button" && /[A-Za-z]/.test(n.label)) || {}).label || "", out = []; await soon(() => L(), 15000);
    for (let i = 0; i < (L()?.count || 0); i++) { if (!name(i)) { q().showItem(L().i, i); await rest(500); } out.push(name(i).trim()); } return out.filter(Boolean);
  }
  async function lookGroup(n) { const b = await seek(new RegExp("^" + n, "i")); if (!b) throw oops(`Looks has no group ${n} (screen: ${read().brief()})`); await press(b, 2500); }

  // ---------- Open Portal: a box for every size of every month ----------
  const part = (m) => (sheet()?.sections || []).find((x) => new RegExp(m, "i").test(x.name));
  async function opAdd(code, m, sizes) {
    await open(code); if (!part(m)) throw oops(`${code} shows no ${m} (screen: ${read().brief()})`);
    if (Object.values(sizes).some((v) => String(v).length > 1) && part(m).boxes[0].max === 1) await tap(/^Double Digit$/i);
    for (const b of part(m).boxes) { const v = String(sizes[b.label.trim()] ?? ""); if (String(b.value || "") !== v) { q().setText(b.id, v); await rest(250); } }
    const t = part(m).total; toasts.length = 0; q().press(part(m).add.id); const said = await hear(1500); await rest(1000); return { total: t, said };
  }
  async function opShown(code) { await open(code); const out = {}; for (const x of sheet().sections) out[x.name.trim()] = Object.fromEntries(x.boxes.filter((b) => b.value && b.value !== "0").map((b) => [b.label.trim(), +b.value])); return out; }

  // ================================================== the checks ==================================================
  const CHECKS = {
    // ---------- orders and saving ----------
    async refresh_weak(S) {
      let said; await S(() => enter(WHO.A)); await S(async () => { said = await refreshCut(); return said ? `the app says "${short(said, 110)}"` : "the app says nothing"; });
      await S(async () => { const n = await E.kept("Products"), hit = n && (await d.openOption(P1)); if (!hit) throw bug(`after the Refresh that failed the phone holds ${n} products: every brand is empty, the search finds nothing`); return `${n} products, the search finds ${P1}`; });
    },
    async autosave_change(S) {
      let save; await S(() => enter(WHO.SAVE));
      await S(async () => { if ((await inCart("HTSECOND-001")) != null) await d.removeOptions(0); await book("HTSECOND-001", { S: 1, M: 1, L: 1, XL: 1 }); await E.close(); return "4 pcs in the cart, the app is closed"; });
      await S(async () => {
        E.internet("slow", 14000); E.autoSave(true); await E.open(); listen(); await until((s) => s.nav().length === 5, 60000, "the app after opening it again"); await rest(1500);
        save = await until(() => E.calls.slice().reverse().find((c) => SAVE.test(c.path) && c.end == null) || null, 45000, "the app's own save");
        await open("HTSECOND-001"); await type({ S: 9 }, true); const t = sheet().total, x = await add(); if (x) throw oops(`Add to cart says "${short(x, 80)}"`); if (t !== 12) throw oops(`the sheet shows ${t} pcs, not 12`);
        if (save.end != null) throw oops("the app had already saved when the change was made - run it again"); E.autoSave(false); E.internet("on"); await until(() => save.end != null, 60000, "the end of the app's own save"); await rest(2500);
        const c = await d.cartTotals(); if (c.qty !== 12) throw oops(`the cart shows ${c.qty} pcs, not 12`); return "S changed from 1 to 9 while the app was saving: the cart shows 12 pcs";
      });
      await S(async () => { await d.confirmOrder(say); return "submitted successfully"; });
      await S(async () => { let n = null; for (let i = 0; i < 6; i++) { const r = await live(WHO.SAVE).catch(() => null); n = r ? (r.listed ? r.quantity : 0) : n; if (n === 12) return "Live Orders 12 pcs"; await wsleep(3000); } throw bug(`the cart had 12 pcs and "submitted successfully", Live Orders shows ${n}: the change made while the app was saving is lost`); });
    },
    async month_added(S) {
      const g = { product: (p) => { if (p.Option === P1) p.OfferMonths = ["September", ...p.OfferMonths]; } }; await S(() => enter(WHO.ORDER, g));
      await S(async () => { await d.toTabs(); if (!(await d.openOption(P1))) throw oops(`the app's search does not find ${P1}`); if (!(await soon(() => sheet()?.months.length && sheet().boxes.length, 12000))) throw bug(`the booking sheet of ${P1} is only a grey page: the order can not be changed any more`); await rest(1000); const x = shown(); if (x.months.October !== 1 || x.months.November !== 2) throw bug(`the sheet shows ${words(x)}, booked was October 1, November 2`); return words(x); });
    },
    async month_off(S) {
      const g = { product: (p) => { if (p.Option === P1) p.OfferMonths = ["September", "November"]; } }; await S(() => enter(WHO.ORDER, g));
      await S(async () => { await open(P1); const x = shown(); if (x.months.September) throw bug(`the sheet shows ${list(x.months)}: the set of October (switched off) now stands under September, nobody booked it`); return words(x); });
    },
    async size_added(S) {
      const g = { product: (p) => { if (p.Option !== P1) return; p.AvailableSizes = ["2XL", ...p.AvailableSizes]; for (const k of ["AvailableSizesWithDeactivated", "AvailableAllSizesWithDeactivated"]) if (Array.isArray(p[k])) p[k] = [{ Size: "2XL", IsDeactevated: false }, ...p[k]]; for (const k of ["SizeWiseS4", "EAN"]) if (p[k]) p[k] = { "2XL": k === "EAN" ? "" : "0", ...p[k] }; } };
      await S(() => enter(WHO.ORDER, g)); await S(async () => { await open(P1); const x = shown(), z = x.sizes; if (z["2XL"] || z.L !== 1 || z.M !== 2 || z.S !== 3 || z.XL !== 4) throw bug(`booked was L 1, M 2, S 3, XL 4 - the sheet shows ${list(z)}: every number has moved to another size`); return words(x); });
    },
    async edit_minus(S) {
      const out = {}; await S(() => enter(WHO.A)); await S(async () => { await book(P1, { S: 3 }); return "S 3"; });
      const go = (v, k) => S(async () => { if (!(await inCart(P1))) await book(P1, { S: 3 }); const r = await editSize("S", P1, v, 2); await open(P1); out[k] = { r, s: shown() }; await d.toTabs(); return `typed "${v}", the box takes "${r.box}": ${P1} has ${words(out[k].s)}${r.said ? ` · the app says "${short(r.said, 60)}"` : ""}`; });
      await go(".5", "half"); await go("-5", "minus");
      await S(async () => { const bad = []; if (/^\./.test(out.half.r.box) && !out.half.s.sizes.S) bad.push('".5" deletes the 3 pieces'); if (/^-/.test(out.minus.r.box)) { const n = out.minus.s.sizes.S; if (n === -5 || !n || n < 0) bad.push('"-5" is saved as minus 5 pieces'); } if (bad.length) throw bug(`Edit Size takes signs: ${bad.join(", ")}`); return "only whole numbers are taken"; });
    },
    async edit_one_digit(S) {
      let r; await S(() => enter(WHO.A)); await S(async () => { await book(P1, { S: 3 }); return "S 3"; });
      await S(async () => { r = await editSize("S", P1, "5", 2); return `Save Changes: ${r.closed ? "the form closes" : "the form stays open"}${r.said ? `, the app says "${short(r.said, 80)}"` : ", no message"}`; });
      await S(async () => { await open(P1); const n = shown().sizes.S; if (n !== 5 && !r.said) throw bug(`Double Digit is on and one digit (5) typed: "Save Changes" does nothing and says nothing, ${P1} still has S ${n}`); return n === 5 ? "S has 5 pcs" : `the app says why: ${short(r.said, 80)}`; });
    },
    async edit_off(S) {
      let r = null; const sizeOff = (p) => { if (p.Option !== P1) return; p.AvailableSizes = (p.AvailableSizes || []).filter((z) => z !== "M"); p.AvailableSizesWithDeactivated = (p.AvailableSizesWithDeactivated || []).map((z) => ({ ...z, IsDeactevated: z.Size === "M" })); };
      await S(async () => { await enter(WHO.ORDER, { config: { ShowSizeDeactivation: true }, product: sizeOff }); await open(P1); const m = sheet().boxes.find((b) => b.label.trim() === "M"); if (!m || m.enabled) throw oops("the booking sheet does not lock size M"); const v = m.value; await d.toTabs(); return `the sheet shows M ${v}, locked`; });
      await S(async () => { r = await editSize("M", P1, "9", 1); await d.toTabs(); return r.said || (r.closed ? "saved" : "the form stays open"); });
      await S(async () => { await open(P1); const v = +(sheet().boxes.find((b) => b.label.trim() === "M")?.value || 0); await d.toTabs(); if (v !== 2 && !/off|deactivat|not available/i.test(r.said || "")) throw bug(`M is switched off, Edit Size has set it from 2 to ${v}`); return `M ${v}`; });
    },
    async month_bin(S) {
      let asked = ""; await S(() => enter(WHO.A)); await S(async () => { const t = await book(P1, { S: 5 }, TWO); return `${t} pcs: October 5, November 10`; });
      await S(async () => { await report("OfferMonth Report"); await groupRow(/October/, /./); asked = await bin(P1); if (asked) { const y = box()?.buttons.find((n) => /^(yes|ok|delete)$/i.test(n.label)); if (y) await press(y); } await d.toTabs(); return asked ? `the app asks "${short(asked, 80)}"` : "deleted in October, no question"; });
      await S(async () => { const n = await inCart(P1); if (n !== 10) throw bug(`the bin in October deleted ${P1} in every month${asked ? "" : ", without a question"}: ${n ? `${n} pcs` : "nothing"} left, November had 10 pcs`); return "10 pcs left (November)"; });
    },
    async double_bin(S) {
      const O = ["HTPAGE-001", "HTPAGE-002", "HTPAGE-003"]; await S(() => enter(WHO.A)); await S(async () => { for (const o of O) await book(o, { S: 1 }, ONE); return "3 options, 1 pc each"; });
      await S(async () => {
        await d.goTab(4); const k = (await d.cartBrands()).flatMap((b) => b.rows).find((r) => /Page Tees/.test(r.category)); if (!k) throw oops("the cart has no Page Tees"); await d.goTab(4); await d.openCategory(k); await rest(600); const b = () => d.listRows(read())[0]?.bin, W = frame.contentWindow.innerWidth; if (!b()) throw oops("the list has no bin");
        for (let i = 0; i < 3 && b().x + b().w > W - 2; i++) await swipe(W - 40, b().y + b().h / 2, b().y + b().h / 2, 60); await tapTwice(b()); await d.toTabs(); return "tapped twice within a fifth of a second";
      });
      await S(async () => { const l = (await d.cartOptionQtys()).map((x) => x.code); await d.toTabs(); if (l.length === 3) throw oops("the taps have not reached the bin"); if (l.length < 2) throw bug(`two options are gone (left: ${l.join(", ") || "nothing"}): the second tap hit the next option, no question was asked`); return `left: ${l.join(", ")}`; });
    },
    async remark_books(S) {
      await S(() => enter(WHO.A)); await S(async () => { await open(P1); await type({ S: 3 }); await months(ONE); await remark("please send early"); await d.goBack(); await rest(900); await d.toTabs(); return 'Remark "Ok", then the phone\'s Back; "Add to cart" was not pressed'; });
      await S(async () => { const n = await inCart(P1); if (n) throw bug(`${P1} is in the cart with ${n} pcs although "Add to cart" was never pressed: the remark's "Ok" books it`); return "the cart is empty"; });
    },
    async remark_stays(S) {
      await S(() => enter(WHO.A)); await S(async () => { await open(P1); await type({ S: 3 }); await months(ONE); await remark("old remark"); if (sheet()) await add(); return "3 pcs, remark \"old remark\""; });
      await S(async () => { const r = await d.removeOptions(0); return `${r.removed} option deleted, the cart is empty`; });
      await S(async () => { await open(P1); const t = await remark(null); if (t) throw bug(`${P1} was deleted, its remark "${short(t, 40)}" is still there and goes out with the next booking`); return "no remark"; });
    },
    async multi_no(S) {
      await S(() => enter(WHO.A)); await S(async () => { await pick(P1, P2); const n = chosen(); await several("S", 1, 0); return `${n} options chosen, S 1, no set · the app asks "${short(box()?.text || texts(), 90)}"`; });
      await S(async () => { const b = await soon((s) => box(s)?.buttons.find((n) => /^no$/i.test(n.label)), 5000); if (!b) throw oops("the app did not ask"); q().press(b.id); await wsleep(7000); await rest(1500); const i = read().inputs().find((n) => n.label.trim() === "S"); if (!i || String(i.value) !== "1") throw bug(`after "No" only a spinner turns, for ever: the sheet with the typed sizes is gone (screen: ${short(texts(), 60) || "no text"})`); return "the sheet is still there, S 1"; });
    },
    async multi_yes(S) {
      let one = 0; await S(() => enter(WHO.A)); await S(async () => { await pick(P1, P2); one = chosen(); await several("S", 1, 0); const y = box()?.buttons.find((n) => /^yes$/i.test(n.label)); if (!y) throw oops(`the app did not ask (screen: ${read().brief()})`); await press(y, 2500); await d.toTabs(); return `${one} options chosen, then left with "Yes"`; });
      await S(async () => { await pick("HTQPS-001"); return `HTQPS-001 held, OK · the sheet says "${read().text(/Products? Selected/i)?.label}"`; });
      await S(async () => { const n = chosen(); if (n !== 1) throw bug(`1 option is chosen, the sheet says ${n}: ${P1} and ${P2} from before are still chosen in secret and would be booked too`); return "1 product selected"; });
    },
    async multi_replace(S) {
      let asked = ""; await S(() => enter(WHO.A)); await S(async () => { const t = await book(P1, { S: 5 }, TWO); return `${t} pcs`; });
      await S(async () => { await pick(P1, P2); await several("S", 1, 1); asked = box()?.text || ""; if (asked) await d.dismiss(); await d.toTabs(); return asked ? `the app asks "${short(asked, 90)}"` : "Add to cart: done, no question"; });
      await S(async () => { const n = await inCart(P1); if (n !== 15 && !asked) throw bug(`${P1} had 15 pcs, now ${n || 0}: they were replaced without a question`); return `${P1} has ${n} pcs`; });
    },
    async multi_min(S) {
      let said = ""; await S(() => enter(WHO.A)); await S(async () => { await pick("HTMIN-001", "HTMIN-002"); await several("L", 1, 1); said = told(); if (box()) await d.dismiss(); await d.toTabs(); return said ? `the app says "${short(said, 90)}"` : "Add to cart: done, no message"; });
      await S(async () => { const n = await inCart("HTMIN-001"); if (n && n < 12) throw bug(`HTMIN-001 is booked with ${n} pc, its minimum is 12 (the normal sheet refuses that)`); return n ? `${n} pcs` : "not booked"; });
    },
    async multi_off(S) {
      let said = ""; const off = (p) => { if (p.Option !== P2) return; p.AvailableSizes = (p.AvailableSizes || []).filter((z) => z !== "M"); p.AvailableSizesWithDeactivated = (p.AvailableSizesWithDeactivated || []).map((z) => ({ ...z, IsDeactevated: z.Size === "M" })); };
      await S(() => enter(WHO.A, { config: { ShowSizeDeactivation: true }, product: off }));
      await S(async () => { await pick(P1, P2); await several("M", 3, 1); said = box()?.text || ""; if (box()) await d.dismiss(); await d.toTabs(); return said ? `the app says "${short(said, 80)}"` : "added"; });
      await S(async () => { await open(P2); const z = shown().sizes; await d.toTabs(); if (Object.keys(z).length && !/off|deactivat|not available/i.test(said)) throw bug(`M is switched off in ${P2}, the 3 pcs typed for M are booked there as ${list(z)}`); return "no pieces"; });
    },
    async empty_submit(S) {
      let r; await S(() => enter(WHO.A)); await S(async () => { r = await submitStopped(); return r.sent ? "the app sends the order" : `the app says "${short(r.asked || r.said, 90)}"`; });
      await S(async () => { const w = r.sent; await away(); if (w) throw bug("the cart is empty, but the app signs and sends the order to the portal (the real app then says \"submitted successfully\")"); return "an empty order is not sent"; });
    },
    async signature(S) {
      let png = ""; await S(() => enter(WHO.ORDER));
      await S(async () => {
        const no = await sign(); if (no) throw oops(`SAVE: ${short(no, 90)}`); await rest(800); const cl = read().btn(/^Clear$/i); if (!cl) throw oops("the signature page has no Clear"); await press(cl, 700);
        await swipe(90, 180, 330); await swipe(290, 180, 330); const c = E.cut(CONFIRM, "before", ""); q().press(read().btn(/^Submit$/).id); await until(() => c.hit, 60000, "the order");
        const b = JSON.parse(c.hit.sent() || "{}"), k = Object.keys(b).find((x) => /^sign/i.test(x)); png = String(b[k] || ""); if (png.length < 100) throw oops("the order carries no picture of a signature"); return "two strokes, left and right";
      });
      await S(async () => {
        const img = await createImageBitmap(await (await fetch("data:image/png;base64," + png)).blob()), g = new OffscreenCanvas(img.width, img.height).getContext("2d"); g.drawImage(img, 0, 0);
        const ink = (x0, x1) => { const p = g.getImageData(Math.round(img.width * x0), 0, Math.round(img.width * (x1 - x0)), img.height).data; let n = 0; for (let i = 3; i < p.length; i += 4) if (p[i] > 40 && p[i - 1] < 128) n++; return n; };
        if (!ink(0, 0.4) || !ink(0.6, 1)) throw oops("the picture does not show the two strokes"); const n = ink(0.45, 0.55); if (n > 4) throw bug("the app has joined the two strokes with a line, nobody drew it"); return "nothing between the strokes";
      });
      if (box()) await d.dismiss(); await away();
    },
    async capping_otp(S) {
      let c; await S(() => enter(WHO.ORDER, { config: { EnableBookingCappingInApp: true } }));
      await S(async () => {
        const no = await sign(); if (no) throw oops(`SAVE: ${short(no, 90)}`); c = E.cut(CONFIRM, "before", ""); q().press(read().btn(/^Submit$/).id); const y = await until((s) => box(s)?.buttons.find((n) => /bypass/i.test(n.label)), 25000, "the capping question"); const text = box().text; await press(y, 1500);
        await until((s) => s.has(/^Confirm OTP$/) && s.btn(/^Confirm To Save$/i) && s.inputs().length, 45000, "the OTP page"); if (frame.remote) await frame.remote.freshPrefs(); const p = (() => { try { return String(JSON.parse(E.prefs.get("flutter.configOTP") || '""')); } catch { return ""; } })(); if (!p) throw oops("the portal has no numeric password for the OTP page");
        for (let k = 0; k < 20 && read().inputs()[0]?.value !== p; k++) { q().setText(read().inputs()[0].id, p); await wsleep(120); } q().press(read().btn(/^Confirm To Save$/i).id); await until(() => c.hit, 60000, "the order"); return `"${short(text, 70)}" · gone on with the OTP`;
      });
      await S(async () => { let g = null; try { g = JSON.parse(c.hit.sent()).Signature; } catch { /* said below */ } await rest(1500); await away(); if (g == null) throw oops("the order call could not be read"); if (!g) throw bug("the retailer has signed, but the order is sent with an empty signature"); return `signature sent (${g.length} characters)`; });
    },
    async otp_empty(S) {
      let c; await S(() => enter(WHO.ORDER, { config: { ShouldConfirmOrderWithOTP: true, AllowOrderConfirmationWithNumericPassword: false }, root: { ConfigOTP: null } }));
      await S(async () => {
        await d.goTab(4); c = E.cut(CONFIRM, "before", ""); q().press((await until((s) => s.btn(CART_BTN), 15000, "SAVE")).id); await until((s) => s.has(/^Confirm OTP$/) && s.btn(/^Confirm To Save$/i) && s.inputs().length, 45000, "the OTP page"); await rest(800);
        toasts.length = 0; q().press(read().btn(/^Confirm To Save$/i).id); const said = await hear(6000, /otp/i); return said ? `the app says "${short(said, 80)}"` : "Confirm To Save pressed with an empty box";
      });
      await S(async () => { await soon(() => c.hit, 8000); const w = !!c.hit; await rest(1000); await away(); if (w) throw bug("the OTP box is empty, but the order is confirmed and sent"); return "without the OTP the order is not sent"; });
    },
    async email_hyphen(S) {
      let said = ""; const MAIL = "kaushal@my-shop.example"; await S(() => enter(WHO.ORDER, { config: { DisableSendEmail: false } })); await S(async () => { await d.confirmOrder(say); return "submitted: the same order as before"; });
      await S(async () => { const c = E.cut(/RequestEmail/i, "before", ""); const i = await until((s) => s.inputs()[0] || null, 10000, "the box for the address"); q().setText(i.id, MAIL); await rest(600); toasts.length = 0; q().press((await until((s) => s.btn(/^Send Email$/i), 8000, "Send Email")).id); said = await hear(6000, /valid|sent|fail/i); if (c.hit) await rest(800); if (box()) await d.dismiss(); E.rules.length = 0; return `${MAIL}: ${c.hit ? "accepted (the check stops the e-mail here)" : said ? `the app says "${short(said, 80)}"` : "no message"}`; });
      await S(async () => { if (/valid email/i.test(said)) throw bug(`"${MAIL}" is a right address, the app says "${short(said, 60)}": every address with a hyphen in the company name is refused`); return "the address is accepted"; });
    },
    // ---------- several retailers ----------
    async retailer_twice(S) {
      let n = 0, said = ""; await S(() => enter(WHO.A));
      await S(async () => {
        await d.openRetailers(); await tap(/^\+\s*Add Retailer$/i); await until((s) => s.inputs().length > 1, 10000, "the form"); const p = await pw(WHO.A);
        for (let k = 0, h = 0; k < 60 && h < 3; k++) { const l = read().inputs().sort((x, y) => x.y - y.y); if (l[0].value === WHO.A + " " && l[1].value === p) h++; else { h = 0; q().setText(l[0].id, WHO.A + " "); q().setText(l[1].id, p); } await wsleep(120); }
        toasts.length = 0; q().press(read().btn(/^log ?in$/i).id); said = await hear(15000, /logged in|already|incorrect|invalid/i); if (box()) await d.dismiss(); await rest(2500); await d.toTabs().catch(() => {}); n = (await d.retailerCards()).length; return `the app says "${short(said, 70)}"`;
      });
      await S(async () => { if (n > 1) throw bug(`${WHO.A} is on the phone twice now, he would book twice and only one booking reaches the portal`); return "he is on the phone once"; });
    },
    async save_exit(S) {
      let c, said = ""; await S(async () => { await enter(WHO.C1); await second(WHO.MUST); return `${WHO.C1} and ${WHO.MUST}`; });
      await S(async () => {
        await d.openRetailers(); const L = read().lists.find((l) => !l.grid && l.count > 0), b = read().nodes.filter((n) => n.kind === "button" && /^Save and Exit$/i.test(n.label)).sort((a, z) => a.y - z.y)[0]; if (!b) throw oops(`no "Save and Exit" on the cards (${L ? L.count : 0} cards)`);
        const s = E.cut(SAVE, "before", "", 0); c = E.cut(CONFIRM, "before", ""); toasts.length = 0; q().press(b.id); await soon(() => c.hit || s.hit, 12000); said = await hear(4000); const y = box()?.buttons.find((n) => /^yes$/i.test(n.label)); if (y && !c.hit) { await press(y); await soon(() => c.hit, 8000); } return said ? `the app says "${short(said, 90)}"` : "pressed";
      });
      await S(async () => { let g = null; if (c.hit) try { g = JSON.parse(c.hit.sent()); } catch { /* said below */ } await away(); if (c.hit && !(g && g.Signature)) throw bug(`"Save and Exit" confirms the order of ${g?.RetailerCode || "the retailer"} on the portal, with an empty signature`); return c.hit ? "the order is sent with a signature" : "no order is confirmed"; });
    },
    async second_rules(S) {
      const count = async () => { await report("Must Buys"); const n = [...new Set(read().texts().filter((t) => /^HTMUST-/.test(t)).concat(read().nodes.filter((x) => x.kind === "button" && /^HTMUST-/.test(x.label)).map((x) => x.label)))].length; await d.toTabs(); return n; }; let a = 0;
      await S(async () => { await enter(WHO.MUST); a = await count(); if (!a) throw oops(`the Must Buys report of ${WHO.MUST} is empty also when he is alone`); return `alone he has ${a} must buys`; });
      await S(async () => { await enter(WHO.C1); await second(WHO.MUST); await d.switchRetailer(WHO.MUST); return `${WHO.C1} first, then ${WHO.MUST}`; });
      await S(async () => { const b = await count(); if (b !== a) throw bug(`${WHO.MUST} has ${a} must buys, as second retailer ${b}: he works with the product data of ${WHO.C1}`); return `${b} must buys`; });
    },
    async second_targets(S) {
      await S(async () => { await enter(WHO.A); await second(WHO.B); await d.switchRetailer(WHO.B); return `${WHO.A} (targets Core Shirts 10, Must Buy Tees 5) and ${WHO.B} (Core Shirts 20)`; });
      await S(async () => { await report("Target vs Booking Report"); await rest(1500); const t = texts(); await d.toTabs(); if (/Must Buy Tees/.test(t)) throw bug(`the report of ${WHO.B} also shows "Must Buy Tees", a target of ${WHO.A}`); return "only his own target"; });
    },
    async second_capping(S) {
      await S(async () => { await enter(WHO.A, { config: { EnableBookingCappingInApp: true } }); await second(WHO.B); return `${WHO.A} and ${WHO.B}, ${WHO.B} is the current one`; });
      await S(async () => { await bookTwo(P1, { [WHO.A]: { sizes: { S: 15 }, months: ONE }, [WHO.B]: { sizes: { M: 3 }, months: ONE } }); await d.toTabs(); return "15 and 3 pcs"; });
      await S(async () => { const r = await submitStopped(); r.done?.(); await away(); if (r.sent) throw bug(`no question: the orders are sent, although ${WHO.A} has 15 pcs and a capping of 10`); if (!r.asked) throw oops(r.said || "Submit does nothing"); return `"${short(r.asked, 60)}"`; });
    },
    async second_lost(S) {
      let said = ""; const cards = async () => { await d.openRetailers(); await rest(1500); const t = texts(); await d.toTabs(); return t; };
      await S(async () => { await enter(WHO.P1); await second(WHO.P2); const t = await cards(); if (!/Total Quantity:\s*2/i.test(t) || !/Total Quantity:\s*3/i.test(t)) throw oops(`the two retailers do not have 2 and 3 pcs (${short(t, 120)})`); return "2 and 3 pcs"; });
      await S(async () => {
        const no = await sign(); if (no) throw oops(`SAVE: ${short(no, 90)}`); const c = E.cut(CONFIRM, "before", "", 1); q().press(read().btn(/^Submit$/).id); await until(() => c.hit, 60000, "the second confirmation"); await until(() => box(), 20000, "the app's message"); said = box().text; await away(); return `"${short(said, 80)}"`;
      });
      await S(async () => { const t = await cards(), m = t.match(new RegExp(WHO.P1 + "[^|]*\\|\\s*Total Quantity:\\s*(\\d+)", "i")); if (!m) throw oops(`the card of ${WHO.P1} shows no quantity (${short(t, 120)})`); if (m[1] !== "2" && !/through|submitted|confirmed/i.test(said)) throw bug(`${WHO.P1} shows ${m[1]} pcs: his order is on the portal, his cart is empty, and the app only said "${short(said, 60)}"`); return "2 pcs"; });
    },
    async second_open(S) {
      await S(() => enter(WHO.A));
      await S(async () => { const t = await refused(WHO.OP); if (/Only Booking/i.test(t)) throw bug(`the app says "${short(t.replace(/Something went wrong!?\s*·?\s*/i, ""), 80)}", but ${WHO.OP} is a Booking retailer: his order is opened for post venue`); if (!t) throw oops("the app says nothing"); return `"${short(t, 80)}"`; });
    },
    async overall_qty(S) {
      await S(async () => { await enter(WHO.A); await book(P1, { S: 2 }); await book(P2, { S: 3 }); return "2 and 3 pcs"; });
      await S(async () => { await second(WHO.B); await bookTwo(P1, { [WHO.A]: { sizes: { S: 2 }, months: ONE }, [WHO.B]: { sizes: { S: 4 }, months: ONE } }); return `${WHO.B}: 4 pcs`; });
      await S(async () => { await d.toTabs(); await d.openOption(P1); await until((s) => d.multiSheet(s), 15000, "the booking sheet"); await d.goBack(); await until((s) => s.text(/^Overall qty/i), 8000, '"Overall qty"'); await rest(1200); const t = read().text(/^Overall qty/i).label, n = num(t.replace(/^\D+/, "")); await d.toTabs(); if (![4, 9].includes(n)) throw bug(`"${t}" is neither ${WHO.B}'s 4 nor both together (9)`); return `Overall qty ${n}`; });
    },
    async remark_one(S) {
      const got = {}; await S(async () => { await enter(WHO.A); await second(WHO.B); return `${WHO.A} and ${WHO.B}`; });
      await S(async () => { await bookTwo("HTQPS-001", { [WHO.A]: { sizes: { S: 2 }, months: ONE }, [WHO.B]: { sizes: { S: 3 }, months: ONE } }, "for both of us"); return "2 and 3 pcs, remark \"for both of us\""; });
      await S(async () => { for (const c of [WHO.A, WHO.B]) { await d.switchRetailer(c); await d.toTabs(); await d.openOption("HTQPS-001"); await until((s) => d.multiSheet(s), 15000, "the booking sheet"); await rest(800); got[c] = await remark(null); await d.toTabs(); } const none = Object.entries(got).filter(([, t]) => !t).map(([c]) => c); if (none.length) throw bug(`the remark was typed for both, ${none.join(" and ")} has none`); return "both have the remark"; });
    },
    // ---------- must buys, rating, RTB, packs ----------
    async must_buy(S) {
      let a, b; await S(() => enter(WHO.MUST)); await S(async () => { a = await submitStopped(); const t = a.asked || a.said || ""; await away(); return a.sent ? "no question, the app sends the order" : `the app asks "${short(t, 90)}"`; });
      await S(async () => { for (const c of ["HTMUST-001", "HTMUST-002"]) await book(c, { S: 5 }); b = await submitStopped(); const t = b.asked || b.said || ""; await away(); return b.sent ? "no question, the app sends the order" : `the app asks "${short(t, 90)}"`; });
      await S(async () => { const x = /must.?buy/i.test(a.asked || ""), y = /must.?buy/i.test(b.asked || ""); if (!x || y) throw bug(`${x ? "" : "without any must buy the app asks nothing"}${!x && y ? ", " : ""}${y ? `with both must buys booked it says "some must-buy items missing"` : ""}`); return "the app asks only when must buys are missing"; });
    },
    async grade_limit(S) {
      const lim = { config: { Capping_on_Grading: true, RattingPecentageList: ["A", "B", "C", "D", "E", "F"].map((g, i) => ({ Grade: g, Value: i ? 9 : 2, grade: g, value: i ? 9 : 2 })) } };
      await S(async () => { const t = await enter(WHO.RATING, lim); return `${t}, limit 2 for grade A`; });
      const rate = async (c) => { await open(c); const n = sheet().grades.find((x) => x.label === "A"); if (!n) throw oops(`${c} has no grade A`); await press(n, 900); const no = box()?.text || ""; if (no) { await d.dismiss(); await d.toTabs(); return no; } const s = await add(); if (s) throw oops(`${c}: ${short(s, 80)}`); return ""; };
      await S(async () => { for (const c of [P1, P2]) { const no = await rate(c); if (no) throw oops(`${c}: ${short(no, 80)}`); } await report("Brand Report"); await groupRow(/./, /Core Shirts/); await bin(P2); if (box()) { const y = box().buttons.find((n) => /^(yes|ok)$/i.test(n.label)); if (y) await press(y); } await d.toTabs(); return `${P2} deleted in the Brand report, one A is left`; });
      await S(async () => { const no = await rate(P3); if (no) throw bug(`one option has grade A, the limit is 2, but the next A says "${short(no, 70)}": the deleted one still counts`); return `${P3} rated A`; });
    },
    async rtb_amount(S) {
      await S(async () => { await enter(WHO.RTB); await rtbTable("Price Shirts"); return `as ${WHO.RTB}, table filled: grade A = 4 pcs per size`; });
      await S(async () => { for (const c of ["HTPRICE-001", "HTPRICE-002"]) { const s = await grade(c, "A"); if (Object.keys(s.sizes).length !== 4) throw oops(`${c}: grade A fills ${list(s.sizes) || "nothing"}`); } return "16 pcs each"; });
      await S(async () => { const t = await d.cartTotals(); if (t.amount !== 17600) throw bug(`the cart shows ₹${t.amount.toLocaleString("en-IN")} for 16 × ₹100 + 16 × ₹1,000 = ₹17,600: all ${t.qty} pcs count with the first option's price`); return "₹17,600"; });
    },
    async rtb_table(S) {
      await S(async () => { await enter(WHO.RTB); await rtbTable("Price Shirts"); await grade("HTPRICE-002", "A"); return "table filled, HTPRICE-002 booked with grade A"; });
      await S(async () => { await d.confirmOrder(say); await d.logoutAfterSubmit(); await wsleep(1500); await d.login(WHO.RTB, await pw(WHO.RTB)); return "submitted, logged out, logged in again"; });
      await S(async () => { const s = await grade("HTPRICE-002", "B", null); await d.toTabs(); if (!Object.keys(s.sizes).length) throw bug("the Rating to Qty table is gone after the logout: tapping a grade empties all sizes, without a word"); return `grade B fills ${list(s.sizes)}`; });
    },
    async rtb_back(S) {
      await S(async () => { await enter(WHO.RTB); return `as ${WHO.RTB}`; }); await S(async () => { await rtbTable("Price Shirts", true); q().back(); await wsleep(700); return 'Back while "Saved successfully!" shows'; });
      await S(async () => { const page = (s) => s.has(/Fill the size ratio/i) || s.nodes.some((n) => /^Brand: .*\| Category: /.test(n.label)); if (!page(read())) throw oops(`Back closed the page at once (screen: ${read().brief()})`); await wsleep(5500); if (!page(read())) throw bug("about 2 seconds after Back the whole page has closed by itself"); return "the page is still open"; });
    },
    async pack_months(S) {
      await S(() => enter(WHO.A, { pack: true })); await S(async () => { await packs("PACK12-001", { "6X9": 1, "7X10": 1 }, ["August", "September"]); return "2 packs in August, 2 in September"; });
      await S(async () => { await report("OfferMonth Report"); await rest(800); const net = {}; for (const g of await d.reportGroups()) { const m = (g.name.match(/August|September/) || [])[0], c = g.head.findIndex((h) => /Net/i.test(h)); if (m && c >= 0) net[m] = g.rows.reduce((t, r) => t + num(r.cells[c]), 0); } await d.toTabs(); const k = Object.keys(net); if (k.length < 2) throw oops(`the report shows ${k.join(", ") || "no months"}`); if (new Set(Object.values(net)).size === 1 && net.August === 48) throw bug(`Net Qty is ${list(net)} - the whole order in every month, right is 24 each`); return `Net Qty ${list(net)}`; });
    },
    async pack_edit(S) {
      let r; await S(() => enter(WHO.A, { pack: true })); await S(async () => { await packs("PACK12-001", { "6X9": 1, "7X10": 1 }, ["August", "September"]); return "2 packs in August, 2 in September = 48 pcs"; });
      await S(async () => { r = await editSizeOf("6X9", "PACK12-001", "2"); return `Save Changes${r.said ? `: "${short(r.said, 60)}"` : ""}`; });
      await S(async () => { await d.goTab(4); await rest(1200); const x = cells().find((c) => /^Total/i.test(c.cells[0])) || cells()[0], net = num(col(x, /Net/i)), packsNow = num(col(x, /^Qty$/i)); await d.toTabs(); if (packsNow === 6 && net !== 72) throw bug(`the cart shows ${packsNow} packs with Net Qty ${net}, right is 72`); return `${packsNow} packs, Net Qty ${net}`; });
    },
    // ---------- reports ----------
    async fit_mix(S) {
      await S(() => enter(WHO.A)); await S(async () => { await book(P1, { M: 2 }); await book("HTPRICE-001", { M: 3 }); return `${P1} (Core Shirts) M 2 and HTPRICE-001 (Price Shirts) M 3, both Slim Fit`; });
      await S(async () => { await report("Size Wise Report At Fit"); await rest(800); const h = read().nodes.find((n) => /Core Shirts/.test(n.label)); if (!h) throw oops(`the report shows no Core Shirts (screen: ${read().brief()})`); const next = read().nodes.filter((n) => /Price Shirts/.test(n.label) && n.y > h.y)[0]; await row(/^M$/, (n) => n.y > h.y && (!next || n.y < next.y)); const c = listed(); await d.toTabs(); if (!c.length) throw oops("the page behind M lists no options"); if (c.includes("HTPRICE-001") && c.includes(P1)) throw bug(`Core Shirts > M lists ${c.join(" and ")} - HTPRICE-001 is a Price Shirt; "Edit Size" there would change it too`); return `lists ${c.join(", ")}`; });
    },
    async qps_names(S) {
      await S(() => enter(WHO.A, { product: (p) => { if (p.Option === "HTQPS-002") p.QPSCode = "QPS10"; } })); await S(async () => { const t = await book("HTQPS-002", { S: 9 }); return `${t} pcs of a product with the code QPS10`; });
      await S(async () => { await report("QPS Report"); const r = await d.qpsReport(), on = r.filter((x) => x.cur > 0); await d.toTabs(); if (!r.length) throw oops("the QPS report shows no schemes"); if (on.length) throw bug(`scheme "${on[0].name}" counts ${on[0].cur} of a product with the code QPS10 - no scheme on the portal has that code`); return `${r.length} schemes, none counts it`; });
    },
    async wsp_rows(S) {
      let want = 0; await S(() => enter(WHO.C1)); await S(async () => { await book(P1, { S: 1 }); await book(P2, { S: 1 }); await book(P3, { S: 1 }); want = 3000; return "1 pc each: WSP 900 + 1000 + 1100 = 3,000"; });
      await S(async () => { await report("WSP Wise Report"); await rest(800); const r = cells().filter((x) => /1999/.test(x.cells.join(" "))), sum = r.reduce((a, x) => a + num(x.cells[x.cells.length - 1]), 0); const seen = r.map((x) => x.cells.join(" / ")).join(" | "); await d.toTabs(); if (!r.length) throw oops("the WSP report shows no Core Shirts"); if (r.length === 1) throw bug(`three options with different WSP stand in one row: ${seen} - right is a total of ${want.toLocaleString("en-IN")}`); return seen; });
    },
    async wsp_paise(S) {
      await S(() => enter(WHO.C1)); await S(async () => { await book("HTKIDS-001", { "3-4Y": 2 }); await report("WSP Wise Report"); await rest(800); const r = cells().find((x) => /1099/.test(x.cells.join(" "))); await d.toTabs(); if (!r) throw oops("the WSP report shows no Kids Sets"); const t = r.cells.join(" / "); if (/\b549\b/.test(t) && !/549\.5/.test(t)) throw bug(`WSP 549.50 stands as 549 in the app (${t}), the totals are too low`); return t; });
    },
    async target_s2(S) {
      const g = { app: { UseMultipleMRPs_S2: true }, product: (p) => { if (p.Option === P1) p.SizeWiseS2 = Object.fromEntries((p.AvailableSizes || []).map((z) => [z, "100"])); } }; let c;
      await S(() => enter(WHO.B, g)); await S(async () => { await book(P1, { S: 9 }); c = await d.cartTotals(); await report("Target vs Booking Report"); await rest(1200); const t = texts(); await d.toTabs(); if (c.amount !== 900) throw oops(`the cart shows ₹${c.amount} for 9 pcs of ₹100`); if (!/\b900\b/.test(t) && /17,?991/.test(t)) throw bug("the cart shows ₹900 (9 × ₹100, the size's price), Target vs Booking 17,991 (9 × ₹1,999, the single MRP)"); return "both show 900"; });
    },
    async target_brand(S) {
      await S(() => enter(WHO.A, { config: { ShowTargetReportAt: "Brand" } })); await S(async () => { await book(P1, { S: 1 }); await report("Target vs Booking Report"); await rest(1200); const t = texts(); await d.toTabs(); if (/\b15\b/.test(t)) return "target 15"; throw bug(`Hunt Test has the targets 10 (Core Shirts) and 5 (Must Buy Tees), the report shows ${/\b10\b/.test(t) ? "10, only the first category's" : short(t, 90)}`); });
    },
    async core_detail(S) {
      await S(() => enter(WHO.A)); await S(async () => { await book("HTCORE-001", { S: 2 }); await book(P1, { S: 3 }); return "2 pcs core, 3 pcs not core"; });
      await S(async () => { await report("Brand Report"); await rest(800); const { options: n, qty } = await groupRow(/./, /Core Shirts/); const c = optRows().map((x) => x.code); await d.toTabs(); if (c.length !== n) throw bug(`the report says ${n} option, ${qty} pcs for Core Shirts, the page behind it lists ${c.length}: ${c.join(", ")}`); return `${n} options on both`; });
    },
    async months_order(S) {
      await S(() => enter(WHO.A)); await S(async () => { await book(P1, { S: 1 }, { November: 1 }); await book(P2, { S: 1 }, ONE); return "November first, then October"; });
      await S(async () => { await report("OfferMonth Report"); const g = (await d.reportGroups()).map((x) => (x.name.match(/October|November/i) || [""])[0]).filter(Boolean); await d.toTabs(); if (g.length < 2) throw oops(`the report shows ${g.length} months`); if (g[0] !== "October") throw bug(`the report shows ${g.join(", ")}`); return g.join(", "); });
    },
    async page2(S) {
      await S(async () => { const t = await enter(WHO.PAGE); await eleven(); return t; }); const range = () => read().text(/^\d+[–-]\d+ of \d+$/)?.label || "";
      await S(async () => { await report("Brand Report"); await rest(800); await groupRow(/./, /Page Tees/); await until(() => range(), 8000, "the pages of the table"); const nx = read().icon("next"); if (!nx) throw oops(`no next page (${range()})`); await press(nx, 1200); const c = optRows(); if (!c.length) throw oops(`page 2 is empty before deleting (${range()})`); for (const x of c) await bin(x.code); return `deleted ${c.map((x) => x.code).join(", ")} on page 2`; });
      await S(async () => { await rest(1500); const n = optRows().length, r = range(); await d.toTabs(); if (!n) throw bug(`the table stays on an empty page "${r}", 10 options are still booked`); return `${n} rows, ${r || "one page"}`; });
    },
    // ---------- search, filter, core products ----------
    async space_search(S) {
      let r; await S(() => enter(WHO.A)); await S(async () => { r = await homeSearch(P1 + " "); return `${r.length} hits`; });
      await S(async () => { const x = await homeSearch(P1); await d.toTabs(); if (!r.length && x.length) throw bug(`"${P1}" is found, "${P1} " with a space behind it is not`); return "found with the space too"; });
    },
    async empty_search(S) {
      let t; await S(() => enter(WHO.A)); await S(async () => { await homeSearch("zzzz"); t = read().texts().filter((x) => !/zzzz/.test(x)).join(" | "); return `the page shows ${t ? `"${short(t, 60)}"` : "nothing at all"}`; });
      await S(async () => { await d.toTabs(); if (!NONE.test(t)) throw bug("the search finds nothing and shows only a white page, no message"); return short(t, 60); });
    },
    async brand_code_search(S) {
      let n; await S(() => enter(WHO.A)); await S(async () => { await d.openBrandById("Hunt Test"); n = await brandSearch(P1); return `${n} products`; });
      await S(async () => { const t = read().inputs()[0]?.label || "Search"; await d.toTabs(); if (!n) throw bug(`the box says "${short(t, 40)}", but it does not find ${P1}, which is in this brand`); return `${n} product`; });
    },
    async scroll_search(S) {
      let term = "", before = 0; await S(() => enter(WHO.A));
      await S(async () => { await d.openBrandById("Womens"); term = names()[2] || names()[0]; for (let k = 0; k < 3; k++) { q().toEnd(d.gridOf(read()).i); await rest(2500); await wsleep(500); } before = d.gridOf(read()).count; return `scrolled to ${before} products`; });
      await S(async () => { const n = await brandSearch(term), top = names(), wrong = top.filter((x) => !x.toLowerCase().includes(term.toLowerCase())); await d.toTabs(); if (n > before || wrong.length) throw bug(`searched "${term}": the list still shows ${top.slice(0, 2).join(", ")} and grew from ${before} to ${n} products, the hits are at its very end`); return `${n} products, all "${term}"`; });
    },
    async filter_search(S) {
      await S(() => enter(WHO.A)); await S(async () => { await d.openBrandById("Hunt Test"); await filterOpen("Category"); const v = (await values()).find((x) => x.name === "Core Shirts"); if (!v) throw oops("the filter has no Core Shirts"); await tick(v); await apply(); const n = d.gridOf(read())?.count || 0; return `only Core Shirts: ${n} products`; });
      await S(async () => { const n = await brandSearch("HT KIDS"); const t = names(); await d.toTabs(); if (n && t.some((x) => /KIDS/i.test(x))) throw bug(`the filter is on (Core Shirts), the search still shows ${t[0]} of another category`); return "nothing outside of the filter"; });
    },
    async filter_brackets(S) {
      let v; await S(() => enter(WHO.A)); await S(async () => { await d.openBrandById("Hunt Test"); await filterOpen("Fit"); v = await values(); const x = v.find((k) => /^Super Slim/.test(k.name)); if (!x) throw oops(`the filter shows no "Super Slim (Cd) (J)" (${v.map((k) => k.name).join(", ")})`); return `"Super Slim (Cd) (J)" stands as "${x.name}", count "${x.count}"`; });
      await S(async () => { const x = v.find((k) => /^Super Slim/.test(k.name)); await tick(x); await apply(); const n = d.gridOf(read())?.count || 0, t = texts(); await d.toTabs(); if (!n) throw bug(`"Super Slim (Cd) (J)" is ticked, the brand shows "${short((t.match(/No [^|]*found[^|]*/i) || [t])[0], 60)}" although it has such a product`); return `${n} product`; });
    },
    async filter_two(S) {
      let v; await S(() => enter(WHO.A)); await S(async () => { await d.openBrandById("Hunt Test"); await filterOpen("Category"); const x = (await values()).find((k) => k.name === "Page Tees N"); if (!x) throw oops("the filter has no Page Tees N"); await tick(x); v = (await values()).filter((k) => k.on).map((k) => k.name); return `ticked now: ${v.join(", ")}`; });
      await S(async () => { await d.goBack(); await d.toTabs(); if (v.length !== 1) throw bug(`one tick on "Page Tees N" also ticks "${v.filter((x) => x !== "Page Tees N").join('", "')}"`); return "only Page Tees N"; });
    },
    async core_search(S) {
      await S(() => enter(WHO.A)); await S(async () => { await coreOnly(true); await d.openBrandById("Hunt Test", true); return `${d.gridOf(read())?.count || 0} core product(s)`; });
      await S(async () => { const n = await brandSearch("HT"), t = names(), other = t.filter((x) => !/CORE/i.test(x)); await d.toTabs(); if (n && other.length) throw bug(`"Core Products only" is on, the search shows ${n} products, also ${other[0]}, which is not core`); if (!n) throw oops("the search for HT finds nothing"); return `${n} core products`; });
    },
    async core_stuck(S) {
      let all = 0; await S(() => enter(WHO.A));
      await S(async () => { await d.openBrandById("Hunt Test"); all = d.gridOf(read()).count; await d.toTabs(); await coreOnly(true); await d.openBrandById("Hunt Test", true); await filterOpen(); await apply(); const n = d.gridOf(read())?.count; q().back(); await rest(1500); await coreOnly(false); return `${n} core product(s), then the switch off again (the brand has ${all} products)`; });
      await S(async () => { await d.openBrandById("Hunt Test", true); await rest(1500); const n = d.gridOf(read())?.count || 0; await d.toTabs(); if (n < all) throw bug(`"Core Products only" is off, the brand still shows ${n} of ${all} products`); return `${n} products`; });
    },
    async core_box(S) {
      const boxNow = async () => { await d.goTab(0); await rest(1500); const t = await seek(/Options\s*:\s*\d+\s*\/\s*\d+/i), x = t?.label || read().text(/Options\s*:\s*\d+\s*\/\s*\d+/i)?.label || ""; return (x.match(/(\d+)\s*\/\s*(\d+)/) || []).slice(1).join(" / "); }; let a = "";
      await S(async () => { await enter(WHO.A); await book("HTCORE-001", { S: 2 }); await E.close(); await E.open(); listen(); await until((s) => s.nav().length === 5, 60000, "Home"); await rest(2500); a = await boxNow(); return `HTCORE-001 booked, the app opened again: Home says ${a || "nothing"}`; });
      await S(async () => { await open("HTPRICE-001"); await d.goBack(); await d.toTabs(); const b = await boxNow(); if (!/^1 /.test(b)) throw bug(`the core box on Home said ${a}, after opening any option it says ${b || "nothing"}: 1 core option is booked`); return b; });
    },
    // ---------- looks ----------
    async looks_offline(S) {
      await S(() => enter(WHO.A, LOOKS)); await S(async () => { E.internet("off"); await looksPage(); const t = await soon((s) => (/internet|try again|connection|no data|offline/i.test(s.texts().join(" ") + (box(s)?.text || "") + s.toast) ? "said" : null), 25000), x = texts(); E.internet("on"); if (box()) await d.dismiss(); if (!t) throw bug(`without internet the Looks page shows grey boxes for ever, no message (screen: ${short(x, 50) || "no text"})`); return short(x, 80); });
    },
    async looks_order(S) {
      await S(() => enter(WHO.A, LOOKS)); await S(async () => { await looksPage(); const g = await lookGroups(), o = g.map((x) => (x.match(/Winter|Summer|Party/i) || [x])[0]).join(", "); await d.toTabs(); if (g.length < 3) throw oops(`the Looks page shows ${g.length} groups (${o || "none"})`); if (o !== "Winter, Summer, Party") throw bug(`the groups 1, 2, 10 stand as ${o}`); return o; });
    },
    async looks_search(S) {
      await S(() => enter(WHO.A, LOOKS)); await S(async () => { await looksPage(); await lookGroup("Winter"); const i = read().inputs()[0]; if (!i) throw oops("the group has no search box"); q().setText(i.id, "look 10"); await rest(1500); await wsleep(1000); await tap(/^<?\s*Back$/i); return "searched in Winter, < Back"; });
      await S(async () => { await lookGroup("Party"); const t = texts(), i = read().inputs()[0], back = !!read().btn(/Back$/i); await d.toTabs(); if (/No Data/i.test(t) || i?.value) throw bug(`Party shows "${short((t.match(/No Data[^|]*/i) || [i?.value || t])[0], 40)}": the search text "${i?.value || "look 10"}" of Winter is still used${back ? "" : ', and "< Back" is missing'}`); return "Party shows its looks"; });
    },
    async looks_back(S) {
      await S(() => enter(WHO.A, LOOKS)); await S(async () => { await looksPage(); await lookGroup("Winter"); q().back(); await rest(2500); const home = read().nav().length === 5; if (home) throw bug("the phone's Back leaves Looks and shows Home, not the groups"); const g = await lookGroups(); await d.toTabs(); return `the groups are shown: ${g.join(", ")}`; });
    },
    // ---------- screens ----------
    async code_covered(S) {
      await S(async () => { const t = await enter(WHO.A); screen(393, 851); await rest(1200); return t; }); await S(async () => { const c = "HTADSHOOT-001"; await open(c); const t = read().nodes.filter((n) => n.kind === "text" && n.label.trim() === c).sort((a, b) => a.y - b.y)[0], b = read().nodes.filter((n) => n.kind === "button" && n.w > 40 && n.w < 56 && n.x > 300).sort((a, z) => a.y - z.y)[0]; if (!t || !b) throw oops("the sheet shows no code or no remark button"); const over = Math.round(t.x + t.w - b.x); if (over > 0 && Math.abs(mid(t) - mid(b)) < b.h) throw bug(`the remark button covers the last ${over} points of "${c}"`); return "the whole code is free"; });
    },
    async months_cut(S) {
      await S(async () => { await enter(WHO.A); await second(WHO.B); screen(393, 851); await rest(1200); return `${WHO.A} and ${WHO.B}`; });
      await S(async () => { await d.openOption(P1); await until((s) => d.multiSheet(s), 15000, "the booking sheet"); await rest(900); const t = read().nodes.find((n) => n.kind === "text" && n.label.trim() === "October"); await d.toTabs(); if (!t) throw oops("the sheet shows no October"); if (t.h > 30) throw bug(`"October" is broken into ${Math.round(t.h / 17)} lines (${Math.round(t.w)} × ${Math.round(t.h)} points)`); return "one line"; });
    },
    async small_next(S) {
      await S(async () => { const t = await enter(WHO.PAGE); await eleven(); screen(360, 640); await rest(1200); return t; });
      await S(async () => { await report("Size Wise Report At Category"); await rest(800); const h = await seek(/Page Tees/) || read().nodes.find((n) => /Page Tees/.test(n.label)), y = h ? h.y : 0; await row(/^S$/, (n) => n.y > y); await rest(800); const nx = read().icon("next"), H = frame.contentWindow.innerHeight; if (!nx) throw oops(`the page has no next arrow (screen: ${read().brief()})`); for (let i = 0; i < 2; i++) await swipe(180, H - 120, 140); const a = read().icon("next"); if (a && a.y + a.h > H) throw bug(`the next arrow is ${Math.round(a.y + a.h - H)} points below the screen (360 × 640) and the page does not scroll`); return "the arrow can be reached"; });
    },
    async hide_mrp(S) {
      await S(() => enter(WHO.A, { config: { HideMRPInApp: true } })); await S(async () => { await open(P1); const a = /1,?999/.test(texts()); await d.goBack(); await rest(1200); const b = /1,?999/.test(texts()); await d.toTabs(); if (a || b) throw bug(`"Hide MRP in App" is on, but 1999 stands ${[b && "on the product's page", a && "in the booking sheet"].filter(Boolean).join(" and ")}`); return "no MRP"; });
    },
    async headings(S) {
      await S(() => enter(WHO.A, { heads: { Category: "Segment" } })); await S(async () => { await d.openBrandById("Hunt Test"); await filterOpen(); const s = read(), a = !!s.btn(/^Segment$/), b = !!s.btn(/^Category$/); await d.goBack(); await d.toTabs(); if (!a && b) throw bug('Category is called "Segment" on this phone (reports use it), the filter page still says "Category"'); return "Segment"; });
    },
    async signup(S) {
      let a = "", b = "", mark = false; await S(async () => { E.wipe(); E.autoSave(false); settings(); await d.load(); listen(); await tap(/sign ?up/i); await until((s) => s.inputs().length > 3, 20000, "the Sign up page"); await rest(1200); return "open"; });
      await S(async () => {
        const c = E.cut(/RegisterRetailer/i, "before", ""), send = async () => { const l = read().lists.find((x) => x.vertical && !x.grid); if (l) q().toEnd(l.i); await rest(600); const n = read().nodes.filter((x) => x.kind === "button" && /^sign ?up$|^register$|^submit$/i.test(x.label.trim())).slice(-1)[0]; if (!n) throw oops("the page has no Sign Up button"); toasts.length = 0; q().press(n.id); return hear(4000); };
        const T = texts(); mark = /State\s*\*/.test(T) || read().inputs().some((n) => /State\s*\*/.test(n.label)); a = await send();
        const fill = { "retailer code": "ZZTEST1", name: "Claude Test", email: "not an email", phone: "9999999999", mobile: "9999999999", password: "Test1234", city: "Jaipur", address: "Test" };
        for (let k = 0; k < 3; k++) { for (const n of read().inputs()) { const h = Object.keys(fill).find((x) => n.label.toLowerCase().includes(x)); q().setText(n.id, h ? fill[h] : "Test"); } await rest(500); } b = await send(); const hit = !!c.hit; E.rules.length = 0;
        return `empty: "${short(a, 50) || "no message"}" · e-mail "not an email": "${short(b, 50) || "no message"}"${hit ? " · the form would be sent" : ""}`;
      });
      await S(async () => { const bad = []; if (!mark && /state/i.test(`${a} ${b}`)) bad.push('"State" is refused when empty, but has no * behind it'); if (!/e-?mail/i.test(b)) bad.push('the e-mail "not an email" is taken without a word'); if (bad.length) throw bug(bad.join(", ")); return "both are said"; });
    },
    // ---------- open portal ----------
    async op_refresh(S) {
      let said; await S(() => enter(WHO.OP)); await S(async () => { said = await refreshCut(); return said ? `the app says "${short(said, 110)}"` : "the app says nothing"; });
      await S(async () => { const n = await E.kept("Products"); if (!n) throw bug("after the Refresh that failed the phone holds no products: the Catalogue tab is empty"); return `${n} products`; });
    },
    async op_minus(S) {
      let r; await S(() => enter(WHO.OP)); await S(async () => { r = await opAdd(P1, "October", { S: 9, M: "-5" }); return `October S 9, M -5: the sheet's Total is ${r.total}${r.said ? `, the app says "${short(r.said, 60)}"` : ""}`; });
      await S(async () => { const x = await opShown(P1), o = Object.entries(x).find(([k]) => /October/i.test(k))?.[1] || {}; await d.toTabs(); if (o.M < 0) throw bug(`${P1} is booked with ${list(o)}: minus pieces, the phone counts ${(o.S || 0) + o.M}, the portal ${o.S || 0}`); return list(o) || "not booked"; });
    },
    async op_edit_months(S) {
      await S(() => enter(WHO.OP)); await S(async () => { await opAdd(P1, "October", { S: 2 }); await opAdd(P1, "November", { M: 3 }); return "October S 2, November M 3"; });
      await S(async () => { const r = await editSize("S", P1, "4", 1); return `Save Changes${r.said ? `: "${short(r.said, 60)}"` : ""}`; });
      await S(async () => { const x = await opShown(P1), n = Object.entries(x).find(([k]) => /November/i.test(k))?.[1] || {}; await d.toTabs(); if (n.S) throw bug(`Edit Size wrote S ${n.S} into November too, where S was never booked (${Object.entries(x).map(([k, v]) => `${k}: ${list(v)}`).join(" · ")})`); return Object.entries(x).map(([k, v]) => `${k}: ${list(v)}`).join(" · "); });
    },
    async op_month_bin(S) {
      let n0 = 0, asked; const count = async () => { await d.toTabs(); const c = await d.cartTotals(); await d.toTabs(); return c.qty; };
      await S(() => enter(WHO.OP)); await S(async () => { await opAdd(P1, "October", { S: 2 }); await opAdd(P1, "November", { M: 3 }); n0 = await count(); return `October S 2, November M 3; the cart has ${n0} pcs`; });
      // (the booking sheet still shows the numbers of a deleted option: only the cart tells what is booked)
      await S(async () => { await report("OfferMonth Report"); await groupRow(/October/, /Core Shirts/); asked = await bin(P1); if (asked) { const y = box()?.buttons.find((n) => /^(yes|ok|delete)$/i.test(n.label)); if (y) await press(y); } const n = await count(); if (n === n0) throw oops("the bin did nothing"); if (n !== n0 - 2) throw bug(`the bin in October also deleted the 3 pcs of November${asked ? "" : ", without a question"} (cart ${n0} -> ${n} pcs)`); return `cart ${n0} -> ${n} pcs`; });
    },
    async op_rtb_pieces(S) {
      let n = 0; await S(async () => { const t = await enter(WHO.OPRTB); const l = await live(WHO.OPRTB); n = l && l.listed ? l.quantity : 0; if (!n) throw oops(`Live Orders has no pieces for ${WHO.OPRTB}`); return `${t}, Live Orders ${n} pcs`; });
      await S(async () => { await d.goTab(4); await rest(1200); const t = texts(); if (!/Shirt|Tees|Total/i.test(t)) throw oops(`the cart is not shown (${short(t, 100)})`); if (!new RegExp("(^|\\D)" + n + "(\\D|$)").test(t)) throw bug(`the cart shows only grades, none of his ${n} pcs; an option whose grade is changed here goes to the portal with 0 pcs`); return `${n} pcs`; });
    },
    async op_rating_box(S) {
      let rated = 0; await S(async () => { const t = await enter(WHO.OPRATE); await d.goTab(4); await rest(1000); const x = read().tables().flatMap((g) => g.rows).map((r) => r.cells.map((c) => String(c ?? "").trim())).find((c) => /^Total/i.test(c[0])); rated = x ? +x[x.length - 1] || 0 : 0; await d.goTab(0); await rest(1500); return `${t}${rated ? `, ${rated} options rated` : ""}`; });
      await S(async () => { const m = texts().match(/BestSellers[^/]*?Options\s*:\s*(\d+)\s*\/\s*(\d+)/i) || texts().match(/Options\s*:\s*(\d+)\s*\/\s*(\d+)/i); if (!m) throw oops(`Home shows no BestSellers box (${short(texts(), 120)})`); if (+m[1] !== 0) throw bug(`the box says ${m[1]} / ${m[2]}, none of his rated options is a bestseller`); return `${m[1]} / ${m[2]}`; });
    },
    async op_live_orders(S) {
      let c = 0; await S(async () => { const t = await enter(WHO.OPLIVE); c = (await d.cartTotals()).qty; if (!c) throw oops(`the cart of ${WHO.OPLIVE} is empty`); return `${t}: ${c} pcs`; });
      await S(async () => { const l = await live(WHO.OPLIVE); if (!l || !l.listed) throw oops(`Live Orders does not list ${WHO.OPLIVE}`); if (l.quantity !== c) throw bug(`Live Orders shows ${l.quantity} pcs, the order has ${c}: pieces per size were multiplied with pieces per month`); return `${l.quantity} pcs`; });
    },
    async op_filter(S) {
      const bad = []; await S(() => enter(WHO.OP)); await S(async () => { const a = await homeSearch(P1 + " "), b = await homeSearch(P1); await d.toTabs(); if (!a.length && b.length) bad.push(`"${P1} " with a space finds nothing`); await d.openBrandById("Hunt Test"); await filterOpen("Category"); const x = (await values()).find((k) => k.name === "Page Tees N"); if (!x) throw oops("the filter has no Page Tees N"); await tick(x); const v = (await values()).filter((k) => k.on).map((k) => k.name); await d.goBack(); await d.toTabs(); if (v.length !== 1) bad.push(`ticking "Page Tees N" also ticks "${v.filter((k) => k !== "Page Tees N").join('", "')}"`); if (bad.length) throw bug(bad.join(" · ")); return "both right"; });
    },
    // ---------- 24 December, second part ----------
    async scan_other(S) {
      await S(async () => { await tags.on(); return `${await enter(WHO.A, { config: { ShowProductDeactivation: false }, product: optionOff(P2) })}, ${P2} is switched off`; });
      await S(async () => { await scan(P2); const g = box(); if (g) { await d.dismiss(); return `the app says "${short(g.text, 80)}"`; } const s = await soon(() => sheet(), 8000); const code = s && s.code; await d.toTabs(); if (!code) return "no booking sheet opens"; if (code !== P2) throw bug(`the tag of ${P2} opens the booking sheet of ${code}, without a word`); return `the sheet of ${P2} opens`; });
    },
    async scan_replace(S) {
      await S(async () => { await tags.on(); return enter(WHO.A); }); await S(async () => `${await book(P3, { S: 5, M: 5 }, TWO)} pcs`);
      let said = ""; await S(async () => { await scanMany(P3, P2); said = await scanSheet({ L: 1 }, 1); if (!said) said = await scanSave(); return said ? `the app says "${short(said, 80)}"` : "L 1, 1 set, saved"; });
      await S(async () => { const n = await inCart(P3); if (n !== 30 && !said) throw bug(`${P3} had 30 pcs, now ${n ?? 0}, without a question`); return `${n} pcs`; });
    },
    async scan_late(S) {
      await S(async () => { await tags.on(); return enter(WHO.A); }); await S(async () => { await scanMany(P1, P2); await scanSheet({ S: 2, M: 1 }, 1); return "S 2, M 1 for both"; });
      let said = ""; await S(async () => { tags.show(P3); await tap(/^Rescan$/i, undefined, 5000); const g = await soon((s) => s.dialog(), 8000); if (g) await press(g.buttons.find((b) => /^no$/i.test(b.label)) || g.buttons[0], 900); if (!read().texts().some((t) => t.includes(P3))) throw oops(`${P3} is not in the list after Rescan`); said = await scanSave(); return said ? `the app says "${short(said, 80)}"` : `${P3} scanned, saved`; });
      await S(async () => { const l = (await d.cartOptionQtys()).map((x) => x.code); await d.toTabs(); if (!l.includes(P3) && !said) throw bug(`${P3} was scanned too, the cart only has ${l.join(" and ")}, nothing says so`); return l.join(", "); });
    },
    async scan_rules(S) {
      const bad = []; await S(async () => { await tags.on(); await enter(WHO.A); await scanMany("HTMIN-001"); const said = await scanSheet({ L: 1 }, 1) || await scanSave(), n = await inCart("HTMIN-001").catch(() => 0); if (n && n < 12) bad.push(`HTMIN-001 is booked with ${n} pc, the minimum is 12`); return said ? `the app says "${short(said, 80)}"` : `${n || 0} pcs in the cart`; });
      await S(async () => { await enter(WHO.RATING, limits(2)); await scanMany(P1, P2, P3); const said = await scanSheet({}, 0, "A") || await scanSave(); await d.goTab(4); await rest(1000); const m = texts().match(/Core Shirts \| (\d+)/), n = m ? +m[1] : 0; await d.toTabs(); if (n > 2) bad.push(`${n} options have grade A, the limit is 2`); return said ? `the app says "${short(said, 80)}"` : `${n} options with grade A`; });
      await S(async () => { if (bad.length) throw bug(bad.join("; ")); return "both rules hold"; });
    },
    async scan_off(S) {
      let told2 = ""; await S(async () => { await tags.on(); return enter(WHO.A, { config: { ShowProductDeactivation: true }, product: optionOff(P2) }); });
      await S(async () => { const l = await scanMany(P1, P2); told2 = l[1] || ""; if (!told2) told2 = await scanSheet({ S: 2 }, 1) || await scanSave(); return told2 ? `the app says "${short(told2, 80)}"` : "both listed, S 2, saved"; });
      await S(async () => { const l = told2 ? [] : (await d.cartOptionQtys()).map((x) => x.code); await d.toTabs(); if (/nothing happens/.test(told2)) throw bug(`the tag of ${P2} is not taken and nothing says why`); if (!told2 && !l.includes(P2)) throw bug(`${P2} was listed and got sizes, but it is not in the cart (only ${l.join(", ")}), nothing says that it is switched off`); return told2 ? "the app says so" : l.join(", "); });
    },
    async scan_dead(S) {
      await S(async () => { await tags.on(); return enter(WHO.A); }); let g0 = null;
      await S(async () => { await d.toTabs(); await d.goTab(0); await rest(900); E.internet("silent"); tags.show("NOBODY-KNOWS-THIS"); await press(read().nav()[2], 3000); g0 = box(); return g0 ? `the app says "${short(g0.text, 60)}"` : "no message, nothing on the screen"; });
      await S(async () => { if (box()) await d.dismiss(); tags.show(P1); await press(read().nav()[2], 5000); const dead = tags.left() > 0, open1 = !!sheet(); E.internet("on"); await rest(2500); if (box()) await d.dismiss(); await d.toTabs(); if (dead) throw bug("after the unknown tag the scan button does nothing any more (no message, no spinner)"); if (!open1) throw oops(`the sheet of ${P1} did not open`); return `the sheet of ${P1} opens`; });
    },
    async scan_closed(S) {
      await S(async () => { await tags.on(); return enter(WHO.A); });
      await S(async () => { await scan(null); const g = box(); if (g) await d.dismiss(); await d.toTabs(); if (g && NONE.test(g.text)) throw bug(`nothing was scanned, the app says "${short(g.text, 60)}"`); return "no message"; });
    },
    async two_min(S) {
      await S(async () => { await enter(WHO.A); await second(WHO.B); return `${WHO.A} and ${WHO.B}`; }); let r = null, said = "";
      await S(async () => { try { r = await bookTwo("HTMIN-001", { [WHO.A]: { sizes: { L: 1 }, months: ONE }, [WHO.B]: { sizes: { L: 2 }, months: ONE } }); } catch (e) { const g = box(); if (!g) throw e; said = g.text; await d.dismiss(); } return said ? `the app says "${short(said, 80)}"` : `taken: ${list(r)}`; });
      await S(async () => { await d.toTabs(); const n = await inCart("HTMIN-001").catch(() => 0); if (!said && n && n < 12) throw bug(`HTMIN-001 is booked with ${n} pc for the current retailer, the minimum is 12`); return said ? "refused" : `${n || 0} pcs`; });
    },
    async edit_min(S) {
      let r; await S(() => enter(WHO.A)); await S(async () => `${await book("HTMIN-001", { S: 12 }, ONE)} pcs`); await S(async () => { r = await editSize("S", "HTMIN-001", "2", 1); return r.said ? `the app says "${short(r.said, 80)}"` : "Save Changes: no message"; });
      await S(async () => { const n = await inCart("HTMIN-001"); if (n < 12) throw bug(`HTMIN-001 has ${n} pcs now, the minimum is 12${r.said ? "" : ", without a word"}`); return `${n} pcs`; });
    },
    async grade_own(S) {
      await S(async () => `${await enter(WHO.RATING, limits(2))}, limit 2 for grade A`); await S(async () => { for (const c of [P1, P2]) { const no = await rateWith(c, "A"); if (no) throw oops(`${c}: ${short(no, 80)}`); } return `${P1} and ${P2} have A`; });
      await S(async () => { const no = await rateWith(P1, "C", "A"); if (no) throw bug(`${P1} had grade A itself, after a tap on C the app says "${short(no, 60)}" to A`); return `${P1} has A again`; });
    },
    async sizes_order(S) {
      let own = []; await S(() => enter(WHO.A)); await S(async () => { await book(P1, { S: 2 }, ONE); await open(P2); own = sheet().boxes.map((b) => b.label.trim()); await d.toTabs(); await book(P2, { M: 1, L: 4 }, ONE); return `sizes of the product: ${own.join(", ")}`; });
      await S(async () => { await report("Size Wise Report At Category"); await rest(800); const g = (await d.reportGroups()).find((x) => /Core Shirts/.test(x.name)); await d.toTabs(); if (!g) throw oops("the report has no Core Shirts"); const l = g.rows.map((r) => String(r.cells[0]).trim()), want = own.filter((z) => l.includes(z)); if (l.join() !== want.join()) throw bug(`the report shows ${l.join(", ")}, the product's order is ${want.join(", ")}`); return l.join(", "); });
    },
    async related_spin(S) {
      await S(() => enter(WHO.A, { product: (p) => { if (p.Option === P1) p.RelatedProducts = ["NOBODY-1", "NOBODY-2"]; } }));
      await S(async () => { await open(P1); await tap(/View Related/i, undefined, 5000); await wsleep(6000); const t = texts(), g = box(); await d.toTabs().catch(async () => { await d.goBack(); await d.toTabs(); }); if (!g && /Related Products/i.test(t) && !NONE.test(t)) throw bug("Related Products shows only a spinner, no message, after 6 seconds"); return short(g ? g.text : t, 80); });
    },
    async op_deleted(S) {
      await S(() => enter(WHO.OP)); await S(async () => { await opAdd(P3, "October", { S: 4 }); await d.toTabs(); const has = await inCart(P3); if (has !== 4) throw oops(`${P3} is not in the cart with 4 pcs (${has})`); await d.goTab(4); const k = (await d.cartBrands()).flatMap((b) => b.rows).find((r) => /Core Shirts/.test(r.category)); await d.goTab(4); await d.openCategory(k); await rest(600); await bin(P3); if (box()) { const y = box().buttons.find((n) => /^(yes|ok|delete)$/i.test(n.label)); if (y) await press(y); } const n = await inCart(P3).catch(() => null); if (n) throw oops(`${P3} is still in the cart`); return "deleted, not in the cart any more"; });
      await S(async () => { const x = await opShown(P3), l = Object.entries(x).filter(([, v]) => Object.keys(v).length); await d.toTabs(); if (l.length) throw bug(`the booking sheet still shows ${l.map(([k, v]) => `${k}: ${list(v)}`).join(" · ")}`); return "no numbers"; });
    },
    async edit_back(S) {
      await S(async () => { await tags.on(); return enter(WHO.A); }); await S(async () => { await book(P1, { S: 1, M: 1 }, ONE); await editSize("S", P1, "5", 1); const n = await inCart(P1); if (n !== 6) throw oops(`${P1} has ${n} pcs after Edit Size, not 6`); return "6 pcs"; });
      await S(async () => { await scanMany(P1); let no = await scanSheet({ S: 2 }, 1); if (!no) no = await scanSave(); const n = await inCart(P1); if (n !== 2) throw oops(`${P1} has ${n} pcs after the scan, not 2${no ? ` (the app says "${short(no, 60)}")` : ""}`); return "2 pcs"; });
      await S(async () => { await open(P1); const x = shown(); await d.toTabs(); if (x.total !== 2) throw bug(`the cart has 2 pcs, the booking sheet shows ${list(x.sizes)}: ${x.total} pcs`); return words(x); });
    },
    async all_stuck(S) {
      const x = (n) => n.x + n.w / 2, state = () => ticks().map((n) => +!!n.checked).join(""); await S(() => enter(WHO.A, { config: { UseP20: true } }));
      await S(async () => { await openRaw(P1); await d.goBack(); await rest(1200); await tap(/^Book All$/i); await until((s) => s.has(/Products? Selected/i), 8000, "the sheet of Book All"); await rest(900); await d.goBack(); await rest(1500); if (!read().text(/Options? \(Tap to book\)/i)) throw oops(`Back does not lead to the product's page (screen: ${read().brief()})`); return ticks().length ? `${ticks().filter((n) => n.checked).length} options are still ticked` : "no ticks"; });
      await S(async () => { const t = read().nodes.find((n) => n.kind === "text" && n.label.trim() === P3 && n.y > 150 && n.h < 24); if (!t) throw oops(`${P3} is not on the product's page`); const was = state(); await hold(x(t), t.y - 12, 60); const up = await soon((s) => s.btn(/^Double Digit$/i), 4000), now = up ? "" : state(); await d.toTabs(); if (!up && now === was) throw bug(`a tap on the picture of ${P3} does nothing, no sheet and no change of the ticks`); return up ? "its sheet opens" : "its tick changes"; });
    },
    async nfc_dead(S) {
      await S(() => enter(WHO.A, { config: { Enable_NFC: true } }));
      await S(async () => { await d.toTabs(); await d.goTab(0); await rest(1200); const n = read().nodes.filter((x) => /NFC/i.test(String(x.label))).sort((a, z) => z.w * z.h - a.w * a.h)[0]; if (!n) throw oops("Home has no NFC button"); const was = texts(); toasts.length = 0; await hold(n.x + n.w / 2, mid(n), 60); const said = await hear(4000), now = texts(); if (box()) await d.dismiss(); await d.toTabs(); if (!said && now === was) throw bug("a tap on the button does nothing, no page and no message"); return said ? `the app says "${short(said, 80)}"` : "a page opens"; });
    },
    // ---------- the app's modes for single portals ----------
    async mode_nocart(S) {
      await S(() => enterMode(WHO.A));
      await S(async () => { await openRaw(P1); const s = read(), m = s.nodes.filter((n) => n.kind === "text" && /^(October|November)$/.test(n.label.trim())).length, a = !!s.btn(/^Add to cart$/i) || !!s.btn(/^Save$/); await d.toTabs(); if (!m || !a) throw bug(`the booking sheet has ${m ? "offer months" : "no offer month"} and ${a ? "a button to save" : "no Add to cart"}: nothing can be booked`); return "both are there"; });
    },
    async mode_emptied(S) {
      await S(() => enterMode(WHO.A)); await S(async () => { await openRaw(P1); await fill({ S: 2 }); await saveMonth("October"); await d.toTabs(); const n = await inCart(P1); if (n !== 2) throw oops(`${P1} has ${n} pcs in the cart, not 2`); return "2 pcs"; });
      await S(async () => { await openRaw(P1); await fill({ S: "" }); await d.toTabs(); await E.close(); await wsleep(800); await E.open(); listen(); await until((s) => s.nav().length === 5, 60000, "the app after opening it again"); await rest(3000); return "S is empty"; });
      await S(async () => { const n = await inCart(P1); if (n) throw bug(`${P1} was emptied, the cart still has ${n} pcs of it`); return "not in the cart"; });
    },
    async mode_split(S) {
      const R = "please send early"; await S(() => enterMode(WHO.A)); await S(async () => { await openRaw(P1); await fill({ S: 2 }); await saveMonth("October"); await remark(R); return `remark "${R}"`; });
      await S(async () => { const t = await soon((s) => s.nodes.find((n) => n.kind === "text" && n.label.trim() === "S2") || null, 5000), b = t && read().nodes.filter((n) => n.kind === "button" && n.x < t.x && Math.abs(mid(n) - mid(t)) < 30).sort((x, y) => y.x - x.x)[0]; if (!b) throw oops("the sheet has no split S2"); await press(b, 1200); return "S2"; });
      await S(async () => { const now = await remark(null); await away(); await d.toTabs(); if (!now.includes(R)) throw bug(`the remark "${R}" is gone, the box holds "${short(now, 40)}"`); return `"${short(now, 60)}"`; });
    },
    async mode_look(S) {
      const O = "HTMONTH-002"; await S(() => enterMode(WHO.A)); await S(async () => { await pickRaw(O); await several(String(read().inputs()[0].label).trim(), 2, 3); const n = await inCart(O); if (n !== 6) throw oops(`${O} has ${n} pcs in the cart, not 6`); return "6 pcs"; });
      await S(async () => { await openRaw(O); await d.toTabs(); return "nothing typed"; }); await S(async () => { const n = await inCart(O); if (n !== 6) throw bug(`${O} had 6 pcs, after looking at it ${n ?? 0}`); return "6 pcs"; });
    },
    async mode_strip(S) {
      await S(() => enterMode(WHO.A)); const at = () => read().nodes.find((n) => n.kind === "text" && n.label.trim() === P2 && n.y > 150 && n.h < 24), up = () => soon((s) => s.btn(/^Double Digit$/i), 4000), x = (n) => n.x + n.w / 2;
      await S(async () => { await openRaw(P1); await d.goBack(); await rest(1500); const t = at(); if (!t) throw oops(`${P2} is not on the product's page`); await hold(x(t), t.y - 12, 60); if (!(await up())) throw oops(`a tap on the picture of ${P2} does not open its sheet`); await d.goBack(); await rest(1200); return "its sheet opens"; });
      await S(async () => { const t = at(), c = read().nodes.filter((n) => n.kind === "text" && Math.abs(x(n) - x(t)) < 30 && n.y < t.y - 20 && n.y > t.y - 110 && /^[A-Za-z]/.test(n.label)).sort((a, z) => z.y - a.y)[0]; if (!c) throw oops("the picture has no colour strip"); await hold(x(c), mid(c), 60); const ok = await up(); await d.toTabs(); if (!ok) throw bug(`a tap on the strip "${c.label.trim()}" does nothing`); return "its sheet opens"; });
    },
    async mode_colours(S) {
      const count = () => num(read().text(/^Selected\s*:/i)?.label), tickColours = async (...codes) => { await until((s) => s.has(/Products Available/i), 10000, "the choice of colours"); await rest(900); for (const c of codes) { const s = read(), t = s.nodes.filter((n) => String(n.label || "").trim() === c).pop(); if (!t) throw oops(`the choice of colours has no ${c}`); await press(s.nodes.filter((n) => n.kind === "button" && n.x <= t.x + t.w / 2 && n.x + n.w >= t.x + t.w / 2 && n.y <= mid(t) && n.y + n.h >= mid(t)).sort((a, z) => a.w * a.h - z.w * z.h)[0] || t, 700); } await tap(/^Confirm$/i); await rest(1500); const g = box(); if (g) await press(g.buttons.find((b) => /^no$/i.test(b.label)) || g.buttons[0], 900); };
      await S(async () => { await tags.on(); return enterMode(WHO.A); });
      await S(async () => { await d.toTabs(); await d.goTab(0); await rest(900); tags.show(P1); await tap(/Multiple QR/i); await until((s) => s.btn(/SCAN PRODUCTS/i), 10000, "the page for several tags"); await tap(/SCAN PRODUCTS/i, undefined, 5000); await tickColours(P1); if (count() !== 1) throw oops(`the list has ${count()} options, not 1`); return "1 option"; });
      await S(async () => { tags.show(P2); await tap(/^Rescan$/i); await tickColours(P1, P2, P3); const t = told(); return t ? `the app says "${short(t, 60)}"` : "no message"; });
      await S(async () => { const n = count(); if (n !== 3) throw bug(`three colours were ticked, the list has ${n} option${n === 1 ? "" : "s"}`); return "3 options"; });
    },
    // ---------- 24 December, third part ----------
    async event_password(S) {
      // what the app hands to its statistics tool is taken here, no event leaves the phone
      const ev = []; let p = ""; const fake = (name) => new Proxy(function () {}, { get: (t, k) => (typeof k === "symbol" || k === "then" ? undefined : fake(name + "." + String(k))), apply: (t, me, a) => { if (/\.(track|logEvent|identify)$/.test(name)) ev.push(a[0] || {}); return /createInstance$/.test(name) ? fake("me") : { promise: Promise.resolve({ code: 200 }) }; }, construct: () => fake(name) });
      await S(async () => { const boot = frame.__qBoot; frame.__qBoot = (w) => { boot(w); w.amplitude = fake("amplitude"); }; p = await pw(WHO.A); const t = await enter(WHO.A); if (frame.remote) ev.push(...(await frame.remote.events()).filter(([m]) => /track|logEvent|identify/i.test(m)).map(([, a]) => (a && a.event) || a || {})); if (!ev.some((e) => /login/i.test(e.event_type || ""))) throw oops("the app hands over no event of the login here, so the check cannot look into it"); return `${t}, ${ev.length} events taken`; });
      await S(async () => { const bad = ev.filter((e) => Object.entries({ ...(e.event_properties || {}), ...(e.user_properties || {}) }).some(([k, v]) => (/pass|pwd/i.test(k) && v) || (p && String(v) === p))).map((e) => e.event_type || "an event"); if (bad.length) throw bug(`the event ${[...new Set(bad)].map((x) => `"${x}"`).join(" and ")} holds the password`); return "no event holds the password"; });
    },
    async otp_phone(S) {
      let numeric = null, otp = null; const digits = (t) => /^\d{3,8}$/.test(String(t ?? "").trim());
      await S(() => enter(WHO.ORDER, { config: { ShouldConfirmOrderWithOTP: true }, see: [[/\/api\/Login\/Login(_2)?$/i, (j) => { numeric = digits(j.ConfigOTP); return false; }], [/SendConfirmationOTP/i, (j) => { try { otp = digits(frame.contentWindow.atob(String(j.Response ?? j.response ?? ""))); } catch { otp = false; } return false; }]] }));
      await S(async () => { await d.goTab(4); q().press((await until((s) => s.btn(CART_BTN), 15000, "SAVE")).id); await until((s) => s.has(/^Confirm OTP$/), 45000, "the OTP page"); await soon(() => otp != null, 20000); await away(); if (otp == null) throw oops("the app did not ask the server for an OTP"); return "the page Confirm OTP is open, the server has answered"; });
      await S(async () => { if (otp || numeric) throw bug(`${[otp && "the OTP", numeric && "the numeric password"].filter(Boolean).join(" and ")} ${otp && numeric ? "are" : "is"} not checked by the server, the Asana task has the details`); return "the server checks them"; });
    },
    async signup_mails(S) {
      let n = null, page = 0; await S(async () => { E.wipe(); E.autoSave(false); settings({ see: [[/GetRegistrationDropdowns/i, (j) => { n = new Set(JSON.stringify(j).match(/[\w.+-]+@[\w-]+\.[\w.]+/g) || []).size; return false; }]] }); await d.load(); listen(); await tap(/sign ?up/i); await until((s) => s.inputs().length > 3, 20000, "the Sign up page"); await soon(() => n != null, 15000); page = 1; return "open"; });
      await S(async () => { if (n == null) throw oops("the page did not ask the server for its lists"); if (n) throw bug(`${n} entries of the lists hold more than the form needs, the Asana task has the details`); return "names only"; });
    },
    async must_limits(S) {
      const O = "HTMUST-001"; let told1 = "", told2 = "", shows = false, n1 = 0, n2 = 0; const take = async (sizes) => { await open(O); if (/\b(min|max)(imum)?\b/i.test(texts())) shows = true; await type(sizes); await months(ONE); const said = await add(); if (box()) await d.dismiss(); await d.toTabs(); return said; };
      await S(() => enter(WHO.MUST)); await S(async () => { told1 = await take({ S: 3 }); n1 = await inCart(O).catch(() => 0) || 0; return told1 ? `the app says "${short(told1, 80)}"` : `${n1} pcs in the cart`; });
      await S(async () => { told2 = await take({ L: 9, M: 9, S: 9, XL: 9 }); n2 = await inCart(O).catch(() => 0) || 0; return told2 ? `the app says "${short(told2, 80)}"` : `${n2} pcs in the cart`; });
      await S(async () => { const bad = []; if (!told1 && n1 === 3) bad.push("3 pcs (less than 5)"); if (!told2 && n2 === 36) bad.push("36 pcs (more than 20)"); if (bad.length) throw bug(`${bad.join(" and ")} of ${O} ${bad.length > 1 ? "are both" : "are"} taken without a word${shows ? "" : ", the booking sheet shows neither the minimum nor the maximum"}`); return "both are said"; });
    },
    async op_min(S) {
      const O = "HTMIN-001"; let r = null; await S(() => enter(WHO.OP)); await S(async () => { r = await opAdd(O, "October", { L: 1 }); if (box()) await d.dismiss(); return r.said ? `the app says "${short(r.said, 80)}"` : "October L 1, Add to Cart: no message"; });
      await S(async () => { await d.toTabs(); const n = await inCart(O).catch(() => 0) || 0; if (n && n < 12) throw bug(`the Open Portal takes ${n} pc of ${O}, the minimum is 12`); return n ? `${n} pcs` : "refused"; });
    },
    async op_two_months(S) {
      const O = "HTQPS-001"; let v = 7; await S(() => enter(WHO.OP));
      await S(async () => {
        await open(O); const set = async (m, z, n) => { const b = part(m)?.boxes.find((x) => x.label.trim() === z); if (!b) throw oops(`${O} has no ${z} in ${m}`); q().setText(b.id, String(n)); await rest(400); };
        if (String(part("October")?.boxes.find((x) => x.label.trim() === "S")?.value || "") === "7") v = 8; await set("October", "S", v); await set("November", "M", 3); toasts.length = 0; q().press(part("November").add.id); const said = await hear(1800, /./); if (box()) await d.dismiss(); await rest(1000); return `October S ${v} and November M 3 typed, November's button tapped${said ? `: "${short(said, 60)}"` : ""}`;
      });
      await S(async () => { const x = await opShown(O), oct = Object.entries(x).find(([k]) => /October/i.test(k))?.[1] || {}, nov = Object.entries(x).find(([k]) => /November/i.test(k))?.[1] || {}; await d.toTabs(); if (nov.M !== 3) throw oops(`November was not saved either (${list(nov) || "empty"})`); if (oct.S !== v) throw bug(`October's S ${v} is gone (October: ${list(oct) || "empty"}), only November was kept, nothing was said`); return `October: ${list(oct)} · November: ${list(nov)}`; });
    },
    async dead_settings(S) {
      // the settings of the Client Config the app gets with every login. Home, the reports, the cart, the booking sheet and the product's page with all of them off and on
      const SET = { AllowConfirmationOnlyIfTargetsMet: "Allow Confirmation Only If Targets Met", IsLooksFullBookingMadatory: "Is Looks Full Booking Mandatory", BulkDeletingInApplication: "Bulk Deleting In Application", NeedOffermonthWiseSplitInSummaries: "Need Offermonth Wise Split In Summaries", UsesLikeability: "Uses Likeability" }, APP = { Trending_Summary: "Trending Summary", Budget_Achievement_Report: "Budget Achievement Report" };
      const all = (o, v) => Object.fromEntries(Object.keys(o).map((k) => [k, v])), snap = () => read().nodes.map((n) => `${n.kind}:${String(n.label || n.icon || "").replace(/\s+/g, " ").trim()}`);
      const pages = async () => {
        const o = {}, at = async (name, i) => { await d.goTab(i); await rest(1200); o[name] = snap(); }; await book(P1, { S: 1 }); await d.toTabs(); await at("Home", 0); await at("Reports", 3); await at("the cart", 4);
        const k = (await d.cartBrands()).flatMap((b) => b.rows).find((r) => /Core Shirts/.test(r.category)); await d.goTab(4); await d.openCategory(k); await rest(900); o["the options of the cart"] = snap(); await d.toTabs(); await open(P1); o["the booking sheet"] = snap(); await d.goBack(); await rest(1200); o["the product's page"] = snap(); await d.toTabs(); return o;
      };
      let a, b, sent = false, old = true; await S(async () => { await enter(WHO.A, { config: all(SET, false), app: all(APP, false) }); a = await pages(); return `${Object.keys(a).length} pages looked at`; });
      await S(async () => {
        const g = { config: { ...all(SET, true), MinimumAppVersion: 99999999 }, app: all(APP, true), root: { OfferMonthDisplays: [{ OfferMonth: "October", DisplayName: "Oct Week 1", DisplayOrder: 2 }, { OfferMonth: "November", DisplayName: "Nov Week 1", DisplayOrder: 1 }] } };
        // an app that is too old may be refused at the login: then this setting works, and the others are looked at without it
        try { await enter(WHO.A, g); } catch (e) { const t = `${box()?.text || ""} ${texts()}`; if (!/update|version/i.test(t)) throw e; old = false; delete g.config.MinimumAppVersion; await enter(WHO.A, g); }
        b = await pages(); const n = Object.keys(a).filter((k) => a[k].join("|") !== b[k].join("|")); return n.length ? `different: ${n.join(", ")}` : `all ${Object.keys(a).length} pages look the same`; });
      await S(async () => { const r = await submitStopped(); sent = !!r.sent; await away(); return sent ? "1 pc booked, the target is 10: the order goes out" : `the app says "${short(r.asked || r.said, 80)}"`; });
      await S(async () => {
        const has = (page, re) => b[page].some((t) => re.test(t) && !a[page].includes(t)), same = Object.keys(a).every((k) => a[k].join("|") === b[k].join("|")), dead = [];
        if (sent) dead.push(SET.AllowConfirmationOnlyIfTargetsMet); if (!has("Reports", /trend/i)) dead.push(APP.Trending_Summary); if (!has("Reports", /budget|achieve/i)) dead.push(APP.Budget_Achievement_Report); if (!b["the booking sheet"].some((t) => /Oct Week 1/.test(t))) dead.push("the display names of the offer months");
        if (same) dead.push(SET.IsLooksFullBookingMadatory, SET.BulkDeletingInApplication, SET.NeedOffermonthWiseSplitInSummaries, SET.UsesLikeability); if (old) dead.push("Minimum App Version (an old app is let in)"); if (dead.length) throw bug(`${dead.length} settings are on and change nothing: ${dead.join(", ")}`); return "the settings change something";
      });
    },
    async sizes_cut(S) {
      const cut = []; await S(async () => { const t = await enter(WHO.A); screen(393, 851); ink.on(); await rest(1200); return t; });
      for (const o of ["HTKIDS-001", "HTFREE-001"]) await S(async () => { ink.clear(); await open(o); const z = sheet().boxes.map((b) => b.label.trim()), c = [...new Set(ink.texts.filter((p) => p.cut && z.includes(p.text.trim())).map((p) => p.text.trim()))]; cut.push(...c); await d.toTabs(); return `sizes ${z.join(", ")}${c.length ? ` · cut: ${c.join(", ")}` : " · all can be read"}`; });
      await S(async () => { if (cut.length) throw bug(`the size ${cut.map((c) => `"${c}"`).join(" and ")} does not fit into its box, its end is only "…"`); return "all names of the sizes can be read"; });
    },
    async op_empty_month(S) {
      const O = "HTQPS-001"; let gone = false, back = {}; await S(async () => { const t = await enter(WHO.OP); await opAdd(O, "October", { S: 2 }); return `${t}, October S 2`; });
      await S(async () => { await open(O); for (const b of part("October").boxes) if (b.value) { q().setText(b.id, ""); await rest(350); } await rest(800); const a = part("October")?.add; gone = !a || !read().nodes.some((n) => n.id === a.id && n.kind === "button"); if (!gone) { q().press(a.id); await hear(1500); } return gone ? "October is empty, there is no button to save it" : `"${short(a.label, 30)}" is there and was tapped`; });
      await S(async () => { await away(); await d.toTabs(); back = Object.entries(await opShown(O)).find(([k]) => /October/i.test(k))?.[1] || {}; await d.toTabs(); if (Object.keys(back).length) throw bug(`${gone ? 'the button "Update cart" goes away as soon as the last size is empty' : "the empty month was not saved"}: October still has ${list(back)}`); return "October is empty"; });
    },
    async several_month(S) {
      let month = ""; await S(() => enter(WHO.A)); await S(async () => { await pick(P1, P2); month = (texts().match(/October|November/g) || []).join(", "); await several("S", 2, 1); if (box()) await d.dismiss(); await d.toTabs(); return month ? `the sheet names ${month}` : "the sheet has one − / + without a month, S 2, 1 set, Add to cart"; });
      await S(async () => { await open(P1); const x = shown(); await d.toTabs(); if (!month) throw bug(`the pieces were put into ${Object.keys(x.months).join(", ") || "no month"}, the sheet never said for which month they are`); return `${words(x)}`; });
    },
    async scan_look(S) {
      const L = "LOOKW1"; let one = ""; await S(async () => { await tags.on(); return enter(WHO.A); });
      await S(async () => { await scan(L, 5000); const g = box(); one = g ? "" : texts(); const t = g ? g.text : one; if (g) await d.dismiss(); await away(); await d.toTabs(); if (!one || NONE.test(t)) throw oops(`the button in the middle does not know ${L} either ("${short(t, 60)}")`); return `the Look opens: ${short(one, 60)}`; });
      await S(async () => { const l = await scanMany(L); if (box()) await d.dismiss(); await d.toTabs(); if (l[0]) throw bug(`Scan Multiple QR Code says "${short(l[0].replace(L + ": ", ""), 60)}" to the same code`); return "its options are on the list"; });
    },
    async picture_foreign(S) {
      // debug sends an address or nothing for every option, never an empty text: this phone gets one for a single option
      const seen = []; await S(() => enter(WHO.A, { product: (p) => { if (p.Option === P1) p.ImageUrl = ""; } }));
      await S(async () => {
        await open(P1); const w = frame.contentWindow, I = w.HTMLImageElement.prototype, src = Object.getOwnPropertyDescriptor(I, "src"); // a picture from somewhere else is noted and not loaded
        Object.defineProperty(I, "src", { ...src, set(u) { let h = ""; try { const a = new URL(String(u), w.location.href); if (/^https?:$/.test(a.protocol) && a.origin !== location.origin && !/(^|\.)qartsolutions\.com$/.test(a.host)) h = a.host; } catch { /* no address */ } if (h) seen.push(h); src.set.call(this, h ? "data:," : u); } });
        try { const b = read().nodes.find((n) => n.kind === "button" && n.x < 40 && n.w > 90 && n.h > 60 && n.y > 100); if (!b) throw oops("the booking sheet has no picture to tap"); await press(b, 3000); await rest(1500); } finally { Object.defineProperty(I, "src", src); }
        await away(); await d.toTabs(); return seen.length ? `asked for a picture: ${[...new Set(seen)].join(", ")}` : "no other address was asked";
      });
      await S(async () => { if (seen.length) throw bug(`the picture viewer asks ${[...new Set(seen)].join(", ")} for the picture, this address does not belong to QArt`); return "only our own addresses"; });
    },
    async mrp_paise(S) {
      const O = "HTPAISE-001"; let mrp = null; await S(() => enter(WHO.A, { see: [[PRODUCTS, (j) => { const p = (Array.isArray(j) ? j : j.Products || j.Data || []).find((x) => x.Option === O); if (p) mrp = +p.MRP; return false; }]] }));
      await S(async () => { if (mrp == null) throw oops(`${O} is not in the catalogue: upload its row again (Data Upload > Product, MRP 99.99)`); if (Math.abs(mrp - 99.99) > 0.001) throw bug(`${O} was uploaded with the MRP 99.99, the portal has ${mrp.toFixed(2)}`); return "99.99"; });
    },
    async search_marks(S) {
      const T = "PLAIN-001"; let comma = "", marked = null; await S(async () => { const t = await enter(WHO.A); ink.on(); return t; });
      await S(async () => { ink.clear(); const l = await homeSearch(T), hit = l.find((x) => x.includes(P1)); if (!hit) throw oops(`searching ${T} does not find ${P1}`); if (/,\s*$/.test(hit)) comma = hit.trim().split(/\s+/).slice(-1)[0]; const p = ink.texts.filter((x) => x.text.toUpperCase() === P1).pop(); marked = p && p.parts.filter((x) => x.t).length > 1 ? p.parts.filter((x) => x.t).map((x) => x.t) : null; await d.toTabs(); return `${P1} is found${marked ? `, marked in two pieces: ${marked.join(" | ")}` : ""}`; });
      await S(async () => { const bad = []; if (marked && !marked.some((x) => x.toUpperCase() === T)) bad.push(`"${T}" was typed, marked is "${marked[0]}"`); if (comma) bad.push(`the sizes end with a comma ("${comma}")`); if (bad.length) throw bug(bad.join("; ")); return "the typed letters are marked, no comma at the end"; });
    },
    async long_names(S) {
      const N = "Shree Lakshmi Narayan Garments And Textiles Private Limited", bad = [], W = () => frame.contentWindow.innerWidth;
      await S(async () => { const t = await enter(WHO.A, { root: { RetailerName: N } }); screen(393, 851); await rest(1200); await d.goTab(0); await rest(900); const n = read().nodes.find((x) => x.label.includes("Shree Lakshmi")); if (!n) throw oops("Home does not show the retailer's name"); if (n.x + n.w > W() + 1) bad.push(`Home: the retailer's name needs ${Math.round(n.w)} points, the screen has ${W()}`); return `${t}, name with ${N.length} letters`; });
      await S(async () => { const l = await homeSearch("HTLONG"), c = (l[0] || "").match(/OP:([^,]+),/)?.[1]; if (!c) throw oops("the search does not find HTLONG"); await book(c, { S: 1 }); await d.toTabs(); await d.goTab(4); await rest(1200); const off = ["Qty", "Amount"].filter((h) => { const n = read().nodes.find((x) => x.kind === "text" && x.label.trim() === h); return n && n.x + n.w > W() + 1; }); if (off.length) bad.push(`cart: the long category name pushes ${off.join(" and ")} off the screen`); return off.length ? `the cart shows no ${off.join(" and no ")}` : "the cart shows all columns"; });
      await S(async () => { await d.toTabs(); if (bad.length) throw bug(bad.join("; ")); return "everything can be read"; });
    },
    async big_text(S) {
      const bad = [], O = "HTPROMO-001"; await S(async () => { const t = await enter(WHO.A); screen(393, 851); frame.contentWindow.document.documentElement.style.fontSize = "20.8px"; await rest(1500); return `${t}, text size 130 %`; });
      await S(async () => { await open(O); const s = read(), t = s.nodes.filter((n) => n.kind === "text" && n.label.trim() === O).sort((a, b) => a.y - b.y)[0], b = s.nodes.filter((n) => n.kind === "button" && n.w > 40 && n.w < 64 && n.x > 270).sort((a, z) => a.y - z.y)[0]; if (!t || !b) throw oops("the sheet shows no code or no remark button"); const over = Math.round(t.x + t.w - b.x); if (over > 0 && Math.abs(mid(t) - mid(b)) < b.h) bad.push(`the remark button covers the last ${over} points of "${O}"`); await type({ S: 1 }); await months(ONE); const no = await add(); if (no) throw oops(`Add to cart says "${short(no, 80)}"`); return over > 0 ? `covered: ${over} points` : "the code can be read"; });
      await S(async () => { await d.toTabs(); await d.goTab(4); await rest(1200); const n = read().nodes.find((x) => x.kind === "text" && x.label.trim() === "Amount"), w = frame.contentWindow.innerWidth; if (!n) throw oops("the cart has no column Amount"); if (n.x + n.w > w + 1) bad.push("the column Amount of the cart is off the screen"); await d.toTabs(); if (bad.length) throw bug(bad.join("; ")); return "all columns are on the screen"; });
    },
    async ring_small(S) {
      await S(async () => { const t = await enter(WHO.A); screen(360, 640); ink.on(); await rest(1200); return t; }); await S(async () => `${await book(P1, { S: 1 })} pc`);
      await S(async () => {
        await d.toTabs(); await d.goTab(0); await rest(1200); const t0 = () => ink.find(/^Total Quantity\s+\d/).pop(), r0 = () => ink.rings.filter((x) => x.stroke > 12).pop();
        for (let k = 0; k < 3 && !(t0() && r0()); k++) { await d.goTab(1); await rest(700); await d.goTab(0); await rest(1800); } const t = t0(), r = r0(); if (!t || !r) throw oops("Home shows no ring with Total Quantity");
        const hole = (r.d - r.stroke) / 2, up = Math.min(hole, t.h / 2), wide = 2 * Math.sqrt(hole * hole - up * up); if (t.line > wide) throw bug(`"Total Quantity" needs ${Math.round(t.line)} points, inside the ring there are only ${Math.round(wide)} at this height: the words lie on the ring`); return `${Math.round(t.line)} of ${Math.round(wide)} points`;
      });
    },
    async amounts_plain(S) {
      let t = ""; await S(() => enter(WHO.A)); await S(async () => { const l = await homeSearch("HTLONG"), c = (l[0] || "").match(/OP:([^,]+),/)?.[1]; if (!c) throw oops("the search does not find HTLONG"); return `${await book(c, { S: 9 })} pcs, MRP 1234567`; });
      await S(async () => { await d.toTabs(); await d.goTab(4); await rest(1200); t = read().nodes.map((n) => n.label).find((x) => /Total Amt/i.test(x)) || ""; await d.toTabs(); if (!t) throw oops("the cart shows no Total Amt"); const plain = /\d{5,}/.test(t), sign = /₹|Rs/i.test(t); if (plain) throw bug(`the cart says "${short(t, 40)}": no commas${sign ? "" : " and no ₹"}`); return t; });
    },
    async must_heading(S) {
      let r = null, both = false; await S(() => enter(WHO.MUST)); await S(async () => { r = await submitStopped(); if (!/must.?buy/i.test(r.asked || "")) { await away(); await d.toTabs(); both = true; for (const c of ["HTMUST-001", "HTMUST-002"]) await book(c, { S: 5 }); r = await submitStopped(); } if (!/must.?buy/i.test(r.asked || "")) { await away(); throw oops("the app does not ask about the must buys, so its page cannot be opened"); } return `${both ? "both must buys booked" : "no must buy booked"}: "${short(r.asked, 70)}"`; });
      await S(async () => { const b = box()?.buttons.find((n) => /book must/i.test(n.label)); if (!b) throw oops(`the question has no button "Book Must Buys" (${box()?.buttons.map((n) => n.label).join(", ")})`); await press(b, 3000); const s = read(), line = s.nodes.filter((n) => n.kind === "text" && n.y < 200 && /\bOptions?$/.test(n.label.trim())).map((n) => n.label.trim())[0], t = short(s.texts().join(" | "), 80); await away(); await d.toTabs(); if (!line) return `the page: ${t}`; if (/^\|/.test(line)) throw bug(`above the list stands only "${line}", without a brand or a category`); return `"${line}"`; });
    },
    async qps_offline(S) {
      let m = null, again = false; await S(() => enter(WHO.A)); await S(async () => { await d.toTabs(); await d.goTab(3); await rest(900); E.internet("off"); await row(/^QPS Report$/i); await soon((s) => s.nodes.find((n) => n.kind === "text" && /internet|connection|network|failed|wrong/i.test(n.label)) || box(s), 20000); await rest(800); const s = read(); if (box(s)) { const g = box(s); again = g.buttons.some((b) => /again|retry/i.test(b.label)); m = { label: g.text, x: 40 }; await d.dismiss(); } else { m = s.nodes.find((n) => n.kind === "text" && /internet|connection|network|failed|wrong/i.test(n.label)) || null; again = !!s.btn(/again|retry|refresh/i); } return m ? `the app says "${short(m.label, 70)}"` : `no message (screen: ${short(texts(), 60)})`; });
      await S(async () => { E.internet("on"); await away(); await d.toTabs(); const bad = []; if (!m) bad.push("the page says nothing"); if (m && m.x < 8) bad.push(`the message hangs at the left edge (${Math.round(m.x)} points)`); if (!again) bad.push('there is no "Try again"'); if (bad.length) throw bug(bad.join(", ")); return "in the middle, with a button to try again"; });
    },
    async wording(S) {
      const bad = []; const look1 = (t, re) => { const m = String(t || "").match(re); if (m) bad.push(m[0]); return m; };
      await S(async () => { const t = await enter(WHO.A); await open("HTONE-001"); await d.goBack(); await rest(1200); const x = read().nodes.map((n) => n.label).find((l) => /Options? \(Tap to book\)/i.test(l)) || ""; look1(x, /^1 Options \(Tap to book\)/); return `${t}: "${short(x, 40)}"`; });
      await S(async () => { await pick("HTONE-001"); const x = read().text(/Products? Selected/i)?.label || ""; look1(x, /^1 Products Selected/); await away(); return `"${short(x, 40)}"`; });
      await S(async () => { const t = await refused(WHO.RATING); look1(t, /Only Booking retailer type allow for multi-retailer login/i); return t ? `"${short(t.replace(/Something went wrong!?\s*·?\s*/i, ""), 90)}"` : "the app says nothing"; });
      await S(async () => { await tags.on(); await enter(WHO.RATING); await scanMany(P1, P2); await tap(/^(Book Now|Edit)$/i); await rest(900); toasts.length = 0; await tap(/^Add to cart$/i); await rest(900); const t = box()?.text || told(); if (box()) await d.dismiss(); await away(); look1(t, /selet a grade/i); return `"${short(t, 90)}"`; });
      await S(async () => { if (bad.length) throw bug(`wrong English: ${bad.map((x) => `"${x}"`).join(", ")}`); return "the texts are right"; });
    },
    async size_off_moves(S) {
      // with this setting off the portal does not send the size at all
      const off = (p) => { if (p.Option === P1) for (const k of ["AvailableSizes", "AvailableSizesWithDeactivated", "AvailableAllSizesWithDeactivated"]) if (Array.isArray(p[k])) p[k] = p[k].filter((z) => (z && z.Size ? z.Size : z) !== "M"); };
      await S(() => enter(WHO.ORDER, { config: { ShowSizeDeactivation: false }, product: off }));
      await S(async () => { await open(P1); const z = Object.fromEntries(sheet().boxes.map((b) => [b.label.trim(), +b.value || 0])); await d.toTabs(); if (z.L !== 1 || z.S !== 3 || z.XL !== 4) throw bug(`booked are L 1, S 3, XL 4 (and M 2, switched off), the sheet shows ${list(z)}: the numbers stand under the wrong sizes`); return list(z); });
    },    // his order must reach the portal, so this one makes its own two retailers and really submits
    async multi_open(S) {
      let a, b; const pcsOf = async (c, right) => {                    // asked again until it is right, then the last answer counts
        let n = null; for (let k = 0; k < 6; k++) { if (k) await wsleep(2500); const l = await live(c).catch(() => null); if (l) n = l.listed ? l.quantity : 0; if (n === right) break; }
        if (n == null) throw oops("the portal's Live Orders did not answer"); return n;
      };
      await S(async () => { [a, b] = [1, 2]; [a, b] = await Promise.all([a, b].map(async (i) => (await portalAdmin("create_retailer", { type: "Booking", name: `Claude Bug Check Open ${i}` })).code)); await enter(a); await second(b); return `${a}, then ${b}`; });
      await S(async () => {
        await bookTwo(P1, { [a]: { sizes: { S: 1 }, months: ONE }, [b]: { sizes: { M: 2 }, months: ONE } }); await menu(/^Refresh$/i); await rest(1500); await until((s) => s.nav().length === 5 && !s.busy() && !box(s), 90000, "the home page after Refresh"); await rest(2500);
        const n = await pcsOf(b, 2); if (n !== 2) throw oops(`Live Orders shows ${n} pcs for ${b} after Refresh, not 2`); return `Live Orders: ${b} has 2 pcs`;
      });
      await S(async () => { await bookTwo(P1, { [a]: { sizes: { S: 1 }, months: ONE }, [b]: { sizes: {}, months: {} } }); const n = (await d.retailerCards()).find((x) => x.code === b)?.qty; await d.toTabs(); if (n) throw oops(`${b}'s card still shows ${n} pcs`); return `${b}: 0 pcs on the phone`; });
      await S(async () => { await d.switchRetailer(a); await d.toTabs(); await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); return `submitted from ${a}`; });
      await S(async () => { await wsleep(2500); const n = await pcsOf(b, 0); if (n) throw bug(`${b} dropped his ${n} pieces, his cart showed 0, but the portal still has them`); return `${b}: no pieces`; });
    },
    async prefill_forgets(S) {
      const off = (p) => { if (p.Option !== P2) return; p.AvailableSizes = (p.AvailableSizes || []).filter((z) => z !== "M"); p.AvailableSizesWithDeactivated = (p.AvailableSizesWithDeactivated || []).map((z) => ({ ...z, IsDeactevated: z.Size === "M" })); };
      await S(() => enter(WHO.A, { product: off })); await S(async () => `${await book(P1, { S: 1, M: 2, L: 3, XL: 4 })} pcs`);
      await S(async () => { await open(P2); const z = shown().sizes; if (z.S !== 1 || z.L !== 3 || z.XL !== 4 || z.M) throw oops(`${P2} opens with ${list(z) || "nothing"}`); await months(ONE); const t = await add(); if (t) throw oops(`Add to cart says "${short(t, 80)}"`); return list(z); });
      await S(async () => { await open(P3); const z = shown().sizes; await d.toTabs(); if (z.M !== 2) throw bug(`${P3} opens with ${list(z) || "nothing"}: the M 2 he books in every shirt is gone since the one without M`); return list(z); });
    },
    // both phones are this one: what phone 1 keeps (login, products, cart) is put aside while phone 2 is played
    async older_login(S) {
      let c; const send = async (n) => { await book(P1, { S: n }); await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); await wsleep(1200); };
      await S(async () => { c = (await portalAdmin("create_retailer", { type: "Booking", name: "Claude Bug Check Two Phones" })).code; await enter(c); await E.stash("phone 1"); return c; });
      await S(async () => { await enter(c); await send(3); return "3 pcs submitted from phone 2"; });
      await S(async () => {
        await E.unstash("phone 1"); await until((s) => s.nav().length === 5 && !box(s), 90000, "phone 1, still logged in"); listen(); await rest(2500); await send(5); return "5 pcs submitted from phone 1";
      });
      await S(async () => { let n = null; for (let k = 0; k < 6; k++) { await wsleep(2500); const l = await live(c).catch(() => null); if (l) n = l.listed ? l.quantity : 0; if (n === 5) return "Live Orders 5 pcs"; } if (n == null) throw oops("the portal's Live Orders did not answer"); throw bug(`phone 1 submitted 5 pcs and said "successful", the portal still has the ${n} pcs of phone 2, which logged in later`); });
    },
  };
  // the mode comes with the test case (its step says mode: "..."), see bug-steps.js
  let mode = "";
  async function enterMode(code, g = {}) { if (!mode) throw oops("the test case does not say which mode of the app it needs"); return enter(code, { ...g, mode }); }
  // the booking sheet of a mode: it has no Add to cart that the driver could look for
  async function openRaw(code) { await d.toTabs(); if (!(await d.openOption(code))) throw oops(`the app's search does not find ${code}`); await until((s) => s.btn(/^Double Digit$/i), 15000, `the booking sheet of ${code}`); await rest(1800); }
  async function fill(o) { for (const [z, v] of Object.entries(o)) { const b = read().inputs().find((n) => String(n.label).trim() === z); if (!b) throw oops(`the booking sheet has no size ${z}`); q().setText(b.id, String(v)); await rest(700); } }
  async function saveMonth(m) { const s = read(), t = s.nodes.find((n) => n.kind === "text" && n.label.trim() === m), b = t && s.nodes.find((n) => n.kind === "button" && /^Save$/.test(n.label) && Math.abs(mid(n) - mid(t)) < 26); if (!b) throw oops(`the booking sheet has no Save at ${m}`); await press(b, 1500); }
  // several options at once, from the product's page
  async function pickRaw(code) {
    await openRaw(code); await d.goBack(); await until((s) => s.text(/Options? \(Tap to book\)/i) && !s.btn(/^Double Digit$/i), 8000, "the product's page"); await rest(1200);
    const t = read().nodes.find((n) => n.kind === "text" && n.label.trim() === code && n.y > 150 && n.h < 24); if (!t) throw oops(`${code} is not on its product's page`);
    for (const dy of [12, 90, 30]) { if (ticks().length) break; await hold(t.x + t.w / 2, t.y - dy, 1500); } if (!ticks().length) throw oops(`holding ${code} does not start choosing several options`);
    await tap(/^OK$/); await until((s) => s.has(/Products? Selected/i) && s.inputs().length, 10000, "the sheet for several options"); await rest(900);
  }
  // ---------- scanning ----------
  // one tag with the button in the middle of the bottom bar
  async function scan(code, ms = 2500) { await d.toTabs(); await d.goTab(0); await rest(800); if (code == null) tags.show(); else tags.show(code); const n = read().nav()[2]; if (!n) throw oops("the scan button is not on screen"); await press(n, ms); }
  const listPage = () => read().btn(/^Rescan$/i) || read().text(/^Rescan$/i);
  // Home > Scan Multiple QR Code: the tags one after the other. Returns what the app says to each
  async function scanMany(...codes) {
    await d.toTabs(); await d.goTab(0); await rest(900); tags.show(...codes); await tap(/Multiple QR/i); await until((s) => s.btn(/SCAN PRODUCTS/i), 10000, "the page for several tags"); await tap(/SCAN PRODUCTS/i, undefined, 5000); const said = [];
    for (let i = 0; i < codes.length; i++) {
      const g = await soon((s) => { const x = s.dialog(); return x && x.buttons.length ? x : null; }, 8000); if (!g) { said.push(`${codes[i]}: nothing happens`); break; }
      if (!/scan more/i.test(g.text)) { said.push(`${codes[i]}: ${short(g.text, 60)}`); await press(g.buttons[0], 900); break; }
      said.push(""); await press(g.buttons.find((b) => (i < codes.length - 1 ? /^yes$/i : /^no$/i).test(b.label)), 900);
    }
    await rest(700); return said;
  }
  // the sheet for all scanned options: sizes, sets (or a grade) and Add to cart
  async function scanSheet(sizes, sets, grade) {
    await tap(/^(Book Now|Edit)$/i); await rest(900);
    if (grade) await tap(new RegExp("^" + grade + "$"));
    else {
      for (const [k, v] of Object.entries(sizes)) { const i = read().inputs().find((n) => String(n.label).trim() === k); if (!i) throw oops(`the sheet has no size ${k}`); q().setText(i.id, String(v)); await rest(300); }
      for (let k = 0; k < sets; k++) { const s = read(), t = s.nodes.find((n) => n.kind === "text" && /^\d+$/.test(n.label) && n.w < 40 && s.nodes.some((b) => b.kind === "button" && Math.abs(mid(b) - mid(n)) < 14 && b.x > n.x)); if (!t) throw oops("the sheet has no number of sets"); await press(s.nodes.filter((b) => b.kind === "button" && Math.abs(mid(b) - mid(t)) < 14 && b.x > t.x).sort((a, z) => a.x - z.x)[0], 300); }
    }
    toasts.length = 0; await tap(/^Add to cart$/i); await rest(900); const g = box(); if (g) { await d.dismiss(); return g.text; } return "";
  }
  async function scanSave() { toasts.length = 0; await tap(/^Save$/); await rest(1500); const g = box(), t = g ? g.text : told(); if (g) await d.dismiss(); await d.toTabs(); return t; }
  const optionOff = (code) => (p) => { if (p.Option === code) p.Deactivated = true; };
  const limits = (a) => ({ config: { Capping_on_Grading: true, RattingPecentageList: ["A", "B", "C", "D", "E", "F"].map((g, i) => ({ Grade: g, Value: i ? 9 : a, grade: g, value: i ? 9 : a })) } });
  // a grade tapped in the open sheet: what the app says to it
  async function tapGrade(g) { const n = sheet()?.grades.find((x) => x.label === g); if (!n) throw oops(`the sheet has no grade ${g}`); await press(n, 900); const no = box()?.text || ""; if (no) await d.dismiss(); return no; }
  async function rateWith(code, ...gs) { await open(code); let no = ""; for (const g of gs) no = await tapGrade(g); if (no) { await d.toTabs(); return no; } const t = await add(); if (t) throw oops(`${code}: ${short(t, 80)}`); await d.toTabs(); return ""; }

  // Edit Size for an option of another card (packs)
  async function editSizeOf(size, code, text) {
    await report("Size Wise Report At Category"); await row(new RegExp("^" + rx(size) + "$")); const at = await soon((s) => s.nodes.find((n) => n.kind === "button" && n.label === code) || null, 8000); if (!at) throw oops(`the page of ${size} does not list ${code} (screen: ${read().brief()})`);
    await press(read().nodes.filter((n) => n.kind === "button" && n.checked != null && Math.abs(n.y - at.y) < 20)[0], 700); await tap(/^Edit Size/i); await until((s) => s.btn(/Save Changes/i), 8000, "the Edit Size form"); await rest(700);
    q().setText(read().inputs()[0].id, text); await rest(500); toasts.length = 0; q().press(read().btn(/Save Changes/i).id); const said = await hear(3500); if (box()) await d.dismiss(); await d.toTabs(); return { said };
  }

  const done = () => { try { if (eye) eye.disconnect(); } catch { /* gone */ } if (look != null) { frame.style.cssText = look; look = null; } E.release(); };
  return {
    has: (id) => !!CHECKS[id],
    // the same hands for a test of another kind: with(fn) runs it and tidies the phone afterwards
    tools: { E, tags, scan, scanMany, scanSheet, scanSave, enter, second, pw, listen, told, hear, settings, screen, menu, open, type, months, add, book, shown, words, list, sheet, remark, pick, chosen, several, bookTwo, report, seek, row, groupRow, optRows, listed, bin, cells, editSize, refreshCut, homeSearch, brandSearch, names, sign, submitStopped, away, filterOpen, values, tick, apply, coreOnly, grade, rtbTable, packs, looksPage, lookGroup, lookGroups, part, opAdd, opShown, bookOne: book, q, read, press, tap, swipe, tapTwice, hold },
    with: async (fn) => { try { return await fn(); } finally { done(); } },
    async run(id, step, more) {
      mode = String(more?.mode || ""); const b = bugOf(id); if (!b || !CHECKS[id]) throw oops(`there is no check called "${id}"`);
      let k = 0; const S = (fn) => step(b.steps[k++] || `step ${k}`, async () => { const r = await fn(); return typeof r === "string" ? { note: r } : r || {}; });
      try { await CHECKS[id](S); if (k !== b.steps.length) throw new Error(`${id}: ${k} steps ran, its list has ${b.steps.length}`); } finally { done(); }
    },
  };
}
