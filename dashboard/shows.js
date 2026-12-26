// Plays the situations of show-steps.js on the Real app, the way they happen at a tradeshow: on the app's screen, with the hands of
// the bug checks (bugs.js). What every retailer must have is written down from the app's own booking sheet when "Add to cart" is
// pressed. At the end only the portal counts: his Excel, size by size, and Live Orders.
import { StepFailed, portalAdmin, catalogueFor } from "./sim.js";
import { showOf } from "./show-steps.js";
import { bugCheck } from "./bugs.js";
import { twoPhones } from "./tradeshow.js";
import { realDriver } from "./realapp.js";
import { idDriver } from "./realid.js";
import { dashboardExcel, compare } from "./cart-export.js";
import { tsleep as wsleep } from "./wtimer.js";

const BUSY = /Logging in|Fetching|Saving|Submitting|Syncing|Loading|Please wait/i, SAVE = /\/Order\/Save$/i, DAY = 86400000;
const RATIO = { S: 1, M: 2, L: 3, XL: 2 }, LEGS = { 30: 2, 32: 3, 34: 1 };
const short = (t, n = 150) => String(t || "").replace(/\s+/g, " ").trim().slice(0, n);
const sum = (o) => Object.values(o || {}).reduce((a, v) => a + (+v || 0), 0), pcs = (x) => sum(x?.sizes) * sum(x?.months);
const some = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => +v).map(([k, v]) => [k, +v]));
const same = (a, b) => { const x = some(a), y = some(b); return Object.keys(x).length === Object.keys(y).length && Object.keys(x).every((k) => x[k] === y[k]); };
const words = (o) => Object.entries(some(o)).map(([k, v]) => (/^\d/.test(k) ? `${k}: ${v}` : `${k} ${v}`)).join(", ") || "nothing";
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const dice = (seed) => { let x = seed % 2147483647 || 7; return (n) => (x = (x * 16807) % 2147483647) % n; };

