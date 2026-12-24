// Tradeshow situations on the Real app, done the way a retailer does them: on the app's screen. The result is read where
// people look during a show - the app's screen and the portal's "Live Orders in Application".
// The phone and its internet are played by phone-env.js; the app and its server calls are the real ones.
import { StepFailed, portalAdmin, portalStream, retailerName, catalogueFor } from "./sim.js";
import { realDriver } from "./realapp.js";
import { idDriver } from "./realid.js";
import { phoneEnv } from "./phone-env.js";
import { wsleep } from "./wtimer.js";

const short = (t, n = 150) => String(t || "").replace(/\s+/g, " ").trim().slice(0, n);
const secs = (ms) => { const s = Math.round(ms / 1000); return s < 90 ? `${s}s` : `${Math.floor(s / 60)} min ${s % 60}s`; };
const BUSY = /Logging in|Fetching|Saving|Submitting|Syncing|Loading|Please wait/i;
// a message nobody at a tradeshow understands
const TECHNICAL = /null check|exception|is not a subtype|NoSuchMethod|type '|stack|undefined|FormatException|RangeError/i;

const SETTING = { otp: "Should Confirm Order with OTP", pack: "Pack_Based_Buying", p20: "Use P20 for RaymondHome" };
const codesOf = (t) => [...new Set(String(t || "").split(/[\s,]+/).filter(Boolean))];

