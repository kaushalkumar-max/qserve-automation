// lab: a retailer who books at random. After every action the app's cart, Home and reports are compared with what was done.
import { bugCheck } from "/bugs.js";
import { WHO } from "/bug-steps.js";
const W = window.W, zz = W.zz;
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const PRICE = { HTPLAIN: 1999, HTCORE: 1999, HTMUST: 999, HTPAGE: 500, HTQPS: 500, HTPROMO: 799, HTADSHOOT: 799, HTSECOND: 799, HTKIDS: 1099, HTSIZES: 2499 };
const CAT = { HTPLAIN: "Core Shirts", HTCORE: "Core Shirts", HTMUST: "Must Buy Tees", HTPAGE: "Page Tees", HTQPS: "Qps Tees", HTPROMO: "Promo Tees", HTADSHOOT: "Promo Tees", HTSECOND: "Promo Tees", HTKIDS: "Kids Sets", HTSIZES: "Jeans" };
const OPTIONS = ["HTPLAIN-001", "HTPLAIN-002", "HTPLAIN-003", "HTCORE-001", "HTCORE-002", "HTMUST-001", "HTMUST-002", "HTMUST-003", "HTPAGE-001", "HTPAGE-002", "HTPAGE-003", "HTPAGE-004", "HTQPS-001", "HTQPS-002", "HTPROMO-001", "HTADSHOOT-001", "HTSECOND-001", "HTKIDS-001", "HTSIZES-001"];
W.monkey = async ({ code = WHO.A, n = 40, seed = 1, options = OPTIONS, submit = false, sync = false, only = null, net = false, hostile = false, rounds = 1 } = {}) => {
  const R = rnd(seed), one = (l) => l[Math.floor(R() * l.length)], C = bugCheck({ frame: W.frame, d: W.d, live: W.live }), T = C.tools, d = W.d, E = T.E;
  const M = W.M = {}, log = W.mlog = [], bad = W.bad = []; W.on = true;
  W.netmode = "on"; const pre = (o) => o.replace(/-\d+$/, ""), sum = (o) => Object.values(o).reduce((a, v) => a + v, 0), qty = (o) => sum(M[o].sizes) * sum(M[o].months), total = () => Object.keys(M).reduce((a, o) => a + qty(o), 0), amount = () => Object.keys(M).reduce((a, o) => a + qty(o) * PRICE[pre(o)], 0);
  const say = (t) => { log.push(new Date().toTimeString().slice(0, 8) + " " + t); W.now = t; }, wrong = (t) => { bad.push(`after ${log.length}: ${t}`); say("!! " + t); };
  const months = () => { const r = R(); return r < 0.5 ? { October: 1 } : r < 0.75 ? { October: 1, November: 1 + Math.floor(R() * 3) } : { November: 1 + Math.floor(R() * 2) }; };
  const sizesOf = (names) => { const k = 1 + Math.floor(R() * Math.min(4, names.length)), out = {}; for (let i = 0; i < k; i++) out[one(names)] = R() < 0.8 ? 1 + Math.floor(R() * 9) : 10 + Math.floor(R() * 80); return out; };
  const booked = () => Object.keys(M), free = () => options.filter((o) => !M[o]);
  const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
  const look = async (o) => { await T.open(o); const s = T.shown(); if (M[o] ? !same(s.sizes, M[o].sizes) || !same(s.months, M[o].months) : Object.keys(s.sizes).length && T.sheet().booked) wrong(`${o}: the sheet shows ${T.words(s)}, booked was ${M[o] ? T.words(M[o]) : "nothing"}`); return s; };
  const act = {
    async book() { const o = one(free().length ? free() : options); await look(o); const names = T.sheet().boxes.filter((b) => b.enabled).map((b) => b.label.trim()), z = sizesOf(names), m = months(); await T.type(z); await T.months(m); const t = T.sheet().total, w = sum(z) * sum(m); if (t !== w) wrong(`${o}: typed ${T.words({ sizes: z, months: m })}, the sheet's Total says ${t}`); const x = await T.add(); if (x) return wrong(`${o}: Add to cart says ${x}`); M[o] = { sizes: z, months: m }; return `book ${o} ${T.words(M[o])} = ${w}`; },
    async size() { const o = one(booked()); if (!o) return; await look(o); const names = T.sheet().boxes.filter((b) => b.enabled).map((b) => b.label.trim()), k = one(names), v = R() < 0.25 ? "" : String(1 + Math.floor(R() * 30)), z = { ...M[o].sizes }; if (v) z[k] = +v; else delete z[k]; if (!Object.keys(z).length) return "nothing"; await T.type(z); const x = await T.add(); if (x) return wrong(`${o}: ${k} ${v || "empty"}: Update says ${x}`); M[o].sizes = z; return `${o}: ${k} -> ${v || "empty"}`; },
    async month() { const o = one(booked()); if (!o) return; await look(o); const m = months(); await T.months(m); const x = await T.add(); if (x) return wrong(`${o}: months: ${x}`); M[o].months = m; return `${o}: months ${T.list(m)}`; },
    async zero() { const o = one(booked()); if (!o) return; await look(o); await T.type({}); T.q().press(T.sheet().adds[0].id); const g = await d.soon((s) => s.dialog(), 4000), y = g && g.buttons.find((b) => /^yes$/i.test(b.label)); if (!y) return wrong(`${o}: all sizes empty: ${g ? g.text : "no question"}`); T.q().press(y.id); await d.rest(2500); delete M[o]; await d.toTabs(); return `${o} emptied`; },
    async bin() { const o = one(booked()); if (!o) return; await d.goTab(4); const c = (await d.cartBrands()).flatMap((b) => b.rows).find((r) => r.category === CAT[pre(o)] && r.options > 0); if (!c) return wrong(`${o}: the cart has no ${CAT[pre(o)]}`); const cats = (await d.cartBrands()).flatMap((b) => b.rows).filter((r) => r.category === CAT[pre(o)]); for (const k of cats) { await d.goTab(4); await d.openCategory(k); const r = d.listRows(d.read()).find((x) => x.code === o); if (r) { T.q().press(r.bin.id); await d.rest(1800); delete M[o]; await d.toTabs(); return `${o} deleted in the cart`; } await d.toTabs(); } return wrong(`${o} is not in the cart's lists of ${CAT[pre(o)]}`); },
    async binReport() { const o = one(booked().filter((x) => !/HTCORE/.test(x))); if (!o) return; const [name, row] = one([["Brand Report", CAT[pre(o)]], ["Color Report", null], ["Gender Report", null]]); if (!row) return; await T.report(name); await T.groupRow(/./, new RegExp(row)); for (let k = 0; k < 4 && !T.optRows().some((r) => r.code === o); k++) { const nx = d.read().icon("next"); if (!nx) break; T.q().press(nx.id); await d.rest(900); } if (!T.optRows().some((r) => r.code === o)) { const l = T.optRows().map((r) => r.code).join(", "); await d.toTabs(); return wrong(`${name} > ${row} does not list ${o} (it lists ${l})`); } await T.bin(o); delete M[o]; await d.toTabs(); return `${o} deleted in ${name}`; },
    async editSize() { const o = one(booked().filter((x) => /HTPLAIN|HTCORE/.test(x))); if (!o) return; const k = one(Object.keys(M[o].sizes)), v = 1 + Math.floor(R() * 9); const r = await T.editSize(k, o, String(v), 1); M[o].sizes[k] = v; return `${o}: Edit Size ${k} -> ${v}${r.said ? ` (${r.said})` : ""}`; },
    async remark() { const o = one(booked()); if (!o) return; await look(o); const was = await T.remark("note " + Math.floor(R() * 999)); if (T.sheet()) await d.goBack(); await d.toTabs(); return `${o}: remark (was "${was}")`; },
    async brand() { await d.openBrandById("Hunt Test"); const i = Math.floor(R() * 10), t = await d.tile(i, null); if (!t.n) { await d.toTabs(); return; } T.q().press(t.n.id); await d.sheetReady(""); await d.rest(900); const s = T.sheet(), o = s && s.code; if (o && M[o]) { const x = T.shown(); if (!same(x.sizes, M[o].sizes) || !same(x.months, M[o].months)) wrong(`${o} from the brand: ${T.words(x)}, booked ${T.words(M[o])}`); } await d.goBack(); await d.toTabs(); return `opened ${o} from the brand`; },
    async refresh() { await T.menu(/^Refresh$/i); await zz(1500); for (let k = 0; k < 120; k++) { const s = d.read(); if (s.nav().length === 5 && !s.busy() && !s.dialog()) break; if (s.dialog() && !s.busy()) { wrong(`Refresh says ${s.dialog().text}`); await d.dismiss(); } await zz(400); } await d.rest(2500); return "Refresh"; },
    async reopen() { await E.close(); await zz(800); await E.open(); T.listen(); await d.until((s) => s.nav().length === 5, 60000, "the app"); await d.rest(3000); return "closed and opened"; },
    async tabs() { for (let k = 0; k < 4; k++) await d.goTab(one([0, 1, 3, 4])); return "tabs"; },
    async net() { const m = one(["off", "off", "on", "slow"]); E.internet(m, 4000); W.netmode = m; await zz(700); return `internet ${m}`; },
    async many() { const f = free(), sty = one([["HTPAGE-001", "HTPAGE-002", "HTPAGE-003", "HTPAGE-004"], ["HTMUST-001", "HTMUST-002", "HTMUST-003"], ["HTPLAIN-001", "HTPLAIN-002", "HTPLAIN-003"]]).filter((x) => f.includes(x)); if (sty.length < 2) return; const l = sty.slice(0, 2 + Math.floor(R() * (sty.length - 1))); await T.pick(...l); if (T.chosen() !== l.length) wrong(`several at once: ${l.length} chosen, the sheet says ${T.chosen()}`); const k = one(["S", "M", "L"]), v = 1 + Math.floor(R() * 9), s = 1 + Math.floor(R() * 2); await T.several(k, v, s); const g = d.read().dialog(); if (g) { wrong(`several at once: ${g.text}`); await d.dismiss(); } for (const o of l) M[o] = { sizes: { [k]: v }, months: { October: s } }; await d.toTabs(); return `several at once ${l.join(", ")}: ${k} ${v}, October ${s}`; },
  };
  const quiet = async () => { if (hostile) return; for (let k = 0; k < 200 && E.calls.some((c) => /\/Order\//.test(c.path) && c.end == null); k++) await zz(200); await d.rest(500); };
  const WEIGHT = only || { book: 7, size: 5, month: 3, zero: 1, bin: 2, binReport: 1, editSize: 2, remark: 1, brand: 1, refresh: 1, reopen: 1, tabs: 1, many: 1 };
  const bag = Object.entries({ ...WEIGHT, ...(net ? { net: 4, reopen: 3 } : {}) }).flatMap(([k, v]) => Array(v).fill(k));
  const check = async (deep) => {
    const c = await d.cartTotals(), w = total(), a = amount(); if (c.qty !== w || c.options !== booked().length || c.amount !== a) wrong(`cart ${c.options} options, ${c.qty} pcs, ₹${c.amount} - right is ${booked().length}, ${w}, ₹${a}`);
    if (!deep) return;
    const core = (o) => /HTCORE/.test(o), nc = booked().filter((o) => !core(o)), wq = nc.reduce((x, o) => x + qty(o), 0);
    for (const name of ["Brand Report", "SubCategory Report", "Collection Report", "OfferMonth Report", "Gender Report", "Fit Report", "Color Report", "MRP Report"]) {
      try { await T.report(name); const g = await d.reportGroups(), s = g.reduce((x, t) => x + (t.qty || 0), 0); await d.toTabs(); if (s !== wq && s !== w) wrong(`${name}: ${s} pcs, right is ${wq} (${w} with core)`);
        if (name === "OfferMonth Report") for (const m of ["October", "November"]) { const r = { qty: g.filter((t) => new RegExp("^" + m).test(t.name)).reduce((x, t) => x + (t.qty || 0), 0) }, y = nc.reduce((x, o) => x + sum(M[o].sizes) * (M[o].months[m] || 0), 0), y2 = booked().reduce((x, o) => x + sum(M[o].sizes) * (M[o].months[m] || 0), 0); if ((r?.qty || 0) !== y && (r?.qty || 0) !== y2) wrong(`${name} ${m}: ${r?.qty || 0} pcs, right is ${y}`); }
      } catch (e) { if (nc.length) wrong(`${name}: ${String(e.message || e).slice(0, 120)}`); await d.toTabs(); }
    }
    for (const name of ["Size Wise Report At Category", "Size Wise Report At Fit"]) { try { await T.report(name); const g = await d.reportGroups(), s = g.reduce((x, t) => x + (t.qty || 0), 0); await d.toTabs(); if (s !== w) wrong(`${name}: ${s} pcs, right is ${w}`); } catch (e) { if (w) wrong(`${name}: ${String(e.message || e).slice(0, 120)}`); await d.toTabs(); } }
    const items = await d.cartOptionQtys(); for (const o of booked()) { const r = items.find((x) => x.code === o); if (!r || r.qty !== qty(o)) wrong(`cart list ${o}: ${r ? r.qty : "missing"}, right is ${qty(o)}`); } for (const r of items) if (!M[r.code]) wrong(`cart list has ${r.code} (${r.qty} pcs), nobody booked it`);
  };
  try {
    await C.with(async () => {
      await T.enter(code); if (sync) E.autoSave(true);
      const c0 = await d.cartTotals(); if (c0.qty) say(`the cart starts with ${c0.qty} pcs`);
      for (let i = 0; i < n && !W.stop; i++) {
        const k = one(bag); if (!booked().length && k !== "book") { i--; continue; } if (k === "refresh" && W.netmode !== "on") { i--; continue; }
        await quiet();
        try { const r = await act[k](); if (r) say(`${i + 1}. ${r}`); } catch (e) { wrong(`${k}: ${String(e.message || e).slice(0, 200)}`); try { await d.toTabs(); } catch { /* */ } }
        await check((i + 1) % 10 === 0 || i === n - 1);
      }
      const finish = async () => { E.internet("on"); W.netmode = "on"; await quiet(); await d.confirmOrder(() => {}); say("submitted"); await d.logoutAfterSubmit(); await zz(1500); let l; for (let k = 0; k < 4; k++) { l = await W.live(code); if ((l.listed ? l.quantity : 0) === total()) break; await zz(2500); } if ((l.listed ? l.quantity : 0) !== total()) wrong(`Live Orders ${l.listed ? l.quantity : 0} pcs, right is ${total()}`); await d.login(code, await T.pw(code)); T.listen(); await d.rest(1500); for (const o of booked()) await look(o); await check(true); say("logged in again and compared"); };
      if (submit) await finish();
      for (let r = 1; r < rounds && !W.stop; r++) { if (sync) E.autoSave(true); for (let i = 0; i < Math.round(n / 2) && !W.stop; i++) { const k = one(bag); if (!booked().length && k !== "book") { i--; continue; } if (k === "refresh" && W.netmode !== "on") { i--; continue; } await quiet(); try { const x = await act[k](); if (x) say(`${r + 1}/${i + 1}. ${x}`); } catch (e) { wrong(`${k}: ${String(e.message || e).slice(0, 200)}`); try { await d.toTabs(); } catch { /* */ } } await check(false); } await finish(); }
    });
  } catch (e) { wrong("stopped: " + String(e.message || e).slice(0, 300)); }
  W.on = false; W.now = "idle"; return { bad, n: log.length };
};
W.mshow = (from = 0) => `${W.on ? "RUNNING" : "idle"} ${W.now}\nbad ${W.bad?.length || 0}:\n${(W.bad || []).join("\n")}\n--\n${(W.mlog || []).slice(from).join("\n")}`.slice(0, 980);

// the same in the Open Portal: a box per size of every month, each month has its own button
W.opmonkey = async ({ code = "43585", n = 40, seed = 1, options = ["HTPLAIN-001", "HTPLAIN-002", "HTPLAIN-003", "HTPAGE-001", "HTPAGE-002", "HTPAGE-003", "HTPROMO-001", "HTADSHOOT-001", "HTSECOND-001", "HTKIDS-001", "HTMUST-001"], submit = false } = {}) => {
  const R = rnd(seed), one = (l) => l[Math.floor(R() * l.length)], C = bugCheck({ frame: W.frame, d: W.d, live: W.live }), T = C.tools, d = W.d, E = T.E;
  const M = W.M = {}, log = W.mlog = [], bad = W.bad = []; W.on = true; let base = { qty: 0, options: 0, amount: 0 };
  const pre = (o) => o.replace(/-\d+$/, ""), sum = (o) => Object.values(o).reduce((a, v) => a + v, 0), qty = (o) => Object.values(M[o] || {}).reduce((a, z) => a + sum(z), 0), booked = () => Object.keys(M).filter((o) => qty(o) > 0);
  const total = () => booked().reduce((a, o) => a + qty(o), 0), amount = () => booked().reduce((a, o) => a + qty(o) * PRICE[pre(o)], 0);
  const say = (t) => { log.push(new Date().toTimeString().slice(0, 8) + " " + t); W.now = t; }, wrong = (t) => { bad.push(`after ${log.length}: ${t}`); say("!! " + t); };
  const part = (m) => (T.sheet()?.sections || []).find((x) => new RegExp(m, "i").test(x.name));
  const read = () => Object.fromEntries((T.sheet()?.sections || []).map((x) => [x.name.trim(), Object.fromEntries(x.boxes.filter((b) => +b.value).map((b) => [b.label.trim(), +b.value]))]).filter(([, z]) => sum(z)));
  const same = (a, b) => JSON.stringify(Object.entries(a).map(([m, z]) => [m, Object.entries(z).sort()]).sort()) === JSON.stringify(Object.entries(b).map(([m, z]) => [m, Object.entries(z).sort()]).sort()), words = (x) => Object.entries(x).map(([m, z]) => `${m}: ${T.list(z)}`).join(" · ") || "nothing";
  const look = async (o) => { await T.open(o); const s = read(), w = Object.fromEntries(Object.entries(M[o] || {}).filter(([, z]) => sum(z))); if (!same(s, w)) wrong(`${o}: the sheet shows ${words(s)}, right is ${words(w)}`); };
  const type = async (m, z) => { const p = part(m); if (!p) throw new Error(`no ${m}`); if (Object.values(z).some((v) => v > 9) && p.boxes[0].max === 1) await T.tap(/^Double Digit$/i); for (const b of part(m).boxes) { const v = String(z[b.label.trim()] || ""); if (String(b.value || "") !== v) { T.q().setText(b.id, v); await d.rest(200); } } };
  const go = async (m) => { const t = part(m).total; T.q().press(part(m).add.id); await d.rest(1200); await zz(900); const g = d.read().dialog(); if (g) { await d.dismiss(); return g.text; } return ""; };
  const month = () => (R() < 0.5 ? "October" : "November");
  const act = {
    async add() { const o = one(options), m = month(); await look(o); const names = part(m).boxes.filter((b) => b.enabled).map((b) => b.label.trim()), z = {}; for (let i = 0; i < 1 + Math.floor(R() * 3); i++) z[one(names)] = 1 + Math.floor(R() * (R() < 0.7 ? 9 : 60)); await type(m, z); const w = sum(z), t = part(m).total; if (t !== w) wrong(`${o} ${m}: typed ${T.list(z)}, Total says ${t}`); const x = await go(m); if (x) wrong(`${o} ${m}: ${x}`); (M[o] ||= {})[m] = z; return `${o} ${m}: ${T.list(z)}`; },
    async change() { const o = one(booked()); if (!o) return; const m = one(Object.keys(M[o]).filter((k) => sum(M[o][k]))); await look(o); const z = { ...M[o][m] }, k = one(part(m).boxes.filter((b) => b.enabled).map((b) => b.label.trim())); if (R() < 0.3 && Object.keys(z).length > 1) delete z[Object.keys(z)[0]]; else z[k] = 1 + Math.floor(R() * 20); await type(m, z); const x = await go(m); if (x) wrong(`${o} ${m}: ${x}`); M[o][m] = z; return `${o} ${m} changed: ${T.list(z)}`; },
    async bin() { const o = one(booked()); if (!o) return; await d.goTab(4); const cats = (await d.cartBrands()).flatMap((b) => b.rows).filter((r) => r.category === CAT[pre(o)] && r.options > 0); for (const k of cats) { await d.goTab(4); await d.openCategory(k); const r = d.listRows(d.read()).find((x) => x.code === o); if (r) { T.q().press(r.bin.id); await d.rest(1800); if (d.read().dialog()) { const y = d.read().dialog().buttons.find((b) => /^(yes|ok|delete)$/i.test(b.label)); if (y) { T.q().press(y.id); await d.rest(1500); } } delete M[o]; await d.toTabs(); return `${o} deleted in the cart`; } await d.toTabs(); } return wrong(`${o} is not in the cart's lists`); },
    async refresh() { await T.menu(/^Refresh$/i); await zz(2500); for (let k = 0; k < 120; k++) { const s = d.read(); if (s.nav().length === 5 && !s.busy() && !s.dialog()) break; if (s.dialog() && !s.busy()) { wrong(`Refresh says ${s.dialog().text}`); await d.dismiss(); } await zz(400); } await d.rest(2500); return "Refresh"; },
    async reopen() { await E.close(); await zz(800); await E.open(); T.listen(); await d.until((s) => s.nav().length === 5, 60000, "the app"); await d.rest(3000); return "closed and opened"; },
    async tabs() { for (let k = 0; k < 4; k++) await d.goTab(one([0, 1, 3, 4])); return "tabs"; },
  };
  const bag = Object.entries({ add: 8, change: 5, bin: 1, refresh: 1, reopen: 1, tabs: 1 }).flatMap(([k, v]) => Array(v).fill(k));
  const check = async (deep) => {
    const c = await d.cartTotals(), w = total() + base.qty, a = amount() + base.amount, op = booked().length + base.options; if (c.qty !== w || c.options !== op || c.amount !== a) wrong(`cart ${c.options} options, ${c.qty} pcs, ₹${c.amount} - right is ${op}, ${w}, ₹${a}`);
    if (!deep) return;
    for (const name of ["Brand Report", "OfferMonth Report", "Size Wise Report At Category", "Size Wise Report At Fit", "Color Report"]) { try { await T.report(name); const g = await d.reportGroups(), s = g.reduce((x, t) => x + (t.qty || 0), 0); await d.toTabs(); if (s !== w) wrong(`${name}: ${s} pcs, right is ${w}`); } catch (e) { wrong(`${name}: ${String(e.message || e).slice(0, 120)}`); await d.toTabs(); } }
    for (const o of booked()) await look(o);
  };
  try {
    await C.with(async () => {
      await T.enter(code); const c0 = await d.cartTotals(); base = { qty: c0.qty, options: c0.options, amount: c0.amount }; const have = await d.cartOptionQtys(); options = options.filter((o) => !have.some((h) => h.code === o)); say(`starts with ${c0.qty} pcs in ${c0.options} options`);
      for (let i = 0; i < n && !W.stop; i++) { const k = one(bag); if (!booked().length && k !== "add") { i--; continue; } try { const r = await act[k](); if (r) say(`${i + 1}. ${r}`); } catch (e) { wrong(`${k}: ${String(e.message || e).slice(0, 200)}`); try { await d.toTabs(); } catch { /* */ } } await check((i + 1) % 10 === 0 || i === n - 1); }
      if (submit) { await d.confirmOrder(() => {}); say("submitted"); await d.logoutAfterSubmit(); await zz(1500); const l = await W.live(code); if ((l.listed ? l.quantity : 0) !== total() + base.qty) wrong(`Live Orders ${l.listed ? l.quantity : 0} pcs, right is ${total() + base.qty}`); await d.login(code, await T.pw(code)); T.listen(); await d.rest(1500); await check(true); say("logged in again and compared"); }
    });
  } catch (e) { wrong("stopped: " + String(e.message || e).slice(0, 300)); }
  W.on = false; W.now = "idle"; return { bad, n: log.length };
};
// a Rating retailer who grades at random
W.ratemonkey = async ({ code = WHO.RATING, n = 40, seed = 1, options = OPTIONS, submit = false } = {}) => {
  const R = rnd(seed), one = (l) => l[Math.floor(R() * l.length)], C = bugCheck({ frame: W.frame, d: W.d, live: W.live }), T = C.tools, d = W.d, E = T.E, M = W.M = {}, log = W.mlog = [], bad = W.bad = []; W.on = true;
  const pre = (o) => o.replace(/-\d+$/, ""), booked = () => Object.keys(M), say = (t) => { log.push(new Date().toTimeString().slice(0, 8) + " " + t); W.now = t; }, wrong = (t) => { bad.push(`after ${log.length}: ${t}`); say("!! " + t); };
  const look = async (o) => { await T.open(o); const s = T.sheet(), g = s.grade || ""; if ((M[o] || "") !== g) wrong(`${o}: the sheet shows grade "${g}", right is "${M[o] || "none"}"`); return s; };
  const act = {
    async rate() { const o = one(options), s = await look(o), g = one(s.grades.map((x) => x.label)); T.q().press(T.sheet().grades.find((x) => x.label === g).id); await d.rest(900); const b = d.read().dialog(); if (b) { wrong(`${o} ${g}: ${b.text}`); await d.dismiss(); return; } if (!T.sheet()) return wrong(`${o} ${g} (before: ${M[o] || "none"}): the sheet is gone after the tap on the grade (${d.read().brief().slice(0, 160)})`); const x = await T.add(); if (x) return wrong(`${o} ${g}: Add to cart: ${x}`); M[o] = g; return `${o} = ${g}`; },
    async bin() { const o = one(booked()); if (!o) return; await d.goTab(4); const cats = (await d.cartBrands()).flatMap((b) => b.rows).filter((r) => r.category === CAT[pre(o)]); for (const k of cats) { await d.goTab(4); await d.openCategory(k); const r = d.listRows(d.read()).find((x) => x.code === o); if (r) { T.q().press(r.bin.id); await d.rest(1800); delete M[o]; await d.toTabs(); return `${o} deleted in the cart`; } await d.toTabs(); } return wrong(`${o} is not in the cart's lists`); },
    async binReport() { const o = one(booked().filter((x) => !/HTCORE/.test(x))); if (!o) return; await T.report("Brand Report"); await T.groupRow(/./, new RegExp(CAT[pre(o)])); if (!T.optRows().some((r) => r.code === o)) { const l = T.optRows().map((r) => r.code).join(", "); await d.toTabs(); return wrong(`Brand Report > ${CAT[pre(o)]} does not list ${o} (${l})`); } await T.bin(o); delete M[o]; await d.toTabs(); return `${o} deleted in the Brand report`; },
    async refresh() { await T.menu(/^Refresh$/i); await zz(2500); for (let k = 0; k < 120; k++) { const s = d.read(); if (s.nav().length === 5 && !s.busy() && !s.dialog()) break; if (s.dialog() && !s.busy()) { wrong(`Refresh says ${s.dialog().text}`); await d.dismiss(); } await zz(400); } await d.rest(2500); return "Refresh"; },
    async reopen() { await E.close(); await zz(800); await E.open(); T.listen(); await d.until((s) => s.nav().length === 5, 60000, "the app"); await d.rest(3000); return "closed and opened"; },
  };
  const bag = Object.entries({ rate: 9, bin: 2, binReport: 1, refresh: 1, reopen: 1 }).flatMap(([k, v]) => Array(v).fill(k));
  const by = (l) => { const x = {}; l.forEach((o) => { x[M[o]] = (x[M[o]] || 0) + 1; }); return x; };
  const check = async (deep) => {
    await d.goTab(4); const c = await d.ratingCart(); W.rc1 = c; if (c && c.options !== booked().length) wrong(`cart ${c.options} options, right is ${booked().length}`);
    if (!deep) return; const nc = booked().filter((o) => !/HTCORE/.test(o)).length;
    for (const name of ["Brand Report", "Color Report", "MRP Report", "Fit Report", "Gender Report", "Collection Report", "SubCategory Report"]) { try { await T.report(name); const g = await d.reportGroups(), s = g.flatMap((t) => t.rows).reduce((x, r) => x + (r.options || 0), 0); const t = d.read().texts().join(" | ").slice(0, 200); await d.toTabs(); if (s !== nc && s !== booked().length) wrong(`${name}: ${s} options, right is ${nc} (${booked().length} with core) [${t}]`); } catch (e) { if (nc) wrong(`${name}: ${String(e.message || e).slice(0, 140)}`); await d.toTabs(); } }
    say("grades " + T.list(by(booked())));
  };
  try { await C.with(async () => { await T.enter(code); for (let i = 0; i < n && !W.stop; i++) { const k = one(bag); if (!booked().length && k !== "rate") { i--; continue; } try { const r = await act[k](); if (r) say(`${i + 1}. ${r}`); } catch (e) { wrong(`${k}: ${String(e.message || e).slice(0, 200)}`); try { await d.toTabs(); } catch { /* */ } } await check((i + 1) % 15 === 0 || i === n - 1); }
    if (submit) { await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); await zz(1500); await d.login(code, await T.pw(code)); T.listen(); for (const o of booked()) await look(o); await check(true); say("logged in again and compared"); } }); } catch (e) { wrong("stopped: " + String(e.message || e).slice(0, 300)); }
  W.on = false; W.now = "idle"; return { bad, n: log.length };
};
// two retailers on one phone, booked at random
W.multimonkey = async ({ codes, n = 25, seed = 1, options = ["HTPLAIN-001", "HTPLAIN-002", "HTPLAIN-003", "HTPAGE-001", "HTPAGE-002", "HTPAGE-003", "HTPROMO-001", "HTADSHOOT-001", "HTSECOND-001", "HTKIDS-001"], submit = false } = {}) => {
  const R = rnd(seed), one = (l) => l[Math.floor(R() * l.length)], C = bugCheck({ frame: W.frame, d: W.d, live: W.live }), T = C.tools, d = W.d, E = T.E, M = W.M = Object.fromEntries(codes.map((c) => [c, {}])), log = W.mlog = [], bad = W.bad = []; W.on = true;
  const pre = (o) => o.replace(/-\d+$/, ""), sum = (o) => Object.values(o).reduce((a, v) => a + v, 0), qty = (c, o) => sum(M[c][o].sizes) * sum(M[c][o].months), booked = (c) => Object.keys(M[c]), total = (c) => booked(c).reduce((a, o) => a + qty(c, o), 0), amount = (c) => booked(c).reduce((a, o) => a + qty(c, o) * PRICE[pre(o)], 0);
  const say = (t) => { log.push(new Date().toTimeString().slice(0, 8) + " " + t); W.now = t; }, wrong = (t) => { bad.push(`after ${log.length}: ${t}`); say("!! " + t); };
  const months = () => { const r = R(); return r < 0.5 ? { October: 1 } : r < 0.75 ? { October: 1, November: 1 + Math.floor(R() * 3) } : { November: 1 + Math.floor(R() * 2) }; };
  const plan = (o, c) => { const names = /KIDS/.test(o) ? ["3-4Y", "5-6Y", "7-8Y", "9-10Y"] : ["S", "M", "L", "XL"], z = {}; for (let i = 0; i < 1 + Math.floor(R() * 3); i++) z[one(names)] = 1 + Math.floor(R() * 9); return { sizes: z, months: months() }; };
  let cur = codes[codes.length - 1];
  const act = {
    async both() { const o = one(options), P = Object.fromEntries(codes.map((c) => [c, plan(o, c)])); const t = await T.bookTwo(o, P); for (const c of codes) { M[c][o] = P[c]; if (t[c] !== qty(c, o)) wrong(`${o} for ${c}: Total ${t[c]}, right is ${qty(c, o)}`); } return `${o} for both`; },
    async single() { const o = one(options), c = one(codes), P = {}; for (const x of codes) if (M[x][o]) P[x] = M[x][o]; P[c] = plan(o, c); await T.bookTwo(o, P); M[c][o] = P[c]; return `${o} for ${c}`; },
    async bin() { const o = one(booked(cur)); if (!o) return; await d.goTab(4); const cats = (await d.cartBrands()).flatMap((b) => b.rows).filter((r) => r.category === CAT[pre(o)]); for (const k of cats) { await d.goTab(4); await d.openCategory(k); const r = d.listRows(d.read()).find((x) => x.code === o); if (r) { T.q().press(r.bin.id); await d.rest(1800); delete M[cur][o]; await d.toTabs(); return `${o} deleted for ${cur}`; } await d.toTabs(); } return wrong(`${o} is not in the cart of ${cur}`); },
    async swap() { cur = codes.find((c) => c !== cur); await d.switchRetailer(cur); await d.toTabs(); return `now ${cur}`; },
    async edit() { const o = one(booked(cur).filter((x) => /HTPLAIN/.test(x))); if (!o) return; const k = one(Object.keys(M[cur][o].sizes)), v = 1 + Math.floor(R() * 9); await T.editSize(k, o, String(v), 1); M[cur][o].sizes[k] = v; return `${cur} ${o}: Edit Size ${k} -> ${v}`; },
    async refresh() { await T.menu(/^Refresh$/i); await zz(2500); for (let k = 0; k < 120; k++) { const s = d.read(); if (s.nav().length === 5 && !s.busy() && !s.dialog()) break; if (s.dialog() && !s.busy()) { wrong(`Refresh says ${s.dialog().text}`); await d.dismiss(); } await zz(400); } await d.rest(2500); return "Refresh"; },
    async reopen() { await E.close(); await zz(800); await E.open(); T.listen(); await d.until((s) => s.nav().length === 5, 60000, "the app"); await d.rest(3000); return "closed and opened"; },
  };
  const bag = Object.entries({ both: 5, single: 5, bin: 2, swap: 3, edit: 2, refresh: 1, reopen: 1 }).flatMap(([k, v]) => Array(v).fill(k));
  const check = async (all) => { for (const c of all ? [cur, ...codes.filter((x) => x !== cur)] : [cur]) { if (c !== cur) { await d.switchRetailer(c); await d.toTabs(); } const t = await d.cartTotals(); if (t.qty !== total(c) || t.options !== booked(c).length || t.amount !== amount(c)) wrong(`cart of ${c}: ${t.options} options, ${t.qty} pcs, ₹${t.amount} - right is ${booked(c).length}, ${total(c)}, ₹${amount(c)}`); if (all) { for (const name of ["Brand Report", "OfferMonth Report", "Size Wise Report At Category"]) { try { await T.report(name); const s = (await d.reportGroups()).reduce((x, g) => x + (g.qty || 0), 0); if (s !== total(c)) wrong(`${name} of ${c}: ${s} pcs, right is ${total(c)}`); } catch (e) { if (total(c)) wrong(`${name} of ${c}: ${String(e.message || e).slice(0, 100)}`); } await d.toTabs(); } } if (c !== cur) { cur = c; } } };
  try { await C.with(async () => { await T.enter(codes[0]); for (const c of codes.slice(1)) await T.second(c);
    for (let i = 0; i < n && !W.stop; i++) { const k = one(bag); try { const r = await act[k](); if (r) say(`${i + 1}. ${r}`); } catch (e) { wrong(`${k}: ${String(e.message || e).slice(0, 200)}`); try { await d.toTabs(); } catch { /* */ } } await check((i + 1) % 8 === 0 || i === n - 1); }
    if (submit) { await d.confirmOrder(() => {}); say("submitted"); await d.logoutAfterSubmit(); await zz(1500); for (const c of codes) { const l = await W.live(c); if ((l.listed ? l.quantity : 0) !== total(c)) wrong(`Live Orders ${c}: ${l.listed ? l.quantity : 0} pcs, right is ${total(c)}`); } await T.enter(codes[0]); for (const c of codes) { if (c !== codes[0]) await T.enter(c); cur = c; const t = await d.cartTotals(); if (t.qty !== total(c)) wrong(`logged in alone, cart of ${c}: ${t.qty} pcs, right is ${total(c)}`); } say("each logged in alone and compared"); } }); } catch (e) { wrong("stopped: " + String(e.message || e).slice(0, 300)); }
  W.on = false; W.now = "idle"; return { bad, n: log.length };
};
// ---------- the filter of a brand: random ticks in two or three headings, compared with the products the app has loaded ----------
W.filtermonkey = async ({ code = WHO.A, brand = "Mufti", n = 6, seed = 1, headings = 2 } = {}) => {
  const R = rnd(seed), one = (l) => l[Math.floor(R() * l.length)], C = bugCheck({ frame: W.frame, d: W.d, live: W.live }), T = C.tools, d = W.d, log = W.mlog = [], bad = W.bad = []; W.on = true;
  const say = (t) => { log.push(new Date().toTimeString().slice(0, 8) + " " + t); W.now = t; }, wrong = (t) => { bad.push(t); say("!! " + t); }, all = W.prods = [];
  const clean = (x) => String(x ?? "").trim();
  try {
    await C.with(async () => {
      await T.enter(code, { product: (p) => { all.push(p); } });
      const mine = all.filter((p) => clean(p.Brand) === brand && !p.Deactivated), keys = Object.keys(mine[0] || {}).filter((k) => ["string", "number"].includes(typeof mine[0][k]) || mine[0][k] == null); say(`${all.length} products, ${brand} ${mine.length}`);
      const field = {}, valuesOf = {};
      for (let round = 0; round < n && !W.stop; round++) {
        await d.toTabs(); await d.openBrandById(brand); await T.filterOpen(); await d.rest(600);
        const cl = d.read().btn(/^Clear All$/i); if (cl) await T.press(cl, 1500);
        const heads = [...new Set(d.read().nodes.filter((x) => x.kind === "button" && x.x < 60 && x.y > 150 && /[A-Za-z]/.test(x.label)).map((x) => x.label.trim()))]; if (!round) say("headings " + heads.join(", "));
        const chosen = []; for (let h = 0; h < headings; h++) {
          const head = one(heads.filter((x) => !chosen.some((c) => c.head === x))); await T.tap(new RegExp("^" + head.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i")); await d.rest(700);
          const v = (await T.values()); if (!v.length) { chosen.push({ head, on: [] }); continue; } if (!field[head]) { const names = v.map((x) => x.name.replace(/\s*\(\d+\)$/, "")).filter((x) => !/[()]/.test(x)); field[head] = keys.find((k) => { const s = new Set(mine.map((p) => clean(p[k]))); return names.length && names.every((x) => s.has(x)); }) || "?"; valuesOf[head] = v.map((x) => x.name); }
          const pick = one(v.filter((x) => !/[()]/.test(x.name.replace(/\s*\(\d+\)$/, "")))); if (!pick) { chosen.push({ head, on: [] }); continue; } await T.tick(pick); const on = (await T.values()).filter((x) => x.on).map((x) => x.name); chosen.push({ head, pick: pick.name, on });
        }
        // what is ticked now, heading by heading
        for (const c of chosen) { if (!c.on.length) continue; await T.tap(new RegExp("^" + c.head.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i")); await d.rest(600); const v = await T.values(), now = v.filter((x) => x.on).map((x) => x.name); if (JSON.stringify(now) !== JSON.stringify(c.on)) { say(`${c.head}: was ${c.on.join("+")}, after the other ticks ${now.join("+") || "nothing"}${v.some((x) => x.name === c.pick) ? "" : " (the value is no longer listed)"}`); c.later = now; } }
        await T.apply(); const g = d.gridOf(d.read())?.count || 0, t = d.read().texts().join(" | ");
        const right = mine.filter((p) => chosen.every((c) => !c.on.length || field[c.head] === "?" || c.on.map((x) => x.replace(/\s*\(\d+\)$/, "")).includes(clean(p[field[c.head]])))).length, unknown = chosen.filter((c) => c.on.length && field[c.head] === "?").map((c) => c.head);
        const what = chosen.map((c) => `${c.head} "${c.on.join('", "') || "nothing"}"`).join(" and "); say(`${round + 1}. ${what}: ${g} shown, right ${right}`); if (!unknown.length && (right <= 20 ? g !== right : g < 20)) wrong(`${what}: ${g} shown${g ? "" : ` ("${(t.match(/No [^|]*/) || [""])[0]}")`}, right is ${right}`);
      }
      W.fvals = valuesOf; await d.toTabs();
    });
  } catch (e) { wrong("stopped: " + String(e.message || e).slice(0, 300)); }
  W.on = false; W.now = "idle"; return { bad };
};