export function showPlay({ frame, d, say = () => {}, facts = {}, live = null }) {
  const C = bugCheck({ frame, d, say, facts, live }), { E, enter, second, pw, listen, menu, open, type, months, add, shown, sheet, q, read, press, tags, scan, scanMany, scanSheet, scanSave } = C.tools;
  const bug = (t) => new StepFailed("App bug: " + t), oops = (t) => new StepFailed(t), rest = (ms = 1500) => d.rest(ms);
  const box = () => { const g = read().dialog(); return g && !(BUSY.test(g.text) && g.text.length < 80) ? g : null; };
  let M = {}, G = null, other = null;                   // M[retailer][option] = { sizes, months }: what must be on the portal

  // ---------- retailers, products ----------
  async function login(n, name, settings) {
    const codes = [];
    for (let i = 1; i <= n; i++) { codes.push((await portalAdmin("create_retailer", { type: "Booking", name: `Claude Show ${name}${n > 1 ? " " + i : ""}` })).code); say(`${codes.length} of ${plural(n, "new retailer")}`); }
    await tags.on(); await enter(codes[0], settings); for (const c of codes.slice(1)) { say(`${codes.indexOf(c)} of ${n} logged in`); await second(c); }
    M = Object.fromEntries(codes.map((c) => [c, {}])); await goods(codes[0]); return codes;
  }
  const no = (codes, i) => `retailer ${i + 1} (${codes[i]})`;
  // shirts with other size sets, trousers and tops for women of this portal: { shirts, legs, ladies, noM(option) }
  async function goods(code) {
    const all = (await catalogueFor(code)).filter((p) => !p.Deactivated && !p.IsCore && !(+p.MinimumArticleQuantity > 1) && (p.OfferMonths || []).length && /^[\w-]+$/.test(p.Option) && (p.AvailableSizesWithDeactivated || []).length && p.AvailableSizesWithDeactivated.every((z) => !z.IsDeactevated));
    const has = (p, ...l) => { const s = new Set(p.AvailableSizesWithDeactivated.map((z) => String(z.Size).trim())); return l.every((z) => s.has(z)); };
    const of = (re, ...l) => {                          // the options of one brand with these sizes, all of the category that has most of them
      const x = all.filter((p) => re.test(String(p.Brand || "").trim()) && has(p, ...l)), n = {}; for (const p of x) n[p.Category] = (n[p.Category] || 0) + 1;
      const best = Object.keys(n).sort((a, b) => n[b] - n[a])[0]; return x.filter((p) => p.Category === best).sort((a, b) => (a.Option < b.Option ? -1 : 1));
    };
    const tops = of(/^mens?$/i, "S", "M", "L", "XL"), big = tops.filter((p) => has(p, "XXL") && !has(p, "XS")), small = tops.filter((p) => !has(p, "XXL")), wide = tops.filter((p) => has(p, "XS", "XXL"));
    const names = (l) => l.map((p) => p.Option), legs = names(of(/^mens?$/i, "30", "32", "34")), ladies = names(of(/^womens?$/i, "S", "M", "L"));
    // shirt 1, 2 and 3 have different size sets where the portal has them; the rest follows
    const first = names([big[0], small[0], wide[0]].filter(Boolean)), shirts = [...first, ...names([...big.slice(1, 14), ...tops]).filter((x) => !first.includes(x))];
    if (shirts.length < 12 || legs.length < 4 || !ladies.length) throw oops(`this test needs shirts (S to XL) and trousers (30, 32, 34) of the brand Mens and a top of the brand Womens in the catalogue of the portal: found ${shirts.length}, ${legs.length} and ${ladies.length}`);
    G = { shirts: [...new Set(shirts)], legs, ladies }; return G;
  }

  // ---------- booking ----------
  const both = () => d.multiSheet(read());
  async function show(option, how) {
    if (how === "scan") { await scan(option); return; }
    await d.toTabs(); if (!(await d.openOption(option))) throw oops(`the app's search does not find ${option}`);
  }
  // the sheet of several retailers. plan[code] = his pieces (one set of the first offer month), null = to nothing; who is not in the
  // plan keeps what the sheet shows. Returns what stood there (had) and everybody's pieces now (got)
  async function together(option, plan, how, wait) {
    await show(option, how); if (!(await d.soon(() => both(), 15000))) throw oops(`the booking sheet of ${option} for all retailers did not open (screen: ${read().brief()})`); await rest(1000); if (wait) await wait();
    const cells = (m, j) => Object.fromEntries(m.sizes.filter((z) => +z.boxes[j]?.value).map((z) => [z.size, +z.boxes[j].value])), m0 = both(), had = Object.fromEntries(m0.codes.map((c, j) => [c, cells(m0, j)]));
    for (let t = 0; t < 5; t++) {
      let n = 0; const m = both();
      for (const z of m.sizes) z.boxes.forEach((b, j) => { const p = plan[m.codes[j]]; if (p === undefined || !b || !b.enabled) return; const v = String((p || {})[z.size] || ""); if (String(b.value || "") !== v) { q().setText(b.id, v); n++; } });
      if (!n) break; await rest(350);
    }
    for (let t = 0; t < 80; t++) {
      let hit = null; both().months.forEach((x, i) => x.cells.forEach((c, j) => { const p = plan[both().codes[j]]; if (p === undefined) return; const v = p && i === 0 ? 1 : 0; if (c.value !== v) hit ||= c.value < v ? c.plus : c.minus; }));
      if (!hit) break; await press(hit, 220);
    }
    const m = both(), got = {}, now = {};
    m.codes.forEach((c, j) => { now[c] = { sizes: cells(m, j), months: Object.fromEntries(m.months.filter((x) => x.cells[j].value).map((x) => [x.name, x.cells[j].value])) }; got[c] = pcs(now[c]); if (m.totals[j] !== got[c]) throw bug(`${option}: the sheet's Total for ${c} is ${m.totals[j]}, ${words(now[c].sizes)} are ${got[c]}`); });
    await press(m.add); if (!(await d.soon(() => !both(), 15000))) throw oops(`${option}: Add to cart did nothing${box() ? ` (the app says "${short(box().text, 80)}")` : ""}`);
    await rest(1000); if (box()) throw oops(`${option}: the app says "${short(box().text, 90)}"`);
    for (const c of m.codes) { M[c] ||= {}; if (got[c]) M[c][option] = now[c]; else delete M[c][option]; }
    await d.toTabs(); say(`${option}: ${m.codes.map((c) => got[c]).join(" · ")} pcs`); return { had, got };
  }
  // the sheet of one retailer. want = what must stand in it when it opens; put = what he types (keep: the other sizes stay)
  async function single(code, option, { want, put, keep, how, look } = {}) {
    if (how === "scan") { await scan(option); if (!(await d.soon(() => sheet(), 12000))) throw oops(`the booking sheet of ${option} did not open after the scan (screen: ${read().brief()})`); await rest(1200); } else await open(option);
    const had = shown().sizes; if (want && !same(had, want)) throw bug(`Prefill Ratio: ${option} opens with ${words(had)}, it should be ${words(want)}`);
    if (look) { await d.toTabs(); return had; }
    if (put) await type(put, keep); if (!sum(shown().months)) await months({ [sheet().months[0].name]: 1 });
    const x = shown(); if (x.total !== pcs(x)) throw bug(`${option}: the sheet's total is ${x.total}, ${words(x.sizes)} in ${words(x.months)} are ${pcs(x)}`);
    const t = await add(); if (t) throw oops(`${option}: Add to cart says "${short(t, 90)}"`);
    M[code] ||= {}; if (pcs(x)) M[code][option] = { sizes: x.sizes, months: x.months }; else delete M[code][option];
    await d.toTabs(); say(`${option}: ${pcs(x)} pcs`); return had;
  }
  const cartOf = (code) => Object.values(M[code] || {}).reduce((a, x) => a + pcs(x), 0);
  // the cards of all retailers show what was booked for them
  async function cards(codes) { const l = await d.retailerCards(); await d.toTabs(); const bad = codes.filter((c) => (l.find((x) => x.code === c)?.qty ?? 0) !== cartOf(c)); if (bad.length) throw bug(`${bad[0]}'s card shows ${l.find((x) => x.code === bad[0])?.qty} pcs, ${cartOf(bad[0])} are booked for him`); return codes.map(cartOf).join(" · "); }
  const go = async (code) => { await d.switchRetailer(code); await d.toTabs(); };

  // ---------- saving, submitting, the portal ----------
  // the app saves every retailer's order by itself, every 5 minutes and when it is opened. Here it is closed and opened again
  async function appSaves() {
    const t0 = Date.now(), saves = () => E.calls.filter((c) => SAVE.test(c.path) && c.at >= t0);
    await reopen(true); await d.soon(() => { const l = saves(); return l.length && l.every((c) => c.end != null) && Date.now() - Math.max(...l.map((c) => c.at + (c.ms || 0))) > 3500; }, 60000);
    E.autoSave(false); await rest(1500); if (!saves().length) throw oops("the app did not save by itself when it was opened");
  }
  async function reopen(saves) {
    E.autoSave(!!saves); await E.close(); await wsleep(1000); await E.open(); await d.until((s) => s.nav().length === 5 && !box(), 90000, "the home page after the app was opened again"); listen(); await rest(2500);
  }
  // the app's own save, 5 minutes after it was opened and every 5 minutes from then on. Nothing is closed or pressed: when the portal
  // has what was booked, the app has saved
  async function ownSave(code, what) {
    const want = cartOf(code), t0 = Date.now(), at = () => Math.round((Date.now() - t0) / 1000); let l = null;
    while (at() < 400) { l = await liveOf(code); if (l === want) { await wsleep(8000); return at(); } say(`${what}. The app saves by itself every 5 minutes, waited ${at()} s`); await wsleep(9000); }
    throw oops(l == null ? "Live Orders does not answer" : `the app did not save by itself within 6 minutes: Live Orders has ${l} pcs, the cart ${want}`);
  }
  const liveOf = async (c) => { const l = live ? await live(c).catch(() => null) : null; return l ? (l.listed ? l.quantity : 0) : null; };
  async function saved(codes) {
    let l = []; for (let k = 0; k < 5; k++) { if (k) await wsleep(3000); l = await Promise.all(codes.map(liveOf)); if (codes.every((c, i) => l[i] == null || l[i] === cartOf(c))) return `on the portal: ${codes.map(cartOf).join(" · ")} pcs`; }
    const i = codes.findIndex((c, j) => l[j] != null && l[j] !== cartOf(c)); throw bug(`the app has saved, but Live Orders shows ${l[i]} pcs for ${no(codes, i)}, his cart has ${cartOf(codes[i])}`);
  }
  async function submit(from) { if (from) await go(from); const r = await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); await wsleep(1200); return `submitted in ${r?.seconds ?? "?"}s, logged out${r?.notes?.length ? ` · ${r.notes.join(" · ")}` : ""}`; }
  // everybody's order on the portal = what his sheet showed when it was booked. Otherwise: what is different, in words
  async function portal(codes) {
    const one = async (c, i) => {
      const mine = M[c] || {}, n = cartOf(c), want = Object.fromEntries(Object.entries(mine).filter(([, x]) => pcs(x)).map(([o, x]) => [o, { qty: pcs(x), lines: Object.fromEntries(Object.entries(x.months).flatMap(([m, k]) => Object.entries(x.sizes).map(([z, v]) => [`${m} ${z}`, v * k]))) }]));
      let got = {}, diff = [], l = null;
      for (let k = 0; k < 3; k++) {
        if (k) await wsleep(3000);
        got = await dashboardExcel(c).then((x) => x.active).catch((e) => { if (n) throw e; return {}; }); l = await liveOf(c); diff = compare(want, got, "the portal").diff; if (!diff.length && (l == null || l === n)) return { ok: `${c}: ${n}`, dumb: l == null };
      }
      const all = Object.values(got).reduce((a, x) => a + x.qty, 0), at = (o) => JSON.stringify(Object.entries(o?.lines || {}).sort());
      const off = [...new Set([...Object.keys(want), ...Object.keys(got)])].filter((o) => at(want[o]) !== at(got[o])).map((o) => `${o} ${want[o]?.qty || 0} on the phone, ${got[o]?.qty || 0} on the portal`);
      return { bad: `${codes.length > 1 ? no(codes, i) : c}: his cart showed ${n} pcs, the portal has ${all}${l != null && l !== all ? ` (Live Orders ${l})` : ""}${off.length ? ` - ${off.slice(0, 2).join("; ")}${off.length > 2 ? ` and ${off.length - 2} more` : ""}` : ""}` };
    };
    const r = await Promise.all(codes.map(one)), bad = r.filter((x) => x.bad); if (bad.length) throw bug(bad.map((x) => x.bad).join(" · ")); return `${r.some((x) => x.dumb) ? "the Excel is right (Live Orders did not answer)" : "Excel and Live Orders are right"}: ${r.map((x) => x.ok).join(" · ")} pcs`;
  }
  // Size report > a size > tick one option > Edit Size
  async function editIn(option, size, value) {
    await d.toTabs(); await d.openReport(/^Size Wise Report At Category$/i, "Size Wise Report At Category"); await rest(1200); const b = await d.soon((s) => s.tables().flatMap((t) => t.rows).find((r) => String(r.cells[0] ?? "").trim() === size && r.btns[0])?.btns[0] || null, 8000); if (!b) throw oops(`the size report has no row ${size} (screen: ${read().brief()})`); await press(b, 2300);
    const at = await d.soon((s) => s.nodes.find((n) => n.kind === "button" && n.label === option) || null, 8000); if (!at) throw oops(`the page of size ${size} does not list ${option} (screen: ${read().brief()})`); await press(read().nodes.filter((n) => n.kind === "button" && n.checked != null && Math.abs(n.y - at.y) < 20)[0], 700);
    await press(await d.until((s) => s.btn(/^Edit Size/i), 8000, "Edit Size"), 900); await d.until((s) => s.btn(/Save Changes/i), 8000, "the Edit Size form"); await rest(600); q().setText(read().inputs()[0].id, String(value)); await rest(500); await press(read().btn(/Save Changes/i), 2300); if (read().btn(/Save Changes/i)) throw oops("Save Changes does nothing"); await d.toTabs();
  }
  // "Save and Exit" on the card of a retailer who is not open
  async function leave(code) {
    await d.openRetailers(); await d.retailerCards(); const there = (x) => x.nodes.some((n) => n.label.includes(String(code)) && n.w > 250);
    for (let t = 0; t < 3; t++) {                                   // a press that did nothing (no "Saving...", no question) is made again
      const s = read(), card = s.nodes.find((n) => n.kind === "button" && n.label.includes(String(code)) && n.w > 250), b = card && s.nodes.find((n) => n.kind === "button" && /^Save and Exit$/i.test(n.label) && n.y > card.y && n.y < card.y + card.h);
      if (!b) { if (t) break; throw oops(`${code}'s card has no "Save and Exit"`); } await press(b, 700);
      const y = box()?.buttons.find((n) => /^(yes|ok|save and exit)$/i.test(n.label)); if (y) await press(y, 1500); if (await d.soon((x) => x.busy() || x.dialog() || !there(x), 5000)) break;
    }
    if (!(await d.soon((x) => !x.busy() && !x.dialog() && !there(x), 45000))) throw oops(`${code} is still on the phone after "Save and Exit"${box() ? ` (the app says "${short(box().text, 80)}")` : ""}`); await d.toTabs();
  }
  const prefillOn = () => { const v = E.prefs.get("flutter.prefill_ratio"); return v == null || String(v) !== "false"; };
  async function prefill(on) {
    await d.toTabs(); await d.openMenu(); await rest(900); const s = read(), t = s.nodes.find((n) => n.kind === "text" && /^Prefill Ratio$/i.test(String(n.label).trim())), b = t && s.nodes.find((n) => n.kind === "button" && !n.label && n.x > t.x + t.w && Math.abs(n.y + n.h / 2 - t.y - t.h / 2) < 14);
    if (!b) throw oops('the menu has no switch "Prefill Ratio"'); if (prefillOn() !== on) await press(b, 900); await d.toTabs(); if (prefillOn() !== on) throw oops(`the switch "Prefill Ratio" did not go ${on ? "on" : "off"}`);
  }
  // his order of yesterday is in the cart, as it was submitted
  async function nextDay(code) {
    E.clock = DAY; await d.login(code, await pw(code)); listen(); await rest(1500); const l = await d.cartOptionQtys(); await d.toTabs(); const want = M[code];
    const off = [...new Set([...Object.keys(want), ...l.map((x) => x.code)])].filter((o) => pcs(want[o]) !== (l.find((x) => x.code === o)?.qty || 0)); if (off.length || l.length !== Object.keys(want).length) throw bug(`the next day his cart shows ${off[0] || "an option twice"}: ${l.filter((x) => x.code === off[0]).map((x) => x.qty).join(" and ") || "nothing"}, submitted were ${pcs(want[off[0]])} pcs`);
    return `cart: ${plural(l.length, "option")}, ${cartOf(code)} pcs, as submitted`;
  }
  // the portal's own dump of all orders. It is written once an hour at most: when that was before this order, only that is said
  async function dump(code, since) {
    const r = await portalAdmin("size_dump", { retailer: code, since }), at = (t) => new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    if (!r.fresh) return { warning: true, note: `not checked: the portal writes this dump once an hour, the last one is from ${at(r.dump_at)}, the next can be asked for at ${at(r.next_request_at)}. The Excel above is right.` };
    const n = {}, twice = []; for (const x of r.rows.filter((y) => y.quantity)) { const k = `${x.option} ${x.delivery} ${x.size}`; if (n[k]) twice.push(k); n[k] = (n[k] || 0) + x.quantity; }
    if (twice.length) throw bug(`the dump has ${twice[0]} twice${twice.length > 1 ? ` and ${twice.length - 1} more lines twice` : ""}`);
    const got = {}; for (const x of r.rows) if (x.quantity) got[x.option] = (got[x.option] || 0) + x.quantity;
    const off = [...new Set([...Object.keys(M[code]), ...Object.keys(got)])].filter((o) => (got[o] || 0) !== pcs(M[code][o])); if (off.length) throw bug(`the dump shows ${got[off[0]] || 0} pcs of ${off[0]}, submitted were ${pcs(M[code][off[0]])}${off.length > 1 ? ` (and ${off.length - 1} more options)` : ""}`);
    return `${Object.keys(got).length} options in ${r.rows.length} lines, ${sum(got)} pcs, everything once`;
  }

  // ---------- the tests ----------
  // three options for four retailers, everybody with his own pieces, saved by the app
  const PLANS = [{ S: 1, M: 2 }, { M: 1, L: 3 }, { L: 2, XL: 2 }, { S: 4 }], LEGPLAN = [{ 30: 2 }, { 32: 3, 34: 1 }, { 30: 1, 34: 4 }, { 32: 5 }];
  const plan = (codes, l) => Object.fromEntries(codes.map((c, i) => [c, l[i]]));
  async function four(name) { const c = await login(4, name); return c; }
  const three = async (c) => { await together(G.shirts[0], plan(c, PLANS)); await together(G.legs[0], plan(c, LEGPLAN)); await together(G.shirts[1], plan(c, [{ M: 2 }, { S: 1 }, { XL: 5 }, { L: 1, M: 1 }])); await appSaves(); return saved(c); };
  async function drop(S, name, from) {
    let c; await S(async () => { c = await four(name); return c.join(" · "); }); await S(() => three(c));
    await S(async () => { const a = await together(G.shirts[0], { [c[2]]: null }), b = await together(G.legs[0], { [c[1]]: { 32: 3 } }); return `${no(c, 2)}: ${G.shirts[0]} 0 pcs · ${no(c, 1)}: ${G.legs[0]} without 34, ${b.got[c[1]]} pcs · carts now ${await cards(c)}${a.got[c[2]] ? " ?" : ""}`; });
    await S(() => submit(c[from])); await S(() => portal(c));
  }
  async function two(S, name) {
    let c; await S(async () => { c = await login(2, name); return c.join(" · "); });
    await S(async () => { await together(G.shirts[0], plan(c, [{ S: 1 }, { M: 2 }])); await together(G.legs[0], plan(c, [{ 30: 2 }, { 32: 1 }])); await appSaves(); return saved(c); }); return c;
  }
  const more = async (c) => { await go(c[0]); await together(G.shirts[0], { [c[0]]: { S: 5 } }); return `${no(c, 0)}: S 5 instead of 1, his cart shows ${cartOf(c[0])} pcs`; };
  // shirts, trousers, shirts: every option opened by search or by its tag
  async function ratio(S, name, how) {
    let c; const o = { how }, at = (i, p) => single(c, i, { ...o, ...p });
    await S(async () => { [c] = await login(1, name); return c; });
    await S(async () => { await at(G.shirts[0], { want: {}, put: RATIO }); return `${G.shirts[0]}: ${words(RATIO)}`; });
    await S(async () => { await at(G.legs[0], { want: {}, put: LEGS }); return `${G.legs[0]}: ${words(LEGS)}`; });
    await S(async () => { await at(G.shirts[1], { want: RATIO, put: { S: 5 }, keep: true }); return G.shirts[1]; });
    await S(async () => { await at(G.legs[1], { want: LEGS }); return G.legs[1]; });
    await S(async () => { await at(G.shirts[2], { want: { ...RATIO, S: 5 } }); return G.shirts[2]; });
    await S(async () => { await at(G.ladies[0], { want: {}, put: { M: 1 } }); return G.ladies[0]; });
    await S(() => submit()); await S(() => portal([c]));
  }
  const PLAYS = {
    sync_drop: (S) => drop(S, "Drop", 0),
    sync_drop_last: (S) => drop(S, "Drop Last", 3),
    async sync_own(S) { const c = await two(S, "Own Change"); await S(() => more(c)); await S(() => submit(c[0])); await S(() => portal(c)); },
    async sync_between(S) { const c = await two(S, "Saved Between"); await S(async () => { const t = await more(c); await appSaves(); return `${t} · the app has saved`; }); await S(() => submit(c[1])); await S(() => portal(c)); },
    async sync_leaves(S) {
      const c = await two(S, "Leaves"); await S(async () => { await go(c[0]); await leave(c[1]); return `${no(c, 1)} is off the phone`; });
      await S(async () => { await single(c[0], G.shirts[0], { put: { S: 5 } }); await single(c[0], G.shirts[1], { put: { M: 3 } }); return `S 5 instead of 1 · ${G.shirts[1]} M 3 · his cart has ${cartOf(c[0])} pcs`; }); await S(() => submit()); await S(() => portal(c));
    },
    async sync_cart(S) {
      let c; await S(async () => { c = await four("Whole Cart"); return c.join(" · "); }); await S(() => three(c));
      await S(async () => { await go(c[1]); await d.removeOptions(0); await d.toTabs(); M[c[1]] = {}; return `carts now ${await cards(c)}`; }); await S(() => submit(c[3])); await S(() => portal(c));
    },
    async sync_own_phone(S) {
      let c, d2; await S(async () => {                    // the second phone first: putting it on the page loads the first one again
        const f = twoPhones(true); if (!f) throw oops("the page has no room for a second phone"); d2 = idDriver(f, realDriver(f)); other = bugCheck({ frame: f, d: d2, live }); c = await login(2, "Own Phone"); return c.join(" · ");
      });
      await S(async () => {
        const T = other.tools;
        await T.enter(c[1]); await T.open(G.shirts[0]); await T.type({ S: 5 }); await T.months({ [T.sheet().months[0].name]: 1 }); const x = T.shown(), t = await T.add(); if (t) throw oops(`Add to cart says "${short(t, 90)}"`);
        M[c[1]][G.shirts[0]] = { sizes: x.sizes, months: x.months }; await d2.confirmOrder(() => {}); await d2.logoutAfterSubmit(); await wsleep(1200); return `${no(c, 1)}: ${G.shirts[0]} ${x.total} pcs, submitted`;
      });
      await S(async () => { const own = M[c[1]][G.shirts[0]], r = await together(G.shirts[0], { [c[0]]: { M: 2 } }); M[c[1]][G.shirts[0]] = own; return `${no(c, 0)}: ${r.got[c[0]]} pcs`; });
      await S(() => submit(c[0])); await S(() => portal(c));
    },
    async sync_first_phone(S) {
      let c, d2; const o = () => G.shirts[0], onTwo = async (sizes) => { const T = other.tools; await T.open(o()); await T.type(sizes); await T.months({ [T.sheet().months[0].name]: 1 }); const x = T.shown(), t = await T.add(); if (t) throw oops(`Add to cart says "${short(t, 90)}"`); await d2.confirmOrder(() => {}); await d2.logoutAfterSubmit(); await wsleep(1200); return x; };
      await S(async () => { const f = twoPhones(true); if (!f) throw oops("the page has no room for a second phone"); d2 = idDriver(f, realDriver(f)); other = bugCheck({ frame: f, d: d2, live }); [c] = await login(1, "First Phone"); await other.tools.enter(c); return `${c} on both phones`; });
      await S(async () => { const x = await onTwo({ S: 3 }); return `${o()}: ${words(x.sizes)}, submitted`; });
      await S(async () => { await single(c, o(), { put: { S: 5 } }); await single(c, G.shirts[1], { put: { M: 2 } }); await submit(); return `${o()}: S 5 · ${G.shirts[1]}: M 2`; }); await S(() => portal([c]));
    },
    async sync_random(S) {
      let c; const seed = 1000 + (Date.now() % 9000), log = []; await S(async () => { c = await four("Random"); return c.join(" · "); });
      await S(async () => { await random(c, seed, 20, log); return `run ${seed}: ${log.join(" · ")}`; }); await S(() => submit(c[3]));
      await S(async () => { try { return await portal(c); } catch (e) { throw /^App bug/.test(e.message || "") ? new StepFailed(`${e.message} · run ${seed}: ${log.join(" · ")}`) : e; } });
    },
    prefill_search: (S) => ratio(S, "Prefill"),
    prefill_scan: (S) => ratio(S, "Prefill Scan", "scan"),
    async prefill_four(S) {
      let c; await S(async () => { c = await four("Prefill Four"); return c.join(" · "); });
      await S(async () => { await together(G.shirts[0], plan(c, PLANS)); await together(G.legs[0], plan(c, LEGPLAN)); return "shirt and trousers for all four"; });
      const own = async (o, l) => { const r = await together(o, plan(c, l)); c.forEach((x, i) => { if (!same(r.had[x], l[i])) throw bug(`Prefill Ratio: ${o} opens with ${words(r.had[x])} for ${no(c, i)}, his own last pieces are ${words(l[i])}`); }); return `${o}: ${l.map(words).join(" · ")}`; };
      await S(() => own(G.shirts[3], PLANS)); await S(() => own(G.legs[1], LEGPLAN)); await S(() => submit(c[3])); await S(() => portal(c));
    },
    async prefill_switch(S) {
      let c; await S(async () => { [c] = await login(1, "Prefill Switch"); return c; }); await S(async () => { await single(c, G.shirts[0], { put: RATIO }); return G.shirts[0]; });
      const see = async (want) => { await single(c, G.shirts[1], { want, look: true }); return `${G.shirts[1]}: ${words(want)}`; };
      await S(async () => { await prefill(false); return see({}); }); await S(async () => { await prefill(true); return see(RATIO); }); await S(async () => { await reopen(false); return see(RATIO); });
    },
    async prefill_size_off(S) {
      let c, o = null; const off = (p) => { if (p.Option === o) { p.AvailableSizes = (p.AvailableSizes || []).filter((z) => z !== "M"); p.AvailableSizesWithDeactivated = (p.AvailableSizesWithDeactivated || []).map((z) => ({ ...z, IsDeactevated: String(z.Size).trim() === "M" })); } };
      await S(async () => { c = (await portalAdmin("create_retailer", { type: "Booking", name: "Claude Show Prefill Size Off" })).code; await goods(c); o = G.shirts[3]; M = { [c]: {} }; await enter(c, { product: off }); return `${c} · ${o} has no M`; });
      await S(async () => { await single(c, G.shirts[0], { put: RATIO }); return G.shirts[0]; });
      await S(async () => { await single(c, o, { want: { S: 1, L: 3, XL: 2 } }); return `${o}: ${pcs(M[c][o])} pcs`; });
      await S(async () => { const had = await single(c, G.shirts[4], { look: true }); if (!same(had, RATIO)) throw bug(`after a shirt without M the app forgets the M: ${G.shirts[4]} opens with ${words(had)}, the retailer books ${words(RATIO)} in every shirt`); return `${G.shirts[4]}: ${words(had)}`; });
    },
    async scan_cats(S) {
      let c, l; await S(async () => { [c] = await login(1, "Scan Categories", SCANS); l = [G.shirts[0], G.legs[0], G.shirts[1]]; return c; });
      await S(async () => { await many(l, { S: 4, XL: 1, 30: 2, 32: 5 }); return l.join(" · "); });
      await S(async () => { for (const o of l) await booked(c, o, o === G.legs[0] ? { 30: 2, 32: 5 } : { S: 4, XL: 1 }); return `${cartOf(c)} pcs`; }); await S(() => submit()); await S(() => portal([c]));
    },
    async scan_mix(S) {
      let c, l; await S(async () => { [c] = await login(1, "Scan Mix", SCANS); l = G.shirts.slice(0, 3); return c; });
      await S(async () => { await many(l, { S: 2, M: 1 }); for (const o of l) await booked(c, o, { S: 2, M: 1 }); return l.join(" · "); });
      await S(async () => { await single(c, G.legs[0], { how: "scan", put: { 30: 2, 32: 3 } }); return G.legs[0]; }); await S(async () => { await single(c, G.shirts[3], { put: RATIO }); return G.shirts[3]; });
      await S(async () => { await single(c, l[1], { how: "scan", want: { S: 2, M: 1 }, put: { S: 6 }, keep: true }); return `${l[1]}: S 6, M 1`; }); await S(() => submit()); await S(() => portal([c]));
    },
    async scan_four(S) {
      let c; await S(async () => { c = await four("Scan Four"); return c.join(" · "); }); await S(async () => { await together(G.shirts[0], plan(c, PLANS), "scan"); await together(G.legs[0], plan(c, LEGPLAN), "scan"); return `${G.shirts[0]} · ${G.legs[0]}`; });
      await S(async () => { await together(G.shirts[0], { [c[1]]: null }, "scan"); return `carts now ${await cards(c)}`; }); await S(() => submit(c[3])); await S(() => portal(c));
    },
    async again_more(S) {
      let c, t0; await S(async () => { [c] = await login(1, "Next Day"); await first(c, 3); return `${c}: ${cartOf(c)} pcs`; }); await S(async () => { await submit(); return portal([c]); }); await S(() => nextDay(c));
      await S(async () => { await plus(c, 10); return `cart: ${plural(Object.keys(M[c]).length, "option")}, ${cartOf(c)} pcs`; }); await S(async () => { t0 = Date.now(); return submit(); });
      await S(async () => `${Object.keys(M[c]).length} options · ${await portal([c])}`); await S(() => dump(c, t0));
    },
    async again_changed(S) {
      let c; await S(async () => { [c] = await login(1, "Next Day Change"); await first(c, 4); return `${c}: ${cartOf(c)} pcs`; }); await S(async () => { await submit(); return portal([c]); }); await S(() => nextDay(c));
      await S(async () => { const [a, b] = Object.keys(M[c]); await single(c, a, { put: { L: 5 }, keep: true }); await gone(c, b); await plus(c, 5); return `${a}: L 5 · ${b} deleted · cart ${plural(Object.keys(M[c]).length, "option")}, ${cartOf(c)} pcs`; }); await S(() => submit());
      await S(() => portal([c]));
    },
    async browse_photos(S) {
      let c, top = 0; const T = frame.remote || null, note = () => { top = Math.max(top, T?.mem?.used || 0); }; await S(async () => { [c] = await login(1, "Looks Around"); return c; });
      await S(async () => { for (let i = 0; i < 3; i++) await single(c, G.shirts[i], { put: { S: 1 + i } }); return `${cartOf(c)} pcs`; });
      await S(async () => {
        const seen = []; let opened = 0, over = false; (async () => { while (T && !over) { note(); await wsleep(400); } })();
        try {
          for (const b of ["Womens", "Mens"]) {
            await d.toTabs(); await d.openBrandById(b); await rest(2000); let last = -1, n = 0, end = 0; const t0 = Date.now();
            for (let k = 1; k < 900 && Date.now() - t0 < 180000; k++) {
              const g = d.gridOf(read()); if (!g) throw oops(`the pages of ${b} are gone (screen: ${read().brief()})`);
              if (g.last === last) { if (++end > 3) break; await rest(1200); } else end = 0; last = g.last; n = Math.max(n, last + 1); say(`${b}: ${n} products seen, ${opened} opened${T ? `, the app uses ${T.mem?.used || "?"} MB` : ""}`);
              if (k % 12 === 0) { const x = read().item(g.i, Math.min(g.last, g.first + 1)).filter((m) => m.kind === "button").sort((a, z) => z.w * z.h - a.w * a.h)[0]; if (x) { q().press(x.id); await d.soon(() => sheet(), 9000); await wsleep(1200); for (let j = 0; j < 5 && !d.gridOf(read()); j++) { await d.goBack(); await rest(600); } opened++; } }
              // on a tablet a finger swipes, as somebody does who looks for something; in the browser the list is moved
              if (T) { await T.stroke(210, T.H * 0.82, 200, T.H * 0.25); await wsleep(450); } else { q().showItem(g.i, Math.min(g.count - 1, last + 4)); await wsleep(900); }
            }
            seen.push(`${b} ${n}`);
          }
        } finally { over = true; }
        await d.toTabs(); return `products seen: ${seen.join(", ")} · ${opened} opened${T ? ` · the app used up to ${top} MB` : ""}`;
      });
      await S(async () => { const l = await d.cartOptionQtys(), n = l.reduce((a, x) => a + x.qty, 0); await d.toTabs(); if (l.length !== 3 || n !== cartOf(c)) throw bug(`the cart has ${plural(l.length, "option")} with ${n} pcs, booked were 3 with ${cartOf(c)}`); return `${n} pcs`; });
      await S(() => submit()); await S(() => portal([c]));
    },
    async save_sheet(S) {
      let c; const o = () => G.shirts[0]; await S(async () => { [c] = await login(1, "Save Open"); E.autoSave(true); return c; });
      await S(async () => { await single(c, o(), { put: { S: 2, M: 2 } }); return `${o()}: ${cartOf(c)} pcs`; });
      await S(async () => { await open(o()); const n = await ownSave(c, `${o()} is open`); if (!sheet()) throw oops("the booking sheet is not open any more"); return `open for ${n} s, the app has saved: the portal has ${cartOf(c)} pcs`; });
      await S(async () => { await type({ S: 5 }, true); const x = shown(), t = await add(); if (t) throw oops(`Add to cart says "${short(t, 90)}"`); M[c][o()] = { sizes: x.sizes, months: x.months }; await d.toTabs(); return `${words(x.sizes)}: ${pcs(x)} pcs`; });
      await S(async () => { const n = (await d.cartOptionQtys()).find((x) => x.code === o())?.qty || 0; await d.toTabs(); if (n !== cartOf(c)) throw bug(`${o()} was changed to ${cartOf(c)} pcs, the cart still has ${n}. The change is lost, and the app gave no error`); return `${n} pcs`; });
      await S(() => submit()); await S(() => portal([c]));
    },
    async save_month(S) {
      let c; const o = () => G.shirts[0]; await S(async () => { [c] = await login(1, "Save Month"); E.autoSave(true); return c; });
      await S(async () => { await single(c, o(), { put: { S: 2, M: 2 } }); return `${o()}: ${cartOf(c)} pcs`; });
      await S(async () => { await open(o()); const n = await ownSave(c, `${o()} is open`); if (!sheet()) throw oops("the booking sheet is not open any more"); return `open for ${n} s, the app has saved: the portal has ${cartOf(c)} pcs`; });
      await S(async () => { const l = sheet().months.map((x) => x.name); await months(l[1] ? { [l[0]]: 1, [l[1]]: 2 } : { [l[0]]: 3 }); const x = shown(), t = await add(); if (t) throw oops(`Add to cart says "${short(t, 90)}"`); M[c][o()] = { sizes: x.sizes, months: x.months }; await d.toTabs(); return `${words(x.months)}: ${pcs(x)} pcs`; });
      await S(async () => { const n = (await d.cartOptionQtys()).find((x) => x.code === o())?.qty || 0; await d.toTabs(); if (n !== cartOf(c)) throw bug(`${o()} was changed to ${cartOf(c)} pcs, the cart still has ${n}. The change is lost, and the app gave no error`); return `${n} pcs`; });
      await S(() => submit()); await S(() => portal([c]));
    },
    async save_two(S) {
      let c; const o = () => G.shirts[0]; await S(async () => { c = await login(2, "Save Two"); E.autoSave(true); return c.join(" · "); });
      await S(async () => { await together(o(), plan(c, [{ S: 2, M: 2 }, { S: 3 }])); return `${o()}: ${await cards(c)} pcs`; });
      await S(async () => { let n = 0; await together(o(), plan(c, [{ S: 5, M: 2 }, { S: 6 }]), "", async () => { const was = Object.fromEntries(c.map((x) => [x, cartOf(x)])); n = await ownSave(c[1], `${o()} is open for both`); await ownSave(c[0], `${o()} is open for both`); if (!both()) throw oops("the booking sheet is not open any more"); say(`the app has saved: ${Object.values(was).join(" · ")} pcs`); }).catch((e) => { if (/Add to cart did nothing/.test(e.message || "")) throw bug(`after the app has saved, Add to cart does nothing: the sheet stays open and the numbers typed for both are not booked`); throw e; }); return `open for ${n} s, the app has saved. Then S 5 and S 6 were typed: ${c.map(cartOf).join(" · ")} pcs`; });
      await S(async () => { const t = await cards(c).catch((e) => { throw bug(`the numbers typed after the save are lost: ${String(e.message || e).replace(/^App bug: /, "")}`); }); return `the cards show ${t} pcs`; });
      await S(() => submit(c[1])); await S(() => portal(c));
    },
    async edit_left(S) {
      let c; const o = () => G.shirts[0]; await S(async () => { c = await login(2, "Edit Size"); return c.join(" · "); });
      await S(async () => { await together(o(), plan(c, [{ S: 2, M: 2 }, { S: 3 }])); return `${o()}: ${await cards(c)} pcs`; });
      await S(async () => { await go(c[0]); await editIn(o(), "S", 5); M[c[0]][o()].sizes.S = 5; return `${no(c, 0)}: S 5, ${await cards(c)} pcs`; });
      await S(async () => { await go(c[1]); await leave(c[0]); return `${no(c, 0)} is off the phone`; });
      await S(async () => { await open(o()); const x = shown(); await d.toTabs(); if (!same(x.sizes, { S: 3 })) throw bug(`the booking sheet of ${no(c, 1)} shows ${words(x.sizes)}. These are the numbers of ${no(c, 0)}, who has left. For him S 3 was booked. Add to cart would change his order to them`); return `${words(x.sizes)}, his own`; });
      await S(() => submit()); await S(() => portal(c));
    },
    async save_list(S) {
      let c; const o = () => G.shirts[0], rowOf = (code) => d.listRows(read()).find((x) => x.code === code) || null; await S(async () => { [c] = await login(1, "Save List"); E.autoSave(true); return c; });
      await S(async () => { await single(c, o(), { put: { S: 2, M: 2 } }); await single(c, G.legs[0], { put: LEGS }); return `${cartOf(c)} pcs`; });
      await S(async () => {
        await d.goTab(4); await rest(900); for (const x of (await d.cartBrands()).flatMap((b) => b.rows).filter((y) => y.options > 0)) { await d.goTab(4); await d.openCategory(x); if (await d.soon(() => rowOf(o()), 4000)) break; await d.toTabs(); }
        if (!rowOf(o())) throw oops(`${o()} is not in the lists of the cart`); const n = await ownSave(c, "The list of the shirts is open"); return `open for ${n} s, the app has saved: the portal has ${cartOf(c)} pcs`;
      });
      await S(async () => { const r = rowOf(o()); if (!r?.bin) throw oops(`${o()} has no bin in the list (screen: ${read().brief()})`); await press(r.bin, 1800); if (box()) { const y = box().buttons.find((n) => /^(yes|ok|delete)$/i.test(n.label)); if (y) await press(y, 1500); } if (rowOf(o())) { await press(rowOf(o()).bin, 2500); const gone = !rowOf(o()); throw bug(`the bin of ${o()} does nothing, it stays in the list and in the cart. A second tap ${gone ? "deletes it" : "does not help either"}`); } delete M[c][o()]; await d.toTabs(); return `${o()} is gone from the list`; });
      await S(async () => { const l = await d.cartOptionQtys(), x = l.find((y) => y.code === o()); await d.toTabs(); if (x) throw bug(`${o()} was deleted in the list, but it is back in the cart with ${x.qty} pcs`); return `${plural(l.length, "option")}, ${cartOf(c)} pcs`; });
      await S(() => submit()); await S(() => portal([c]));
    },
  };
  const SCANS = { config: { Enable_Multiple_Product_Scanning: true } };
  // Scan Multiple QR Code: the tags one after the other, then one sheet for all
  async function many(options, sizes) { const l = await scanMany(...options); if (l.some(Boolean)) throw oops(l.find(Boolean)); const t = await scanSheet(sizes, 1) || await scanSave(); if (t && !/saved|success|added/i.test(t)) throw oops(`the app says "${short(t, 90)}"`); }
  async function booked(code, option, sizes) { await open(option); const x = shown(); await d.toTabs(); if (!same(x.sizes, sizes) || !pcs(x)) throw bug(`${option} is booked with ${words(x.sizes)}, scanned and typed for it were ${words(sizes)}`); M[code][option] = { sizes: x.sizes, months: x.months }; }
  const first = async (c, n) => { for (let i = 0; i < n; i++) await single(c, i === 1 ? G.legs[0] : G.shirts[i], { put: i === 1 ? LEGS : { S: 1 + i, L: 2 } }); };
  const plus = async (c, n) => { const l = [...G.shirts, ...G.legs].filter((o) => !M[c][o]), k = Math.min(3, G.legs.length - 1), pick = [...l.filter((o) => G.legs.includes(o)).slice(0, k), ...l.filter((o) => !G.legs.includes(o))].slice(0, n); let i = 0; for (const o of pick) { i++; await single(c, o, { put: G.legs.includes(o) ? { 30: 1, 32: i } : { S: 1, M: i % 9 || 1 } }); } };
  // one option taken out of the cart: opened and booked down to nothing is refused by the app, so its bin in the cart is used
  async function gone(code, option) {
    const before = await d.cartOptionQtys(); await d.toTabs(); const i = before.findIndex((x) => x.code === option); if (i < 0) throw oops(`${option} is not in the cart`); await d.removeOption(option); await d.toTabs();
    const now = await d.cartOptionQtys(); await d.toTabs(); if (now.some((x) => x.code === option) || now.length !== before.length - 1) throw oops(`${option} was not deleted (${before.length} options before, ${now.length} now)`); delete M[code][option];
  }
  // book, drop, delete, change the retailer, the app saves: in the order the dice say
  async function random(codes, seed, steps, log) {
    const r = dice(seed), all = [...G.shirts.slice(0, 5), ...G.legs.slice(0, 3)], last = codes[codes.length - 1], name = (c) => codes.indexOf(c) + 1; let on = last;
    const having = (o) => codes.filter((c) => pcs(M[c][o])), pickOf = (l) => l[r(l.length)], look = async (c) => { if (c !== on) { await go(c); on = c; } };
    for (let k = 1; k <= steps; k++) {
      const booked1 = all.filter((o) => having(o).length > 1), a = k <= 3 ? 0 : k % 7 === 0 ? 9 : r(9);
      if (a === 9) { await look(last); await appSaves(); log.push("the app saves"); continue; }
      if (a === 8) { await look(pickOf(codes)); log.push(`open ${name(on)}`); continue; }
      if (a === 7) { const c = pickOf(codes.filter((x) => Object.keys(M[x]).length) || codes); if (!c) continue; await look(c); const o = (await d.cartOptionQtys())[0]?.code; await d.toTabs(); if (o) { await gone(c, o); log.push(`${name(c)} deletes ${o}`); } continue; }
      if (a >= 5 && booked1.length) { const o = pickOf(booked1), c = pickOf(having(o)); await together(o, { [c]: null }); log.push(`${name(c)} drops ${o}`); continue; }
      if (a === 4 && booked1.length) { const o = pickOf(booked1), c = pickOf(having(o)), z = Object.entries(M[c][o].sizes); if (z.length > 1) { await together(o, { [c]: Object.fromEntries(z.slice(1)) }); log.push(`${name(c)} drops ${z[0][0]} of ${o}`); continue; } }
      const o = pickOf(all), legs = G.legs.includes(o), z = legs ? ["30", "32", "34"] : ["S", "M", "L", "XL"], p = {}; for (const c of codes) if (r(4)) p[c] = Object.fromEntries([[z[r(z.length)], 1 + r(9)], [z[r(z.length)], 1 + r(5)]]); if (!Object.keys(p).length) p[codes[0]] = { [z[0]]: 1 };
      await together(o, p); log.push(`${o} for ${Object.keys(p).map(name).join(", ")}`);
    }
    await cards(codes);
  }

  return {
    async run(id, step) {
      const b = showOf(id); if (!b || !PLAYS[id]) throw oops(`there is no situation called "${id}"`);
      let k = 0; const S = (fn) => step(b.steps[k++] || `step ${k}`, async () => { const r = await fn(); return typeof r === "string" ? { note: r } : r || {}; });
      await C.with(async () => {
        try { await PLAYS[id](S); if (k !== b.steps.length) throw new Error(`${id}: ${k} steps ran, its list has ${b.steps.length}`); }
        finally { if (other) { try { await other.with(async () => {}); } catch { /* gone */ } twoPhones(false); other = null; } }
      });
    },
  };
}