// a second phone beside the first one; twoPhones(false) takes it away again. Returns its frame
export function twoPhones(on) {
  const slot = document.querySelector("#phoneSlot"); if (!slot) return null;
  let two = document.querySelector("#phoneSlot2");
  if (!on) { if (two) two.remove(); const w = document.querySelector("#twoPhones"); if (w) { w.replaceWith(slot); } window.dispatchEvent(new Event("resize")); return null; }
  if (!two) {
    two = document.createElement("div"); two.className = "phone"; two.id = "phoneSlot2";
    two.innerHTML = [...slot.children].filter((e) => !/simClip|simGuard|phAlt/.test(e.id)).map((e) => e.outerHTML.replace(/ id="[^"]*"/g, "")).join("") + `<div class="simclip real"><iframe title="QServe app, phone 2"></iframe></div>`;
    const w = document.createElement("div"); w.id = "twoPhones"; w.style.cssText = "display:flex;gap:18px;justify-content:center;align-items:flex-start;padding:2px 6px";
    slot.replaceWith(w); w.append(slot, two);
    for (const p of [slot, two]) p.style.setProperty("--pw", "150px");
    const keep = () => { slot.style.removeProperty("--pw"); }; two.addEventListener("DOMNodeRemoved", keep, { once: true });
  }
  window.dispatchEvent(new Event("resize"));
  const f = two.querySelector("iframe"), clip = two.querySelector(".simclip"), scale = clip.clientWidth / 412;
  f.style.cssText = `width:412px;height:${Math.round(clip.clientHeight / scale)}px;transform:scale(${scale});left:0;top:0`;
  return f;
}

export function tradeshow(o) {
  const { st, who, facts, say, live, doLogin, setDriver, sentAll } = o;
  const phones = { 1: { id: 1, frame: o.frame, env: null, d: o.d, st: null } }; let cur = phones[1];
  const T = { undo: [], mark: null, markWhat: "", lastLive: null, booked: {} };
  const D = () => cur.d, E = () => cur.env;

  // ---------- small helpers ----------
  const texts = () => D().read().all.filter((n) => n.kind === "text").map((n) => n.label).join(" | ");
  const submitted = (s) => s.has(/submitted\s+successfully/i);
  const busyBox = (g) => BUSY.test(g.text) && g.text.length < 80;
  // what the phone shows: home (the five tabs) · login · submitted · message · other
  function where() {
    const s = D().read(); if (submitted(s)) return "submitted"; if (s.nav().length === 5) return "home"; if (D().loginPage(s)) return "login";
    const g = s.dialog(); return g && !busyBox(g) ? "message" : "other";
  }
  async function settle(ms = 60000, what = "the app") { const w = await D().until(() => { const x = where(); return x === "other" ? null : x; }, ms, what); await D().rest(2500); const x = where(); return x === "other" ? w : x; }
  async function seen(re, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const t = texts(); if (re.test(t)) return t; await wsleep(25); } return null; }
  // the options the catalogue shows, brand by brand. 0 = "No Data Found"
  async function catalogue() {
    const d = D(), n = (await d.toTabs()).nav(); d.q().press(n[1].id); await wsleep(500);
    for (let k = 0; k < 14; k++) {
      await d.rest(700); const b = d.read().nodes.filter((x) => x.kind === "button" && /\d+\s+options?$/i.test(x.label));
      if (b.length) return b.reduce((a, x) => a + +x.label.match(/([\d,]+)\s+options?$/i)[1].replace(/,/g, ""), 0);
      await wsleep(300);
    }
    return 0;
  }
  async function reopen(net, wait = 1200) {
    await E().close(); await wsleep(wait); if (net) E().internet(net); await E().open(); return settle(90000, "the app after opening it again");
  }
  async function typeLogin(code, pw) {
    const d = D(); await d.until((s) => d.loginPage(s), 60000, "the login form"); await d.rest(3000); let held = 0;
    for (let k = 0; k < 150 && held < 3; k++) {
      const l = d.read().inputs().sort((a, b) => a.y - b.y), c = l.find((n) => /code/i.test(n.label)) || l[0], q = l.find((n) => /password/i.test(n.label)) || l[1];
      if (c && q && c.value === String(code) && q.value === String(pw)) held++; else if (c && q) { held = 0; d.q().setText(c.id, String(code)); d.q().setText(q.id, String(pw)); }
      await wsleep(110);
    }
    if (held < 3) throw new StepFailed("the retailer code or password did not stay in the login form");
  }
  const pressBtn = (re) => { const n = D().read().btn(re); if (!n) return false; D().q().press(n.id); return true; };
  async function closeMessage() { let said = ""; for (let k = 0; k < 4; k++) { const g = D().read().dialog(); if (!g || busyBox(g)) break; said ||= g.text; await D().dismiss(); await D().rest(1200); } return said; }
  const cart = () => D().cartTotals();
  const must = () => { if (!st.loggedIn) throw new StepFailed("log in first"); };
  const moved = (what) => { T.mark = Date.now(); T.markWhat = what; };
  const liveQty = async () => { const x = await live(who.code); return x ? (x.listed ? x.quantity : 0) : null; };
  const plainly = (said) => (TECHNICAL.test(said) ? ` · ⚠ the message is a technical one, it does not say that the internet is gone` : "");

  // ---------- begin and end: this test's own phone ----------
  T.begin = async () => {
    cur.env = phoneEnv(cur.frame); cur.env.wipe(); cur.env.autoSave(true); await cur.d.load();
  };
  T.end = async () => {
    for (const p of Object.values(phones)) { try { p.env && p.env.release(); } catch { /* gone */ } }
    try { twoPhones(false); } catch { /* only the picture */ }
    setDriver(phones[1].d);
    for (const f of T.undo.splice(0).reverse()) { try { await f(); } catch (e) { (T.left ||= []).push(short(e.message || e)); } }
  };
  // what a phone submits, option by option, as its own cart shows it
  T.before = async (b) => { if (o.compare && /^(confirm|logout)$/.test(b.type) && st.loggedIn) await keepSent(); };
  const keepSent = async () => { const rows = await D().cartOptionQtys(); T.sent = [...(T.sent || []), { phone: cur.id, items: Object.fromEntries(rows.map((r) => [r.code, r.qty])) }]; await D().toTabs(); };
  T.after = (b) => { if (/^(book|book_mix|remove|cart_edit|empty_cart|multi_book|multi_mix)$/.test(b.type)) moved("the last booking"); };

  // what the test knows about the cart belongs to the phone it is on
  function takeState(p) { cur.st = { ...st }; for (const k of Object.keys(st)) delete st[k]; Object.assign(st, p.st || { expected: 0, options: 0, loggedIn: false, op: false, lastQty: null, submitted: null, tried: {}, walk: {} }); cur = p; setDriver(p.d); }

  // ---------- the steps ----------
  const run = {
    // Internet lost, or the app closed, in the middle of a login: opened again, it must show the login page or be logged in
    // with its products - never logged in with an empty catalogue.
    async ts_login(b) {
      if (st.loggedIn) throw new StepFailed("log out first - this step logs in itself");
      const net = /internet/i.test(b.what), sign = b.moment === "Logging in" ? /Logging in/i : /Fetching Products/i, d = D(), out = [];
      if (!who.code) throw new StepFailed("no login retailer is set for this portal");
      E().wipe(); E().autoSave(true); await d.load();
      await typeLogin(who.code, who.pw); if (!pressBtn(/^log ?in$/i)) throw new StepFailed("the Login button is not on screen");
      if (!(await seen(sign, 60000))) throw new StepFailed(`the app never showed "${b.moment}..." (screen: ${short(texts(), 120)})`);
      const empty = async (how) => {                                  // logged in: are the products there?
        const n = await catalogue(); if (n > 0) return n;
        let fixed = ""; try { E().internet("on"); await menuRefresh(); fixed = ` Menu > Refresh brings them (${await catalogue()} options).`; } catch { /* said below */ }
        throw new StepFailed(`App bug: ${how} the app is logged in as ${who.code} with an empty catalogue ("No Data Found").${fixed}`);
      };
      if (net) {
        E().internet("off"); const w = await settle(90000, "the app's answer after the internet went off"), said = w === "message" ? await closeMessage() : "";
        out.push(said ? `the app said "${short(said, 110)}"${plainly(said)}` : `the app showed ${w}`);
        if (where() === "home") await empty("after the internet went off while loading,");
        const a = await reopen("off"); if (a === "home") await empty("opened again without internet,"); out.push(`opened again without internet: ${a === "login" ? "login page" : a}`);
      } else out.push(`the app was closed at "${b.moment}..."`);
      const c = await reopen("on"); let n = null;
      if (c === "home") n = await empty("opened again after it was closed while loading,"); else if (c === "message") { const m = await closeMessage(); out.push(`message: "${short(m, 90)}"`); }
      out.push(`opened again with internet: ${c === "home" ? `logged in, ${n} options` : "login page"}`);
      let l = null; if (where() === "login") { l = await doLogin(false); n = await catalogue(); if (!n) throw new StepFailed("after a normal login the catalogue is empty"); 
        // the earlier order comes with every login: it must be in the cart once
        const q = live ? await liveQty().catch(() => null) : null;
        if (q && l.cart > q) throw new StepFailed(`App bug: after the failed login the cart shows ${l.cart} pcs, the portal's Live Orders ${q}${l.cart === 2 * q ? " - the earlier order is in the cart twice" : ""} (${out.join(" · ")})`);
        out.push(`normal login: ${n} options, cart ${l.cart} pcs${q != null ? ` = Live Orders ${q}` : ""}`); }
      else { const t = await cart(); Object.assign(st, { expected: t.qty, options: t.options, loggedIn: true, loginCart: t.qty, bookedPcs: 0, deleted: 0, edited: 0 }); }
      return { ...(out.some((x) => /⚠/.test(x)) ? { warning: true } : {}), note: out.join(" · ") };
    },
    async ts_net(b) {
      const e = E(), n = e.steady(); let note = "";
      if (/^off/i.test(b.state)) { e.internet("off"); note = "wifi off: nothing leaves the phone and nothing arrives"; }
      else if (/^weak/i.test(b.state)) { e.weakWifi(); note = "about 7 seconds on, 5 seconds off, until the internet is switched on again"; }
      else if (/^slow/i.test(b.state)) { e.internet("slow", 6000); note = "every answer takes 6 seconds longer"; }
      else if (/^wifi/i.test(b.state)) { e.internet("silent"); note = "the phone shows wifi, but no answer comes back"; }
      else { moved("the internet came back"); note = `internet on${n ? ` · it had dropped ${n} times` : ""}`; }
      return { note };
    },
    async ts_reopen(b) {
      must(); const c0 = await cart(), net = b.net === "Off" ? "off" : b.net === "On" ? "on" : null, was = E().offline;
      const w = await reopen(net), nowOff = E().offline;
      if (w === "login") throw new StepFailed(`App bug: after closing and opening the app the retailer has to log in again - the cart of ${c0.qty} pcs is not on the phone any more`);
      if (w === "message") { const m = await closeMessage(); if (where() !== "home") throw new StepFailed(`opened again, the app says "${short(m)}" and does not show the home page`); }
      const n = await catalogue(); if (!n) throw new StepFailed(`App bug: opened again${nowOff ? " without internet" : ""} the app is logged in, but its catalogue is empty`);
      const c1 = await D().cartTotals({ expect: c0.qty });
      if (c1.qty !== c0.qty || c1.options !== c0.options) throw new StepFailed(`App bug: the cart had ${c0.qty} pcs in ${c0.options} options, after opening the app again ${c1.qty} pcs in ${c1.options}`);
      moved("the app was opened again");
      return { qty: c1.qty, note: `opened again${nowOff ? " without internet" : was ? " with internet" : ""}: still logged in, ${n} options in the catalogue, cart ${c1.qty} pcs in ${c1.options} options as before` };
    },
    // the app saves by itself every 5 minutes and when it is opened: when do the pieces show on the portal?
    async ts_live(b) {
      must(); if (!live) throw new StepFailed("the portal check isn't available here");
      const t0 = Date.now(), end = t0 + b.minutes * 60000, want = (await cart()).qty; let q = null, first = null;
      if (/^stays/i.test(b.expect)) {
        first = await liveQty(); say(`Live Orders ${first} pcs, watching for ${b.minutes} min`);
        while (Date.now() < end) { await wsleep(Math.min(20000, Math.max(500, end - Date.now()))); q = await liveQty().catch(() => q); if (q !== first && q != null) throw new StepFailed(`Live Orders went from ${first} to ${q} pcs although nothing should have reached the portal (cart ${want} pcs)`); }
        return { quantity: first, note: `Live Orders stayed at ${first} pcs for ${b.minutes} min, the app's cart has ${want} pcs${E().offline ? " (no internet)" : ""}` };
      }
      for (;;) {
        q = await liveQty().catch(() => q); if (first == null) first = q;
        if (q === want) break;
        if (Date.now() > end) throw new StepFailed(`after ${b.minutes} minutes Live Orders shows ${q} pcs, the app's cart has ${want}`);
        say(`Live Orders ${q} pcs, cart ${want} pcs`); await wsleep(6000);
      }
      if (o.compare) { T.saved = Object.fromEntries((await D().cartOptionQtys()).map((r) => [r.code, r.qty])); await D().toTabs(); }
      const from = T.mark ? `${secs(Date.now() - T.mark)} after ${T.markWhat}` : `after ${secs(Date.now() - t0)}`;
      return { quantity: q, note: `Live Orders ${q} pcs = the app's cart, ${from}, without logging out${first !== q ? ` (it was ${first} pcs)` : ""}` };
    },
    async ts_refresh() {
      must(); const c0 = await cart(), r = await menuRefresh(), n = r.said ? null : await catalogue();
      if (r.said) {
        const after = await catalogue(), c1 = await cart(), off = E().offline || E().silent;
        if (!after) throw new StepFailed(`App bug: Refresh${off ? " without internet" : ""} said "${short(r.said)}" and the catalogue is empty now`);
        if (c1.qty !== c0.qty) throw new StepFailed(`App bug: Refresh said "${short(r.said)}" and the cart went from ${c0.qty} to ${c1.qty} pcs`);
        if (!off) throw new StepFailed(`Refresh: the app said "${short(r.said)}"`);
        return { ...(plainly(r.said) ? { warning: true } : {}), note: `without internet the app said "${short(r.said, 100)}"${plainly(r.said)} · the catalogue (${after} options) and the cart (${c1.qty} pcs) are still there` };
      }
      if (!n) throw new StepFailed("App bug: after Refresh the catalogue is empty");
      const c1 = await cart(); const gone = c0.qty - c1.qty; st.expected = c1.qty; st.options = c1.options; if (gone > 0) { st.deleted = (st.deleted || 0) + gone; T.left_cart = true; }
      return { qty: c1.qty, note: `refreshed in ${secs(r.ms)}: ${n} options in the catalogue, cart ${c1.qty} pcs in ${c1.options} options${gone ? ` - it was ${c0.qty} pcs in ${c0.options}: what the portal deactivated has left the cart` : ""}` };
    },
    async ts_phone(b) {
      const id = /2/.test(b.phone) ? 2 : 1; if (cur.id === id) return { note: `already on phone ${id}` };
      if (!phones[id]) { const f = twoPhones(true); if (!f) throw new StepFailed("the page has no room for a second phone"); const p = { id, frame: f, env: phoneEnv(f), st: null }; p.d = idDriver(f, realDriver(f)); p.env.wipe(); p.env.autoSave(true); phones[id] = p; takeState(p); await p.d.load(); return { note: "phone 2: the same app, not logged in yet" }; }
      takeState(phones[id]); return { note: `phone ${id}: ${st.loggedIn ? `logged in, ${st.expected} pcs in its cart` : "not logged in"}` };
    },
    // a new login reads the order back from the server: that is what the portal and everybody else have
    async ts_same(b) {
      if (st.loggedIn) throw new StepFailed("log out first - this step logs in again");
      const own = /by itself/i.test(b.expect), want = own ? { ...T.saved } : {}; if (!own) for (const p of T.sent || []) for (const [k, q] of Object.entries(p.items)) want[k] = q;      // the same option on both phones: the last Submit counts
      if (!Object.keys(want).length) throw new StepFailed(own ? "Live Orders was not compared with a cart before this step" : "nothing was submitted before this step");
      const l = await doLogin(false), rows = await D().cartOptionQtys(), got = Object.fromEntries(rows.map((r) => [r.code, r.qty])), all = Object.keys(want);
      const miss = all.filter((k) => !(k in got)), other = all.filter((k) => k in got && got[k] !== want[k]), more = Object.keys(got).filter((k) => !(k in want));
      const lost = (T.back?.codes || []).filter((k) => !(k in got)); if (lost.length) throw new StepFailed(`${lost.join(", ")} is active again, but not in the cart after the new login (cart ${l.cart} pcs)`);
      if (miss.length) throw new StepFailed(`${miss.length} option(s) are missing after the new login: ${miss.slice(0, 5).map((k) => `${k} (${want[k]} pcs)`).join(", ")} - cart ${l.cart} pcs`);
      if (other.length) throw new StepFailed(`${other.length} option(s) have other pieces: ${other.slice(0, 5).map((k) => `${k} ${got[k]} instead of ${want[k]}`).join(", ")}`);
      const q = live ? await liveQty().catch(() => null) : null;
      if (T.pieces != null) {
        await D().cartTotals({ expect: l.cart }); const n = netTotals(), x = live ? await live(who.code).catch(() => null) : null, net = x?.row?.net_quantity ?? null;
        if (!n || n.pcs !== T.pieces) throw new StepFailed(`App bug: after the new login the cart shows ${n ? n.pcs : "no"} pieces (Net Qty), before it was ${T.pieces}`);
        if (net != null && net !== T.pieces) throw new StepFailed(`Live Orders shows ${net} pieces (net), the app ${T.pieces}`);
        return { qty: l.cart, note: `after the new login: cart ${l.cart} packs = ${n.pcs} pcs, as booked${net != null ? ` · Live Orders ${q} packs = ${net} pcs` : ""}` };
      }
      return { qty: l.cart, note: `cart after the new login: ${l.cart} pcs in ${rows.length} options = everything ${own ? "the app had saved by itself" : "booked"}${T.back ? ` · ${T.back.codes.join(", ")} is back in the cart with its pieces` : more.length ? ` (${more.length} of them from before)` : ""}${q != null ? ` · Live Orders ${q} pcs` : ""}` };
    },
    async ts_next() {
      if (st.loggedIn) throw new StepFailed("log out first - the next retailer comes after the last one has logged out");
      const last = who.code, r = await portalAdmin("create_retailer", { type: "Booking", name: retailerName(o.caseName, "Next") }); o.switchTo(r);
      const l = await doLogin(false); if (l.cart) throw new StepFailed(`App bug: ${r.code} is new and has never booked, but its cart shows ${l.cart} pcs on the phone ${last} used before`);
      const n = await catalogue(); if (!n) throw new StepFailed(`${r.code} logged in on the phone ${last} used before: the catalogue is empty`);
      await D().openReport(D().reportName("Brand"), "Brand"); const g = await D().reportGroups().catch(() => []), left = g.flatMap((x) => x.rows).filter((x) => x.qty > 0); await D().toTabs();
      if (left.length) throw new StepFailed(`App bug: the Brand report of the new retailer ${r.code} still shows ${left.length} row(s) of ${last}`);
      return { retailer: r.code, note: `${r.code} logged in after ${last} on the same phone: cart empty, Brand report empty, ${n} options in the catalogue` };
    },
    async ts_clock(b) {
      E().clock = b.hours * 3600000;
      return { note: b.hours ? `the phone now says ${new Date(Date.now() + E().clock).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "the phone shows the right time again" };
    },
    // The app gets the client settings with its login. A setting this test needs is given to this phone only (phone-env.js): the
    // portal's Client Config is not changed, so nobody else gets another app and nothing has to be put back.
    async ts_setting(b) {
      if (st.loggedIn) throw new StepFailed("log out first - the app gets its settings at login");
      const name = /otp/i.test(b.setting) ? "otp" : /pack based/i.test(b.setting) ? "pack" : "p20", on = b.on !== "Off";
      E().give.config = { ...(E().give.config || {}), [name]: on };
      return { note: `the app gets "${SETTING[name]}" = ${on ? "on" : "off"} with its login, on this phone only - Client Config on the portal is not changed` };
    },
    // Client Config "Should Confirm Order with OTP": SAVE opens the OTP page in place of the signature
    async ts_otp(b) {
      must(); const d = D(), e = E(), t = await d.cartTotals({ expect: st.expected }), want = t.qty, out = []; if (!want) throw new StepFailed("the cart is empty - book something first");
      if (o.compare) await keepSent();
      if (cur.frame.remote) await cur.frame.remote.freshPrefs();
      const pw = (() => { try { return String(JSON.parse(e.prefs.get("flutter.configOTP") || '""')); } catch { return ""; } })();
      const page = (s) => s.has(/^Confirm OTP$/), form = (s) => (page(s) && s.btn(/^Confirm To Save$/i) && s.inputs().length ? s : null);
      const open = async () => { await d.goTab(4); const n = await d.until((s) => s.btn(/^(SAVE|CONFIRM ORDER)$/i), 15000, "the cart's SAVE button"); d.q().press(n.id); await d.until((s) => page(s) || (padOpen(s) ? "sign" : null), 20000, "the OTP page"); if (padOpen(d.read())) throw new StepFailed('SAVE opened the signature page, not the OTP page - the step for the setting "Confirm order with OTP" has to come before the login'); };
      if (/internet/i.test(b.how)) {
        e.internet("off"); await wsleep(600); await open();
        const f = await d.soon(form, 25000); out.push(f ? "the OTP page opens without internet" : "without internet the OTP page only shows its loading circle"); e.internet("on"); moved("the internet came back");
        if (!f) { const g = await d.soon(form, 25000); if (g) out.push("with internet it goes on by itself"); else { out.push("⚠ it keeps loading also after the internet is back: the retailer has to go back and press SAVE again"); await d.goBack(); await d.rest(1200); await open(); await d.until(form, 60000, "the OTP box"); out.push("back and SAVE again: the box is there"); } }
      } else { await open(); await d.until(form, 60000, "the OTP box"); }
      const type = async (v) => { for (let k = 0; k < 20 && d.read().inputs()[0]?.value !== v; k++) { d.q().setText(d.read().inputs()[0].id, v); await wsleep(120); } pressBtn(/^Confirm To Save$/i); };
      if (/^wrong/i.test(b.how)) {
        const wrong = pw === "1357" ? "2468" : "1357"; await type(wrong); let told = "";
        for (const t0 = Date.now(); Date.now() - t0 < 8000 && !told;) { const s = d.read(); if (submitted(s)) throw new StepFailed("App bug: a wrong number was accepted, the order is submitted"); told = (s.toast.match(/invalid otp/i) || s.dialog()?.text.match(/invalid otp/i) || [""])[0]; await wsleep(60); }
        await d.rest(1500); if (submitted(d.read())) throw new StepFailed("App bug: a wrong number was accepted, the order is submitted"); if (!form(d.read())) await d.until(form, 15000, "the OTP box after a wrong number"); out.push(told ? 'a wrong number: "Invalid OTP"' : "a wrong number is refused");
      }
      if (!pw) throw new StepFailed('the portal has no "Order confirmation numeric password" - set one in Client Config, the test cannot read the OTP mail');
      await type(pw); const w = await d.until((s) => { if (submitted(s)) return "submitted"; const g = s.dialog(); return g && !busyBox(g) ? "message" : null; }, 600000, "the app's answer to Confirm To Save");
      if (w === "message") throw new StepFailed(`Confirm To Save: the app said "${short(await closeMessage(), 150)}"`);
      out.push("the numeric password: submitted"); e.steady(); sentAll(); st.lastQty = want; st.submitted = { code: who.code, qty: want, op: st.op };
      return { cart_qty: want, ...(out.some((x) => /⚠/.test(x)) ? { warning: true } : {}), note: `${want} pcs · ${out.join(" · ")}` };
    },
    // Client Config "Pack_Based_Buying": a size takes packs, the product master (S4) says how many pieces a pack of it has. An
    // option that was never booked shows the pack size under each empty box, then packs × pack size. Booked the way a retailer
    // does: packs in the sizes, "Save" at the offer month (a month is in or out, there is no + and -).
    async ts_pack(b) {
      must(); const d = D(), out = [], wrong = [], problems = [], cat = await master(); let early = null, picked = 0;
      const packsOf = (p) => Object.fromEntries(Object.entries(p?.SizeWiseS4 || {}).map(([k, v]) => [k.trim(), +v || 0]));
      const codes = codesOf(b.codes); if (!codes.length) codes.push(...cat.filter((p) => /^pack test$/i.test(p.Brand) && Object.values(packsOf(p)).some((v) => v > 0)).slice(0, 2).map((p) => p.Option));
      const gone = codes.filter((k) => !cat.some((p) => p.Option === k)); if (!codes.length || gone.length) throw new StepFailed(`${gone.join(", ") || 'the brand "Pack Test"'} is not in this portal's product master - the test needs options with a pack size (S4)`);
      const c0 = await d.cartTotals({ expect: st.expected }), n0 = netTotals(); await d.toTabs();
      const boxes = () => d.sheetOf(d.read())?.boxes || [], saves = () => d.read().nodes.filter((n) => n.kind === "button" && /^(Save|Saved)$/.test(n.label)).sort((a, z) => a.y - z.y), save = (m = 0) => saves()[m];
      const under = (x) => { const t = d.read().nodes.filter((n) => n.kind === "text" && /^\d+$/.test(n.label) && n.y > x.y + x.h + 12 && n.y < x.y + x.h + 72 && Math.abs(n.x + n.w / 2 - x.x - x.w / 2) < 34).sort((a, z) => a.y - z.y)[0]; return t ? +t.label : 0; };
      const total = () => { const m = texts().match(/Total\s*:?\s*\|?\s*\((\d+)\)(\d+)/i); return m ? { packs: +m[1], pcs: +m[2] } : null; }, both = (t) => (t ? `(${t.packs})${t.pcs}` : "nothing");
      const type = async (id, v) => { d.q().setText(id, String(v)); await wsleep(40); };
      const pressSave = (m) => { try { d.q().press(save(m).id); } catch { /* the app's own error: the screen shows what came of it */ } };
      const one = async (code) => {
        if (!save()) throw new StepFailed('the booking sheet has no "Save" at its offer months - the step for the setting "Pack based buying" has to come before the login');
        const sh = d.sheetOf(d.read()); if (sh.booked || sh.badge > 0 || save().label === "Saved") return { code, skip: "it is in the cart already" };
        const S4 = packsOf(cat.find((p) => p.Option === code)), k = Math.min(2, sh.boxes.length), pick = () => boxes().slice(0, k), names = pick().map((x) => x.label.trim()), size = names.map((z) => S4[z] || 0), packs = k * b.packs, pcs = size.reduce((a, x) => a + x * b.packs, 0);
        if (size.some((x) => !x)) return { code, skip: `the product master has no pack size (S4) for ${names.join(" / ")}` };
        // before typing: an empty box shows its pack size; the app fills in what was typed last for this size, then it is packs × pack size
        pick().forEach((x, i) => { const v = +x.value || 0, u = under(x); if (u !== size[i] * (v || 1) && !(u === 0 && !v)) wrong.push(`${code} ${names[i]}: ${v ? `${v} packs filled in by the app` : "the empty box"} show${v ? "" : "s"} ${u} pieces, a pack has ${size[i]}`); });
        for (let i = 0; i < k; i++) await type(boxes()[i].id, b.packs);
        await d.rest(700); const each = pick().map(under); each.forEach((x, i) => { if (x !== size[i] * b.packs) wrong.push(`${code} ${names[i]}: ${b.packs} packs of ${size[i]} show ${x} pieces`); });
        if (early == null && boxes().length > k) {                     // the other sizes were never touched: does "Save" work?
          let n = 0; for (; n < b.press && save()?.label !== "Saved"; n++) { pressSave(0); await d.rest(1200); }
          early = save()?.label === "Saved" ? "ok" : n;
        }
        for (const x of boxes().slice(k)) if (!/^\d+$/.test(String(x.value || ""))) await type(x.id, 0);
        await d.rest(600);
        const months = Math.min(b.months, saves().length);
        for (let m = 0; m < months; m++) {
          for (let i = 0; i < 3 && save(m)?.label !== "Saved"; i++) { pressSave(m); await d.soon(() => save(m)?.label === "Saved", 3000); }
          if (save(m)?.label !== "Saved") return { code, skip: 'the month\'s "Save" does nothing, although every size has a number' };
          await d.rest(400); const t = total(), w = { packs: packs * (m + 1), pcs: pcs * (m + 1) };
          if (t && t.packs === w.packs && t.pcs === w.pcs) continue;
          if (m === 0 && typeof early === "number" && early > 1 && t?.packs === w.packs * early) wrong.push(`${code}: ${b.packs} packs typed in ${k} sizes, then "Save" at the month pressed ${early} times because the screen showed no reaction. Now the sheet counts ${both(t)} instead of ${both(w)} - every press has added the packs again`);
          else wrong.push(`${code}: the sheet's Total shows ${both(t)}, ${packs} packs × ${m + 1} month${m ? "s" : ""} are ${both(w)}`);
          return { code, pcs: packs, pieces: pcs, size, months: 1 };
        }
        const add = d.read().btn(/^Add to cart$/i); if (!add) return { code, skip: "Add to cart is not on the sheet" };
        d.q().press(add.id); if (!(await d.soon((s) => !d.sheetOf(s), 30000))) return { code, skip: "Add to cart did nothing" };
        picked += pcs * months; return { code, pcs: packs * months, pieces: pcs * months, size, months };
      };
      for (const code of codes) {
        if (wrong.length) break; if (!(await d.openOption(code))) { problems.push({ code, skip: "the app's search does not find it" }); continue; }
        await d.sheetReady(code); await d.rest(900); const r = await one(code); if (r.skip) problems.push(r); else { out.push(r); say(`${out.length} of ${codes.length} options booked`); } await d.toTabs();
      }
      if (wrong.length) throw new StepFailed(`App bug: ${wrong.slice(0, 3).join(" · ")}`);
      if (problems.length) throw new StepFailed(`booked ${out.length} of ${codes.length} options (${problems.slice(0, 3).map((x) => `${x.code}: ${x.skip}`).join(", ")})`);
      const packs = out.reduce((a, x) => a + x.pcs, 0); st.expected += packs; st.options += out.length; st.bookedPcs = (st.bookedPcs || 0) + packs; moved("the last booking");
      const c1 = await d.cartTotals({ expect: st.expected }), n1 = netTotals(), was = n0?.pcs || 0;
      if (c1.qty !== c0.qty + packs) throw new StepFailed(`App bug: the cart shows ${c1.qty} packs, ${c0.qty} + ${packs} were booked`);
      if (!n1 || n1.pcs !== was + picked) throw new StepFailed(`App bug: the cart's Net Qty shows ${n1 ? n1.pcs : "nothing"}, the sheets showed ${was + picked} pcs`);
      T.pieces = n1.pcs;
      // the app's reports have the same two columns
      let rep = ""; try {
        await d.openReport(d.reportName("Brand"), "Brand"); const g = await d.reportGroups(), n = (x) => +String(x || "0").replace(/[^\d]/g, "") || 0, sum = (re) => g.reduce((a, t) => { const c = t.head.findIndex((h) => re.test(h)); return a + (c < 0 ? 0 : t.rows.reduce((z, r) => z + n(r.cells[c]), 0)); }, 0), q = sum(/^(Total )?(Qty|Quantity)$/i), nq = sum(/^Net Qty$/i);
        if (q !== c1.qty || nq !== n1.pcs) throw new StepFailed(`App bug: the Brand report shows ${q} packs = ${nq} pcs, the cart ${c1.qty} packs = ${n1.pcs} pcs`); rep = " = Brand report";
      } catch (e) { if (!e.nothere) throw e; }
      await d.toTabs();
      return { qty: c1.qty, ...(typeof early === "number" ? { warning: true } : {}), note: `${out.map((x) => `${x.code}: ${x.pcs} packs = ${x.pieces} pcs (packs of ${x.size.join(" and ")}${x.months > 1 ? `, ${x.months} months` : ""})`).join(" · ")} · cart ${c1.qty} packs = ${n1.pcs} pcs${rep}` + (typeof early === "number" ? ' · ⚠ App bug: "Save" at the month shows no reaction while a size was never filled - every size needs a number, also 0' : "") };
    },
    // Client Config "Use P20": a product's page has "Book All" - one sheet of sizes and sets for all its options
    async ts_bookall(b) {
      must(); const d = D(), A = allBook(b), c0 = await d.cartTotals({ expect: st.expected }); await d.toTabs();
      const fn = async () => {
        const code = d.sheetOf(d.read())?.code || ""; if (d.sheetOf(d.read())) await d.goBack();
        if (!(await d.soon((s) => A.page(s) && !d.sheetOf(s) && s.route.settled !== false, 8000))) return { code, skip: "its product page did not show" };
        return A.book(code);
      };
      const r = await d.walk(b.brand || "Men", b.products, (T.allMem ||= {}), async (t) => { if (A.missing) throw new StepFailed("stop"); return fn(t); }, say, "booked with Book All").catch((e) => { if (A.missing) throw new StepFailed(A.why); throw e; });
      if (A.missing && !r.out.length) throw new StepFailed(A.why); if (A.wrong.length) throw new StepFailed(`App bug: ${A.wrong.slice(0, 3).join(" · ")}`);
      if (r.out.length < b.products) throw new StepFailed(`Book All worked on ${r.out.length} of ${b.products} products (${r.problems.slice(0, 3).map((x) => `${x.code}: ${x.skip}`).join(", ") || "no more products"})`);
      return A.done(c0);
    },
    // Product master "P20" = True: the option is sold only with its whole style. Tapping it opens its picture, never the booking
    // sheet; "Book All" on the product's page books all its options
    async ts_p20(b) {
      must(); const d = D(), A = allBook(b), cat = await master(), on = (p) => /^true$/i.test(p.P20 || ""), name = b.style ? cat.find((p) => String(p.Name).trim().toLowerCase() === b.style.trim().toLowerCase())?.Name : cat.find(on)?.Name;
      const mine = cat.filter((p) => p.Name === name && on(p)); if (!name || !mine.length) throw new StepFailed(`this portal's product master has no ${b.style ? `style "${b.style}" with` : "option with"} P20 = True`);
      const all = cat.filter((p) => p.Name === name), codes = mine.map((p) => p.Option), sizes = Object.fromEntries(all.map((p) => [p.Option, sizesOfP(p)])), c0 = await d.cartTotals({ expect: st.expected }), seen = [];
      const picture = (s) => s.route.kind === "page" && !s.route.first && !A.page(s) && !d.sheetOf(s) && !s.inputs().length && !!s.icon("close") && !s.nodes.some((n) => n.kind === "text");
      const looks = async (code, how) => {                              // what opened: the picture, or the booking sheet
        const w = await d.soon((s) => (d.sheetOf(s) ? "sheet" : picture(s) ? "picture" : null), 15000); await d.rest(500);
        if (w === "sheet") throw new StepFailed(`App bug: ${code} has P20 = True, but ${how} opens its booking sheet - it could be booked alone`);
        if (w !== "picture") throw new StepFailed(`${code}: ${how} opened neither its picture nor the booking sheet (screen: ${short(d.read().brief(), 120)})`);
        d.q().press(d.read().icon("close").id); if (!(await d.soon((s) => A.page(s) && !d.sheetOf(s), 8000))) throw new StepFailed(`${code}: its product page did not show after the picture`); await d.rest(700); seen.push(how);
      };
      await d.toTabs(); if (!(await d.openOption(codes[0]))) throw new StepFailed(`the app's search does not find ${codes[0]}`);
      await looks(codes[0], "the search");
      const tap = d.optionItems(d.read()).map((x) => x.code).filter((k) => codes.includes(k)).slice(0, 3); if (!tap.length) throw new StepFailed(`the product page of ${name} shows none of its P20 options`);
      for (const k of tap) { d.q().press(d.optionItems(d.read()).find((x) => x.code === k).btn.id); await d.drawn(1); await looks(k, "a tap on the product page"); }
      const r = await A.book(codes[0], sizes); if (A.missing) throw new StepFailed(A.why); if (A.wrong.length) throw new StepFailed(`App bug: ${A.wrong.slice(0, 3).join(" · ")}`); if (r.skip) throw new StepFailed(`Book All on ${name}: ${r.skip}`);
      const x = await A.done(c0); return { ...x, note: `${name}: ${codes.length} options with P20 = True open only their picture (tried ${[...new Set([codes[0], ...tap])].join(", ")}: ${[...new Set(seen)].join(", ")}) · Book All: ${x.note}` };
    },
    // the portal deactivates options while the retailer has them in the cart
    async ts_deactivate(b) {
      must(); const d = D(), c0 = await cart(), rows = await d.cartOptionQtys(), pick = rows.slice(0, b.options); if (!pick.length) throw new StepFailed("the cart is empty - book something first"); await d.toTabs();
      const r = await portalStream("deactivate", { options: pick.map((x) => ({ option: x.code, product: true })) }, say);
      if (!/InsertionComplete/i.test(r.status || "")) throw new StepFailed(`the product upload is still "${r.status}" on the portal`);
      T.off = { codes: pick.map((x) => x.code), pcs: pick.reduce((a, x) => a + x.qty, 0) }; T.undo.push(async function activate() { if (T.off) await run.ts_activate(); });
      const c1 = await cart(); return { options: T.off.codes, note: `deactivated ${T.off.codes.join(", ")} (${T.off.pcs} pcs) · the retailer who is logged in still sees ${c1.qty} pcs in ${c1.options} options${c1.qty === c0.qty ? ", nothing changes before Refresh" : ""}` };
    },
    // after the retailer has submitted: the server keeps the pieces of a deactivated option. Whether the portal counts them is a
    // Client Config switch (Product Deactivation for the Dashboard), so both are right - and which one it is, is said
    async ts_deact_check() {
      if (!T.off) throw new StepFailed("nothing is deactivated in this test"); if (st.loggedIn) throw new StepFailed("log out (submit) first");
      const app = st.lastQty, both = T.left_cart ? app + T.off.pcs : app; let q = null;
      for (let i = 0; i < 5; i++) { q = await liveQty().catch(() => null); if (q === app || q === both) break; await wsleep(3000); }
      if (q !== app && q !== both) throw new StepFailed(`Live Orders shows ${q} pcs, the app submitted ${app}${both !== app ? ` (${both} with the deactivated option)` : ""}`);
      const gone = T.off.codes.join(", ");
      return { quantity: q, note: !T.left_cart ? `the app submitted ${app} pcs = Live Orders ${q} · ${gone} was in it: a phone that has not refreshed can still order a deactivated option, and the portal takes it`
        : q === app ? `the app submitted ${app} pcs = Live Orders ${q}, ${gone} is not counted` : `the app submitted ${app} pcs, Live Orders shows ${q}: it still counts ${gone} (${T.off.pcs} pcs) - Client Config "Product Deactivation (Dashboard)" is on` };
    },
    async ts_activate() {
      if (!T.off) throw new StepFailed("nothing was deactivated in this test");
      const r = await portalStream("deactivate", { options: T.off.codes.map((x) => ({ option: x, product: false })) }, say); if (!/InsertionComplete/i.test(r.status || "")) throw new StepFailed(`the product upload is still "${r.status}" on the portal`);
      const was = T.off; T.off = null; T.back = was; return { note: `active again: ${was.codes.join(", ")}` };
    },
    // Submit goes wrong the way it does at a show, then the retailer tries again: one order, nothing lost, nothing double
    async ts_submit(b) {
      must(); const d = D(), e = E(), what = b.what, t = await d.cartTotals({ expect: st.expected }), want = t.qty; if (!want) throw new StepFailed("the cart is empty - book something first");
      if (o.compare) await keepSent();
      const out = [], same = async (when) => { const c = await d.cartTotals({ expect: want }); if (c.qty !== want || c.options !== t.options) throw new StepFailed(`App bug: ${when} the cart has ${c.qty} pcs in ${c.options} options, before it was ${want} pcs in ${t.options}`); };
      const from = e.calls.length, sent = (re) => e.calls.slice(from).filter((c) => re.test(c.path)).length;
      let done = false, said = "";
      if (/after the success page/i.test(what)) {
        const r = await d.confirmOrder(say); done = true; out.push(`submitted${r.seconds != null ? ` in ${r.seconds}s` : ""}`);
        const w = await reopen(null); if (w !== "submitted") throw new StepFailed(`App bug: closed on "Booking has been submitted successfully" and opened again, the app shows ${w === "home" ? "the home page" : w === "login" ? "the login page" : short(texts(), 120)}`);
        out.push('closed and opened again: still "submitted successfully"');
      } else {
        const off = /^internet is off/i.test(what), cutAt = /while saving/i.test(what) && !/app/i.test(what);
        if (off) { e.internet("off"); await wsleep(700); }
        await toSign();
        let rule = null; const SAVE = /\/Order\/Save$/i, CONF = /\/Order\/ConfirmOrder$/i;
        if (cutAt) rule = e.cut(SAVE, "before"); else if (/answer gets lost/i.test(what)) rule = e.cut(CONF, "after"); else if (/closed while saving/i.test(what)) rule = e.cut(SAVE, "after", "");
        else if (/after the first/i.test(what)) rule = e.cut(SAVE, "before", "off", 1);
        else if (/^wifi/i.test(what)) e.internet("silent");
        say(`Submit - ${what.toLowerCase()}`);
        if (/5 times/.test(what)) { for (let k = 0; k < 5; k++) { pressBtn(/^Submit$/); await wsleep(90); } } else pressBtn(/^Submit$/);
        if (/closed while saving/i.test(what)) {
          await Promise.race([rule.wait, wsleep(180000)]); if (!rule.hit) throw new StepFailed("the app never sent the order"); await e.close(); out.push("closed right after the server had the order, before the app got the answer");
          e.internet("on"); await wsleep(1500); await e.open(); const w = await settle(90000, "the app after opening it again");
          if (w === "login") throw new StepFailed("App bug: opened again the retailer has to log in again, the cart is not on the phone any more"); if (w === "submitted") done = true; else { await same("opened again,"); out.push(`opened again: cart ${want} pcs as before`); }
        } else {
          if (/^wifi/i.test(what)) {
            await wsleep(45000); const now = where(); out.push(now === "message" ? `45 s without an answer: "${short(D().read().dialog()?.text, 90)}"` : `45 s without an answer: the app keeps showing "${short((texts().match(BUSY) || [texts()])[0], 40)}"`);
            e.internet("on"); out.push("internet back");
          }
          const w = await d.until((s) => { if (submitted(s)) return "submitted"; const g = s.dialog(); return g && !busyBox(g) && !padOpen(s) ? "message" : null; }, 600000, "the app's answer to Submit");
          if (w === "submitted") { done = true; if (off || cutAt) throw new StepFailed(`App bug: the app says "submitted successfully" although the internet was off (cart ${want} pcs)`); out.push(/5 times/.test(what) ? `submitted once (the order was sent ${sent(CONF)} time${sent(CONF) === 1 ? "" : "s"})` : "submitted"); }
          else {
            said = await closeMessage(); out.push(`the app said "${short(said, 100)}"${plainly(said)}`);
            e.internet("on"); moved("the internet came back"); await wsleep(1200);
            if (!st.multi) { await same("after the failed Submit"); out.push(`cart still ${want} pcs`); }
          }
        }
        if (!done) { const r = await d.confirmOrder(say); out.push(`internet on, Submit again: submitted${r.seconds != null ? ` in ${r.seconds}s` : ""}${r.notes?.length ? ` (${short(r.notes.join("; "), 120)})` : ""}`); }
      }
      e.steady(); sentAll(); st.lastQty = want; st.submitted = { code: who.code, qty: want, op: st.op };
      return { cart_qty: want, ...(out.some((x) => /⚠/.test(x)) ? { warning: true } : {}), note: `${want} pcs · ${out.join(" · ")}` };
    },
  };
  // pack buying: the cart's tables have packs (Qty) and pieces (Net Qty). null = a normal cart
  function netTotals() { const m = [...texts().matchAll(/Total\s*:\s*\|\s*([\d,]+)\s*\|\s*([\d,]+)\s*\|\s*([\d,]+)\s*\|\s*[\d,.]+/g)], n = (x) => +x.replace(/,/g, ""); return m.length ? { options: m.reduce((a, x) => a + n(x[1]), 0), packs: m.reduce((a, x) => a + n(x[2]), 0), pcs: m.reduce((a, x) => a + n(x[3]), 0) } : null; }
  const padOpen = (s) => !!(s.btn(/^Clear$/) && s.btn(/^Submit$/));
  async function toSign() {
    const d = D(), SAVE = /^(SAVE|CONFIRM ORDER)$/i; await d.goTab(4); const b = await d.until((s) => s.btn(SAVE), 15000, "the cart's SAVE button"); d.q().press(b.id);
    await d.until((s) => (padOpen(s) ? s : null), 20000, "the signature page"); await d.rest(900);
    const s = d.read(), c = s.btn(/^Clear$/), W = d.Win().innerWidth, H = d.Win().innerHeight, top = Math.max(140, ...s.nodes.filter((n) => n.kind === "text" && n.y < c.y - 200).map((n) => n.y + n.h)) + 20, bot = Math.min(c.y - 25, H * 0.66), h = Math.max(60, bot - top);
    await d.stroke(W * 0.25, top + h * 0.25, W * 0.6, top + h * 0.7); await d.stroke(W * 0.3, top + h * 0.7, W * 0.7, top + h * 0.2); await d.rest(400);
  }
  // menu > Refresh: the app saves the cart, then loads the products again. { said } = what it said when it did not work
  async function menuRefresh() {
    const d = D(); await d.toTabs(); await d.openMenu(); if (!pressBtn(/^Refresh$/i)) throw new StepFailed("the menu has no Refresh"); const t0 = Date.now(); await wsleep(350);
    for (let calm = 0; ;) {
      const s = d.read(), g = s.dialog(); if (g && !busyBox(g)) { const said = await closeMessage(); await d.toTabs().catch(() => {}); return { said, ms: Date.now() - t0 }; }
      if (s.nav().length === 5 && !s.busy() && !g && !(d.Win().__qnet > 0)) { if (++calm > 6) return { ms: Date.now() - t0 }; } else calm = 0;
      if (Date.now() - t0 > 600000) throw new StepFailed("Refresh: no answer in 10 minutes"); await wsleep(150);
    }
  }
  // Book All on the product page that is open: one sheet of sizes and sets for all its options, then every option has its pieces
  function allBook(b) {
    const d = D(), A = { missing: false, wrong: [], names: [], count: 0, pcs: 0, why: '"Book All" is not on the product\'s page - the step for the setting "P20 (Book All)" has to come before the login' };
    const nums = (s) => s.nodes.filter((n) => n.kind === "text" && /^\d+$/.test(n.label)), sel = (x) => x.text(/^\d+ Products? Selected$/i);
    A.page = (s) => s.text(/Options? \(Tap to book\)/i);
    // sizesOf: option -> its sizes, for options that cannot be opened (P20); others show them on their own sheet
    A.book = async (code, sizesOf = null) => {
      await d.rest(900); let s = d.read(); const all = +(A.page(s).label.match(/^(\d+)/) || [])[1] || 0, title = s.nodes.filter((n) => n.kind === "text" && n.y < 110 && /\d/.test(n.label)).map((n) => n.label.trim())[0] || code;
      if (d.optionItems(s).some((x) => x.qty > 0)) return { code, skip: "in the cart", inCart: true };
      const go = s.btn(/^Book All$/i); if (!go) { A.missing = true; return { code, skip: 'no "Book All"' }; }
      d.q().press(go.id);
      if (!(await d.soon((x) => sel(x) && +sel(x).label.match(/\d+/)[0] > 0 && x.inputs().length, 15000))) return { code, skip: "the Book All sheet did not open" };
      await d.rest(700); s = d.read(); const n = +sel(s).label.match(/\d+/)[0], sizes = s.inputs().length; if (n !== all) A.wrong.push(`${title}: the page has ${all} options, Book All takes ${n}`);
      for (let k = 0; k < 12; k++) { const bad = d.read().inputs().filter((x) => String(x.value) !== String(b.pcs)); if (!bad.length) break; for (const x of bad) d.q().setText(x.id, String(b.pcs)); await d.rest(350); }
      // minus - number - plus between the sizes and "Total:"
      const T0 = () => d.read().text(/^Total\s*:$/i), counter = () => { const x = d.read(), tt = T0(), low = Math.max(...x.inputs().map((i) => i.y + i.h)), v = nums(x).filter((m) => m.y > low - 4 && m.y < tt.y - 8).sort((a, z) => a.y - z.y)[0]; if (!v) return null; const l = x.line(v, 14).filter((m) => m.kind === "button"); return { v: +v.label, minus: l.filter((m) => m.x < v.x).sort((a, z) => z.x - a.x)[0], plus: l.filter((m) => m.x > v.x).sort((a, z) => a.x - z.x)[0] }; };
      for (let k = 0; k < 40; k++) { const c = counter(); if (!c) break; if (c.v === b.sets) break; const g = c.v < b.sets ? c.plus : c.minus; if (!g) break; d.q().press(g.id); await d.rest(300); }
      const want = sizes * b.pcs * b.sets, tt = T0(), shown = tt && nums(d.read()).filter((m) => m.y > tt.y && m.y < tt.y + 60 && Math.abs(m.x + m.w / 2 - tt.x - tt.w / 2) < 60)[0];
      if (!shown || +shown.label !== want) return { code, skip: `the sheet's Total shows ${shown ? shown.label : "nothing"}, not ${want} (${sizes} sizes × ${b.pcs} pcs × ${b.sets} sets)` };
      d.q().press(d.read().btn(/^Add to cart$/i).id);
      const w = await d.until((x) => { const g = x.dialog(); if (g && !busyBox(g)) return "said"; return A.page(x) && !sel(x) && x.route.kind !== "sheet" ? "closed" : null; }, 60000, "the product page after Book All"); if (w === "said") return { code, skip: `the app said "${short(await closeMessage(), 80)}"` };
      await d.rest(1500); s = d.read(); const ov = +(s.text(/^Overall qty/i)?.label.match(/([\d,]+)\s*$/) || [])[1]?.replace(/,/g, "") || 0, items = d.optionItems(s), few = [];
      // the sheet has the sizes of all the options together; an option gets only the sizes it really has
      for (const it of items.filter((x) => x.qty !== want).slice(0, 6)) {
        let has = 0; if (sizesOf) has = (sizesOf[it.code] || []).length; else {
          const now = d.optionItems(d.read()).find((x) => x.code === it.code); if (!now) continue; d.q().press(now.btn.id); await d.sheetReady(it.code); await d.rest(600);
          has = (d.sheetOf(d.read())?.boxes || []).filter((x) => x.enabled).length; await d.goBack(); await d.soon((x) => A.page(x) && !d.sheetOf(x), 8000); await d.rest(500); }
        if (it.qty === has * b.pcs * b.sets && has < sizes) few.push(`${it.code} has only ${has} of the ${sizes} sizes`); else A.wrong.push(`${it.code} has ${it.qty} pcs after Book All, its ${has} sizes × ${b.pcs} pcs × ${b.sets} sets = ${has * b.pcs * b.sets}`);
      }
      const sum = items.reduce((a, x) => a + x.qty, 0), due = sizesOf ? Object.values(sizesOf).reduce((a, x) => a + x.length * b.pcs * b.sets, 0) : null;
      if (items.length === n && sum !== ov) A.wrong.push(`${title}: "Overall qty" shows ${ov}, the options together ${sum}`); else if (due != null ? ov !== due : !few.length && items.length === n && ov !== n * want) A.wrong.push(`${title}: "Overall qty" shows ${ov}, the ${n} options should have ${due ?? n * want}`);
      A.count += n; A.pcs += ov; A.names.push(`${title}: ${n} options, ${ov} pcs${few.length ? ` (${few.join(", ")})` : ` (${want} each)`}`); return { code: code || title, pcs: ov };
    };
    A.done = async (c0) => {
      st.expected += A.pcs; st.options += A.count; st.bookedPcs = (st.bookedPcs || 0) + A.pcs; moved("the last booking");
      const c1 = await d.cartTotals({ expect: st.expected }); if (c1.qty !== c0.qty + A.pcs || c1.options !== c0.options + A.count) throw new StepFailed(`App bug: the cart shows ${c1.qty} pcs in ${c1.options} options, expected ${c0.qty + A.pcs} in ${c0.options + A.count}`);
      return { qty: c1.qty, note: `${A.names.join(" · ")} · cart ${c1.qty} pcs in ${c1.options} options` };
    };
    return A;
  }
  // the product master as the app gets it: an option's sizes, pack sizes (S4) and P20
  const master = async () => (T.cat ||= (await catalogueFor(who.code)).filter((p) => !p.Deactivated));
  const sizesOfP = (p) => (p.AvailableSizesWithDeactivated || p.AvailableSizes || []).filter((x) => !(x.IsDeactevated ?? x.IsDeactivated)).map((x) => String(x.Size));
  const NEEDS = new Set(["ts_reopen", "ts_live", "ts_submit", "ts_refresh", "ts_deactivate", "ts_pack", "ts_bookall", "ts_p20"]);
  T.needsLogin = (type) => NEEDS.has(type);
  T.run = (b) => { const f = run[b.type]; if (!f) throw new StepFailed(`"${b.type}" is not available yet`); return f(b); };
  T.logsOut = (type) => type === "ts_submit" || type === "ts_otp";
  T.phones = phones; T.where = where; T.catalogue = catalogue;
  return T;
}
