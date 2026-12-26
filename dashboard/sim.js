// Runs QServe test cases on the real QArt App Simulator, inside this page.
// The simulator is served from this site (/debug-app, with /api proxied to the
// QArt debug server - see vercel.json), so the page can tap its buttons directly.
// Same steps, in the same order, as ci/sim/run_sim.py.

export class StepFailed extends Error {}
// something this portal's client settings switch off (a report that is not in the list): there is nothing to check, which is said
// as a warning - the step does not fail and the test goes on
export class NotHere extends StepFailed { constructor(m) { super(m); this.nothere = true; } }
export const noReport = (name, shown) => new NotHere(`⚠ the ${window.__qPortal === "qa" ? "QA" : "debug"} app has no "${name}" report (the client settings hide it) - nothing to check here. It shows: ${(shown || []).join(", ") || "none"}`);
import { tsleep as wsleep, orStop } from "./wtimer.js";
import { TS_BLOCKS, tsNames, isTs } from "./tradeshow-steps.js";
import { BUG_BLOCKS, bugNames, isBug } from "./bug-steps.js";
const sleep = (ms) => wsleep(ms);   // keeps its pace in a background tab
const APP_VERSION_API = 809023;
// QArt server calls from the dashboard go to this tab's portal: /api = debug, /qa/api = QA (vercel.json)
const apiBase = () => (typeof window !== "undefined" && window.__qPortal === "qa" ? "/qa" : "");
const API_LINE = /(GET|POST)\s+(\/api\/[^\s?]+)\S*\s+([A-Z][A-Z0-9-]*)\s+(\d{3}\b|ERR|…)(?:\s+(\d+)\s*ms)?/;   // tag may end in a retailer code (CONFIRM-77710); status (ERR = network error, … = no answer yet); time

// ---------- QArt API (read what reached the server) ----------
async function api(path, opts = {}) {
  const r = await orStop(fetch(apiBase() + "/api/" + path, opts));
  if (!r.ok) throw new Error(`${path} → ${r.status}`);
  return r.headers.get("content-type")?.includes("json") ? r.json() : r.text();
}
const units = (i) => (i.SizeWiseRatios || []).reduce((a, s) => a + (+s.Ratio || 0), 0)
  * (i.OfferMonthWiseSets || []).reduce((a, m) => a + (+m.Sets || 0), 0);
// Post-venue orders in Live Orders: the portal multiplies each option's pieces by the pieces in its offer months (the
// app saves the month's pieces in the "Sets" field), so an option of 3 pcs is counted as 3 x 3 = 9. Said in words here.
export async function liveOrdersNote(code, password, live, server) {
  if (live == null || server == null || live === server) return "";
  let lines = []; try { lines = (await snapshot(code, password)).lines || []; } catch { /* no detail */ }
  const sq = lines.reduce((a, l) => a + l.units * l.units, 0);
  return lines.length && sq === live
    ? ` · ⚠ PORTAL BUG: Live Orders shows ${live} pcs, not ${server} - it multiplies each option's pieces by its month total (e.g. ${lines[0].units} pcs counted as ${lines[0].units}×${lines[0].units} = ${lines[0].units ** 2}). The app and the server order are right`
    : ` · ⚠ Live Orders shows ${live} pcs, the server order has ${server}`;
}
// after an Order Module upload "Live Orders in Application" keeps the pieces from before it, while Retailer Status and the
// server's order hold the new ones (seen on QA): said, not failed
export const omLiveNote = (st, code, live, server) => (st.omQty && st.omQty.code === code && live != null && live !== server
  ? ` · ⚠ Live Orders shows ${live} pcs, not ${server}: it does not follow an Order Module upload (Retailer Status and the server's order do)` : "");
// the client's own names for fields and reports (QA calls Brand "Mens/Womens", MRP "MSRP" ...), from the login answer
function keepConfig(j) {
  const c = (j && j.Config) || {}; if (c.CustomHeaders) window.__qHeaders = c.CustomHeaders;
  const g = (c.ConfigRatings || []).map((r) => r && String(r.Rating || "").trim()).filter(Boolean); if (g.length) window.__qGrades = g;
}
export async function snapshot(code, password) {
  // each portal accepts its own app versions (debug 809023, QA "between 810002 and 810010"): when the server names the
  // range it accepts, ask again with its lowest version
  let ver = APP_VERSION_API;
  const mk = () => JSON.stringify({ RetailerCode: code, Password: password, DeviceTime: Date.now(), DeviceId: "DASHBOARD-CHECK", AppVersion: ver });
  let body = mk();
  let r = await fetch(apiBase() + "/api/Login/Login", { method: "POST", headers: { "Content-Type": "application/json" }, body });
  if (r.status === 400) {
    const t = await r.clone().text().catch(() => "");
    const m = t.match(/version between (\d+) and (\d+)/i);
    if (m) { ver = +m[1]; body = mk(); r = await fetch(apiBase() + "/api/Login/Login", { method: "POST", headers: { "Content-Type": "application/json" }, body }); }
  }
  if (!r.ok) {
    const msg = await r.text().catch(() => "");
    // an order confirmed at the venue and opened again (Open Portal), or already submitted post venue, is "locked":
    // the app reads it with Login_2, which gives the order as pieces per size and offer month
    if (!/order has been locked/i.test(msg)) throw new Error(`Login/Login → ${r.status}${msg ? ": " + msg.replace(/[{}"]/g, "").replace(/^Message:/, "").slice(0, 120) : ""}`);
    const r2 = await fetch(apiBase() + "/api/Login/Login_2", { method: "POST", headers: { "Content-Type": "application/json" }, body });
    if (!r2.ok) throw new Error(`order is locked (Open Portal) and Login_2 → ${r2.status}`);
    try {
      const j = await r2.json(); keepConfig(j);
      const rows = (j.PastOrders || []).filter((o) => o && o.Option);
      const pcs = (o) => Object.values(o.SizeWiseQuantities || {}).reduce((a, v) => a + (+v || 0), 0);
      const by = {};
      for (const o of rows) by[o.Option] = (by[o.Option] || 0) + pcs(o);
      const lines = Object.entries(by).filter(([, u]) => u > 0).map(([option, units]) => ({ option, units }));
      return { items: lines.length, units: lines.reduce((a, l) => a + l.units, 0), lines, open_portal: true };
    } finally {
      fetch(apiBase() + "/api/Login/Logout?retailerCode=" + encodeURIComponent(code), { method: "POST" }).catch(() => {});
    }
  }
  keepConfig(await r.clone().json().catch(() => null));
  try {
    const d = await api("Login/GetPastOrders?retailerCode=" + encodeURIComponent(code));
    const items = (d.PastOrders || []).filter((i) => i.Deleted !== true);
    return { items: items.length, units: items.reduce((a, i) => a + units(i), 0), lines: items.map((i) => ({ option: i.Option, units: units(i) })) };
  } finally {
    fetch(apiBase() + "/api/Login/Logout?retailerCode=" + encodeURIComponent(code), { method: "POST" }).catch(() => {});
  }
}

// The order as the server holds it, line by line: option, grade, size ratios, sets (read with the retailer's own login)
export async function serverOrder(code, password) {
  let ver = APP_VERSION_API, r;
  const ask = () => fetch(apiBase() + "/api/Login/Login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ RetailerCode: code, Password: password, DeviceTime: Date.now(), DeviceId: "DASHBOARD-CHECK", AppVersion: ver }) });
  r = await ask();
  if (r.status === 400) { const m = (await r.clone().text().catch(() => "")).match(/version between (\d+) and (\d+)/i); if (m) { ver = +m[1]; r = await ask(); } }
  if (!r.ok) throw new Error(`Login/Login → ${r.status}`);
  try {
    const d = await api("Login/GetPastOrders?retailerCode=" + encodeURIComponent(code));
    return (d.PastOrders || []).filter((i) => i.Deleted !== true).map((i) => ({ option: i.Option, rating: i.Rating || "", sets: (i.OfferMonthWiseSets || []).reduce((a, m) => a + (+m.Sets || 0), 0),
      sizes: Object.fromEntries((i.SizeWiseRatios || []).map((x) => [String(x.Size), +x.Ratio || 0])) }));
  } finally { fetch(apiBase() + "/api/Login/Logout?retailerCode=" + encodeURIComponent(code), { method: "POST" }).catch(() => {}); }
}
// last year's sales and targets as the app gets them at its login. For the tablet, whose own login cannot be watched: asked for before
// the app logs in, so the app's session stays the newest one
export async function serverTargets(code, password) {
  let ver = APP_VERSION_API, r;
  const ask = () => fetch(apiBase() + "/api/Login/Login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ RetailerCode: code, Password: password, DeviceTime: Date.now(), DeviceId: "DASHBOARD-CHECK", AppVersion: ver }) });
  r = await ask();
  if (r.status === 400) { const m = (await r.clone().text().catch(() => "")).match(/version between (\d+) and (\d+)/i); if (m) { ver = +m[1]; r = await ask(); } }
  if (!r.ok) throw new Error(`Login/Login → ${r.status}`);
  try { const j = await r.json(); return { targets: j.Targets || [], targetAt: j.Config?.ShowTargetReportAt || "" }; }
  finally { await fetch(apiBase() + "/api/Login/Logout?retailerCode=" + encodeURIComponent(code), { method: "POST" }).catch(() => {}); }
}
// "Portal: NSM wise RTB Dump has this retailer's lines". want: { option: { grade, ratios: { size: n }, sets } }
export async function rtbDumpCheck(code, password, want, since, wait) {
  const opts = Object.entries(want); let r = null, none = "";
  // a portal that has never made this file needs a while for the first one: keep looking for 4 minutes
  for (let i = 0; i < 10; i++) {
    try { r = await portalAdmin("rtb_dump", { retailer: code, since }); break; }
    catch (e) { if (!/No NSM wise RTB Dump/i.test(e.message)) throw e; none = e.message; await wait(15000); }
  }
  const problems = [];
  if (r) {
    for (const [opt, x] of opts) {
      const mine = r.rows.filter((y) => y.option === opt); if (!mine.length) { problems.push(`${opt} not in the dump`); continue; }
      for (const [sz, ratio] of Object.entries(x.ratios)) {
        const row = mine.find((y) => y.size === sz); if (!row) { if (ratio) problems.push(`${opt} ${sz} missing`); continue; }
        if (row.ratio !== ratio || row.rating !== x.grade || row.sets !== x.sets || row.quantity !== ratio * x.sets) problems.push(`${opt} ${sz}: dump ${row.ratio}/${row.rating}/${row.sets}/${row.quantity}, app ${ratio}/${x.grade}/${x.sets}/${ratio * x.sets}`);
      }
    }
    if (!problems.length) return { rows: r.count, note: `NSM wise RTB Dump (${r.requested ? "requested now" : "latest"}, ${r.dump_at}): all ${opts.length} options, every size with the same ratio, grade, sets` };
    if (r.fresh) throw new StepFailed(`NSM wise RTB Dump (${r.dump_at}): ${problems.length} problem(s) - ${problems.slice(0, 5).join(" · ")}`);
  }
  // no dump of this booking to be had (the portal makes one an hour, or none at all): the server's own order says the same
  const lines = await serverOrder(code, password), bad = [];
  for (const [opt, x] of opts) {
    const l = lines.find((y) => y.option === opt); if (!l) { bad.push(`${opt} is not on the server`); continue; }
    if (l.rating && l.rating !== x.grade) bad.push(`${opt}: grade ${l.rating}, the app booked ${x.grade}`);
    if (l.sets !== x.sets) bad.push(`${opt}: ${l.sets} set(s), the app booked ${x.sets}`);
    for (const [sz, ratio] of Object.entries(x.ratios)) if ((l.sizes[sz] || 0) !== ratio) bad.push(`${opt} ${sz}: ratio ${l.sizes[sz] || 0}, the app booked ${ratio}`);
  }
  if (bad.length) throw new StepFailed(`the server's order for ${code}: ${bad.length} difference(s) - ${bad.slice(0, 4).join(" · ")}`);
  const why = r ? `the portal's RTB dump is from ${r.dump_at}, before this booking (one request an hour, next at ${r.next_request_at})` : `the portal accepted the RTB dump request but made no file in 4 minutes ("${none}")`;
  return { warning: true, rows: lines.length, note: `⚠ ${why} - checked the server's order instead: all ${opts.length} options, every size with the same ratio, grade and sets` };
}

// ---------- driver: real taps on the simulator ----------
export function driver(frame, { appVersion = "" } = {}) {
  const D = () => frame.contentDocument;
  const visible = (el) => !!el && el.getClientRects().length > 0;
  const all = (sel) => [...(D()?.querySelectorAll(sel) || [])];
  const one = (sel) => all(sel).find(visible) || all(sel)[0] || null;
  const byText = (tag, text) => all(tag).find((e) => visible(e) && e.innerText.includes(text)) || null;
  const screenText = () => D()?.querySelector("#screen")?.innerText || "";
  const log = () => all("#logList > div").map((d) => d.innerText.trim());
  // The simulator uses browser pop-ups (confirm/alert). A real pop-up would freeze this whole page,
  // so answer them "no" automatically and remember what they said.
  const dialogs = [];
  function guardDialogs() {
    try {
      const W = frame.contentWindow;
      if (!W || W.__qsDialogs) return;
      W.__qsDialogs = true;
      W.confirm = (m) => { dialogs.push(String(m)); return false; };
      W.alert = (m) => { dialogs.push(String(m)); };
      W.prompt = (m) => { dialogs.push(String(m)); return null; };
    } catch { /* not loaded yet */ }
  }

  async function waitFor(find, ms, what) {
    // time the computer was busy with other tabs does not count towards the limit
    for (let left = ms; left > 0;) { const el = find(); if (el) return el; const t = performance.now(); await sleep(200); left -= Math.min(performance.now() - t, 300); }
    const el = find(); if (el) return el;
    throw new StepFailed(`${what} did not appear within ${Math.round(ms / 1000)}s`);
  }
  const waitSel = (sel, ms = 15000) => waitFor(() => { const e = one(sel); return visible(e) ? e : null; }, ms, sel);
  async function click(sel, ms = 15000) { guardDialogs(); (await waitSel(sel, ms)).click(); await sleep(120); }
  function fill(sel, v) {
    const el = one(sel); if (!el) throw new StepFailed(`${sel} not found`);
    el.focus(); el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  async function waitLog(needle, s = 45) {
    return waitFor(() => log().find((l) => l.includes(needle)) || null, s * 1000, `"${needle}" in the API log`);
  }

  // start the simulator page; it counts as started only when all the app screens that come with it have run
  async function load() {
    for (let k = 0; ; k++) {
      let why = "";
      await new Promise((res) => {
        const t = setTimeout(() => { why = "it did not load"; res(); }, 90000);
        frame.onload = () => { clearTimeout(t); res(); };
        frame.src = (window.__qPortal === "qa" ? "/debug-app-qa" : "/debug-app-d") + "?t=" + Date.now();
      });
      if (!why) {
        guardDialogs();
        const W = () => frame.contentWindow;
        const ok = await waitFor(() => (W().__qready && !W().__qmissing) || (W().__qmissing ? "missing" : null), 30000, "the app screens").catch(() => null);
        if (ok === true) return;
        why = W().__qmissing ? `${W().__qmissing} did not load` : "the app screens did not load";
      }
      if (k >= 3) throw new StepFailed(`the simulator did not start: ${why}`);
      await sleep(3000);
    }
  }

  async function login(code, pw) {
    if (!one("#inCode")) await load();
    await waitSel("#inCode", 30000);
    // the simulator redraws the form once the app version arrives; type after that
    await waitFor(() => (log()[0] || "").includes("App version resolved") || null, 30000, "app version check");
    await sleep(500);
    if (appVersion) fill("#appVer", appVersion);
    fill("#inCode", code); fill("#inPass", pw);
    if (one("#inCode").value !== code) throw new StepFailed("retailer code did not stay in the login form");
    const catalogBefore = log().filter((l) => l.includes("Catalog ready")).length;
    (await waitFor(() => byText("button", "Login"), 10000, "Login button")).click();
    const homeShown = () => { try { const S0 = frame.contentWindow.eval("S"); return !!(S0.session && S0.screen !== "login"); } catch { return false; } };
    try { await waitFor(() => screenText().includes("Session #") || homeShown() || null, 45000, "home screen"); }
    catch { const last = log().find((l) => l.replace(/\s+/g, " ").includes("/api/Login/Login")) || ""; throw new StepFailed("login did not complete; server said: " + last.replace(/\s+/g, " ").slice(0, 160)); }
    // opening screens before the catalogue is ready bounces back to Home
    await waitFor(() => log().filter((l) => l.includes("Catalog ready")).length > catalogBefore || null, 60000, "catalogue");
    return frame.contentWindow.eval("S").session?.RetailerName || screenText().split("\n")[0];
  }

  async function cartTotals() {
    const nav = `.nav-it[onclick="go('cart')"]`;
    // pages pushed on top (booking page, detailed cart) have no bottom bar - go back to the tabs first
    if (!all(nav).some(visible)) { frame.contentWindow.go?.("cart"); await sleep(400); }
    await click(nav); await sleep(1500);
    const t = screenText().replace(/\n/g, " ");
    const m = t.match(/Total Qty:\s*(\d+)[\s|]*(?:Total Amt:\s*₹?\s*([\d,]+))?/);
    return m ? { qty: +m[1], amount: m[2] ? +m[2].replace(/,/g, "") : 0 } : { qty: 0, amount: 0 };
  }
  // the first category of the cart: its option list (a folded brand is opened first)
  async function openCartTable() {
    if (!all(".qa-tbl td.lk").some(visible)) { const h = all(".qa-chead").find(visible); if (h) { h.click(); await sleep(300); } }
    await click(".qa-tbl td.lk"); await sleep(300);
  }
  // the product grid: its search box, the option codes of the products shown, and the way back to it from a product
  const searchBox = () => one(".searchrow input") || one("input[placeholder^='Search']");
  const optionsShown = () => all("[onclick^='openDetail(']").filter(visible).map((e) => (e.getAttribute("onclick").match(/openDetail\('(.+)'\)/)?.[1] || "").replace(/\\'/g, "'"));
  async function searchFor(text) {
    const el = await waitFor(() => { const x = searchBox(); return visible(x) ? x : null; }, 10000, "the product search box");
    el.focus(); el.value = text;
    el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(1500);
  }
  async function backToProducts() {
    for (let i = 0; i < 6 && !optionsShown().length; i++) {
      const b = [one("#qaBack"), one(`[onclick="go('products')"]`)].find(visible);
      if (b) b.click(); else frame.contentWindow.go?.("products");
      await sleep(500);
    }
    await waitSel("[onclick^='openDetail(']", 15000);
  }
  // the brand chips of the grid: only this brand's products may show ("" = every brand)
  async function chipBrand(brand) {
    await backToProducts();
    await click(`[onclick="setBrand('${brand}')"]`); await sleep(1200);
    const shown = await waitFor(() => { const l = optionsShown(); return l.length ? l : null; }, 15000, `products under '${brand || "All"}'`);
    let P = {}; try { P = frame.contentWindow.eval("S").prodByOption || {}; } catch { /* no data */ }
    const wrong = brand ? shown.filter((o) => P[o] && P[o].Brand !== brand) : [];
    if (wrong.length) throw new StepFailed(`${wrong.length} product(s) under '${brand}' belong to another brand (e.g. ${wrong[0]}: ${P[wrong[0]].Brand})`);
    return shown.length;
  }
  // open the first cart line's option page (app: category row -> option link; old screen: brand group -> Edit)
  async function openCartLine(option) {
    if (!visible(one(".qa-ctiles"))) await cartTotals();
    if (one(".qa-ctiles")) {
      if (!option) { await openCartTable(); await click(".qa-dtbl .qa-link"); await waitSheet(); return; }
      // the option is in one of the cart's categories: open them one by one until its row shows
      for (let k = 0; k < 12; k++) { const h = all(".qa-ctile:not(.open) .qa-chead").find(visible); if (!h) break; h.click(); await sleep(250); }
      const n = all(".qa-tbl td.lk").filter(visible).length;
      for (let i = 0; i < Math.max(1, n); i++) {
        const c = all(".qa-tbl td.lk").filter(visible)[i]; if (!c) break;
        c.click(); await sleep(350);
        const row = all(".qa-dtbl .qa-link").find((x) => x.innerText.trim().startsWith(option) || (x.getAttribute("onclick") || "").includes(`'${option}'`));
        if (row) { row.click(); await waitSheet(); return; }
        const b = one("#qaBack"); if (b) { b.click(); await sleep(300); } else await cartTotals();
      }
      throw new StepFailed(`${option} is not in the cart's lists`);
    }
    await expandCartGroups(); await click(option ? `#screen [onclick^="openDetail('${option}"]` : "#screen [onclick^='openDetail(']"); await waitSheet();
  }
  async function removeFirstCartLine() {
    if (!visible(one(".qa-ctiles"))) await cartTotals();
    if (one(".qa-ctiles")) {
      await openCartTable();
      const del = one(".qa-del"); const opt = del?.getAttribute("data-option");
      await click(".qa-del"); await sleep(500);
      await click("#qaBack"); await sleep(300); return opt;
    }
    await expandCartGroups(); await click("[onclick^='removeFromCart(']"); await sleep(800); return null;
  }
  async function expandCartGroups() {
    for (const g of all("[onclick^='toggleBrandGrp(']")) {
      for (let i = 0; i < 2; i++) {
        if (all("[onclick^='removeFromCart(']").some(visible)) return;
        g.click(); await sleep(300);
      }
    }
  }
  // Real user: nobody taps "Sync now". The app sends lines by itself (auto-sync every 3 min, and a final save at
  // Submit). This only waits until the app has no unsent lines left - it never presses anything.
  async function syncAndWait(s = 240) {
    const W = frame.contentWindow;
    const dirty = () => (typeof W.dirtyItems === "function" ? W.dirtyItems().length : 0);
    const start = dirty(), end = Date.now() + s * 1000;
    while (Date.now() < end) {
      if (dirty() === 0) {
        const n = log().find((l) => l.includes("line(s), token"));
        return start ? `the app sent ${start} line(s) by itself` + (n ? ` · ${n.split("·").slice(1).join("·").trim()}` : "") : "nothing left to send";
      }
      await sleep(1000);
    }
    throw new StepFailed(`${dirty()} line(s) still not on the server ${s}s later - the app's own auto-sync did not send them`);
  }
  async function emptyCart() {
    if ((await cartTotals()).qty === 0) return "cart already empty";
    const W = frame.contentWindow; let removed = 0;
    // every line is marked deleted the way its trash icon does it; the page is saved and redrawn once, with the last one
    // (redrawing hundreds of lines after every single one took minutes)
    try {
      const live = (typeof W.activeCart === "function" ? W.activeCart() : []).filter((c) => !c.deleted && !c.Deleted), last = live[live.length - 1];
      for (const it of live) if (it !== last && it.option != null) { it.deleted = true; it.dirty = true; removed++; }
      if (last) { W.removeFromCart(last.option ?? last.Option ?? last.code); removed++; }
    } catch { /* fall back to the Remove buttons */ }
    await sleep(800);
    for (let i = 0; i < 20; i++) {
      if ((await cartTotals()).qty === 0) break;
      if (one(".qa-ctiles")) { await removeFirstCartLine(); removed++; continue; }
      await expandCartGroups();
      const rm = all("[onclick^='removeFromCart(']").find(visible); if (!rm) break;
      rm.click(); removed++; await sleep(600);
    }
    const left = (await cartTotals()).qty;
    if (left) throw new StepFailed(`could not empty the cart, ${left} pcs still in it`);
    // no Sync now: the removals reach the server with the app's own auto-sync or the final save at Submit
    return `removed ${removed} leftover line(s)`;
  }
  // Tests name brands Men / Women / Collection; the debug catalogue may call them "Mens", "Womens" or something else.
  // Match exact, then by prefix (Men -> Mens), and for Collection fall back to the biggest other brand.
  // "Men" / "Women" / "Collection" -> this catalogue's real brand. cat = { products } when the app hasn't loaded one yet
  function brandName(want, cat) {
    if (!want || want === "Any" || want === "All") return want;
    let S0 = null; try { S0 = frame.contentWindow.eval("S"); } catch { /* not loaded */ }
    if (cat?.products) S0 = { products: cat.products, brands: [...new Set(cat.products.map((p) => p.Brand))] };
    const list = (S0?.brands || []).filter(Boolean);
    if (!list.length) return want;
    const w = String(want).toLowerCase();
    const hit = list.find((b) => b.toLowerCase() === w) || list.find((b) => b.toLowerCase().startsWith(w) || w.startsWith(b.toLowerCase()));
    if (hit) return hit;
    const taken = ["men", "women"].map((x) => list.find((b) => b.toLowerCase().startsWith(x))).filter(Boolean);
    const count = (b) => (S0.products || []).filter((p) => p.Brand === b && !p.Deactivated).length;
    return list.filter((b) => !taken.includes(b)).sort((a, b) => count(b) - count(a))[0] || want;
  }
  async function openBrand(brand = "Men") {
    await click(`.nav-it[onclick="go('catalogue')"]`);
    await sleep(300);
    brand = brandName(brand);
    await click(`[onclick="openBrand('${brand}')"]`, 30000);
    await waitSel("[onclick^='openDetail(']", 45000);
  }
  const productCount = () => all("[onclick^='openDetail(']").filter(visible).length;
  const appSheet = () => !!one("#qaAdd");
  const waitSheet = () => waitFor(() => (one("#qaAdd") && visible(one("#qaAdd"))) || one("[onclick='commitDraft()']") || null, 15000, "the booking page");
  async function openProduct(i = 0) {
    const items = all("[onclick^='openDetail(']").filter(visible);
    const it = items[i]; if (!it) throw new StepFailed(`product ${i + 1} not in the list`);
    const label = it.innerText.split("\n")[0]; it.click();
    await waitSheet(); return label;
  }
  // Type the ratio into the first N size boxes and empty the rest (the app pre-fills sizes from the last booking
  // of the same brand + category - a tester clears those). Switches Double/Triple Digit when a ratio needs it.
  async function fillSizes(ratios) {
    const W = frame.contentWindow;
    if (!appSheet()) {      // old screen: + buttons
      const plus = all("[onclick^='bump('][onclick$=',1)']").filter(visible); const out = [];
      for (const [i, n] of ratios.entries()) {
        const btn = plus[i]; if (!btn) break;
        for (let k = 0; k < n; k++) { btn.click(); await sleep(15); }
        out.push({ size: btn.getAttribute("onclick").match(/bump\('([^']+)'/)[1], ratio: n });
      }
      return { sizes: out, prefilled: [] };
    }
    const digits = Math.max(1, ...ratios.map((n) => String(n).length));
    const cur = () => W.qapp.state().mode;
    if (digits === 2 && cur() !== 2) await click("#qaDouble");
    if (digits === 3 && cur() !== 3) await click("#qaTriple");
    if (digits === 1 && cur() !== 1) await click(cur() === 2 ? "#qaDouble" : "#qaTriple");
    const prefilled = W.qapp.state().prefilled || [];
    const boxes = all(".qa-size input").filter((x) => !x.disabled);
    const out = [];
    boxes.forEach((box, i) => {
      const v = i < ratios.length ? String(ratios[i]) : "";
      if (box.value !== v) fill(`.qa-size input[data-size="${box.getAttribute("data-size").replace(/"/g, '\\"')}"]`, v);
      if (v) out.push({ size: box.getAttribute("data-size"), ratio: +v });
    });
    await sleep(80);
    return { sizes: out, prefilled };
  }
  async function setSets(n) {
    if (!appSheet()) { const m = all("[onclick^='bumpMonth('][onclick$=',1)']").find(visible); if (m) for (let k = 0; k < n; k++) { m.click(); await sleep(15); } return !!m; }
    const plus = all(".qa-mplus").find(visible); if (!plus) return false;
    for (let k = 0; k < n; k++) { plus.click(); await sleep(20); }
    return true;
  }
  const sheetTotal = () => appSheet() ? +(one("#qaTotal")?.textContent || 0) : (+(screenText().match(/Total:\s*(\d+)\s*pcs/) || [])[1] || 0);
  async function setQuantities(sizeClicks, months) {
    const { sizes } = await fillSizes(sizeClicks);
    if (sizes.length < sizeClicks.length) throw new StepFailed(`size ${sizes.length + 1} not available on this product`);
    await setSets(months);
    const total = sheetTotal();
    const expected = sizeClicks.reduce((a, b) => a + b, 0) * months;
    if (total !== expected) throw new StepFailed(`booking page shows ${total} pcs, expected ${expected}`);
    const W = frame.contentWindow; const p = W.eval("S").prodByOption[W.eval("S").detailOption] || {};
    return { sizes, sets: months, pcs: total, mrp: +p.MRP || 0 };
  }
  // Add to cart, then back to the list like a tester (the app stays on the product page after saving)
  async function addToCart() {
    if (!appSheet()) { await click("[onclick='commitDraft()']"); await sleep(1200); return; }
    await click("#qaAdd"); await sleep(250);
    const dlg = one(".qa-dlg");
    if (dlg) { const t = dlg.innerText.replace(/\s+/g, " ").trim(); throw new StepFailed(`the app said: "${t.slice(0, 120)}"`); }
    await click("#qaBack"); await sleep(250);
  }
  async function sign() {
    const c = one("#sig"); const W = frame.contentWindow; const r = c.getBoundingClientRect();
    const ev = (type, x, y) => c.dispatchEvent(new W.PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", isPrimary: true,
      buttons: type === "pointerup" ? 0 : 1, clientX: r.left + x, clientY: r.top + y }));
    const y = r.height / 2;
    ev("pointerdown", 20, y);
    for (let i = 1; i <= 20; i++) { ev("pointermove", 20 + i * 10, y + (i % 2 ? 12 : -12)); await sleep(15); }
    ev("pointerup", 220, y);
  }
  async function confirmOrder(waitS = 1800) {
    if (!one("#qaCartSave") && !byText("button", "Save & Confirm")) await cartTotals();
    const mark0 = log()[0];
    if (one("#qaCartSave")) await click("#qaCartSave");
    else (await waitFor(() => byText("button", "Save & Confirm"), 15000, "Save & Confirm")).click();
    // the app saves the cart first, then shows the signature pad: wait for its real answer however long it takes
    const saved = await waitFor(() => {
      if (one("#sig")) return { ok: true };
      const pop = one(".qa-dlg");
      if (pop && visible(pop)) return { bad: `the app said: "${pop.innerText.replace(/\s+/g, " ").trim().slice(0, 160)}"` };
      const L = log(); const k = L.indexOf(mark0); const fresh = k < 0 ? L : L.slice(0, k);
      const call = fresh.find((l) => !/\bAUTO-SYNC\b/.test(l) && /POST \/api\/Order\/(Save|UpdateWithRemarks)\S*\s+\S+\s+[45]\d\d/.test(l.replace(/\s+/g, " ")));
      return call ? { bad: null, call } : null;
    }, waitS * 1000, "the signature pad after cart SAVE");
    if (!saved.ok) {
      if (saved.bad) throw new StepFailed("cart SAVE: " + saved.bad);
      let why = "";
      const row = all("#logList > div").find((r) => r.innerText.trim() === saved.call);
      try { (row?.querySelector("[onclick]") || row)?.click(); await sleep(400); } catch { /* ignore */ }
      const txt = (all("#logList > div").find((r) => r.innerText.includes(saved.call.split("\n")[0]))?.innerText || "").replace(/\s+/g, " ");
      why = (txt.match(/"Message"\s*:\s*"([^"]+)"/) || [])[1] || (txt.match(/"ExceptionMessage"\s*:\s*"([^"]+)"/) || [])[1] || "";
      const what = saved.call.split("\n")[0].replace(/\s+/g, " ").replace(/^[—\s\d:.·]+/, "").slice(0, 90);
      throw new StepFailed(`cart SAVE failed on the server: ${what}${why ? ` - server said "${why.slice(0, 160)}"` : ""} (no signature pad)`);
    }
    if (one("#confName") && one("#confName").type !== "hidden") fill("#confName", "Claude Automation");
    await sleep(300);
    await sign();
    const mark = log()[0];   // newest log line before tapping Confirm (the log is newest-first)
    if (one("#qaSubmit")) {
      await click("#qaSubmit"); await sleep(300);
      const dlg = one(".qa-dlg");
      if (dlg && /MustBuy/.test(dlg.innerText)) { all(".qa-dlg button").find((b) => /bypass/i.test(b.innerText))?.click(); }
      else if (dlg) throw new StepFailed(`the app said: "${dlg.innerText.replace(/\s+/g, " ").trim().slice(0, 120)}"`);
    } else await click("[onclick='doConfirm()']");
    // stop as soon as the app reports that its final save or the confirm failed
    // let the app save by itself, however long it takes; an error pop-up while it is loading is a bug
    const res = await waitFor(() => {
      const L = log(); const k = L.indexOf(mark); const fresh = k < 0 ? L : L.slice(0, k);
      const ok = fresh.find((l) => l.includes("ORDER CONFIRMED"));
      if (ok) return { ok };
      const pop = one(".qa-dlg");
      if (pop && visible(pop)) return { bad: "error pop-up while saving: \"" + pop.innerText.replace(/\s+/g, " ").trim().slice(0, 160) + "\"", popup: true };
      // the app's own answer decides: its final save and the confirm. A background AUTO-SYNC that fails meanwhile is
      // reported with the result, but the app carries on by itself - so the test waits for the app, however long
      const isBg = (l) => /\bAUTO-SYNC\b/.test(l);
      const call = fresh.find((l) => !isBg(l) && /(POST \/api\/Order\/(Save|ConfirmOrder|UpdateWithRemarks)|(GET|POST) \/api\/(Qstream\/ConfirmConfirmation|Order\/PostVenueSendMail))\S*\s+\S+\s+[45]\d\d/.test(l.replace(/\s+/g, " ")));
      const bad = call || fresh.find((l) => !isBg(l) && /FAILED/i.test(l));
      return bad ? { bad, call } : null;
    }, waitS * 1000, '"ORDER CONFIRMED" in the API log');
    if (res.popup) throw new StepFailed(res.bad);
    if (res.bad) {
      let why = "";
      if (res.call) {   // open the failed call in the app's API log and read the server's message
        const row = all("#logList > div").find((r) => r.innerText.trim() === res.call);
        try { (row?.querySelector("[onclick]") || row)?.click(); await sleep(400); } catch { /* ignore */ }
        const txt = (all("#logList > div").find((r) => r.innerText.includes(res.call.split("\n")[0]))?.innerText || "").replace(/\s+/g, " ");
        why = (txt.match(/"Message"\s*:\s*"([^"]+)"/) || [])[1] || "";
      }
      const what = (res.call || res.bad).split("\n")[0].replace(/\s+/g, " ").replace(/^[—\s\d:.·]+/, "").slice(0, 90);
      throw new StepFailed(`app could not confirm: ${what}${why ? ` - server said "${why.slice(0, 120)}"` : ""}`);
    }
    const line = res.ok;
    const id = line.match(/Order Id is\s*(\d+)/);
    const L2 = log(); const k2 = L2.indexOf(mark); const all2 = k2 < 0 ? L2 : L2.slice(0, k2);
    const bg = all2.filter((l) => /\bAUTO-SYNC\b/.test(l) && /\s(5\d\d|4\d\d|ERR)\b/.test(l.replace(/\s+/g, " "))).map((l) => l.replace(/\s+/g, " ").replace(/^[—\s\d:.·]+/, "").slice(0, 80));
    return { order_id: id ? id[1] : null, server_message: line.split("·").slice(1).join("·").trim(),
      ...(bg.length ? { warning: true, background_errors: bg, note: `⚠ the server rejected ${bg.length} background save(s) while the order was saving (${bg[0]}) - the app's own save and confirm went through` } : {}) };
  }
  // whatever is open on top of the product list (a pop-up, a booking page) is closed, the way Back does it
  async function backToList() {
    for (let i = 0; i < 6; i++) {
      const pop = all(".qa-dlg button").filter(visible); if (pop.length) { (pop.find((x) => /^(no|cancel|ok|close)$/i.test(x.innerText.trim())) || pop[pop.length - 1]).click(); await sleep(250); continue; }
      if (optionsShown().length && !visible(one("#qaAdd"))) return true;
      const b = one("#qaBack"); if (visible(b)) b.click(); else frame.contentWindow.go?.("products");
      await sleep(400);
    }
    return optionsShown().length > 0;
  }
  // Open one option, fill it and add it to the cart; proof = the app's own cart holds it. Tried twice before giving up.
  // Returns { pcs } or { why }.
  async function bookOption(opt, open, ratios, sets) {
    const W = () => frame.contentWindow; let why = "";
    for (let k = 0; k < 2; k++) {
      try {
        const card = open(); if (!card) throw new StepFailed("its tile is gone");
        card.click(); await waitSheet();
        const { sizes } = await fillSizes(ratios); if (!sizes.length) return { why: "every size is switched off" };
        const hasMonth = await setSets(sets), clicks = sizes.reduce((a, x) => a + x.ratio, 0), want = clicks * (hasMonth ? sets : 1);
        let shown = sheetTotal(); for (let i = 0; i < 6 && shown && shown !== want; i++) { await sleep(100); shown = sheetTotal(); }
        if (shown && shown !== want) throw new StepFailed(`the booking page shows ${shown} pcs, expected ${want}`);
        const add = one("#qaAdd") || one("[onclick='commitDraft()']"); if (!add) throw new StepFailed("the booking page closed by itself");
        add.click(); await sleep(150);
        const dlg = all(".qa-dlg").find(visible); if (dlg) throw new StepFailed(`the app said "${dlg.innerText.replace(/\s+/g, " ").trim().slice(0, 100)}"`);
        await backToList();
        for (let i = 0; i < 10; i++) { if (!W().findCart || W().findCart(opt)) return { pcs: shown || want }; await sleep(100); }
        throw new StepFailed("Add to cart did not put it in the cart");
      } catch (e) { why = String(e.message || e).slice(0, 140); await backToList(); }
    }
    return { why };
  }
  // the product cards; the list loads more when its button is tapped
  const cardList = () => all("[onclick^='openDetail(']").filter(visible);
  const codeOf = (card) => (card.getAttribute("onclick").match(/openDetail\('(.+)'\)/)?.[1] || "").replace(/\\'/g, "'");
  async function cardAt(i) {
    let list = cardList();
    for (let k = 0; k < 400 && list.length <= i; k++) { const more = one(".loadmore"); if (!more || !visible(more)) break; const n = list.length; more.click(); for (let w = 0; w < 20 && cardList().length <= n; w++) await sleep(60); list = cardList(); if (list.length <= n) break; }
    return list[i] || null;
  }
  // Book `want` options of one brand, 1 pc each, in the list's own order. An option that can't be booked is passed over.
  async function bookOptions(brand, want, say) {
    await openBrand(brand);
    brand = brandName(brand);
    const W = frame.contentWindow, available = (W.visibleProducts?.() || []).filter((p) => p.Brand === brand).length;
    let booked = 0, bad = 0; const missed = [];
    for (let i = 0; booked < want; i++) {
      const card = await cardAt(i); if (!card) break;
      const opt = codeOf(card); if (W.findCart?.(opt)) continue;
      const r = await bookOption(opt, () => cardList().find((c) => codeOf(c) === opt), [1], 1);
      if (r.pcs) { booked++; bad = 0; if (say && booked % 5 === 0) say(`${booked} of ${want} options booked`); }
      else { missed.push(`${opt} (${r.why})`); if (++bad >= 12) throw new StepFailed(`12 options in a row could not be booked - last: ${missed.slice(-3).join("; ")}`); }
    }
    if (!booked) throw new StepFailed(`no ${brand} option could be booked${missed.length ? `: ${missed.slice(-2).join("; ")}` : ""}`);
    const w = [booked < want ? `only ${booked} ${brand} options could be booked - all there are` : "", missed.length ? `${missed.length} passed over: ${missed.slice(0, 4).join("; ")}` : ""].filter(Boolean);
    return { brand, booked, available, ...(w.length ? { warning: true, note: `⚠ ${w.join(" · ")}` } : {}) };
  }

  // After Submit: "Booking has been submitted successfully" -> tap Logout -> login screen. Any pop-up = bug.
  const waitLoggedOut = async () => {
    const btn = await waitFor(() => one("#inCode") || one("#qaLogout"), 1800000, '"Booking has been submitted successfully" with its Logout button');
    if (btn.id !== "qaLogout") return "back on the login screen";
    if (!screenText().includes("submitted successfully")) throw new StepFailed("no \"Booking has been submitted successfully\" screen");
    const mark = log()[0], t0 = Date.now();
    btn.click();
    await waitFor(() => {
      const pop = one(".qa-dlg");
      if (pop && visible(pop)) throw new StepFailed("error pop-up while logging out: \"" + pop.innerText.replace(/\s+/g, " ").trim().slice(0, 160) + "\"");
      return one("#inCode") || null;
    }, 1800000, "the login screen after Logout");
    const L = log(); const k = L.indexOf(mark); const fresh = k < 0 ? L : L.slice(0, k);
    const ms = (fresh.find((l) => l.includes("Logout finished in")) || "").match(/(\d+) ms/);
    return `Booking has been submitted successfully → tapped Logout → login screen (${ms ? ms[1] + " ms" : Math.round((Date.now() - t0)) + " ms"})`;
  };
  // Real user: the app's only Logout is on the screen after Submit. With something in the cart that means
  // cart SAVE -> sign -> Submit -> wait -> Logout. With an empty cart there is no Logout: the app is closed.
  async function logout() {
    guardDialogs();
    const W = frame.contentWindow;
    const lines = (W.activeCart?.() || []).length;
    // the app has no Logout before an order is submitted: an emptied cart is submitted too (0 pcs), which is also how the
    // server hears that the options were deleted
    const r = await confirmOrder();
    const out = await waitLoggedOut();
    return { ...r, lines, note: `${lines ? `${lines} option(s) in the cart` : "empty cart (0 pcs)"}: SAVE → sign → Submit → ${out}` };
  }

  function apiCalls() {
    return log().slice().reverse().map((l) => l.replace(/\s+/g, " ").match(API_LINE))
      .filter(Boolean).map((m) => ({ method: m[1], path: m[2], result: m[3], status: /^\d/.test(m[4]) ? +m[4] : 0, ...(m[4] === "…" ? { pending: true } : m[4] === "ERR" ? { error: true } : {}), ...(m[5] ? { ms: +m[5] } : {}) }));
  }
  return { D, all, one, visible, screenText, log, sleep, click, fill, login, cartTotals, expandCartGroups, syncAndWait,
    emptyCart, bookOption, cardAt, cardList, codeOf, backToList, openBrand, brandName, searchFor, optionsShown, backToProducts, chipBrand, bookOptions, openCartLine, removeFirstCartLine, fillSizes, setSets, sheetTotal, waitSheet, productCount, openProduct, setQuantities, addToCart, confirmOrder, waitLoggedOut, logout,
    load, waitSel, waitFor, sign, apiCalls, guardDialogs, dialogs };
}

// ---------- test cases (step order must match test_cases.step_names) ----------
export const TESTS = {
  async bulk_booking(step, d, code, pw, facts, say) {
    const PER_BRAND = 200;
    await step("Log in", () => d.login(code, pw));
    await step("Start from an empty cart", () => d.emptyCart());
    const brands = ["Men", "Women", "Collection"];
    let total = 0;
    for (const b of brands) {
      const r = await step(`Book ${PER_BRAND} options - ${b}`, () => d.bookOptions(b, PER_BRAND, say));
      total += r.booked;
    }
    await step("Cart shows every booked option", async () => {
      const t = await d.cartTotals();
      const lines = (d.D().defaultView.activeCart?.() || []).length;
      if (t.qty !== total || (lines && lines !== total)) throw new StepFailed(`cart shows ${t.qty} pcs / ${lines} lines, expected ${total}`);
      return { lines, ...t };
    });
    Object.assign(facts, await step("Save, sign and confirm the order", () => d.confirmOrder()));
    await step("App logs out after confirming", () => d.waitLoggedOut());
  },

  async login_logout(step, d, code, pw, facts) {
    await step("Log in", () => d.login(code, pw));
    await step("Start from an empty cart", () => d.emptyCart());
    await step("Open catalogue - Men", () => d.openBrand("Men"));
    await step("Open first product", () => d.openProduct(0));
    const q = await step("Set sizes and sets", () => d.setQuantities([2, 2], 3));
    await step("Add to cart", () => d.addToCart());
    await step("Cart totals are correct", async () => {
      const t = await d.cartTotals();
      if (t.qty !== q.pcs || t.amount !== q.pcs * q.mrp) throw new StepFailed(`cart shows ${t.qty} pcs / ₹${t.amount}, expected ${q.pcs} pcs / ₹${q.pcs * q.mrp}`);
      return t;
    });
    Object.assign(facts, await step("Save, sign and confirm the order", () => d.confirmOrder()));
    await step("App logs out after confirming", () => d.waitLoggedOut());
  },

  async catalogue_order(step, d, code, pw, facts) {
    await step("Log in", () => d.login(code, pw));
    await step("Start from an empty cart", () => d.emptyCart());
    await step("Open catalogue - Men", () => d.openBrand("Men"));
    await step("Open product 1", () => d.openProduct(0));
    const a = await step("Book product 1", () => d.setQuantities([1, 1], 2));
    await step("Add product 1 to cart", () => d.addToCart());
    await step("Open catalogue - Women", () => d.openBrand("Women"));
    await step("Open product 2", () => d.openProduct(0));
    const b = await step("Book product 2", () => d.setQuantities([2], 2));
    await step("Add product 2 to cart", () => d.addToCart());
    await step("Cart totals add up across both products", async () => {
      const t = await d.cartTotals(); const qty = a.pcs + b.pcs, amt = a.pcs * a.mrp + b.pcs * b.mrp;
      if (t.qty !== qty || t.amount !== amt) throw new StepFailed(`cart shows ${t.qty} pcs / ₹${t.amount}, expected ${qty} pcs / ₹${amt}`);
      return t;
    });
    Object.assign(facts, await step("Save, sign and confirm the order", () => d.confirmOrder()));
    await step("App logs out after confirming", () => d.waitLoggedOut());
  },

  async size_edit(step, d, code, pw, facts) {
    await step("Log in", () => d.login(code, pw));
    await step("Start from an empty cart", () => d.emptyCart());
    await step("Open catalogue - Men", () => d.openBrand("Men"));
    await step("Open first product", () => d.openProduct(0));
    await step("Book 2 of the first size", () => d.setQuantities([2], 1));
    await step("Add to cart", () => d.addToCart());
    const before = await step("Cart shows 2 pcs", () => d.cartTotals());
    await step("Edit sizes in the cart (+2 on another size)", async () => {
      await d.openCartLine();
      const cur = d.all(".qa-size input").filter((x) => !x.disabled).map((x) => +x.value || 0);
      if (cur.length) {
        if (cur.length < 2) throw new StepFailed("this product has only one size");
        cur[1] += 2; await d.fillSizes(cur);
      } else {
        const plus = d.all("[onclick^='bump('][onclick$=',1)']").filter(d.visible);
        if (!plus[1]) throw new StepFailed("this product has only one size");
        plus[1].click(); await d.sleep(80); plus[1].click();
      }
      await d.addToCart();
    });
    await step("Cart shows the edited quantity", async () => {
      const t = await d.cartTotals();
      if (t.qty !== before.qty + 2) throw new StepFailed(`cart shows ${t.qty} pcs after edit, expected ${before.qty + 2}`);
      return t;
    });
    Object.assign(facts, await step("Save, sign and confirm the order", () => d.confirmOrder()));
    await step("App logs out after confirming", () => d.waitLoggedOut());
  },

  async product_deletion(step, d, code, pw, facts) {
    await step("Log in", () => d.login(code, pw));
    await step("Start from an empty cart", () => d.emptyCart());
    await step("Open catalogue - Men", () => d.openBrand("Men"));
    await step("Open product 1", () => d.openProduct(0));
    await step("Book 1 piece of product 1", () => d.setQuantities([1], 1));
    await step("Add product 1 to cart", () => d.addToCart());
    await step("Open product 2", () => d.openProduct(1));
    await step("Book 1 piece of product 2", () => d.setQuantities([1], 1));
    await step("Add product 2 to cart", () => d.addToCart());
    await step("Remove one product from the cart", async () => {
      await d.removeFirstCartLine();
      const t = await d.cartTotals(); if (t.qty !== 1) throw new StepFailed(`cart shows ${t.qty} pcs after removing one of 2`);
      return t;
    });
    Object.assign(facts, await step("Save, sign and confirm the order", () => d.confirmOrder()));
    await step("App logs out after confirming", () => d.waitLoggedOut());
  },

  async search_functionality(step, d, code, pw) {
    await step("Log in", () => d.login(code, pw));
    await step("Open catalogue - Men", () => d.openBrand("Men"));
    const total = await step("Product list loads", async () => d.productCount());
    const list = d.optionsShown(), term = list[3] || list[0] || "";
    await step("Search by option code shows only matching products", async () => {
      await d.searchFor(term);
      const shown = d.optionsShown();
      if (!shown.length) throw new StepFailed(`no results for '${term}'`);
      const wrong = shown.filter((x) => !x.toLowerCase().includes(term.toLowerCase()));
      if (wrong.length) throw new StepFailed(`${wrong.length} result(s) don't match '${term}', e.g. ${wrong[0]}`);
      return { term, results: shown.length, before: total };
    });
    await step("Open the found product", () => d.openProduct(0));
    await step("Clearing the search shows all products again", async () => {
      await d.backToProducts(); await d.searchFor("");
      const n = d.productCount(); if (n < total) throw new StepFailed(`clearing the search shows ${n} products, expected ${total}`);
      return n;
    });
    await step("Log out", () => d.logout());
  },

  async filter_functionality(step, d, code, pw) {
    await step("Log in", () => d.login(code, pw));
    await step("Open catalogue - Men", () => d.openBrand("Men"));
    for (const logical of ["Men", "Women", "Collection"]) {
      await step(`Filter: ${logical} shows only ${logical} products`, () => d.chipBrand(d.brandName(logical)));
    }
    await step("Filter: All shows every brand", () => d.chipBrand(""));
    await step("Log out", () => d.logout());
  },
};

// ---------- building blocks for custom test cases (made in the dashboard's test builder) ----------
export const BRANDS = ["Men", "Women", "Collection"];
const int = (min, max, def, label) => ({ type: "int", min, max, default: def, label });
const choice = (options, def, label) => ({ type: "choice", options, default: def, label });
const txt = (label, hint = "") => ({ type: "text", default: "", label, hint });
export const RETAILER_TYPES = ["Booking", "Rating", "RTB"];   // MF / MF Store / MF EBO are not tested
// report name in tests -> report id in sim-reports.js
export const APP_REPORTS = {
  "Brand": "brand", "Core Products": "core", "Target vs Booking": "target", "Booking vs Capping": "bvc",
  "SubCategory": "subCategory", "Collection": "collection", "Offer Month": "offerMonth", "Gender": "gender",
  "Fit": "fit", "Color": "color", "MRP": "mrp", "WSP": "wsp", "Size at Category": "sizeCat", "Size at Fit": "sizeFit",
  "Mood": "mood", "Must Buys": "mustBuy", "Fabric": "fabric", "AdShoot": "adShoot", "Recommended": "recommended", "QPS": "qps",
};
export const BLOCKS = {
  login: { label: "Log in", params: {} },
  empty_cart: { label: "Start from an empty cart", params: {} },
  book: { label: "Book options", params: {
    brand: { type: "brand", default: "Men", label: "brand" }, category: txt("category", "all"),
    options: int(1, 9999, 1, "options"), sizes: int(1, 6, 1, "sizes each"),
    pcs: int(1, 20, 1, "pcs per size"), sets: int(1, 20, 1, "sets") } },
  check_cart: { label: "Cart totals match what was booked", params: {} },
  cart_edit: { label: "Edit sizes in the cart", params: { options: int(1, 200, 1, "options"), add: int(1, 99, 2, "more pcs of a size") } },
  remove: { label: "Remove options from the cart", params: {
    count: int(0, 9999, 1, "options (0 = all)"), brand: { type: "brandAny", default: "Any", label: "brand" } } },
  sync: { label: "Sync (the app saves only with SAVE → Submit)", params: {} },
  confirm: { label: "Save, sign and confirm the order", params: {} },
  logout: { label: "Log out (cart SAVE → sign → Submit → Logout)", params: {} },
  search: { label: "Search by option code", params: { brand: { type: "brand", default: "Men", label: "brand" } } },
  filter: { label: "Brand filter", params: { brand: { type: "brand", default: "Women", label: "brand" } } },
  wait: { label: "Wait", params: { seconds: int(1, 600, 30, "seconds") } },
  // portal steps (done in debug.qartsolutions.com as the admin)
  create_retailer: { label: "Portal: create a new retailer", params: {
    rtype: choice(RETAILER_TYPES, "Booking", "type"), name: txt("name", "auto"), region: choice(["North", "South", "East", "West"], "North", "region") } },
  use_retailer: { label: "Use another retailer", params: { code: txt("retailer code", "login retailer") } },
  copy_order: { label: "Portal: copy order / ratings", params: {
    kind: choice(["Venue", "Venue with category", "Ratings"], "Venue", "copy"), from: txt("from", "login retailer"), to: txt("to", "this retailer"),
    brand: choice(["All", ...BRANDS], "All", "brand"), category: txt("category", "all"), multiply: int(1, 4, 1, "multiply by") } },
  report: { label: "Portal: booking report", params: {
    format: choice(["Excel", "PDF", "Email Excel", "Email PDF"], "Excel", "report"), retailer: txt("retailer", "this retailer"), email: txt("email to", "retailer's email") } },
  live_orders: { label: "Portal: check Live Orders", params: { retailer: txt("retailer", "this retailer") } },
  portal_check: { label: "Portal Live Orders match the app cart", params: {} },
  // app Reports tab (sim-reports.js, rebuilt from the app source)
  app_report: { label: "App: open a report and check it", params: { name: choice(Object.keys(APP_REPORTS), "Brand", "report") } },
  // QPS / Growth % / WSP reports (portal: Manage QPS + product master QPS Code & C1-C10 + target file + retailer Country)
  set_last_year: { label: "Portal: set last year's sales for a category (target file)", params: {
    brand: { type: "brand", default: "Collection", label: "brand" }, category: txt("category", "T-Shirt"), ly_qty: int(0, 100000, 10, "last year qty"),
    ly_value: txt("last year value", "qty × MRP"), target_qty: txt("target qty", "1.5 × last year") } },
  set_wsp_slot: { label: "Portal: set the retailer's WSP price slot (Country)", params: { slot: choice(["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9", "C10", "Default"], "C1", "slot") } },
  qps_check: { label: "App: QPS report shows the right level", params: { scheme: txt("scheme code (empty = every scheme)", ""), levels: int(-1, 10, -1, "levels reached (-1 = work it out)") } },
  qps_reach: { label: "Book enough to unlock every QPS level, checking each", params: { scheme: txt("scheme code (empty = every scheme)", "") } },
  growth_check: { label: "App: Growth % in Target vs Booking is right", params: {
    brand: { type: "brand", default: "Collection", label: "brand" }, category: txt("category", "T-Shirt"), expect: txt("growth % expected", "work it out") } },
  wsp_check: { label: "App: WSP report matches the retailer's WSP", params: { pct: int(0, 100, 0, "WSP as % of MRP (0 = don't check)") } },
  // several retailers in one app session (Add Retailers, multi_booking_size_modal.dart)
  add_retailer: { label: "App: add a new Booking retailer (Add Retailers)", params: { name: txt("name", "auto") } },
  multi_book: { label: "Book options for all retailers together", params: {
    brand: { type: "brand", default: "Men", label: "brand" },
    options: int(1, 9999, 10, "options"), sizes: int(1, 6, 2, "sizes each"),
    pcs: int(1, 20, 1, "pcs per size"), sets: int(1, 20, 1, "sets") } },
  multi_mix: { label: "Book options for all retailers, each with its own sizes, pieces and offer months", params: {
    brand: { type: "brand", default: "Men", label: "brand" }, category: txt("category", "all"), options: int(1, 9999, 15, "options") } },
  multi_check: { label: "Every retailer's cart matches what was booked", params: {} },
  multi_confirm: { label: "Submit for all retailers, then Logout", params: {} },
  multi_portal_check: { label: "Portal Live Orders match for every retailer", params: {} },
  app_edit_size: { label: "App: edit a size from the Size Wise report", params: {
    report: choice(["Size at Category", "Size at Fit"], "Size at Category", "report"), size: txt("size", "first size"),
    options: int(0, 9999, 0, "options (0 = all)"), value: int(0, 999, 1, "new ratio") } },
  // Open Portal (post-venue booking): after the order is confirmed at the venue, the ASM opens it again.
  // The next login is refused "order locked" and the app switches to the Open Portal calls (sim-openportal.js).
  open_portal: { label: "Portal: make the retailer Open Portal (ASM page → OPEN PORTAL → Agree)", params: {} },
  op_check: { label: "Open Portal: check the order status", params: { expect: choice(["Open", "Submitted"], "Open", "expected") } },
  // Order Module (QA portal only): the ASM downloads the order as Excel, types quantities and uploads it again
  order_module: { label: "Portal (QA): Order Module - type quantities in the Excel and upload it", params: {
    format: choice(["Row wise", "Column wise"], "Row wise", "Excel"), change: int(0, 9999, 3, "options of the order to change"), qty: int(0, 999, 5, "new quantity per size"),
    add: int(0, 9999, 2, "new options to add"), zero: int(0, 9999, 0, "options to set to 0"), sizes: int(1, 6, 1, "sizes on new options") } },
  // Rating and RTB retailers (8.10): a Rating retailer only grades options; an RTB retailer fills its Rating to Qty
  // Conversion table (menu) and books by grade, the grade filling the sizes
  rate: { label: "Rating retailer: rate options (grades in turn)", params: {
    brand: { type: "brand", default: "Collection", label: "brand" }, category: txt("category", "all"), options: int(1, 9999, 50, "options") } },
  rtb_config: { label: "RTB: fill Rating to Qty Conversion for categories and Save", params: {
    brand: { type: "brand", default: "Collection", label: "brand" }, categories: int(1, 20, 4, "categories") } },
  rtb_book: { label: "RTB: book options by grade (grade fills the sizes, + sets)", params: {
    options: int(1, 9999, 25, "options"), sets: int(1, 20, 1, "sets"), months: choice(["First month", "Different months"], "First month", "offer months") } },
  // Export cart (the app's menu, the icon beside the version): the app's own Excel of the order. Real app only.
  book_mix: { label: "Book options in different sizes and offer months", params: {
    brand: { type: "brand", default: "Men", label: "brand" }, category: txt("category", "all"), options: int(1, 9999, 40, "options") } },
  scan_book: { label: "Scan the QR codes of options and book them", params: { how: choice(["One by one", "Scan Multiple", "Mixed"], "One by one", "scanned"),
    options: int(1, 9999, 20, "options (9999 = all)"), brands: txt("brands", "all"), sizes: int(1, 6, 2, "sizes each"), pcs: int(1, 20, 1, "pcs per size"), sets: int(1, 20, 1, "sets") } },
  export_cart: { label: "App: Export cart (menu) and read its Excel", params: {} },
  export_check: { label: "Exported cart = the dashboard's Excel (option, size, offer month)", params: {} },
  rating_portal: { label: "Portal: the retailer's rating Excel has every rated option", params: {} },
  rtb_portal: { label: "Portal: NSM wise RTB Dump has this retailer's RTB lines", params: {} },
};

Object.assign(BLOCKS, TS_BLOCKS, BUG_BLOCKS);   // tradeshow situations and checks of known bugs (Real app only)

// Clean up a step list (from the builder or from Gemini): known blocks only, numbers kept in range.
export function normalizeSteps(steps) {
  return (Array.isArray(steps) ? steps : []).slice(0, 60).map((s) => {
    const def = BLOCKS[s?.type]; if (!def) return null;
    const out = { type: s.type };
    for (const [k, p] of Object.entries(def.params)) {
      if (p.type === "brand" || p.type === "brandAny") out[k] = BRANDS.find((b) => b.toLowerCase() === String(s[k] ?? "").toLowerCase()) || p.default;
      else if (p.type === "choice") { const w = String(s[k] ?? "").toLowerCase().replace(/[^a-z0-9]/g, ""); out[k] = p.options.find((o) => o.toLowerCase().replace(/[^a-z0-9]/g, "") === w) || p.default; }
      else if (p.type === "text") out[k] = String(s[k] ?? "").replace(/[^\w @.,/-]/g, "").trim().slice(0, 60);
      else { const n = Math.round(+s[k]); out[k] = Number.isFinite(n) ? Math.min(p.max, Math.max(p.min, n)) : p.default; }
    }
    return out;
  }).filter(Boolean);
}

const pl = (n, w) => `${n} ${n === 1 ? w : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;
// The step names one block shows in the run (confirm shows two: confirm + the app logging out).
export function blockSteps(b) {
  switch (b.type) {
    case "book": return [`Book ${pl(b.options, "option")} - ${b.brand}${b.category ? ` ${b.category}` : ""} (${pl(b.sizes, "size")} × ${b.pcs} pc, ${pl(b.sets, "set")})`];
    case "set_last_year": return [`Portal: last year ${b.brand} ${b.category} = ${b.ly_qty} pcs${b.ly_value && !/mrp/i.test(b.ly_value) ? `, ₹${b.ly_value}` : ""}`];
    case "set_wsp_slot": return [`Portal: set this retailer's WSP slot to ${b.slot}`];
    case "qps_check": return [`App: QPS report - ${b.scheme || "every scheme"} ${b.levels >= 0 ? `shows ${pl(b.levels, "level")} reached` : "shows the right level"}`];
    case "rate": return [`Rate ${pl(b.options, "option")} - ${b.brand}${b.category && !/^all$/i.test(b.category) ? ` ${b.category}` : ""} (grades in turn)`];
    case "rtb_config": return [`RTB: Rating to Qty Conversion - fill and Save ${pl(b.categories, "category")} of ${b.brand}`];
    case "rtb_book": return [`RTB: book ${pl(b.options, "option")} by grade (grade fills the sizes, ${/different/i.test(b.months || "") ? "different offer months" : `+${b.sets} set`})`];
    case "rating_portal": return ["Portal: rating Excel (Manage Retailers) has every rated option and grade"];
    case "rtb_portal": return ["Portal: Dump Downloads > NSM wise RTB Dump has this retailer's lines"];
    case "book_mix": return [`Book ${pl(b.options, "option")} - ${b.brand}${b.category && !/^all$/i.test(b.category) ? ` ${b.category}` : ""} (different sizes, pieces and offer months)`];
    case "scan_book": return [`${/^mix/i.test(b.how) ? `Scan ${pl(b.options, "option")} in one go: mostly one by one, some with Scan Multiple` : /multi/i.test(b.how) ? `Scan Multiple QR Code: ${pl(b.options, "option")}, up to 30 at a time` : b.options >= 9999 ? `Scan and book every ${/^(all)?$/i.test(b.brands || "") ? "" : `${b.brands.split(/\s*,\s*/).map((x) => x.replace(/'?s$/, "")).join(" and ")} `}option one by one` : `Scan and book ${pl(b.options, "option")} one by one`} (${pl(b.sizes, "size")} × ${b.pcs} pc, ${pl(b.sets, "set")})`];
    case "export_cart": return ["App: menu → Export cart, read the Excel (deleted rows left out)"];
    case "export_check": return ["Verdict: exported cart against the dashboard's Excel"];
    case "qps_reach": return [`App: QPS - book enough to unlock every level of ${b.scheme || "every scheme"} (live from Manage QPS), checking each`];
    case "growth_check": return [`App: Growth % for ${b.brand} ${b.category} is right${b.expect !== "" && b.expect != null ? ` (${b.expect}%)` : ""}`];
    case "wsp_check": return [`App: WSP report matches the retailer's WSP${b.pct ? ` (${b.pct}% of MRP)` : ""}`];
    case "remove": {
      const what = b.brand === "Any" ? "" : `${b.brand} `;
      return [b.count ? `Remove ${b.count} ${what}option${b.count === 1 ? "" : "s"} from the cart` : `Remove all ${what}options from the cart`];
    }
    case "confirm": return ["Save, sign and confirm the order", "App logs out after confirming"];
    case "search": return [`Search ${b.brand} by option code`];
    case "filter": return [`Filter: ${b.brand} shows only ${b.brand} products`];
    case "wait": return [`Wait ${b.seconds}s`];
    case "create_retailer": return [`Portal: create a ${b.rtype} retailer${b.name ? ` “${b.name}”` : ""}`];
    case "use_retailer": return [b.code ? `Use retailer ${b.code}` : "Use the login retailer"];
    case "copy_order": return [`Portal: copy ${b.kind === "Ratings" ? "ratings" : `order (${b.kind.toLowerCase()})`} ${b.from || "login retailer"} → ${b.to || "this retailer"}`
      + (b.kind !== "Ratings" && b.multiply > 1 ? ` ×${b.multiply}` : "")];
    case "report": return [`Portal: ${b.format.startsWith("Email") ? `email ${b.format.slice(6)} report` : `download ${b.format} report`} - ${b.retailer || "this retailer"}`];
    case "live_orders": return [`Portal: Live Orders for ${b.retailer || "this retailer"}`];
    case "portal_check": return ["Portal Live Orders match the app cart"];
    case "app_report": return [`App: ${b.name} report matches the cart`];
    case "add_retailer": return ["App: add a new Booking retailer (Add Retailers)"];
    case "multi_book": return [`Book ${pl(b.options, "option")} - ${b.brand} for all retailers (${pl(b.sizes, "size")} × ${b.pcs} pc, ${pl(b.sets, "set")} each)`];
    case "cart_edit": return [`Cart: open ${pl(b.options, "option")}, add ${b.add} pcs to a size, save`];
    case "multi_mix": return [`Book ${pl(b.options, "option")} - ${b.brand} for all retailers, each with its own sizes, pieces and offer months`];
    case "multi_check": return ["Every retailer's cart matches what was booked"];
    case "multi_confirm": return ["Save, sign and submit for all retailers", "Logout (all retailers), timed"];
    case "multi_portal_check": return ["Portal Live Orders match for every retailer"];
    case "app_edit_size": return [`App: ${b.report} report - set size ${b.size || "(first)"} to ${b.value} for ${b.options ? pl(b.options, "option") : "all options"}`];
    case "open_portal": return ["Portal: make the retailer Open Portal (ASM page → OPEN PORTAL → Agree)"];
    case "op_check": return [b.expect === "Submitted" ? "Open Portal: order submitted post venue - status and quantities"
      : "Open Portal: order is Open for Post Venue Booking"];
    case "order_module": {
      const does = [b.change ? `${b.change > 9000 ? "every option" : pl(b.change, "option")} to ${b.qty} pcs` : "", b.zero ? `${pl(b.zero, "option")} to 0` : "", b.add ? `${pl(b.add, "new option")}` : ""].filter(Boolean).join(", ");
      return [`Portal: Order Module ${b.format.toLowerCase()} - download, type ${does || "nothing"}, upload${/^row/i.test(b.format) ? " only these rows" : ""}`];
    }
    default: return isBug(b.type) ? bugNames(b) : isTs(b.type) ? tsNames(b) : [BLOCKS[b.type]?.label || b.type];
  }
}
export const stepNames = (steps) => normalizeSteps(steps).flatMap(blockSteps);

// The portal steps call /api/portal-admin (create retailer, copy order, reports) as the debug admin.
// "QPS report · prize levels..." -> "Claude QPS Report Test" (a readable name for a retailer a test creates)
export function retailerName(caseName, extra = "") {
  const base = String(caseName || "").replace(/^draft:\s*/i, "").split(/[·:(]/)[0].replace(/[^\w -]/g, " ").replace(/\s+/g, " ").trim();
  const words = base.split(" ").filter(Boolean).map((w) => (w === w.toUpperCase() && /[A-Z]/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()));
  const core = words.length ? words.join(" ") : "Retailer";
  const tail = `${/test$/i.test(core) ? "" : " Test"}${extra ? " " + extra : ""}`;
  return `Claude ${core.slice(0, 40 - 7 - tail.length).trim()}${tail}`;
}
// a portal action through /api/portal-admin. Actions that only read are asked again (3 times) when the portal hiccups.
const READS = new Set(["find_retailer", "order_status", "rating_excel", "upload_status", "page_links"]);
const HICCUP = /fetch failed|timed? ?out|timeout|socket|network|ECONN|50[0234]\b|gateway|login page|try again|not JSON|Unexpected token/i;
export async function portalAdmin(action, body) {
  for (let i = 0; ; i++) {
    let err = "";
    try {
      const r = await orStop(fetch("/api/portal-admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body, portal: window.__qPortal || "debug" }) }));
      const j = await r.json().catch(() => ({}));
      if (r.ok && !j.error) return j;
      err = j.error || `portal step failed (${r.status})`;
    } catch (e) { err = "portal step failed: " + (e.message || e); }
    if (i >= 2 || !READS.has(action) || !HICCUP.test(err)) throw new StepFailed(err);
    await sleep(2500);
  }
}
// a long portal action that says what it is doing while it works (one JSON line each, the result last)
export async function portalStream(action, body, say) {
  let out = null; const w = action === "deactivate" ? (p) => p : orStop;   // options switched off are switched on again at the end: a stopped test must know that they are off
  try {
    const r = await w(fetch("/api/portal-admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body, portal: window.__qPortal || "debug" }) }));
    if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); throw new StepFailed(j.error || `portal step failed (${r.status})`); }
    const rd = r.body.getReader(), dec = new TextDecoder(); let rest = "";
    for (;;) {
      const { done, value } = await w(rd.read()); rest += done ? dec.decode() : dec.decode(value, { stream: true });
      const lines = rest.split("\n"); rest = lines.pop();
      for (const x of lines) { if (!x.trim()) continue; const j = JSON.parse(x); if (j.error) throw new StepFailed(j.error); if (j.say) say?.(j.say); if (j.out) out = j.out; }
      if (done) break;
    }
  } catch (e) { if (e instanceof StepFailed) throw e; throw new StepFailed("portal step failed: " + (e.message || e)); }
  if (!out) throw new StepFailed("the portal step ended without an answer - the portal took longer than 5 minutes");
  return out;
}
// A Rating retailer opened after the venue: the app shows its grades, not its pieces. So the app's cart is compared with the
// portal's rating Excel: the same number of graded options. cart = { options, rated }
export async function ratingCartCheck(cart, code, r) {
  const ex = await portalAdmin("rating_excel", { retailer: code }), on = ex.rows.filter((x) => String(x.rating || "").trim()).length;
  if (cart.rated !== on) throw new StepFailed(`the app's cart has ${cart.rated} rated option(s), the portal's rating Excel ${on} - the ratings did not load into the app`);
  return { retailer: code, order_id: r.order_id, status: r.status_name, venue_qty: r.venue_qty, current_qty: r.current_qty, rated: on,
    note: `${code} order #${r.order_id}: ${r.status_name} · current ${r.current_qty} pcs · app cart ${cart.options} option(s), ${cart.rated} rated = portal (the app shows a Rating retailer's grades, not its pieces)` };
}
// Portal: Retailer Status > Order Module (QA only). Download the order as Excel, type quantities into the cells the sheet leaves
// open, upload it (row wise only the rows needed: the portal refuses files above about 15 MB), refresh: Retailer Status and the server's order must hold exactly what the Excel holds. `rated` = the grades
// given in the app in this test, which must stand in the Excel's Partner Rating column.
export async function portalOrderModule(b, who, st, say) {
  const rated = st.rated || {};
  if (window.__qPortal !== "qa") throw new NotHere("⚠ the Order Module is only on the QA portal - nothing to check on debug");
  const code = who.code, warn = []; let s0 = await portalAdmin("order_status", { retailer: code });
  if (s0.status === 1) { say?.(`${code} is not Open Portal yet - the ASM opens it first`); await portalAdmin("open_portal", { retailer: code }); s0 = await portalAdmin("order_status", { retailer: code }); warn.push("the order was not Open Portal yet: opened it first"); }
  // pieces typed in an Excel before must still be there: rating more options in the app must not touch them
  if (st.omQty && st.omQty.code === code && st.omQty.lastRated && (s0.current_qty || 0) !== st.omQty.qty) throw new StepFailed(`${code} had ${st.omQty.qty} pcs from the last Order Module, now ${s0.current_qty} - the app's submit changed them`);
  const o = await portalStream("order_module", { retailer: code, format: /col/i.test(b.format) ? "column" : "row", change: b.change, zero: b.zero, add: b.add, sizes: b.sizes, qty: b.qty }, say);
  const wrong = Object.entries(rated || {}).filter(([opt, g]) => o.ratings[opt] !== g).map(([opt, g]) => `${opt}: app ${g}, Excel ${o.ratings[opt] || "none"}`);
  if (wrong.length) throw new StepFailed(`the downloaded Order Module has other ratings than the app for ${wrong.length} option(s): ${wrong.slice(0, 4).join("; ")}`);
  if (o.excel_before !== (s0.current_qty || 0)) warn.push(`the downloaded Excel holds ${o.excel_before} pcs, Retailer Status said ${s0.current_qty}`);
  // the page is refreshed until the new quantity is there
  const apart = (s0.current_qty || 0) - o.excel_before;             // pieces of options that are not in the product master any more
  let now = null; const want = o.excel_after + apart;
  for (let i = 0; i < 24; i++) { now = await portalAdmin("order_status", { retailer: code }); if (now.current_qty === want) break; say?.(`Retailer Status shows ${now.current_qty} pcs, expected ${want} after the upload - looking again`); await sleep(5000); }
  if (now.current_qty !== want) throw new StepFailed(`uploaded ("${o.answer}"), but Retailer Status still shows ${now.current_qty} pcs for ${code}, not ${want} (the Excel held ${o.excel_before} pcs, ${o.typed_cells} quantities were typed, now it holds ${o.excel_after})`);
  if (now.venue_qty !== s0.venue_qty) throw new StepFailed(`the venue quantity changed from ${s0.venue_qty} to ${now.venue_qty} pcs - the Order Module must only change the current quantity`);
  // the order itself, option by option, read the way the app reads it
  const sv = await snapshot(code, who.pw).catch(() => null); let lines = "";
  if (sv) {
    const got = Object.fromEntries(sv.lines.map((l) => [l.option, l.units])), opts = [...new Set([...Object.keys(o.order), ...(apart ? [] : Object.keys(got))])];
    const bad = opts.filter((k) => (o.order[k] || 0) !== (got[k] || 0)).map((k) => `${k}: Excel ${o.order[k] || 0}, server ${got[k] || 0}`);
    if (bad.length) throw new StepFailed(`${bad.length} option(s) differ between the uploaded Excel and the server's order: ${bad.slice(0, 4).join("; ")}`);
    lines = ` · server order: all ${Object.keys(o.order).length} option(s) match`;
  }
  st.omQty = { code, qty: want, lastRated: false };
  const by = (how) => { const k = o.typed[how]; return k ? `${k.options} ${how === "new" ? "new" : how === "to 0" ? "set to 0" : "changed"} (${k.first.map((e) => `${e.option}${e.rating ? ` [${e.rating}]` : ""} ${e.delivery} ${e.size}: ${e.from}→${e.to}`).join(", ")}${k.cells > k.first.length ? "…" : ""})` : ""; };
  const size = o.uploaded_kb < 1000 ? `${o.uploaded_kb} KB` : `${Math.round(o.uploaded_kb / 102.4) / 10} MB`;
  return { retailer: code, order_id: o.order_id, excel: o.file, typed: o.typed_cells, rows_uploaded: o.rows_uploaded, qty_before: s0.current_qty || 0, qty_after: want, venue_qty: now.venue_qty, ...(warn.length ? { warning: true } : {}),
    note: `${o.format === "row" ? "Row" : "Column"} wise Excel ${o.mb} MB in ${Math.round(o.download_s)}s · typed ${o.typed_cells} quantities: ${[by("changed"), by("to 0"), by("new")].filter(Boolean).join(" · ")} · uploaded ${o.format === "row" ? `only the ${o.rows_uploaded} rows needed` : "the file"} (${size}) in ${Math.round(o.upload_s)}s: "${o.answer}" · Retailer Status ${s0.current_qty || 0} → ${want} pcs = Excel, venue ${now.venue_qty} unchanged${lines}` + (warn.length ? ` · ⚠ ${warn.join(" · ")}` : "") };
}
// what the retailer used from step i on must be able to do (until the test changes to another one)
export function retailerPlan(steps) {
  return (i) => {
    let openPortal = null, type = "Booking";
    for (let k = i; k < steps.length; k++) {
      const t = steps[k].type;
      if (k > i && /^(create_retailer|use_retailer)$/.test(t)) break;
      if (/^(rate|rating_portal)$/.test(t)) type = "Rating";
      if (/^rtb_/.test(t)) type = "RTB";
      if (openPortal == null && t === "open_portal") openPortal = false;
      if (openPortal == null && t === "op_check") openPortal = true;
    }
    return { type, openPortal: !!openPortal };
  };
}

// ---- portal steps both phones share (no app involved) ----
const liveNow = (x) => (x ? (x.listed ? x.quantity : 0) : null);
// the retailer's catalogue as the server gives it
export async function catalogueFor(code) { const j = await api("Product/GetProductsWithSizes?retailerCode=" + encodeURIComponent(code)); return j.Products || []; }
// ---- QPS: what a scheme's level should be, from the server's scheme, the retailer's products and targets, and the cart ----
// the app's own rules (QpsRepository + QpsBloc); used for the simulator and the Real app
export async function liveSchemes() { const j = await api("product/getqps"); return j?.Response || []; }
export function qpsWork(sch, products, inCart, targetFor) {
  const code = String(sch.QPSCode); let qty = 0, val = 0, bq = 0, bv = 0; const seen = new Set(), groups = [];
  for (const p of products) {
    if (p.IsCore === true || !String(p.QPSCode || "").includes(code)) continue;
    const n = inCart[p.Option] || 0; qty += n; val += n * (+p.MRP || 0);
    const k = `${String(p.Brand).trim()}|${String(p.Category).trim()}`; if (seen.has(k)) continue; seen.add(k);
    groups.push({ brand: String(p.Brand).trim(), category: String(p.Category).trim(), mrp: +p.MRP || 0 });
    const t = targetFor(p.Brand, p.Category) || {};
    bq += (+t.LYSalesQuantity || 0) > 0 ? +t.LYSalesQuantity : +t.TargetQuantity || 0;
    bv += (+t.LYSalesValue || 0) > 0 ? +t.LYSalesValue : +t.TargetValue || 0;
  }
  const byQty = sch.Constraint === 1, cur = byQty ? qty : val, base = byQty ? bq : bv;
  const slabs = (sch.Slabs || []).slice().sort((a, c) => (+a.ConstraintValue || 0) - (+c.ConstraintValue || 0));
  let want = 0;
  for (const sl of slabs) {
    const req = +sl.ConstraintValue || 0, g = sl.Growth != null && sl.Growth !== "" ? parseFloat(sl.Growth) : null;
    const ok = g == null || isNaN(g) || base <= 0 ? cur >= req : ((cur - base) / base) * 100 >= g && cur >= req;
    if (ok) want++; else break;
  }
  const next = slabs[want];
  const need = next ? Math.max(+next.ConstraintValue || 0, base > 0 && next.Growth != null && next.Growth !== "" ? base * (1 + parseFloat(next.Growth) / 100) : 0) : null;
  return { code, name: sch.Name || code, byQty, cur, base, want, slabs, need, groups, curTxt: byQty ? `${cur} units` : `₹${cur.toFixed(2)}` };
}
// a scheme's card on the report against the rules: the problems as text, "" = right
export function qpsProblem(s, shown, expectLevels) {
  const out = [];
  if (!shown) return `the report has no "${s.code}" card (it is on the server: ${s.name})`;
  if (shown.total != null && shown.total !== s.slabs.length) out.push(`${s.code} card shows ${shown.total} level(s), Manage QPS has ${s.slabs.length}`);
  if (shown.cur != null && Math.abs(shown.cur - s.cur) > 0.01) out.push(`${s.code}: report shows current ${s.byQty ? "quantity" : "value"} ${shown.cur}, the cart has ${s.curTxt} in this scheme`);
  if (shown.levels !== s.want) out.push(`${s.code}: report says "${shown.status}" but with ${s.curTxt} booked (last year ${s.byQty ? s.base : "₹" + s.base}) ${pl(s.want, "level")} should be reached`);
  if (expectLevels != null && expectLevels >= 0 && s.want !== expectLevels) out.push(`${s.code}: ${pl(s.want, "level")} reached with ${s.curTxt}, the test expected ${expectLevels}`);
  return out.join(" · ");
}
export const qpsLine = (s, shown) => `${s.code} "${s.name}" (${s.byQty ? "Quantity" : "Value"}): ${s.curTxt} → "${shown?.status || "?"}" = ${s.want} of ${s.slabs.length}` +
  (s.need != null ? ` · next needs ${s.byQty ? Math.ceil(s.need) + " units" : "₹" + s.need.toFixed(2)}` : "");
// how to book the units still missing for the next level: 2 sizes x pieces (up to 999, Triple Digit) x sets (up to 10)
export function qpsPlan(s, mrp) {
  const gap = s.need - s.cur, units = Math.max(1, s.byQty ? Math.ceil(gap - 1e-9) : Math.ceil((gap - 1e-9) / (mrp || 1)));
  const pcs = Math.min(999, Math.ceil(units / 2)), sets = Math.min(10, Math.ceil(units / (2 * pcs)));
  return { units, pcs, sets, options: Math.ceil(units / (2 * pcs * sets)) };
}
// "Men" / "Women" / "Collection" -> this catalogue's own brand name (Collection = the biggest brand that is neither)
export function brandIn(products, want) {
  const list = [...new Set(products.map((p) => p.Brand))].filter(Boolean), w = String(want || "").toLowerCase();
  const hit = list.find((x) => x.toLowerCase() === w) || list.find((x) => x.toLowerCase().startsWith(w) || w.startsWith(x.toLowerCase())); if (hit) return hit;
  const taken = ["men", "women"].map((x) => list.find((y) => y.toLowerCase().startsWith(x))).filter(Boolean), count = (x) => products.filter((p) => p.Brand === x && !p.Deactivated).length;
  return list.filter((x) => !taken.includes(x)).sort((x, y) => count(y) - count(x))[0] || want;
}
// last year's sales of one category, uploaded in the portal's target file
export async function portalLastYear(b, code, loggedIn) {
  const cat = String(b.category || "").trim();
  const numOr = (v, dflt) => { const n = parseFloat(String(v ?? "").replace(/[₹,\s]/g, "")); return isNaN(n) ? dflt : n; };
  const products = await catalogueFor(code), brand = brandIn(products, b.brand0 || b.brand);
  let mrp = null;
  if (isNaN(parseFloat(String(b.ly_value ?? "").replace(/[₹,\s]/g, "")))) {
    const p = products.find((x) => x.Brand === brand && String(x.Category).trim() === cat && !x.IsCore);
    if (!p) throw new StepFailed(`${code} has no ${brand} / ${cat} products to price last year's sales with (its ${brand} categories: ${[...new Set(products.filter((x) => x.Brand === brand).map((x) => String(x.Category).trim()))].slice(0, 12).join(", ")})`);
    mrp = +p.MRP || 0;
  }
  const lyQty = +b.ly_qty || 0, lyVal = numOr(b.ly_value, lyQty * mrp), tq = Math.round(numOr(b.target_qty, lyQty * 1.5));
  const unit = lyQty ? lyVal / lyQty : mrp || 0, ltly = Math.round(lyQty * 0.8);
  const r = await portalAdmin("set_targets", { retailer: code, rows: [{ brand, category: cat, ly_qty: lyQty, ly_value: lyVal,
    ltly_qty: ltly, ltly_value: Math.round(ltly * unit * 100) / 100, target_qty: tq, target_value: Math.round(tq * unit * 100) / 100 }] });
  return { retailer: code, file: r.file, brand, category: cat, ly_qty: lyQty, ly_value: lyVal, target_qty: tq,
    note: `Target file: ${code} ${brand} / ${cat} - last year ${lyQty} pcs ₹${lyVal}${mrp ? ` (${lyQty} × MRP ${mrp})` : ""}, target ${tq} pcs${loggedIn ? " (the app reads targets at login - log in again to see it)" : ""}` };
}
// the retailer's WSP price slot (Country) in the portal's retailer master
export async function portalWspSlot(b, code, loggedIn) {
  const r = await portalAdmin("set_country", { retailer: code, country: b.slot });
  const t0 = Date.now(); let st2 = null;
  while (Date.now() - t0 < 5 * 60 * 1000) {         // the portal inserts retailer uploads in the background (Prelim... -> Insertion...)
    await sleep(6000);
    st2 = await portalAdmin("upload_status", { kind: "retailer", file: r.file });
    if (/InsertionComplete/i.test(st2.status)) break;
    if (/fail/i.test(st2.status)) throw new StepFailed(`the retailer upload ${r.file} ended "${st2.status}" on the portal`);
  }
  // the upload was accepted, but the portal's own background job has not inserted it: that is up to the portal. The retailer
  // keeps the price slot it has, which is said, and the WSP report is then checked against that slot.
  if (!/InsertionComplete/i.test(st2?.status || "")) return { retailer: code, slot: null, file: r.file, pending: true, warning: true,
    note: `⚠ the ${window.__qPortal === "qa" ? "QA" : "debug"} portal accepted ${r.file} but has not inserted it after 5 minutes (its upload log says "${st2?.status}") - the retailer keeps the price slot it has, and the test goes on with that` };
  const sample = (await catalogueFor(code)).find((p) => (+p.MRP || 0) > 0 && (+p.WSP || 0) > 0);
  if (r.country !== "Default" && !sample) throw new StepFailed(`${code} is on ${r.country} but no product has a WSP for it (that C column is empty in the product master)`);
  const secs = Math.round((Date.now() - t0) / 1000);
  return { retailer: code, slot: r.country, file: r.file, seconds: secs,
    note: `${code} Country = ${r.country} (Data Upload > Retailer, ${r.file} → InsertionComplete in ${secs}s)` +
      (sample ? ` · e.g. ${sample.Brand} ${sample.Category} MRP ${sample.MRP} → WSP ${sample.WSP}` : " · WSP 0 for every product") + (loggedIn ? " (the app loads prices at login - log in again to see it)" : "") };
}
// Copy Order / Copy Ratings in the portal, proven by Live Orders before and after
export async function portalCopy(b, from, to, env) {
  const live = async (c) => (env.portalLive ? liveNow(await env.portalLive(c).catch(() => null)) : null);
  const before = await live(to), srcLive = b.kind !== "Ratings" ? await live(from) : null;
  const r = await portalAdmin("copy", { kind: b.kind, from, to, brand: b.brand, category: b.category, multiply: b.multiply });
  let after = await live(to);
  // Live Orders can be a moment behind the copy
  for (let i = 0; i < 4 && b.kind !== "Ratings" && before === 0 && srcLive > 0 && !after; i++) { await sleep(3000); after = await live(to); }
  if (b.kind !== "Ratings" && before === 0 && after === 0) throw new StepFailed(`the portal said "${r.message}" but copied nothing: Live Orders for ${to} is still 0 pcs`
    + (srcLive ? ` (${from} has ${srcLive} pcs in Live Orders)` : ""));
  // a full copy (Venue, all brands) to an empty retailer must be the source's pieces × multiply
  const mul = r.multiply || 1;
  if (b.kind === "Venue" && b.brand === "All" && before === 0 && srcLive > 0 && after !== srcLive * mul)
    throw new StepFailed(`copied ${after} pcs to ${to}, expected ${srcLive} × ${mul} = ${srcLive * mul} pcs (${from} has ${srcLive} pcs in Live Orders)`);
  const extra = [r.brands?.length ? r.brands.join("+") : "", r.categories?.length ? r.categories.join("+") : "", r.multiply > 1 ? `×${r.multiply}` : ""].filter(Boolean).join(" · ");
  return { ...r, live_before: before, live_after: after,
    note: `${r.message} Order #${r.order} ${from} → ${to}${extra ? ` (${extra})` : ""}${after != null ? ` · Live Orders for ${to}: ${before ?? 0} → ${after} pcs` : ""}` };
}
export async function portalReport(b, code, env) {
  const r = await portalAdmin("report", { retailer: b.retailer || code, format: b.format, email: b.email });
  if (!r.base64) return { retailer: r.retailer, note: r.message };
  const file = env.upload ? await env.upload(r.filename, r.base64, r.content_type) : null;
  return { retailer: r.retailer, file, filename: r.filename, size: r.size, note: `${r.filename} · ${Math.max(1, Math.round(r.size / 1024))} KB` };
}

// env: { upload(name, base64, type) -> stored path, portalLive(code) -> Live Orders row }
export async function runCustom(step, d, code, pw, facts, rawSteps, env = {}) {
  const steps = normalizeSteps(rawSteps);
  if (!steps.length) throw new StepFailed("this test case has no steps");
  const qr = { code, pw };
  const who = { code, pw };          // the retailer the next login uses (changes after create_retailer / use_retailer)
  const switchTo = (r) => { if (r.code !== who.code) st.rated = {}; who.code = r.code; who.pw = r.password; facts.retailer_code = r.code; facts.retailer_password = r.password; };
  const liveQty = (x) => (x ? (x.listed ? x.quantity : 0) : null);
  const W = () => d.D().defaultView;
  const lines = () => (W().activeCart?.() || []).length;
  // kept = what the cart held when the app last logged out (after its auto-sync). After a re-login the server should
  // give exactly that back, so check_cart right after a re-login checks the server kept the cart. Unknown after confirm.
  // loggedIn / lastQty: what the app cart should be on the server when the app is not logged in
  // (the cart at logout, the order at confirm, 0 for a brand-new retailer) - used by portal_check
  const st = { expected: 0, lines: 0, cursor: {}, kept: null, loggedIn: false, lastQty: null, op: false, pendingLogin: false };
  const syncState = async () => { const t = await d.cartTotals(); st.expected = t.qty; st.lines = lines(); return t; };
  // log in as the retailer the test is using (the Log in step, or by itself before a step that needs the app)
  const say = (t) => { try { if (env.progress) env.progress(t); } catch { /* only a message */ } };
  // a retailer the test can work with: the one it names, or a new one when that is not possible on this portal
  const plan = retailerPlan(steps); let stepNo = 0;
  const standIn = async (why) => {
    const need = plan(stepNo), r = await portalAdmin("create_retailer", { type: need.type, name: retailerName(env.caseName) });
    switchTo(r); st.kept = null; st.lastQty = 0; st.cursor = {};
    if (!qr.code) { qr.code = r.code; qr.pw = r.password; }          // it is this run's login retailer from now on
    facts.portal_before = { listed: false, quantity: 0, retailer: r.code, created: true }; facts.qty_before = { items: 0, units: 0, lines: [] };
    let did = "";
    if (need.openPortal) {
      say(`preparing ${r.code}: venue order, then Open Portal`);
      await d.login(who.code, who.pw); await book({ brand: d.brandName("Men"), options: 2, sizes: 1, pcs: 1, sets: 1 }); await d.logout();
      Object.assign(st, { expected: 0, lines: 0, cursor: {}, kept: null, loggedIn: false, lastQty: null });
      const o = await portalAdmin("open_portal", { retailer: r.code }); facts.open_portal = { retailer: o.retailer, order_id: o.order_id, venue_qty: o.venue_qty };
      did = ", booked and submitted a venue order and made it Open Portal";
    }
    return `⚠ ${why} - created ${need.type} retailer ${r.code}${did}, and the test uses that one`;
  };
  const doLogin = async () => {
    let made = ""; if (!who.code) made = (await standIn("no login retailer is set for this portal")) + " · ";
    const shown = await d.login(who.code, who.pw); const kept = st.kept; const t = await syncState(); st.loggedIn = true;
    if (kept) { st.expected = kept.qty; st.lines = kept.lines; }   // check_cart now compares against what was kept
    const op = (() => { try { return !!W().eval("S").op; } catch { return false; } })();
    st.op = op;
    return { who: shown, retailer: who.code, cart: t.qty, ...(made ? { warning: true } : {}), note: `${made}as ${who.code}${op ? " · Open Portal (order locked → Login_2)" : ""}`,
      ...(op ? { open_portal: true } : {}), ...(kept ? { expected_from_server: kept.qty } : {}) };
  };
  // a step that needs the app open, with no Log in before it, logs in inside its own row (as the real-app tests do)
  const IN_APP = new Set(["empty_cart", "book", "check_cart", "cart_edit", "remove", "sync", "confirm", "search", "filter", "app_report", "qps_check", "qps_reach", "rate", "rtb_config", "rtb_book", "app_edit_size", "add_retailer"]);
  { const runStep = step;
    step = (n, fn) => runStep(n, async () => {
      let pre = "";
      if (st.pendingLogin) { st.pendingLogin = false; const l = await doLogin(); pre = `⚠ the test has no Log in step here - logged in first · ${l.note} · cart ${l.cart} pcs · `; }
      const out = await fn();
      if (!pre) return out;
      if (out && typeof out === "object") return { ...out, warning: true, note: pre + (out.note || "") };
      return { warning: true, note: pre + (out ?? "") };
    }); }
  // a portal check asked for while the cart is not saved yet is made right after the next Submit (nothing is saved before)
  const portalAfter = async (qty) => {
    if (!st.deferPortal || !env.portalLive) return "";
    st.deferPortal = false; let q = null;
    for (let i = 0; i < 8; i++) { q = liveQty(await env.portalLive(who.code).catch(() => null)); if (q === qty) break; await d.sleep(3000); }
    if (q === qty) return ` · Live Orders ${q} pcs = submitted`;
    const lo = st.op ? await liveOrdersNote(who.code, who.pw, q, qty) : ""; if (lo) return lo;
    throw new StepFailed(`after Submit Live Orders shows ${q} pcs for ${who.code}, the app submitted ${qty} pcs`);
  };
  const cards = () => d.all("[onclick^='openDetail(']").filter(d.visible);
  const optionOf = (card) => card.getAttribute("onclick").match(/openDetail\('(.+)'\)/)?.[1]?.replace(/\\'/g, "'");

  // ---- Rating / RTB retailers (sim-rating.js screens) ----
  const QR = () => W().qrate;
  function needType(t, what) {
    const rt = +(W().S?.session?.RetailerType || 0);
    if (rt !== t) throw new StepFailed(`${what} needs a ${t === 2 ? "Rating" : "RTB"} retailer - this one is ${({ 1: "Booking", 2: "Rating", 6: "RTB" })[rt] || "type " + rt}`);
  }
  // rate N options of a brand (category): open each, tap a grade (A, B, C ... in turn), Add to cart
  async function rate(b) {
    needType(2, "Rating");
    await d.openBrand(b.brand);
    const cat = b.category && !/^all$/i.test(b.category) ? b.category.trim() : null;
    const grades = QR().grades(); if (!grades.length) throw new StepFailed("this retailer has no grades (Config Ratings)");
    const prodOf = (o) => W().S.prodByOption[o] || null;
    st.rated ||= {};
    let i = 0, n = 0, problems = [];
    while (n < b.options) {
      let list = cards();
      while (list.length <= i) { const more = d.one(".loadmore"); if (!more || !d.visible(more)) break; more.click(); await d.sleep(150); list = cards(); }
      const card = list[i++]; if (!card) break;
      const opt = optionOf(card), p = prodOf(opt);
      if (!p || (cat && String(p.Category).trim() !== cat) || W().findCart?.(opt)) continue;
      const g = grades[n % grades.length];
      card.click(); await d.waitFor(() => d.one(".qrt-grades") || null, 15000, "the grade sheet");
      if (d.one(".qa-size input")) throw new StepFailed(`${opt}: the Rating sheet shows size boxes - a Rating retailer only grades`);
      const btn = d.one(`.qrt-g[data-grade="${g}"]`);
      if (!btn) { problems.push(`${opt}: no grade ${g}`); await d.sleep(100); W().qapp.closeSheet(); continue; }
      btn.click(); await d.sleep(120);
      const shown = (d.one("#qrtGrade")?.innerText || "").trim();
      if (shown !== g) throw new StepFailed(`${opt}: tapped grade ${g}, the sheet shows "Grade: ${shown}"`);
      d.one("#qaAdd").click(); await d.sleep(250);
      const line = W().findCart(opt);
      if (!line || line.rating !== g) throw new StepFailed(`${opt}: rated ${g} but the cart has ${line ? `"${line.rating}"` : "no line"}`);
      st.rated[opt] = g; n++; st.lines++;
      if (!cards().length) { await d.openBrand(b.brand); }
    }
    if (n < b.options) throw new StepFailed(`rated only ${n} of ${b.options} ${b.brand}${cat ? " " + cat : ""} options - no more unrated options`);
    const by = {}; Object.values(st.rated).forEach((g) => { by[g] = (by[g] || 0) + 1; });
    return { rated: n, grades: by, note: `${n} options rated · ` + Object.entries(by).map(([g, c]) => `${g}: ${c}`).join(", ") + (problems.length ? ` · ⚠ ${problems.slice(0, 3).join("; ")}` : "") };
  }
  // Rating to Qty Conversion: fill the first N categories of a brand (size ratio per grade) and Save each
  async function rtbConfig(b) {
    needType(6, "Rating to Qty Conversion");
    W().qapp.drawer(true); await d.sleep(300);
    const item = d.all(".qa-drawer button").find((x) => /Rating to Qty Conversion/.test(x.innerText));
    if (!item) throw new StepFailed('the menu has no "Rating to Qty Conversion"');
    item.click(); await d.waitFor(() => d.one(".qrt-conf") || null, 10000, "the Rating to Qty Conversion page");
    const brandName = d.brandName(b.brand);
    const accs = d.all(".qrt-acc").filter((a) => a.getAttribute("data-key").startsWith((brandName || b.brand) + "|"));
    if (!accs.length) throw new StepFailed(`no ${b.brand} categories on the Rating to Qty Conversion page`);
    const grades = QR().grades(), done = [];
    st.rtbConf ||= {};
    for (const [ci, acc] of accs.slice(0, b.categories).entries()) {
      const key = acc.getAttribute("data-key");
      if (!acc.classList.contains("open")) { d.one(`.qrt-acc[data-key="${CSS.escape(key)}"] .qrt-ah`).click(); await d.sleep(250); }
      const cells = d.all(`.qrt-cell[data-key="${CSS.escape(key)}"]`);
      if (!cells.length) throw new StepFailed(`${key}: the table has no size boxes`);
      const table = {};
      for (const el of cells) {
        const g = el.getAttribute("data-grade"), sz = el.getAttribute("data-size");
        const v = grades.indexOf(g) + 1 + (ci % 3);       // A=1, B=2 ... shifted per category so every category differs
        el.value = String(v); el.dispatchEvent(new (W().Event)("input", { bubbles: true }));
        (table[g] ||= {})[sz] = v;
      }
      d.one(`.qrt-acc[data-key="${CSS.escape(key)}"] .qrt-save`).click(); await d.sleep(300);
      const saved = QR().conf()[key];
      const bad = Object.keys(table).find((g) => Object.keys(table[g]).some((sz) => +((saved || {})[g] || {})[sz] !== table[g][sz]));
      if (!saved || bad) throw new StepFailed(`${key}: Save did not keep the table${bad ? ` (grade ${bad})` : ""}`);
      st.rtbConf[key] = table; done.push(`${key.split("|")[1]} (${Object.keys(table[grades[0]] || {}).length} sizes)`);
    }
    W().go("home"); await d.sleep(300);
    if (done.length < b.categories) throw new StepFailed(`only ${done.length} ${b.brand} categories on the page, the test asked for ${b.categories}`);
    return { categories: done.length, note: `Saved ${done.length} categories: ${done.join(", ")} · ratios A=1, B=2, C=3, D=4 (+0/1/2 by category)` };
  }
  // book options of the configured categories by grade: tap a grade (fills the sizes from the table), + sets, Add to cart
  async function rtbBook(b) {
    needType(6, "RTB booking");
    const conf = QR().conf(), keys = Object.keys(conf);
    if (!keys.length) throw new StepFailed("nothing in Rating to Qty Conversion yet - fill it first (rtb_config)");
    const grades = QR().grades(), S0 = W().S;
    const pool = S0.products.filter((p) => conf[`${String(p.Brand).trim()}|${String(p.Category).trim()}`] && !W().findCart(p.Option) && p.Deactivated !== true);
    if (!pool.length) throw new StepFailed("no unbooked options in the configured categories");
    st.rtbBooked ||= {};
    // spread over the configured categories
    const byCat = {}; pool.forEach((p) => { (byCat[`${p.Brand}|${p.Category}`] ||= []).push(p); });
    const order = []; for (let k = 0; order.length < b.options && k < 400; k++) for (const c of Object.keys(byCat)) if (byCat[c][k] && order.length < b.options) order.push(byCat[c][k]);
    let n = 0, pcs = 0;
    for (const p of order) {
      const key = `${String(p.Brand).trim()}|${String(p.Category).trim()}`, g = grades[n % grades.length], t = conf[key][g] || {};
      W().openDetail(p.Option); await d.waitFor(() => d.one(".qrt-grades") || null, 15000, "the RTB sheet");
      d.one(`.qrt-g[data-grade="${g}"]`).click(); await d.sleep(150);
      const sizes = d.all(".qa-size input:not([disabled])").map((x) => ({ size: x.getAttribute("data-size"), v: +x.value || 0 }));
      const wrong = sizes.find((x) => x.v !== (+t[x.size] || 0));
      if (wrong) throw new StepFailed(`${p.Option}: grade ${g} filled ${wrong.size} = ${wrong.v}, the conversion table says ${+t[wrong.size] || 0}`);
      for (let k = 0; k < b.sets; k++) { d.one(".qa-mplus").click(); await d.sleep(60); }
      const ratioSum = sizes.reduce((a, x) => a + x.v, 0), want = ratioSum * b.sets;
      const shown = +(d.one("#qaTotal")?.innerText || 0);
      if (shown !== want) throw new StepFailed(`${p.Option}: the sheet's Total is ${shown}, expected ${want} (${ratioSum} × ${b.sets} set)`);
      d.one("#qaAdd").click(); await d.sleep(300);
      const line = W().findCart(p.Option);
      if (!line || line.rating !== g || W().itemQty(line) !== want) throw new StepFailed(`${p.Option}: the cart line is ${line ? `grade "${line.rating}", ${W().itemQty(line)} pcs` : "missing"} - expected grade ${g}, ${want} pcs`);
      const month = Object.keys(line.months).find((m) => line.months[m] > 0);
      st.rtbBooked[p.Option] = { grade: g, ratios: Object.fromEntries(sizes.filter((x) => x.v).map((x) => [x.size, x.v])), sets: b.sets, month, qty: want };
      n++; pcs += want;
      if (d.one("#qaSheet")) W().qapp.closeSheet();
    }
    W().go("home"); await d.sleep(200);
    st.expected = (st.expected || 0) + pcs; st.lines += n;
    return { booked: n, pcs, note: `${n} options booked by grade · ${pcs} pcs · ` + grades.map((g) => `${g}: ${Object.values(st.rtbBooked).filter((x) => x.grade === g).length}`).join(", ") };
  }
  async function ratingPortal() {
    const want = st.rated || {};
    if (!Object.keys(want).length) throw new StepFailed("nothing was rated in this test");
    let r = null;
    for (let i = 0; i < 4; i++) { r = await portalAdmin("rating_excel", { retailer: who.code }); if (Object.keys(want).every((o) => r.rows.some((x) => x.option === o))) break; await d.sleep(4000); }
    const got = Object.fromEntries(r.rows.map((x) => [x.option, x.rating]));
    const missing = Object.keys(want).filter((o) => !(o in got)), wrong = Object.keys(want).filter((o) => o in got && got[o] !== want[o]);
    const extra = Object.keys(got).filter((o) => !(o in want) && got[o]);
    if (missing.length || wrong.length) throw new StepFailed(`rating Excel for ${who.code}: ` + [missing.length ? `${missing.length} rated option(s) missing (${missing.slice(0, 5).join(", ")})` : "",
      wrong.length ? `${wrong.length} with another grade (${wrong.slice(0, 5).map((o) => `${o}: app ${want[o]}, Excel ${got[o]}`).join("; ")})` : ""].filter(Boolean).join(" · ") + ` · columns: ${r.columns.join(", ")}`);
    return { rows: r.count, note: `Excel has all ${Object.keys(want).length} rated options with the same grades` + (extra.length ? ` · ⚠ ${extra.length} more rated option(s) from before` : "") };
  }
  async function rtbPortal() {
    const want = st.rtbBooked || {};
    if (!Object.keys(want).length) throw new StepFailed("nothing was booked by grade in this test");
    return rtbDumpCheck(who.code, who.pw, want, st.rtbSyncedAt || 0, d.sleep);
  }

  async function book(b) {
    await d.openBrand(b.brand);
    const cat = b.category && !/^all$/i.test(b.category) ? b.category.trim() : null;
    const prodOf = (o) => { try { return W().eval("S").prodByOption[o] || null; } catch { return null; } };
    const available = (W().visibleProducts?.() || []).filter((p) => p.Brand === b.brand && (!cat || String(p.Category).trim() === cat)).length;
    if (cat && !available) {   // the category does not exist on this portal: book from every category and say so
      const have = [...new Set((W().visibleProducts?.() || []).filter((p) => p.Brand === b.brand).map((p) => String(p.Category).trim()))];
      const near = have.find((x) => x.toLowerCase().includes(cat.toLowerCase()) || cat.toLowerCase().includes(x.toLowerCase()));
      const r = await book({ ...b, category: near || "" });
      return { ...r, warning: true, note: `⚠ ${b.brand} has no "${cat}" category here (it has ${have.slice(0, 10).join(", ")}) - booked from ${near || "all of them"}${r.note ? " · " + r.note : ""}` };
    }
    const ck = b.brand + (cat ? "|" + cat : "");
    let i = st.cursor[ck] || 0, booked = 0, pcs = 0, exhausted = false, bad = 0, inCart = 0; const missed = [];
    while (booked < b.options) {
      const card = await d.cardAt(i++);
      if (!card) { exhausted = true; break; }
      const opt = d.codeOf(card);
      if (cat && String(prodOf(opt)?.Category || "").trim() !== cat) continue;   // another category of this brand
      if (W().findCart?.(opt)) { inCart++; continue; }              // already in the cart - keep the counts exact
      const r = await d.bookOption(opt, () => d.cardList().find((c) => d.codeOf(c) === opt), Array(b.sizes).fill(b.pcs), b.sets);
      if (r.pcs) { booked++; pcs += r.pcs; bad = 0; if (booked % 5 === 0) say(`${booked} of ${b.options} options booked`); }
      else {
        missed.push(`${opt} (${r.why})`);
        if (++bad >= 12) throw new StepFailed(`12 options in a row could not be booked - booked ${booked} of ${b.options} before that · last: ${missed.slice(-3).join("; ")}`);
      }
    }
    st.cursor[ck] = i; st.expected += pcs; st.lines += booked;
    const what = b.brand + (cat ? " " + cat : "");
    if (!booked && missed.length) throw new StepFailed(`no ${what} option could be booked: ${missed.slice(-3).join("; ")}`);
    const w = [booked < b.options ? (booked ? `only ${booked} more ${what} options were left - booked all of them` : `no ${what} option was left to book (${inCart} already in the cart)`) : "",
      missed.length ? `${missed.length} option(s) passed over: ${missed.slice(0, 4).join("; ")}` : ""].filter(Boolean);
    return { brand: b.brand, ...(cat ? { category: cat } : {}), booked, pcs, available, ...(w.length ? { warning: true } : {}), note: `${booked} option(s), ${pcs} pcs${inCart ? ` · ${inCart} already in the cart were passed over` : ""}${w.length ? ` · ⚠ ${w.join(" · ")}` : ""}` };
  }

  async function remove(b) {
    const before = await d.cartTotals(); const l0 = lines();
    const sim = (() => { try { return W().eval("S"); } catch { return null; } })();
    const brandOf = (opt) => sim?.prodByOption?.[opt]?.Brand;
    const inCart = (W().activeCart?.() || []).map((c) => c.option);
    const pick = b.brand === "Any" ? inCart : inCart.filter((o) => brandOf(o) === b.brand);
    const what = b.brand === "Any" ? "" : `${b.brand} `;
    if (!pick.length) return { removed: 0, qty: before.qty, warning: true, note: `⚠ there was nothing to delete - no ${what}option in the cart` };
    const want = Math.min(b.count || pick.length, pick.length);
    const fewer = b.count && pick.length < b.count ? `⚠ the cart had only ${pick.length} ${what}option(s), not ${b.count}: deleted all of them` : "";
    let removed = 0;
    for (const opt of pick.slice(0, want)) { W().removeFromCart(opt); removed++; await d.sleep(120); }
    await d.sleep(500);
    const after = await syncState();
    const left = b.brand === "Any" ? null : (W().activeCart?.() || []).filter((c) => brandOf(c.option) === b.brand).length;
    if (l0 - st.lines !== removed || after.qty >= before.qty) throw new StepFailed(`cart went from ${before.qty} to ${after.qty} pcs after removing ${removed}`);
    return { removed, ...(fewer ? { warning: true, note: fewer } : {}), ...(b.brand === "Any" ? {} : { brand: b.brand, [`${b.brand.toLowerCase()}_left`]: left }), qty: after.qty };
  }

  // open options from the cart's list, give a size more pieces (the next free size, else the booked one) and save
  async function cartEdit(b) {
    if (!st.loggedIn) throw new StepFailed("log in first - the cart is edited in the app");
    const before = await d.cartTotals(), opts = (W().activeCart?.() || []).map((c) => c.option).slice(0, b.options), said = []; let grew = 0;
    if (!opts.length) throw new StepFailed("nothing in the cart to edit");
    const lineOf = (o) => (W().activeCart?.() || []).find((c) => c.option === o), sum = (m) => Object.values(m || {}).reduce((a, v) => a + (+v || 0), 0);
    for (const o of opts) {
      const l0 = lineOf(o), was = W().itemQty(l0), sets = sum(l0.months) || 1;
      await d.cartTotals(); await d.openCartLine(o);
      const boxes = d.all(".qa-size input").filter((x) => !x.disabled), cur = boxes.map((x) => +x.value || 0);
      if (cur.length) { const k = cur.findIndex((v) => !v), at = k >= 0 ? k : 0; cur[at] += b.add; await d.fillSizes(cur); }
      else { const plus = d.all("[onclick^='bump('][onclick$=',1)']").filter(d.visible), x = plus[1] || plus[0]; if (!x) throw new StepFailed(`${o}: its sheet shows no sizes`); for (let k = 0; k < b.add; k++) { x.click(); await d.sleep(60); } }
      await d.addToCart(); await d.sleep(300);
      const now = W().itemQty(lineOf(o)), want = was + b.add * sets;
      if (now !== want) throw new StepFailed(`${o}: ${was} pcs before, ${now} after the edit, expected ${want}`);
      grew += now - was; said.push(`${o}: ${was} → ${now} pcs`);
    }
    const t = await syncState();
    if (t.qty !== before.qty + grew) throw new StepFailed(`the cart shows ${t.qty} pcs after the edit, expected ${before.qty + grew}`);
    return { edited: said.length, qty: t.qty, note: `${said.slice(0, 4).join(" · ")}${said.length > 4 ? ` · and ${said.length - 4} more` : ""} · cart ${before.qty} → ${t.qty} pcs` };
  }

  async function search(b) {
    await d.openBrand(b.brand);
    const total = d.productCount(), list = d.optionsShown(), term = list[3] || list[0];
    if (!term) throw new StepFailed(`no ${b.brand} products to search for`);
    await d.searchFor(term);
    const shown = d.optionsShown();
    if (!shown.length) throw new StepFailed(`no results for '${term}'`);
    const wrong = shown.filter((x) => !x.toLowerCase().includes(term.toLowerCase()));
    if (wrong.length) throw new StepFailed(`${wrong.length} result(s) don't match '${term}'`);
    await d.searchFor("");
    if (d.productCount() < total) throw new StepFailed("clearing the search did not bring all products back");
    return { term, results: shown.length, note: `searched ${term}: ${pl(shown.length, "result")}, all match · cleared: ${d.productCount()} products again` };
  }

  async function filter(b) {
    await d.openBrand(b.brand);
    const n = await d.chipBrand(b.brand);
    return { shown: n, note: `${b.brand}: every product shown belongs to it (${n} on screen)` };
  }

  // Open a report in the app's Reports tab and check its numbers against the cart, worked out independently.
  async function appReport(b) {
    if (!st.loggedIn) throw new StepFailed("log in first - reports are worked out from the app cart");
    const id = APP_REPORTS[b.name] || "brand";
    let q = null;
    for (let i = 0; i < 40 && !(q = W().qrep); i++) await d.sleep(250);
    if (!q) throw new StepFailed("the Reports tab did not load in the simulator");
    const names = q.list();
    const shownAs = q.open(id);
    if (!shownAs) throw noReport(b.name, names);
    await d.sleep(600);
    const Sx = W().eval("S"), prod = (o) => Sx.prodByOption[o] || null;
    const cart = (W().activeCart?.() || []).map((c) => {
      const sum = (m) => Object.values(m || {}).reduce((a, v) => a + (+v || 0), 0);
      return { option: c.option, p: prod(c.option), qty: W().itemQty(c), sets: sum(c.months), sizes: Object.values(c.ratios || {}).filter((v) => +v > 0).length };
    }).filter((c) => c.p);
    const nonCore = cart.filter((c) => c.p.IsCore !== true), core = cart.filter((c) => c.p.IsCore === true);
    const tot = (list) => list.reduce((a, c) => a + c.qty, 0);
    let note, out = { report: shownAs, shown: names.length };
    if (id === "qps") {
      for (let i = 0; i < 40 && /qr-spin/.test(d.D().querySelector("#screen")?.innerHTML || ""); i++) await d.sleep(250);
      const n = d.all(".qr-qps").length;
      note = `${shownAs}: ${n} scheme(s) from the server`; out.schemes = n;
    } else if (["mustBuy", "recommended", "adShoot"].includes(id)) {
      const rows = q.data() || [];
      const pick = { mustBuy: (p) => (+p.MinQuantity || 0) > 0, recommended: (p) => p.Promoted === true, adShoot: (p) => p.AdShoot === true }[id];
      const inCart = Object.fromEntries(cart.map((c) => [c.option, c.qty]));
      const want = Sx.products.filter((p) => pick(p) && (id !== "adShoot" || inCart[p.Option] != null));
      const bad = rows.filter((r) => (inCart[r.option] || 0) !== r.qty);
      if (rows.length !== want.length) throw new StepFailed(`${shownAs} lists ${rows.length} options but ${want.length} products qualify`);
      if (bad.length) throw new StepFailed(`${shownAs}: ${bad[0].option} shows ${bad[0].qty} pcs but the cart has ${inCart[bad[0].option] || 0}`);
      note = `${shownAs}: ${rows.length} options, ${rows.reduce((a, r) => a + r.qty, 0)} pcs booked`; out.options = rows.length;
    } else {
      const data = q.data() || [];
      const rows = data.flatMap((g) => g.rows);
      const qty = rows.reduce((a, r) => a + r.qty, 0), opts = rows.reduce((a, r) => a + r.option, 0);
      let wantQty, wantOpts, what;
      if (id === "core") { wantQty = tot(core); wantOpts = core.length; what = "core lines in the cart"; }
      else if (id === "offerMonth") { const l = nonCore.filter((c) => c.sets > 0); wantQty = tot(l); wantOpts = null; what = "non-core lines with offer months"; }
      else if (id === "sizeCat" || id === "sizeFit") { const l = cart.filter((c) => c.sets > 0); wantQty = tot(l); wantOpts = l.reduce((a, c) => a + c.sizes, 0); what = "size lines in the cart"; }
      else if (id === "target" || id === "bvc") {
        for (const g of data) for (const r of g.rows) {
          const l = nonCore.filter((c) => c.p.Brand === r.brand && c.p.Category === r.category);
          const amt = l.reduce((a, c) => a + (+c.p.MRP || 0) * c.qty, 0);
          if (r.qty !== tot(l) || Math.abs(r.amount - amt) > 0.01) throw new StepFailed(`${shownAs}: ${r.brand} / ${r.category} shows ${r.qty} pcs, ₹${r.amount} but the cart has ${tot(l)} pcs, ₹${amt}`);
        }
        wantQty = qty; wantOpts = opts; what = "lines with targets";
      } else { wantQty = tot(nonCore); wantOpts = nonCore.length; what = "non-core lines in the cart"; }
      if (qty !== wantQty) throw new StepFailed(`${shownAs} totals ${qty} pcs but the ${what} add up to ${wantQty} pcs`);
      if (wantOpts != null && opts !== wantOpts) throw new StepFailed(`${shownAs} counts ${opts} options but the cart has ${wantOpts} ${what}`);
      if (!data.length && wantQty) throw new StepFailed(`${shownAs} shows no data but the cart has ${wantQty} pcs`);
      note = data.length ? `${shownAs}: ${data.length} card(s), ${qty} pcs, ${opts} options = cart` : `${shownAs}: no data (${id === "target" || id === "bvc" ? "no targets for the booked brands/categories" : "nothing booked"})`;
      Object.assign(out, { cards: data.length, qty, options: opts });
    }
    const shot = d.D().querySelector("#screen")?.innerText?.slice(0, 1500) || "";
    q.home(); W().go("home"); await d.sleep(300);
    return { ...out, note, screen_text: shot };
  }

  // ---- portal setup for the report tests: target file rows and the retailer's WSP slot ----
  const setLastYear = (b) => portalLastYear(b, who.code, st.loggedIn);
  const setWspSlot = async (b) => { const r = await portalWspSlot(b, who.code, st.loggedIn); st.slotPending = !!r.pending; return r; };

  // ---- QPS / Growth % / WSP: read the numbers off the report screen, work out what they should be
  // from the server's data (QPS schemes, target file, product master) and the cart, and compare ----
  const num = (x) => { const v = parseFloat(String(x ?? "").replace(/[₹,\s]/g, "")); return isNaN(v) ? null : v; };
  const simS = () => W().eval("S");
  function cartLines() {
    const Sx = simS();
    return (W().activeCart?.() || []).map((c) => ({ option: c.option, p: Sx.prodByOption[c.option] || null, qty: W().itemQty(c) })).filter((c) => c.p && c.p.IsCore !== true);
  }
  async function openAppReport(id, label) {
    if (!st.loggedIn) throw new StepFailed("log in first - reports are worked out from the app cart");
    let q = null;
    for (let i = 0; i < 40 && !(q = W().qrep); i++) await d.sleep(250);
    if (!q) throw new StepFailed("the Reports tab did not load in the simulator");
    const names = q.list(), shown = q.open(id);
    if (!shown) throw noReport(label, names);
    await d.sleep(600);
    return { q, shown };
  }
  function readReportCards() {
    return d.all(".qr-card[data-key]").map((c) => {
      const t = c.querySelector("table.qr-table");
      const head = t ? [...t.querySelectorAll("thead th")].map((x) => x.innerText.replace(/[▲▼↑↓⇅]/g, "").trim()) : [];
      const rows = t ? [...t.querySelectorAll("tbody tr")].map((tr) => ({ total: tr.classList.contains("qr-total"), cells: [...tr.children].map((x) => x.innerText.trim()) })) : [];
      return { key: c.getAttribute("data-key"), head, rows };
    });
  }
  const leave = async (q) => { q.home(); W().go("home"); await d.sleep(300); };
  const targetFor = (brand, cat) => (simS().session?.Targets || []).find((t) => String(t.Brand).trim().toLowerCase() === String(brand).trim().toLowerCase() && String(t.Category).trim().toLowerCase() === String(cat).trim().toLowerCase()) || null;

  // QPS schemes are not fixed: people change them in the portal (Config > Manage QPS: code, Quantity/Value, slabs with
  // ConstraintValue and Growth %). Everything here is read live from the server (/api/product/getqps, what Manage QPS
  // saves) and the product master's QPS Code - no scheme, slab or number is written into the test.
  async function qpsSchemes() {
    const res = await W().api("GET", "/api/product/getqps", null, "TEST-QPS");
    return res?.Response || [];
  }
  // the scheme's products in this catalogue, its current quantity/value from the cart, last year's base from the target
  // file, the levels reached and what the next level needs
  function qpsState(sch) { const inCart = {}; cartLines().forEach((c) => { inCart[c.option] = c.qty; }); return qpsWork(sch, simS().products, inCart, targetFor); }
  function readQpsCard(code) {
    const card = d.one(`.qr-qps[data-qps="${code}"]`);
    if (!card) return null;
    const status = (card.querySelector(".qr-head")?.innerText || "").split("\n").map((x) => x.trim()).find((x) => /completed|unlocked/i.test(x)) || "";
    const total = card.querySelectorAll(".qr-dots .qr-dot").length;
    const levels = /Scheme completed/i.test(status) ? total : /not unlocked/i.test(status) ? 0 : +(status.match(/(\d+)\s+milestone/)?.[1] ?? NaN);
    if (!card.classList.contains("open")) card.querySelector(".qr-head").click();
    const body = card.querySelector(".qr-qbody")?.innerText || d.one(`.qr-qps[data-qps="${code}"] .qr-qbody`)?.innerText || "";
    return { name: card.querySelector(".qr-qname")?.innerText.trim() || code, status, total, levels, cur: num(body.match(/Current (?:Quantity|Value):\s*([\d.,]+)/)?.[1]) };
  }
  // one scheme on the open QPS report against the live server scheme: problems as text, "" = right
  function qpsCompare(sch, shown, expectLevels) { const s = qpsState(sch); return { s, problem: qpsProblem(s, shown, expectLevels) }; }

  async function qpsCheck(b) {
    const code = String(b.scheme || "").trim();
    const { q, shown: rep } = await openAppReport("qps", "QPS");
    for (let i = 0; i < 60 && /qr-spin/.test(d.D().querySelector("#screen")?.innerHTML || ""); i++) await d.sleep(250);
    const err = d.one(".qr-err"); if (err) { await leave(q); throw new StepFailed(`QPS report: ${err.innerText.trim()}`); }
    const all = await qpsSchemes();
    const list = code ? all.filter((r) => String(r.QPSCode) === code) : all;
    if (code && !list.length) { await leave(q); throw new StepFailed(`Manage QPS has no scheme "${code}" now (it has: ${all.map((r) => r.QPSCode).join(", ") || "none"}) - schemes change in the portal; leave the code empty to check every scheme`); }
    const extra = d.all(".qr-qps").map((x) => x.getAttribute("data-qps")).filter((c) => !all.some((r) => String(r.QPSCode) === c));
    const lines = [], problems = [];
    for (const sch of list) { const shown = readQpsCard(String(sch.QPSCode)); await d.sleep(150); const r = qpsCompare(sch, shown, code ? b.levels : null); lines.push(qpsLine(r.s, shown)); if (r.problem) problems.push(r.problem); }
    if (extra.length) problems.push(`the report shows scheme(s) Manage QPS no longer has: ${extra.join(", ")}`);
    await leave(q);
    if (problems.length) throw new StepFailed(problems.join(" | "));
    return { report: rep, schemes: list.map((r) => r.QPSCode), note: lines.join(" · ") };
  }

  // book enough of each scheme's products to unlock EVERY level, one level at a time (numbers live from Manage QPS),
  // checking the report after each. Big levels (thousands of units) are booked with Double/Triple Digit sizes and
  // several sets, so it stays a few options. A scheme with no products in this catalogue can't be unlocked: noted.
  async function qpsReach(b) {
    const code = String(b.scheme || "").trim();
    const all = await qpsSchemes();
    const list = code ? all.filter((r) => String(r.QPSCode) === code) : all;
    if (code && !list.length) throw new StepFailed(`Manage QPS has no scheme "${code}" now (it has: ${all.map((r) => r.QPSCode).join(", ") || "none"})`);
    const notes = [], problems = [], warn = [];
    for (const sch of list) {
      let s0 = qpsState(sch);
      if (!s0.groups.length) { warn.push(`${s0.code} "${s0.name}": no product carries this QPS code, so it can't be unlocked by booking`); continue; }
      if (s0.need == null) { notes.push(`${s0.code}: already completed (${s0.want} of ${s0.slabs.length})`); continue; }
      const g = s0.groups[0], start = s0.want; let booked = 0, rounds = 0;
      while (s0.need != null && rounds++ < 12) {
        const { units, pcs, sets, options: opts } = qpsPlan(s0, g.mrp);
        await book({ brand: g.brand, category: g.category, options: opts, sizes: 2, pcs, sets });
        booked += opts * 2 * pcs * sets;
        const s1 = qpsState(sch);
        const { q } = await openAppReport("qps", "QPS");
        for (let k = 0; k < 60 && /qr-spin/.test(d.D().querySelector("#screen")?.innerHTML || ""); k++) await d.sleep(250);
        const shown = readQpsCard(s0.code); const r = qpsCompare(sch, shown, null);
        await leave(q);
        if (r.problem) { problems.push(r.problem); break; }
        if (s1.want <= s0.want) { problems.push(`${s0.code}: booked ${units} more units for level ${s0.want + 1}, still ${pl(s1.want, "level")} - it needs ${s0.byQty ? Math.ceil(s0.need) : "₹" + s0.need.toFixed(2)}, have ${s1.curTxt}`); break; }
        s0 = s1;
      }
      notes.push(`${s0.code} "${s0.name}": ${start} → ${s0.want} of ${s0.slabs.length} level(s) with ${s0.curTxt} of ${g.category} (${booked} pcs booked)` + (s0.need == null ? " · completed" : ""));
    }
    if (problems.length) throw new StepFailed(problems.join(" | "));
    return { ...(warn.length ? { warning: true } : {}), note: notes.join(" · ") + (warn.length ? " · ⚠ " + warn.join(" · ") : "") };
  }

  async function growthCheck(b) {
    const brand = b.brand, cat = String(b.category || "").trim();
    const { q, shown } = await openAppReport("target", "Target vs Booking");
    const cards = readReportCards();
    const card = cards.find((c) => c.key === brand) || cards.find((c) => c.rows.some((r) => !r.total && r.cells[0] === cat));
    const t = targetFor(brand, cat);
    if (!t) { await leave(q); throw new StepFailed(`the target file has no ${brand} / ${cat} row for this retailer - Growth % needs last year's sales there`); }
    const row = card?.rows.find((r) => !r.total && r.cells[0] === cat);
    if (!row) { await leave(q); throw new StepFailed(`${shown} has no ${brand} / ${cat} row (rows only show for categories with a target)`); }
    const col = (name) => card.head.findIndex((h) => h.toLowerCase().startsWith(name.toLowerCase()));
    const gi = col("Growth"), ai = col("Amount"), qi = col("Qty"), li = col("LY Value");
    const shownGrowth = gi >= 0 ? row.cells[gi] : null;
    const lines = cartLines().filter((c) => c.p.Brand === brand && String(c.p.Category).trim() === cat);
    const qty = lines.reduce((a, c) => a + c.qty, 0), amt = lines.reduce((a, c) => a + c.qty * (+c.p.MRP || 0), 0);
    const ly = +t.LYSalesValue || 0;
    const want = ly ? (((amt - ly) / ly) * 100).toFixed(2) : "-";
    await leave(q);
    if (gi < 0) throw new StepFailed(`${shown} has no Growth % column (it only shows when last year's sales value isn't 0)`);
    if (qi >= 0 && num(row.cells[qi]) !== qty) throw new StepFailed(`${brand} / ${cat}: the report shows ${row.cells[qi]} pcs, the cart has ${qty}`);
    if (ai >= 0 && Math.abs((num(row.cells[ai]) ?? -1) - amt) > 0.5) throw new StepFailed(`${brand} / ${cat}: the report shows amount ${row.cells[ai]}, the cart is worth ₹${amt} at MRP`);
    if (li >= 0 && Math.abs((num(row.cells[li]) ?? -1) - ly) > 0.5) throw new StepFailed(`${brand} / ${cat}: the report shows last year ${row.cells[li]}, the target file has ₹${ly}`);
    if (String(shownGrowth) !== want && Math.abs((num(shownGrowth) ?? 1e9) - (num(want) ?? -1e9)) > 0.005) throw new StepFailed(`${brand} / ${cat}: Growth % shows ${shownGrowth}, should be ${want} ((₹${amt} − ₹${ly}) ÷ ₹${ly} × 100)`);
    const exp = String(b.expect ?? "").trim();
    if (exp && !/work/i.test(exp) && Math.abs((num(shownGrowth) ?? 1e9) - (num(exp) ?? -1e9)) > 0.005) throw new StepFailed(`${brand} / ${cat}: Growth % shows ${shownGrowth}, the test expected ${exp}`);
    return { report: shown, brand, category: cat, qty, amount: amt, last_year: ly, growth: shownGrowth,
      note: `${brand} / ${cat}: ${qty} pcs = ₹${amt} at MRP vs last year ₹${ly} → Growth ${shownGrowth}% = (${amt} − ${ly}) ÷ ${ly} × 100` };
  }

  async function wspCheck(b) {
    const pct = st.slotPending ? 0 : b.pct;             // the slot the test asked for is not on the retailer yet
    const { q, shown } = await openAppReport("wsp", "WSP");
    const cards = readReportCards(), lines = cartLines();
    if (!lines.length) { await leave(q); throw new StepFailed("nothing booked - the WSP report needs a cart"); }
    const groups = {};   // brand | category | MRP -> qty, WSP
    for (const c of lines) {
      const k = `${String(c.p.Brand).trim()}|${String(c.p.Category).trim()}|${Math.trunc(+c.p.MRP || 0)}`;
      (groups[k] ||= { qty: 0, wsp: c.p.WSP, mrp: +c.p.MRP || 0 }).qty += c.qty;
    }
    const bad = [], seen = [];
    let totalWant = 0, totalShown = 0;
    for (const card of cards) {
      const ci = card.head.findIndex((h) => /^category/i.test(h)), mi = card.head.findIndex((h) => /^mrp/i.test(h)), wi = card.head.findIndex((h) => /^wsp/i.test(h)), qi = card.head.findIndex((h) => /^qty/i.test(h));
      for (const r of card.rows) {
        if (r.total) { if (wi >= 0) totalShown += num(r.cells[wi + (r.cells.length - card.head.length)]) || 0; continue; }
        const k = `${card.key}|${r.cells[ci]}|${Math.trunc(num(r.cells[mi]) || 0)}`, g = groups[k];
        const w = num(r.cells[wi]), n = num(r.cells[qi]);
        if (!g) { if (n) bad.push(`${k.replace(/\|/g, " / ")} shows ${n} pcs but nothing like it is in the cart`); continue; }
        seen.push(k);
        if (n !== g.qty) bad.push(`${k.replace(/\|/g, " / ")}: ${n} pcs shown, cart has ${g.qty}`);
        if (Math.abs((w ?? -1) - (+g.wsp || 0)) > 0.005) bad.push(`${k.replace(/\|/g, " / ")}: WSP ${r.cells[wi]} shown, the server's price for this retailer is ${g.wsp}`);
        if (pct > 0 && Math.abs((w ?? -1) - g.mrp * pct / 100) > 0.011) bad.push(`${k.replace(/\|/g, " / ")}: WSP ${w} is ${(w / g.mrp * 100).toFixed(1)}% of MRP ${g.mrp}, the test expected ${pct}%`);
        totalWant += g.qty * (+g.wsp || 0);
      }
    }
    const missing = Object.keys(groups).filter((k) => !seen.includes(k));
    await leave(q);
    if (missing.length) bad.push(`not in the report: ${missing.map((k) => k.replace(/\|/g, " / ")).join(", ")}`);
    if (pct > 0 && Object.values(groups).some((g) => !(+g.wsp > 0))) bad.push("WSP is 0 - this retailer's Country has no C1-C10 price in the product master");
    if (bad.length) throw new StepFailed(bad.slice(0, 3).join("; "));
    const ex = Object.entries(groups).slice(0, 3).map(([k, g]) => `${k.split("|").slice(0, 2).join(" / ")} MRP ${g.mrp} → WSP ${g.wsp} (${(g.wsp / g.mrp * 100).toFixed(1)}%) × ${g.qty}`);
    return { report: shown, rows: seen.length, wsp_value: Math.round(totalWant * 100) / 100, note: `${ex.join(" · ")} · total WSP value ₹${totalWant.toFixed(2)}` };
  }

  // Reports > Size Wise > tap a size > tick options > Edit Size > (Double/Triple Digit) > type > Save Changes,
  // all by tapping the screen like a tester, then check the cart and the report took the new ratio.
  async function editSize(b) {
    if (!st.loggedIn) throw new StepFailed("log in first - the Size Wise report is built from the app cart");
    let q = null;
    for (let i = 0; i < 40 && !(q = W().qrep); i++) await d.sleep(250);
    if (!q) throw new StepFailed("the Reports tab did not load in the simulator");
    await d.click(`.nav-it[onclick="go('reports')"]`);
    const id = b.report === "Size at Fit" ? "sizeFit" : "sizeCat";
    const item = d.one(`.qr-item[data-report="${id}"]`);
    if (!item) throw noReport(b.report, q.list());
    item.click(); await d.sleep(500);
    const data = q.data() || [];
    let ri = -1, rj = -1;
    const want = String(b.size || "").trim().toLowerCase();
    data.some((g, i) => g.rows.some((r, j) => (!want || r.size.toLowerCase() === want) && ((ri = i), (rj = j), true)));
    if (ri < 0) throw new StepFailed(want ? `no size "${b.size}" in the ${b.report} report - booked sizes: ${[...new Set(data.flatMap((g) => g.rows.map((r) => r.size)))].join(", ") || "none"}` : `the ${b.report} report is empty - book something first`);
    const size = data[ri].rows[rj].size, card = data[ri].key;
    await d.click(`td[onclick="qrep.row(${ri},${rj})"]`); await d.sleep(400);
    const rows = q.data() || [];
    const n = b.options ? Math.min(b.options, rows.length) : rows.length;
    // tick: select-all for all, else row by row (moving through the pages of 10)
    if (n === rows.length) await d.click("#qrAll");
    else {
      let ticked = 0;
      while (ticked < n) {
        for (const box of d.all(".qr-rowck").filter(d.visible)) { if (ticked >= n) break; if (!box.checked) { box.click(); ticked++; await d.sleep(80); } }
        if (ticked < n) { const next = d.all(".qr-pager button")[1]; if (!next || next.disabled) break; next.click(); await d.sleep(200); }
      }
    }
    const picked = q.selected();
    if (picked.length !== n) throw new StepFailed(`ticked ${picked.length} options, wanted ${n}`);
    const Sx = W().eval("S");
    const before = Object.fromEntries((W().activeCart() || []).map((c) => [c.option, { ...c.ratios }]));
    const cartQty = () => (W().activeCart() || []).reduce((a, c) => a + W().itemQty(c), 0);
    const qtyBefore = cartQty();
    await d.click("#qrEditSize"); await d.sleep(300);
    const digits = String(b.value).length;
    if (digits === 2) await d.click("#qrDouble");
    if (digits === 3) await d.click("#qrTriple");
    d.fill("#qrSizeVal", String(b.value)); await d.sleep(150);
    await d.click("#qrSave"); await d.sleep(500);
    if (d.one("#qrSheet")) throw new StepFailed(`Save Changes did nothing - the box has "${d.one("#qrSizeVal")?.value}"`);
    // check every option: ticked ones have the new ratio for that size, the rest are unchanged
    const after = Object.fromEntries((W().activeCart() || []).map((c) => [c.option, c.ratios]));
    for (const [opt, r0] of Object.entries(before)) {
      const r1 = after[opt] || {};
      for (const k of Object.keys(r0)) {
        const exp = picked.includes(opt) && k === size ? b.value : r0[k];
        if ((+r1[k] || 0) !== exp) throw new StepFailed(`${opt} size ${k}: ratio is ${r1[k] ?? 0}, expected ${exp}`);
      }
    }
    // the report row for that size must now be sum(ratio x sets) over the cart
    const sets = (c) => Object.values(c.months || {}).reduce((a, v) => a + (+v || 0), 0);
    const g = (q.data() || []).find((x) => x.key === card);
    const shown = g?.rows.find((r) => r.size === size)?.qty || 0;
    const expQty = (W().activeCart() || []).filter((c) => { const p = Sx.prodByOption[c.option]; return p && `${p.Brand}|${p.Category}${id === "sizeFit" ? "|" + p.Fit : ""}` === card && sets(c) > 0; })
      .reduce((a, c) => a + (+c.ratios[size] || 0) * sets(c), 0);
    if (shown !== expQty) throw new StepFailed(`${b.report}: size ${size} shows ${shown} pcs after the edit, the cart says ${expQty}`);
    const shot = d.D().querySelector("#screen")?.innerText?.slice(0, 1500) || "";
    q.home(); W().go("home"); await d.sleep(300);
    const t = await d.cartTotals(); st.expected = t.qty; st.lines = lines();
    if (t.qty !== cartQty()) throw new StepFailed(`Cart screen shows ${t.qty} pcs but the edited lines add up to ${cartQty()}`);
    return { report: b.report, card: card.split("|").join(" / "), size, value: b.value, options: picked.length, cart_before: qtyBefore, cart_after: t.qty,
      note: `${card.split("|").join(" / ")} size ${size} → ${b.value} on ${picked.length} option(s): size row ${shown} pcs, cart ${qtyBefore} → ${t.qty} pcs`, screen_text: shot };
  }

  // ---- several retailers logged in together ----
  const multi = { exp: {}, lines: {}, cursor: {} };   // per retailer: pcs and options booked through the shared sheet
  const Q = () => W().qhome;
  const retailerList = () => Q()?.retailers?.() || [];
  async function addRetailer(b) {
    if (!st.loggedIn) throw new StepFailed("log in first - Add Retailers is in the app's menu");
    const n0 = retailerList().length;
    if (n0 >= 6) throw new StepFailed("6 retailers are already logged in - the app allows no more");
    const r = await portalAdmin("create_retailer", { type: "Booking", name: b.name || retailerName(env.caseName, String(n0 + 1)) });
    W().go("retailers"); await d.sleep(300);
    await d.click("#qhAddRetailer"); await d.sleep(200);
    d.fill("#qhCode", r.code); d.fill("#qhPass", r.password);
    await d.click("#qhLogin");
    const end = Date.now() + 90000;
    while (Date.now() < end) {
      const dlg = d.one(".qa-dlg");
      if (dlg) { const t = dlg.innerText.replace(/\s+/g, " ").trim(); d.one(".qa-dlg button")?.click(); throw new StepFailed(`adding ${r.code}: the app said "${t.slice(0, 140)}"`); }
      if (retailerList().length > n0 && !d.one(".qa-loading")) break;
      await d.sleep(400);
    }
    if (retailerList().length <= n0) throw new StepFailed(`${r.code} did not appear in Add Retailers within 90s`);
    const card = d.all(".qh-rcard").find((c) => c.getAttribute("data-retailer") === r.code);
    if (!card) throw new StepFailed(`${r.code} logged in but has no card on the Add Retailers page`);
    multi.exp[r.code] = 0; multi.lines[r.code] = 0;
    (facts.retailers ||= []).push({ code: r.code, name: r.name });
    W().go("home"); await d.sleep(300);
    return { retailer: r.code, name: r.name, retailers: retailerList().length, note: `Created ${r.code} · ${r.name} in the portal and added it in the app - ${retailerList().length} retailers logged in` };
  }
  async function multiBook(b) {
    const codes = retailerList().map((x) => x.code);
    if (codes.length < 2) throw new StepFailed("only one retailer is logged in - add retailers first");
    codes.forEach((c) => { multi.exp[c] ||= 0; multi.lines[c] ||= 0; });
    const has = (code, opt) => (Q()._all().find((x) => x.code === code)?.cart || []).some((l) => l.option === opt && !l.deleted);
    let i = multi.cursor[b.brand] || 0, booked = 0, pcs = 0, exhausted = false, t0 = Date.now();
    await d.openBrand(b.brand);
    while (booked < b.options) {
      if (!cards().length) await d.openBrand(b.brand);            // Add to cart goes back to Home
      let list = cards();
      while (list.length <= i) { const more = d.one(".loadmore"); if (!more || !d.visible(more)) break; more.click(); await d.sleep(150); list = cards(); }
      const card = list[i++];
      if (!card) { exhausted = true; break; }
      const opt = optionOf(card);
      if (codes.some((c) => has(c, opt))) continue;               // already booked for someone - keep the counts exact
      card.click();
      await d.waitSel("#qaSheet[data-multi]", 15000);
      const cols = +d.one("#qaSheet").getAttribute("data-multi");
      if (cols !== codes.length) throw new StepFailed(`${opt}: the booking sheet has ${cols} retailer columns, ${codes.length} retailers are logged in`);
      const per = [];
      for (let r = 0; r < cols; r++) {
        const boxes = d.all(`.qa-mi[data-r="${r}"]`).filter((x) => !x.disabled);
        if (boxes.length < b.sizes) throw new StepFailed(`${opt}: only ${boxes.length} sizes can be booked, the step asks for ${b.sizes}`);
        boxes.forEach((box, k) => { const v = k < b.sizes ? String(b.pcs) : ""; if (box.value !== v) d.fill(`.qa-mi[data-r="${r}"][data-i="${box.getAttribute("data-i")}"]`, v); });
        const plus = d.all(`.qa-mplus[data-r="${r}"]`)[0];
        if (!plus) throw new StepFailed(`${opt} has no offer month to add sets to`);
        const cur = +(plus.parentElement.querySelector(".qa-sets")?.textContent || 0);
        for (let k = cur; k < b.sets; k++) { d.all(`.qa-mplus[data-r="${r}"]`)[0].click(); await d.sleep(15); }
        const shown = +(d.one(`.qa-mtot[data-r="${r}"]`)?.textContent || 0), want = b.sizes * b.pcs * b.sets;
        if (shown !== want) throw new StepFailed(`${opt}, ${codes[r]}: the sheet shows ${shown} pcs, expected ${want}`);
        per.push(shown);
      }
      await d.click("#qaAdd"); await d.sleep(250);
      const dlg = d.one(".qa-dlg");
      if (dlg) throw new StepFailed(`${opt}: the app said "${dlg.innerText.replace(/\s+/g, " ").trim().slice(0, 140)}"`);
      const missing = codes.filter((c) => !has(c, opt));
      if (missing.length) throw new StepFailed(`${opt} was not added to the cart of ${missing.join(", ")}`);
      codes.forEach((c, r) => { multi.exp[c] += per[r]; multi.lines[c]++; });
      booked++; pcs += per.reduce((a, x) => a + x, 0);
    }
    multi.cursor[b.brand] = i;
    if (booked < b.options && !(exhausted && booked > 0)) throw new StepFailed(`booked only ${booked} of ${b.options} ${b.brand} options`);
    W().go("home"); await d.sleep(300);
    return { brand: b.brand, booked, retailers: codes.length, pcs, seconds: Math.round((Date.now() - t0) / 1000),
      note: `${booked} option(s) × ${codes.length} retailers in one sheet each = ${pcs} pcs` + (booked < b.options ? ` (only ${booked} ${b.brand} options left)` : "") };
  }
  async function multiCheck() {
    W().go("retailers"); await d.sleep(500);
    const shown = Object.fromEntries(d.all(".qh-rcard").map((c) => [c.getAttribute("data-retailer"), +((c.innerText.match(/Total Quantity:\s*(\d+)/) || [])[1] || 0)]));
    const bad = [], out = [];
    for (const x of Q()._all()) {
      const lines = (x.cart || []).filter((l) => !l.deleted).length;
      const exp = multi.exp[x.code] ?? 0, expL = multi.lines[x.code] ?? 0;
      out.push(`${x.code}: ${shown[x.code]} pcs / ${lines} options`);
      if (shown[x.code] !== exp || lines !== expL) bad.push(`${x.code} shows ${shown[x.code]} pcs / ${lines} options, expected ${exp} pcs / ${expL} options`);
    }
    W().go("home"); await d.sleep(300);
    if (bad.length) throw new StepFailed(bad.join("; "));
    return { retailers: out.length, note: out.join(" · ") };
  }
  async function multiConfirm(name, second) {
    const codes = retailerList().map((x) => x.code), totalLines = Object.values(multi.lines).reduce((a, x) => a + x, 0);
    Object.assign(facts, await step(name, async () => {
      await d.cartTotals();
      await d.click("#qaCartSave");
      await d.waitSel("#sig", 30000); await d.sleep(300);
      await d.sign();
      const mark = d.log()[0], t0 = Date.now();
      await d.click("#qaSubmit"); await d.sleep(300);
      const must = d.one(".qa-dlg");
      if (must && /MustBuy/.test(must.innerText)) d.all(".qa-dlg button").find((x) => /bypass/i.test(x.innerText))?.click();
      const res = await d.waitFor(() => {
        const L = d.log(); const k = L.indexOf(mark); const fresh = k < 0 ? L : L.slice(0, k);
        const ok = fresh.find((l) => /All \d+ retailers saved and confirmed/.test(l));
        if (ok) return { ok };
        const stop = fresh.find((l) => l.includes("CONFIRM stopped at"));
        const dlg = d.one(".qa-dlg");
        if (stop || (dlg && d.visible(dlg))) return { bad: (stop || "") + (dlg ? " | pop-up: " + dlg.innerText.replace(/\s+/g, " ").trim() : "") };
        return null;
      }, 3600 * 1000, '"All retailers saved and confirmed" in the API log');
      if (res.bad) throw new StepFailed(`error while saving: ${res.bad.replace(/^[—\s\d:.·|]+/, "").slice(0, 220)}`);
      await d.waitFor(() => (d.screenText().includes("submitted successfully") && d.one("#qaLogout")) || null, 20000, '"Booking has been submitted successfully"');
      const confirmed = d.log().filter((l) => l.includes("ORDER CONFIRMED for")).length;
      return { retailers: codes.length, seconds: Math.round((Date.now() - t0) / 1000), note: `${codes.length} retailers synced and confirmed one after another in ${Math.round((Date.now() - t0) / 1000)}s (${confirmed} confirm line(s) in the log)` };
    }));
    await step(second, async () => {
      const mark = d.log()[0];
      await d.click("#qaLogout");
      await d.waitFor(() => {
        const dlg = d.one(".qa-dlg"); if (dlg && d.visible(dlg)) throw new StepFailed(`error pop-up while logging out: ${dlg.innerText.replace(/\s+/g, " ").trim().slice(0, 160)}`);
        return d.one("#inCode") || null;
      }, 300000, "the login screen");
      const L = d.log(); const k = L.indexOf(mark); const fresh = k < 0 ? L : L.slice(0, k);
      const ms = (fresh.find((l) => l.includes("Logout finished in")) || "").match(/(\d+) ms/);
      const calls = fresh.filter((l) => /\/api\/Login\/Logout/.test(l)).length;
      return { logout_ms: ms ? +ms[1] : null, calls, note: `Logout for ${codes.length} retailers took ${ms ? ms[1] + " ms" : "?"} (${calls} logout call(s)) → login screen` };
    });
    st.loggedIn = false; st.expected = 0; st.lines = 0; st.kept = null;
    multi.confirmed = { ...multi.exp };
  }
  async function multiPortal() {
    if (!env.portalLive) throw new StepFailed("the portal check isn't available here");
    const want = multi.confirmed || multi.exp, bad = [], out = [];
    for (const [code, exp] of Object.entries(want)) {
      let q = null;
      for (let i = 0; i < 5; i++) { q = liveQty(await env.portalLive(code).catch(() => null)); if (q === exp) break; await d.sleep(3000); }
      out.push(`${code}: ${q} pcs`);
      if (q !== exp) bad.push(`${code}: Live Orders ${q} pcs, the app booked ${exp} pcs`);
    }
    if (bad.length) throw new StepFailed(bad.join("; "));
    return { retailers: out.length, note: "Live Orders = app booking for every retailer · " + out.join(" · ") };
  }

  for (const b0 of steps) {
    const [name, second] = blockSteps(b0);
    stepNo = steps.indexOf(b0);
    const b = b0.brand && b0.brand !== "Any" && b0.brand !== "All" ? { ...b0, brand0: b0.brand, brand: d.brandName(b0.brand) } : b0;
    if (IN_APP.has(b.type) && !st.loggedIn) st.pendingLogin = true;
    switch (b.type) {
      case "login": await step(name, doLogin); break;
      case "empty_cart": await step(name, async () => { const r = await d.emptyCart(); st.expected = 0; st.lines = 0; return r; }); break;
      case "book": await step(name, () => book(b)); break;
      case "check_cart": await step(name, async () => {
        const t = await d.cartTotals(); const l = lines();
        if (t.qty !== st.expected || l !== st.lines) throw new StepFailed(`cart shows ${t.qty} pcs / ${l} options, expected ${st.expected} pcs / ${st.lines} options`);
        return { qty: t.qty, options: l, amount: t.amount };
      }); break;
      case "remove": await step(name, () => remove(b)); break;
      case "sync": await step(name, async () => ({ note: "nothing to wait for: the app saves only with SAVE → sign → Submit, never in the background" })); break;
      case "confirm":
        Object.assign(facts, await step(name, async () => {
          const t = await d.cartTotals();
          const r = await d.confirmOrder();
          st.lastQty = t.qty; const lo = await portalAfter(t.qty); return lo ? { ...r, note: `${r.note || r.server_message || "submitted"}${lo}` } : r;
        }));
        await step(second, () => d.waitLoggedOut());
        st.expected = 0; st.lines = 0; st.kept = null; st.loggedIn = false; break;
      case "logout": await step(name, async () => {
        const t = await d.cartTotals(); const n = lines();
        const r = await d.logout();
        if (n && r && r.order_id) facts.order_id = r.order_id;
        const lo = n ? await portalAfter(t.qty) : ""; if (lo && r && typeof r === "object") r.note = (r.note || "") + lo;
        // after a submit the order is confirmed: a later login starts from whatever the server gives back
        st.kept = null; st.loggedIn = false; st.lastQty = t.qty; st.expected = 0; st.lines = 0; st.rtbSyncedAt = Date.now() - 5000; return r;
      }); break;
      case "cart_edit": await step(name, () => cartEdit(b)); break;
      case "search": await step(name, () => search(b)); break;
      case "filter": await step(name, () => filter(b)); break;
      case "wait": await step(name, async () => { await d.sleep(b.seconds * 1000); return `${b.seconds}s`; }); break;
      case "create_retailer": await step(name, async () => {
        const r = await portalAdmin("create_retailer", { type: b.rtype, name: b.name || retailerName(env.caseName), region: b.region });
        switchTo(r); st.kept = null; st.lastQty = 0;
        // a brand-new retailer has nothing in Live Orders yet - that is the "before"
        facts.portal_before = { listed: false, quantity: 0, retailer: r.code, created: true };
        facts.qty_before = { items: 0, units: 0, lines: [] };
        return { retailer: r.code, name: r.name, type: r.type, note: `Created ${r.type} retailer ${r.code} · ${r.name} · the next login uses it` };
      }); break;
      case "use_retailer": await step(name, async () => {
        const need = plan(stepNo), portal = window.__qPortal === "qa" ? "QA" : "debug";
        const opOk = async (c) => !need.openPortal || (await portalAdmin("order_status", { retailer: c }).catch(() => ({}))).status === 2;
        if (!b.code || b.code === qr.code) {
          if (!qr.code) return { warning: true, note: await standIn("no login retailer is set for this portal"), retailer: who.code };
          switchTo({ code: qr.code, password: qr.pw }); st.kept = null; st.lastQty = null;
          if (!(await opOk(qr.code))) return { warning: true, note: await standIn(`the login retailer ${qr.code} is not Open Portal on ${portal}, which this test needs`), retailer: who.code };
          return { retailer: qr.code, note: `the login retailer ${qr.code}` };
        }
        let r = null;
        try { r = await portalAdmin("find_retailer", { query: b.code }); }
        catch (e) { if (!/no retailer|not found|does not exist/i.test(e.message)) throw e; }
        if (!r) return { warning: true, note: await standIn(`retailer ${b.code} does not exist on the ${portal} portal`), retailer: who.code };
        if (!(await opOk(r.code))) return { warning: true, note: await standIn(`retailer ${r.code} is not Open Portal on ${portal}, which this test needs`), retailer: who.code };
        switchTo(r); st.kept = null; st.lastQty = null;
        facts.portal_before = env.portalLive ? await env.portalLive(r.code).catch(() => null) : null;
        facts.qty_before = null;
        return { retailer: r.code, note: `${r.type} retailer ${r.code} · ${r.name} · the next login uses it` };
      }); break;
      case "copy_order": await step(name, async () => {
        const to = b.to || who.code, from = b.from || qr.code;
        if (to === who.code) st.lastQty = null;   // the server's order for this retailer changes - log in to see it
        return portalCopy(b, from, to, env);
      }); break;
      case "report": await step(name, () => portalReport(b, who.code, env)); break;
      case "portal_check": await step(name, async () => {
        if (!env.portalLive) throw new StepFailed("the portal check isn't available here");
        let app, how;
        if (st.loggedIn) {
          const pend = W().dirtyItems?.().length || 0;
          app = (await d.cartTotals()).qty; how = "app cart";
          if (pend) { st.deferPortal = true; return { retailer: who.code, app, note: `the cart (${app} pcs) has ${pend} line(s) not saved yet - nothing is saved in the background, so Live Orders is compared right after the next Submit` }; }
        } else if (st.lastQty != null) { app = st.lastQty; how = "app cart when it last left the app"; }
        else throw new StepFailed("log in first - there is no app cart to compare with");
        // the portal can be a few seconds behind a save
        let x = null, q = null;
        for (let i = 0; i < 5; i++) { x = await env.portalLive(who.code); q = liveQty(x); if (q === app) break; await d.sleep(3000); }
        if (q !== app) {
          const lo = st.op ? await liveOrdersNote(who.code, who.pw, q, app) : ""; if (lo) return { retailer: who.code, app, portal: q, warning: true, note: `${who.code}: ${how} ${app} pcs${lo}` };
          throw new StepFailed(`Live Orders shows ${q} pcs for ${who.code} but the ${how} has ${app} pcs`);
        }
        return { retailer: who.code, app, portal: q, note: `${who.code}: ${how} ${app} pcs = Live Orders ${q} pcs` };
      }); break;
      case "app_report": await step(name, () => appReport(b)); break;
      case "qps_check": await step(name, () => qpsCheck(b)); break;
      case "qps_reach": await step(name, () => qpsReach(b)); break;
      case "rate": await step(name, async () => { const r = await rate(b); if (st.omQty) st.omQty.lastRated = true; return r; }); break;
      case "rtb_config": await step(name, () => rtbConfig(b)); break;
      case "rtb_book": await step(name, () => rtbBook(b)); break;
      case "scan_book": await step(name, async () => { throw new StepFailed("the simulator has no scanner - run this test on the Real app or on a tablet"); }); break;
      case "book_mix": case "multi_mix": case "export_cart": case "export_check": await step(name, async () => { throw new StepFailed("Export cart is a feature of the app itself - run this test on the Real app"); }); break;
      case "rating_portal": await step(name, () => ratingPortal()); break;
      case "rtb_portal": await step(name, () => rtbPortal()); break;
      case "set_last_year": await step(name, () => setLastYear(b)); break;
      case "set_wsp_slot": await step(name, () => setWspSlot(b)); break;
      case "growth_check": await step(name, () => growthCheck(b)); break;
      case "wsp_check": await step(name, () => wspCheck(b)); break;
      case "app_edit_size": await step(name, () => editSize(b)); break;
      case "add_retailer": await step(name, () => addRetailer(b)); break;
      case "multi_book": await step(name, () => multiBook(b)); break;
      case "multi_check": await step(name, () => multiCheck()); break;
      case "multi_confirm": await multiConfirm(name, second); break;
      case "multi_portal_check": await step(name, () => multiPortal()); break;
      case "open_portal": await step(name, async () => {
        if (st.loggedIn) throw new StepFailed("log out first - the ASM opens the order after the retailer has submitted at the venue");
        const r = await portalAdmin("open_portal", { retailer: who.code });
        st.lastQty = null;
        facts.open_portal = { retailer: r.retailer, order_id: r.order_id, venue_qty: r.venue_qty };
        return { retailer: r.retailer, order_id: r.order_id, status: r.status_name, venue_qty: r.venue_qty, current_qty: r.current_qty,
          note: `${r.message} · ${r.retailer} order #${r.order_id} (ASM ${r.asm}) · venue ${r.venue_qty} pcs` };
      }); break;
      case "order_module": await step(name, () => {
        if (st.loggedIn) throw new StepFailed("log out first - the order must be submitted before it is changed in the portal, and the app reads it again at the next login");
        return portalOrderModule(b, who, st, env.progress);
      }); break;
      case "op_check": await step(name, async () => {
        const submitted = b.expect === "Submitted";
        let r = null;
        for (let i = 0; i < 5; i++) { r = await portalAdmin("order_status", { retailer: who.code }); if (r.status === 2) break; await d.sleep(3000); }
        const want = 2;   // Open Portal stays "Open for Post Venue Booking" - submitting does not change it
        if (r.status !== want) throw new StepFailed(`${who.code}'s order is "${r.status_name}" (status ${r.status}), expected "Open for Post Venue Booking" (Open Portal)${submitted ? " - it stays open after the retailer submits" : ""}`);
        if (!submitted) {
          if (st.loggedIn && !st.op) throw new StepFailed("the order is open for post venue booking but the app logged in the normal way (no Open Portal session)");
          // logged in the Open Portal way: the app's cart must hold the open order with its pieces
          let cart = null;
          if (st.loggedIn && st.op && +simS().session?.RetailerType === 2) {
            const c = W().activeCart() || [];
            return ratingCartCheck({ options: c.length, rated: c.filter((x) => x.rating).length }, who.code, r);
          }
          if (st.loggedIn && st.op) {
            cart = (await d.cartTotals()).qty;
            if (cart !== r.current_qty) throw new StepFailed(`the app cart shows ${cart} pcs but ${who.code}'s open order has ${r.current_qty} pcs - the confirmed order did not load into the cart`);
          }
          return { retailer: who.code, order_id: r.order_id, status: r.status_name, venue_qty: r.venue_qty, current_qty: r.current_qty, ...(cart != null ? { app_cart: cart } : {}),
            note: `${who.code} order #${r.order_id}: ${r.status_name} · venue ${r.venue_qty} pcs, current ${r.current_qty} pcs` + (cart != null ? ` · app cart ${cart} pcs = order` : "") };
        }
        // what the app submitted (sim-openportal.js keeps the cart; the real submit is PostVenueSendMail, which lists no lines)
        const sub = (() => { try { return W().__opSubmit || null; } catch { return null; } })();
        if (!sub || sub.code !== who.code) throw new StepFailed("no Open Portal submit in this session to check (log in, book and Log out first)");
        // the Open Portal cart = the confirmed order (loaded at login with its pieces) + what was booked post venue
        const booked = Object.entries(sub.booked).filter(([, q]) => q > 0);
        const pcs = booked.reduce((a, [, q]) => a + q, 0);
        const venue = facts.open_portal?.retailer === who.code ? facts.open_portal.venue_qty : r.venue_qty;
        // 1. Retailer Status: venue quantity untouched, current = the submitted cart
        if (r.venue_qty !== venue) throw new StepFailed(`the venue quantity changed from ${venue} to ${r.venue_qty} pcs - post-venue booking must not touch it`);
        if (r.current_qty !== pcs) throw new StepFailed(`Retailer Status shows current ${r.current_qty} pcs, but the app submitted ${pcs} pcs (venue ${venue} + ${pcs - venue} post venue)`);
        // 2. Live Orders in Application must show the whole order too, not only the post-venue part
        let live = null;
        if (env.portalLive) {
          for (let i = 0; i < 5; i++) { live = liveQty(await env.portalLive(who.code).catch(() => null)); if (live === pcs) break; await d.sleep(3000); }
          if (live !== pcs && !omLiveNote(st, who.code, live, pcs)) throw new StepFailed(`Live Orders shows ${live} pcs for ${who.code}, but the whole order is ${pcs} pcs (venue ${venue} + ${pcs - venue} post venue)`);
        }
        // 2. if the submit answer lists lines (one row per option × size × offer month), each booked option must match
        let rowsNote = "the submit answer listed no lines";
        if (sub.rows.length) {
          const got = {};
          for (const x of sub.rows) got[x.Option] = (got[x.Option] || 0) + (+x.CartQty || 0);
          const bad = booked.filter(([o, q]) => got[o] !== q).map(([o, q]) => `${o}: booked ${q} pcs, submitted ${got[o] ?? 0}`);
          if (bad.length) throw new StepFailed(`submitted quantities differ for ${bad.length} option(s): ${bad.slice(0, 3).join("; ")}`);
          rowsNote = `${sub.rows.length} row(s) in the submit answer match`;
        }
        const lo = omLiveNote(st, who.code, live, r.current_qty) || await liveOrdersNote(who.code, who.pw, live, r.current_qty);
        return { retailer: who.code, order_id: r.order_id, status: r.status_name, options_booked: booked.length, pcs_booked: pcs, ...(lo ? { warning: true } : {}),
          venue_qty: r.venue_qty, current_qty: r.current_qty, live_orders: live, rows_submitted: sub.rows.length,
          note: `${who.code} order #${r.order_id}: ${r.status_name} · current ${r.current_qty} pcs = venue ${venue} + ${pcs - venue} post venue (${booked.length} option(s))`
            + (lo || (live != null ? ` · Live Orders ${live} pcs` : "")) + ` · ${rowsNote}` };
      }); break;
      case "live_orders": await step(name, async () => {
        const c = b.retailer || who.code;
        if (!env.portalLive) throw new StepFailed("the portal check isn't available here");
        const x = await env.portalLive(c);
        return { retailer: c, quantity: liveQty(x), note: x.listed ? `${c}: ${x.quantity} pcs · ${x.row?.amount_lakhs ?? "–"} lakhs · ${x.row?.confirmed || ""}` : `${c} is not in Live Orders (0 pcs)` };
      }); break;
    }
  }
}
