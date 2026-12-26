// Free work on a real tablet (QServe Test) with the dashboard's own hands: the app driver (realid.js), the tools of the bug checks
// (bugs.js) and the situations of the tradeshow tests (shows.js). ci/tablet-drive.mjs loads this file into the page of the remote
// control when the queue has an item with "lab": "L.something()". What is seen goes to the log of the session, pictures to its
// encrypted pictures. Everything happens on the test portals with retailers made for it.
(async () => {
  const [I, R, B, S, W0, X, P, SH] = await Promise.all(["realid", "realapp", "bugs", "sim", "wtimer", "cart-export", "bug-steps", "shows"].map((f) => import(`/${f}.js`)));
  const zz = W0.wsleep, T = window.qTablet?.(), tab = !!(T && T.state === "on"), frame = tab ? T.frame : document.querySelector("#simFrame"), base = R.realDriver(frame), d = I.idDriver(frame, tab ? T.driver(base) : base);
  const clock = (t = Date.now()) => new Date(t).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" }), secs = (ms) => (ms / 1000).toFixed(1), short = (t, n = 160) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const L = (window.L = { T, d, S, X, zz, said: [], notes: [] }), say = (L.say = (m) => { const l = `${clock()} ${m}`; L.said.push(l); console.log("LAB " + l); });
  const found = (L.found = (m) => { L.notes.push(m); say("!! " + m); });
  const stop = () => { if (window.__labStop) throw new Error("asked to stop"); };
  window.__labStop = false; window.__pics = [];

  const portal = () => window.__qPortal || "debug", live = (code) => fetch(`/api/portal-live?retailer=${encodeURIComponent(code)}&portal=${portal()}`).then((r) => r.json());
  const C = B.bugCheck({ frame, d, live, say: () => {} }), K = (L.K = C.tools), read = () => d.read(), q = () => d.q();
  const press = async (n, ms = 900) => { q().press(n.id); await d.drawn(1); await d.rest(ms); };
  const box = () => { const g = read().dialog(); return g && !(/Logging in|Fetching|Saving|Submitting|Syncing|Loading|Please wait/i.test(g.text) && g.text.length < 80) ? g : null; };

  // ---------- looking ----------
  L.mem = () => { const m = T?.mem; return m ? `${m.used} MB (graphics ${m.graphics}, native ${m.native}, java ${m.java}, free ${m.free}, files ${m.files}, threads ${m.threads})` : "-"; };
  L.scr = (n = 700) => { const s = read(); return `[${s.route.kind || ""} ${s.route.name || ""}]${T?.net ? " (busy)" : ""} ` + s.texts().join(" | ").slice(0, n) + (s.toast ? " ## " + s.toast : ""); };
  L.btns = () => read().nodes.filter((n) => n.kind === "button").map((n) => `${n.label || n.icon || "?"}@${n.x},${n.y},${n.w}x${n.h}`).join(" | ").slice(0, 1800);
  L.pic = async (name, scale = 1.33) => { try { if (!tab && window.qShoot) return await window.qShoot(name); const p = tab ? await T.picture(scale) : null; if (p) window.__pics.push([name, p]); return !!p; } catch { return false; } };
  L.ms = async (fn) => { const a = performance.now(), r = await fn(); return [Math.round(performance.now() - a), r]; };
  // what the screen showed when, while something else happens
  L.diary = () => {
    const D = { on: true, l: [] }; let last = "";
    (async () => { while (D.on) { try { const s = read(), g = s.dialog(), k = [s.nav().length === 5 ? "tabs" : `${s.route.kind || "-"}`, g ? `"${short(g.text, 60)}"` : "", T?.net ? "busy" : ""].filter(Boolean).join(" "); if (k !== last) { last = k; D.l.push([Date.now(), k]); } } catch { /* between two pages */ } await zz(100); } })();
    D.end = () => { D.on = false; const a = D.l[0]?.[0] || 0; return D.l.map(([t, k]) => `${secs(t - a)}s ${k}`).join(" > "); }; return D;
  };
  // one piece of work: how long it took, what went wrong, a picture when it did
  L.do = async (name, fn) => {
    stop(); const a = Date.now(); say(`> ${name}`);
    try { const r = await fn(); say(`< ${name} · ${secs(Date.now() - a)}s${r != null && r !== "" ? ` · ${typeof r === "string" ? r : JSON.stringify(r)}` : ""} · ${L.mem()}`); return r; } catch (e) {
      if (/asked to stop/.test(e.message || "")) throw e;
      say(`x ${name} · ${secs(Date.now() - a)}s · ${short(e.message || e, 400)} · screen: ${L.scr(300)}`); await L.pic("err-" + name);
      if (tab && T.fell) { const c = T.crashWhy(); found(`the app closed by itself in "${name}": ${c} · ${L.mem()}`); for (let k = 0; k < 120 && !T.live(); k++) await zz(1000); T.fell = null; await zz(8000); }
      return null;
    }
  };

  // ---------- products, orders ----------
  const sum = (o) => Object.values(o || {}).reduce((a, v) => a + (+v || 0), 0), pcs = (L.pcs = (x) => sum(x?.sizes) * sum(x?.months)), total = (M) => Object.values(M).reduce((a, x) => a + pcs(x), 0);
  const some = (o) => JSON.stringify(Object.entries(o || {}).filter(([, v]) => +v).map(([k, v]) => [String(k).trim(), +v]).sort()), same = (a, b) => some(a?.sizes) === some(b?.sizes) && some(a?.months) === some(b?.months);
  const words = (L.words = (x) => (pcs(x) ? `${Object.entries(x.sizes).map(([k, v]) => `${k} ${v}`).join(", ")} · ${Object.entries(x.months).map(([k, v]) => `${k} ${v}`).join(", ")}` : "nothing"));
  L.dice = (seed) => { let x = seed % 2147483647 || 7; return (n) => (x = (x * 48271) % 2147483647) % n; };
  // what can be scanned: every option once, with its code and sizes, mixed. o = { brands: /mens/i, sizes: at least so many }
  L.pool = async (code, { brands = /^(mens|womens|mufti)$/i, sizes = 3, seed = 7 } = {}) => {
    const seen = new Set(), l = []; for (const p of await S.catalogueFor(code)) { const qr = String(p.QRCode || "").trim(), z = (p.AvailableSizes || []).map((x) => String(x?.Size ?? x?.size ?? x).trim()).filter(Boolean); if (!p.Option || /\s/.test(p.Option) || !qr || p.Deactivated || p.IsCore || /^true$/i.test(p.P20 || "") || +p.MinimumArticleQuantity > 1 || !brands.test(String(p.Brand || "").trim()) || z.length < sizes || seen.has(p.Option) || seen.has(qr)) continue; seen.add(p.Option); seen.add(qr); l.push({ option: p.Option, qr, brand: p.Brand, category: p.Category, sizes: z, months: p.OfferMonths || [] }); }
    const r = L.dice(seed); for (let i = l.length - 1; i > 0; i--) { const j = r(i + 1); [l[i], l[j]] = [l[j], l[i]]; } return l;
  };
  L.make = async (name, type = "Booking") => (await S.portalAdmin("create_retailer", { type, name: `Claude K9 ${name}`, region: "North" })).code;
  // the portal's Excel of his order, size by size, and Live Orders, against what was booked. "" = the same
  L.portal = async (code, M) => {
    const want = Object.fromEntries(Object.entries(M).filter(([, x]) => pcs(x)).map(([o, x]) => [o, { qty: pcs(x), lines: Object.fromEntries(Object.entries(x.months).flatMap(([m, k]) => Object.entries(x.sizes).map(([z, v]) => [`${m} ${z}`, v * k]))) }])), n = total(M); let bad = "";
    for (let k = 0; k < 4; k++) { if (k) await zz(4000); const got = await X.dashboardExcel(code).then((x) => x.active).catch((e) => { if (n) bad = short(e.message, 90); return {}; }), l = await live(code).catch(() => null), diff = X.compare(want, got, "the portal").diff; if (!diff.length && (!l || (l.listed ? l.quantity : 0) === n)) return ""; bad = `app ${n} pcs in ${Object.keys(want).length} options, portal ${Object.values(got).reduce((a, x) => a + x.qty, 0)} in ${Object.keys(got).length}, Live Orders ${l ? (l.listed ? l.quantity : 0) : "?"} · ${X.listDiff(diff)}`; }
    return bad;
  };
  // the app's cart against what was booked
  L.cart = async (M, deep) => {
    const c = await d.cartTotals(), n = Object.values(M).filter(pcs).length, bad = c.options !== n || c.qty !== total(M) ? [`the cart says ${c.options} options, ${c.qty} pcs - booked ${n}, ${total(M)}`] : [];
    if (deep || bad.length) { const l = await d.cartOptionQtys(); for (const [o, x] of Object.entries(M)) { const r = l.find((y) => y.code === o); if (pcs(x) !== (r?.qty || 0)) bad.push(`${o}: cart ${r ? r.qty : "missing"}, booked ${pcs(x)}`); } for (const y of l) if (!M[y.code]) bad.push(`${y.code}: ${y.qty} pcs in the cart, not booked`); }
    await d.toTabs(); return bad.slice(0, 6).join(" · ");
  };

  // ---------- the hands ----------
  // when the app was started: its own save comes every 5 minutes from then on
  L.watchStart = () => { if (!tab) return; const was = T.up; (async () => { for (let k = 0; k < 2400 && T.up === was; k++) await zz(50); L.up = Date.now(); })(); };
  L.nextSave = (room = 0) => { const S5 = 300000; return L.up + Math.ceil((Date.now() - L.up + room) / S5) * S5; };
  L.until = async (t) => { while (Date.now() < t) { stop(); await zz(Math.min(250, Math.max(20, t - Date.now()))); } };
  L.start = async (code) => { if (!tab) { if (!L.tagsOn) { L.tagsOn = true; await K.tags.on(); } K.E.wipe(); } L.watchStart(); await d.load(); const D = L.diary(); await d.login(code, await K.pw(code)); return D.end(); };
  // the next retailer in the same app, as at a show: the first page after Logout, a code for the camera that opens the login page
  // (it carries no login: "0" and "0"), then his ID and password
  L.next = async (code) => {
    await d.until((s) => s.has(/^Scan QR Code here$/i) || d.loginPage(s), 40000, "the first page after Logout");
    for (let k = 0; k < 3 && !d.loginPage(read()); k++) {
      const s = read(), t = s.text(/^Scan QR Code here$/i), b = s.nodes.filter((n) => n.kind === "button" && n.y > t.y && n.w > 40 && n.h > 40).sort((a, z) => a.y - z.y)[0]; if (!b) throw new Error("no picture of a QR code to tap on the first page: " + L.btns());
      K.tags.show(JSON.stringify({ LU: `https://${portal()}.qartsolutions.com`, RC: "0", PS: "0" })); q().press(b.id); await d.soon((x) => d.loginPage(x), 15000);
    }
    if (!d.loginPage(read())) throw new Error("the login page did not open after the code was scanned"); const D = L.diary(); await d.login(code, await K.pw(code)); return D.end();
  };
  L.scan = async (c) => { await d.toTabs(); K.tags.show(c.qr); await d.act((s) => s.nav()[2] || null, (s) => (s.nodes.length > 0 && s.nav().length !== 5) || !!s.dialog(), "the scan button", { wait: 8000 }); if (!(await d.soon(() => K.sheet(), 15000))) throw new Error(`the booking sheet of ${c.option} did not open (screen: ${L.scr(200)})`); await d.sheetReady(c.option); return K.sheet(); };
  // one option as a person does it, with the time of every part
  L.book = async (c, sizes, months, M) => {
    const t = {}; let a = performance.now(); const lap = (k) => { const b = performance.now(); t[k] = Math.round(b - a); a = b; };
    await d.toTabs(); lap("home"); await L.scan(c); lap("scan"); await K.type(sizes); await K.months(months || { [K.sheet().months[0].name]: 1 }); lap("type"); const x = K.shown(), no = x.total !== pcs(x) ? `${c.option}: the sheet's total is ${x.total}, ${words(x)} are ${pcs(x)}` : ""; if (no) found(no);
    q().press(K.sheet().adds[0].id); if (!(await d.soon((s) => box() || !d.sheetOf(s), 20000))) throw new Error(`${c.option}: Add to cart does nothing`); if (box()) { const g = box().text; await d.dismiss(); throw new Error(`${c.option}: the app says "${short(g, 90)}"`); } lap("add"); await d.toTabs(); lap("back");
    if (M) M[c.option] = { sizes: x.sizes, months: x.months }; return t;
  };
  L.finish = async (code, M, why = "") => {                          // SAVE, signature, Submit, Logout, the portal
    const [ms, r] = await L.ms(() => d.confirmOrder(() => {})), a = Date.now(); await d.logoutAfterSubmit(); const out = secs(Date.now() - a), bad = await L.portal(code, M); if (bad) found(`${why}after Submit of ${code}: ${bad}`);
    return `submitted (the app took ${r?.seconds ?? "?"}s, all of it ${secs(ms)}s${r?.notes?.length ? `, it said ${r.notes.join(" / ")}` : ""}), logged out ${out}s, portal ${bad ? "DIFFERENT" : "the same"}: ${Object.keys(M).length} options, ${total(M)} pcs`;
  };
  // closed as with a swipe (or an empty battery) and opened again. now = without waiting for anything
  L.swipe = async (pause = 1500) => { await T.close(); await zz(pause); L.watchStart(); await T.open(); T.fell = null; await d.until((s) => s.nav().length === 5 || s.has(/^Scan QR Code here$/i) || s.has(/submitted\s+successfully/i) || d.loginPage(s), 90000, "the app after it was opened again"); await d.rest(2500); };
  L.kill = async () => { await T.restart({ login: false }); T.fell = null; await d.soon((s) => s.nav().length === 5 || s.has(/^Scan QR Code here$/i) || s.has(/submitted\s+successfully/i) || d.loginPage(s), 60000); await d.rest(3000); };
  // a report by its name; the list of the reports may still be scrolled down from the last one
  L.report = async (n) => { await d.toTabs(); await d.goTab(3); await d.rest(700); const l = read().lists.find((x) => !x.grid && x.count > 2); if (l && !read().item(l.i, 0).length) { q().showItem(l.i, 0); await d.rest(500); } return K.report(n); };
  L.finger = (x, y, ms = 45) => T.touch([[0, "down", x, y], [ms, "up", x, y]]);
  L.taps = (n, times, gap = 120) => { const x = n.x + n.w / 2, y = n.y + n.h / 2, l = []; for (let i = 0; i < times; i++) l.push([i ? gap : 0, "down", x, y], [45, "up", x, y]); return T.touch(l); };
  const few = (r, z, n = 2) => { const o = {}; for (let i = 0; i < n; i++) o[z[r(z.length)]] = 1 + r(9); return o; };

  // ================================================== the work ==================================================
  // retailers one after the other in the same app: n of them, k options each
  L.day = async ({ n = 8, k = 12, seed = 11, pic = true } = {}) => {
    const r = L.dice(seed), rows = []; let pool = null;
    for (let i = 0; i < n; i++) {
      const M = {}, code = await L.make(`Day ${i + 1}`); pool ||= await L.pool(code, { seed });
      const how = await L.do(`retailer ${i + 1} of ${n}: ${code} logs in`, () => (i ? L.next(code) : L.start(code))); if (how == null) { await L.do("start again", () => L.start(code)); }
      const c0 = await d.cartTotals().catch(() => null); await d.toTabs(); await d.goTab(0); await d.rest(800); if (c0 && (c0.options || c0.qty)) found(`a new retailer (${code}, number ${i + 1} in this app) starts with ${c0.options} options, ${c0.qty} pcs in the cart`);
      if (i < 3 && pic) await L.pic(`day${i + 1}-home`); say(`Home: ${L.scr(260)}`);
      const l = pool.splice(0, k), ts = []; for (const c of l) { stop(); const t = await L.book(c, few(r, c.sizes), null, M).catch((e) => { found(`${code}: ${short(e.message, 200)}`); return null; }); if (t) ts.push(t); if (pic && i < 3 && ts.length === 2) { await L.scan(c).catch(() => {}); await zz(2500); await L.pic(`day${i + 1}-sheet`); await d.toTabs(); } }
      const bad = await L.cart(M, true); if (bad) found(`${code}: ${bad}`);
      const avg = ts.length ? secs(ts.reduce((a, t) => a + sum(t), 0) / ts.length) : "?", m0 = T?.mem?.used; const e = await L.do(`${code} submits`, () => L.finish(code, M)); await zz(4000);
      rows.push(`${i + 1}: ${avg}s an option, ${m0} MB, after Logout ${T?.mem?.used} MB, files ${T?.mem?.files}, threads ${T?.mem?.threads}`); say("DAY " + rows[rows.length - 1]); if (e == null) await L.do("start again", () => d.load());
    }
    return rows.join(" || ");
  };

  // a cart with very many options: login, cart, reports, booking, changing, deleting
  L.big = async (code, { reports = true, books = 8 } = {}) => {
    const M = {}; await L.do(`login of ${code} with his big cart`, async () => `${await L.start(code)}`); await L.pic("big-home"); say(`Home: ${L.scr(300)}`);
    const D = L.diary(); let c = null; await L.do("open the cart", async () => { const [ms, x] = await L.ms(() => d.cartTotals()); c = x; return `${secs(ms)}s: ${x.options} options, ${x.qty} pcs`; }); say("diary: " + D.end()); await L.pic("big-cart");
    await L.do("open the biggest category of the cart", async () => { const l = (await d.cartBrands()).flatMap((b) => b.rows).sort((a, b) => b.options - a.options), x = l[0]; const [ms] = await L.ms(async () => { await d.openCategory(x); await d.soon((s) => d.listRows(s).length > 0, 60000); }); const s = read(); await L.pic("big-category"); return `${x.category} (${x.options}): ${secs(ms)}s · ${s.text(/^\d+[–-]\d+ of \d+$/)?.label || ""}`; }); await d.toTabs();
    if (reports) {
      await d.goTab(3); await d.rest(900); const names = []; const l = () => read().lists.find((x) => !x.grid && x.count > 2); for (let i = 0; i < (l()?.count || 0); i++) { if (!read().item(l().i, i).length) { q().showItem(l().i, i); await d.rest(300); } const b = read().item(l().i, i).find((n) => n.kind === "button" && /[A-Za-z]/.test(n.label)); if (b) names.push(b.label); } say("reports: " + names.join(", "));
      for (const n of names) { stop(); await L.do(`report ${n}`, async () => { const E = L.diary(), a = performance.now(); await L.report(n); const ms = performance.now() - a, t = E.end(); const s = read(); await d.toTabs(); return `${secs(ms)}s · ${short(s.texts().slice(0, 14).join(" | "), 150)} · ${short(t, 200)}`; }); }
    }
    if (books) { const pool = (await L.pool(code, { brands: /^mufti$/i, seed: 5 })).slice(0, books), r = L.dice(3), ts = []; for (const p of pool) { stop(); const t = await L.book(p, few(r, p.sizes), null, M).catch((e) => { found(short(e.message, 200)); return null; }); if (t) { ts.push(t); say(`booked ${p.option}: ${JSON.stringify(t)} = ${secs(sum(t))}s`); } } say(`BIG ${ts.length} more options in the app opened new: ${secs(ts.reduce((a, t) => a + sum(t), 0) / (ts.length || 1))}s each`); }
    if (tab) await L.do("pace with the big cart, app opened new", () => L.pace(code, 10, { seed: 6, known: Object.assign(new Set(Object.keys(M)), { size0: (c?.options || 0) + Object.keys(M).length }) })); const c2 = await d.cartTotals(); await d.toTabs(); if (!tab && c && books && (c2.options !== c.options + Object.keys(M).length || c2.qty !== c.qty + total(M))) found(`big cart: ${c.options} options, ${c.qty} pcs and ${Object.keys(M).length} more with ${total(M)} pcs are ${c2.options} options, ${c2.qty} pcs in the cart`);
    return `${c2.options} options, ${c2.qty} pcs`;
  };

  // the catalogue: all of a brand scrolled through, then the pages of many options with their photos
  L.photos = async (code, { brand = "Womens", step = 6, open = 60 } = {}) => {
    await L.do(`login of ${code}`, () => L.start(code)); await L.do(`open ${brand}`, () => d.openBrandById(brand)); await d.rest(2500); await L.pic("brand-top"); const g = () => d.gridOf(read()), n = g()?.count || 0; say(`${brand}: ${n} products, ${L.mem()}`);
    await L.do("scroll to the end", async () => { let last = 0; for (let i = 0; i < 4000; i++) { stop(); const x = g(); if (!x) throw new Error("the grid is gone"); const to = Math.min(x.count - 1, last + step); q().showItem(x.i, to); await zz(450); if (to === last) { await d.rest(1500); if ((g()?.count || 0) - 1 <= last) break; } last = to; if (i % 20 === 0) say(`product ${last} of ${g()?.count}: ${L.mem()}`); } return `${last + 1} products`; }); await L.pic("brand-end"); await d.toTabs();
    await L.do(`open ${open} products one after the other`, async () => {
      await d.openBrandById(brand); await d.rest(1500);
      for (let i = 0; i < open; i++) { stop(); const t = await d.tile(i * 3, null); if (!t.n) break; q().press(t.n.id); await d.sheetReady("").catch(() => {}); await zz(700); if (i === 2) await L.pic("product-sheet"); if (K.sheet()) { await d.goBack(); await d.rest(500); } if (i === 2) { await L.pic("product-page"); say("product page: " + L.scr(400) + " ## " + L.btns()); } for (let k = 0; k < 2; k++) { await T.stroke(330, 260, 70, 260); await zz(500); } if (i % 10 === 0) say(`product page ${i + 1}: ${L.mem()}`); for (let k = 0; k < 4 && !g(); k++) { await d.goBack(); await d.rest(500); } }
    }); await d.toTabs(); return L.mem();
  };

  // how long the app does not react after a tap (asked again and again how it is)
  L.block = async (ms = 8000) => { const l = [], t0 = performance.now(); while (performance.now() - t0 < ms) { const a = performance.now(); await T.ask("env", {}); l.push([Math.round(a - t0), Math.round(performance.now() - a)]); await zz(30); } const long = l.filter((x) => x[1] > 350); return `longest ${secs(Math.max(...l.map((x) => x[1])))}s, together ${secs(long.reduce((a, x) => a + x[1], 0))}s${long.length ? ` (${long.slice(0, 8).map((x) => `at ${secs(x[0])}s: ${secs(x[1])}s`).join(", ")})` : ""}`; };
  // the pace of the scan tests (the same steps), and how long the app is stuck after Add to cart
  L.pace = async (code, n = 10, { seed = 91, brands = /^mufti$/i, known = null } = {}) => {
    const inCart = known || new Set((await d.cartOptionQtys()).map((x) => x.code)); await d.toTabs(); if (known) inCart.size0 = known.size0; const l = (await L.pool(code, { brands, seed })).filter((x) => !inCart.has(x.option)), mem = {};
    const [ms, r] = await L.ms(() => d.scanBook(l.slice(0, n), n, { sizes: 2, pcs: 1, sets: 1 }, K.tags, mem, () => {})); const got = r.out.length; say(`PACE ${inCart.size0 || inCart.size} options in the cart: ${secs(ms / (got || 1))}s for each of ${got} more${r.problems.length ? ` (${short(JSON.stringify(r.problems), 200)})` : ""}`);
    const st = []; for (const c of l.slice(n, n + 3)) { await L.scan(c); await K.type({ [c.sizes[0]]: 1 }); await K.months({ [K.sheet().months[0].name]: 1 }); q().press(K.sheet().adds[0].id); st.push(await L.block(7000)); await d.toTabs(); }
    for (const x of st) say(`STUCK after Add to cart with ${(inCart.size0 || inCart.size) + got} options: ${x}`); return `${secs(ms / (got || 1))}s each, stuck: ${st.join(" / ")}`;
  };

  // the app is gone at the worst moment (battery empty, closed by a swipe): what is left?
  L.kills = async () => {
    const r = L.dice(23), M = {}, code = await L.make("Closed App"), pool = await L.pool(code, { seed: 23 }), now = (id) => { q().press(id); return T.restart({ login: false }); };
    const state = () => { const s = read(); return s.nav().length === 5 ? "Home" : s.has(/submitted\s+successfully/i) ? "submitted" : d.loginPage(s) ? "login" : L.scr(160); };
    await L.do(`login of ${code}`, () => L.start(code));
    for (let i = 0; i < 4; i++) await L.do(`closed in the moment of Add to cart (${i + 1})`, async () => {
      const c = pool.shift(); await L.scan(c); await K.type(few(r, c.sizes, 3)); await K.months({ [K.sheet().months[0].name]: 1 }); const x = K.shown(); await now(K.sheet().adds[0].id); T.fell = null; await d.until((s) => s.nav().length === 5, 60000, "Home"); await d.rest(2500);
      const l = await d.cartOptionQtys(); await d.toTabs(); const h = l.find((y) => y.code === c.option); if (h) { if (h.qty !== pcs(x)) found(`closed at Add to cart: ${c.option} has ${h.qty} pcs, typed were ${pcs(x)}`); M[c.option] = { sizes: x.sizes, months: x.months }; } return `${c.option} ${h ? `is in the cart with ${h.qty} of ${pcs(x)} pcs` : "is NOT in the cart"}`;
    });
    for (let i = 0; i < 6; i++) { const c = pool.shift(); await L.do(`book ${c.option}`, () => L.book(c, few(r, c.sizes), null, M)); }
    await L.do("closed on the signature page", async () => { const no = await K.sign(); if (no) return no; await L.kill(); const s = state(), bad = s === "Home" ? await L.cart(M, true) : ""; if (bad) found("closed on the signature page: " + bad); return `opens with ${s}`; });
    for (const wait of [0, 700, 1800]) await L.do(`closed ${wait} ms after Submit`, async () => {
      const no = await K.sign(); if (no) return no; const b = read().btn(/^Submit$/); q().press(b.id); if (wait) await zz(wait); await T.restart({ login: false }); T.fell = null; await zz(4000); await d.soon((s) => s.nav().length === 5 || s.has(/submitted\s+successfully/i) || d.loginPage(s) || s.has(/^Scan QR Code here$/i), 60000); await d.rest(2500);
      const s = state(), l = await live(code).catch(() => null), at = `Live Orders ${l ? (l.listed ? `${l.quantity} pcs` : "not there") : "?"}`; await L.pic(`after-submit-${wait}`); if (s === "Home") { const bad = await L.cart(M, true); if (bad) found(`closed ${wait} ms after Submit: ${bad}`); return `opens with Home, the cart is ${bad ? "wrong" : "complete"} · ${at}`; }
      if (s === "submitted") { await d.logoutAfterSubmit(); await L.do("login again", () => L.next(code)); return `opens with "submitted successfully" · ${at}`; } return `opens with ${s} · ${at}`;
    });
    await L.do("the order at the end", () => L.finish(code, M, "closed several times, "));
    await L.do("closed right after Logout", async () => { await L.kill(); return `opens with ${state()}`; });
    // closed while the products are loading after the login
    for (const wait of [1200, 3500, 6000]) await L.do(`closed ${wait} ms after LOGIN`, async () => {
      if (state() !== "login") await d.load(); const pw = await K.pw(code), i = read().inputs().sort((a, b) => a.y - b.y); await d.rest(2500); q().setText(i[0].id, code); q().setText(i[1].id, pw); await d.rest(700); q().press(read().btn(/^log ?in$/i).id); await zz(wait); await T.restart({ login: false }); T.fell = null; await zz(6000); await d.soon((s) => s.nav().length === 5 || d.loginPage(s) || s.has(/^Scan QR Code here$/i), 60000); await d.rest(4000);
      const s = state(); await L.pic(`after-login-${wait}`); if (s !== "Home") return `opens with ${s}`; const c = await d.cartTotals(); await d.toTabs(); await d.goTab(1); await d.rest(2500); const cat = read().nodes.filter((n) => n.kind === "button" && /options?$/i.test(n.label)).map((n) => n.label).join(", "); await d.toTabs(); if (!cat) found(`closed ${wait} ms after LOGIN: the app opens with Home, but the catalogue is empty`); if (c.options !== Object.keys(M).length) found(`closed ${wait} ms after LOGIN: the app opens with ${c.options} options in the cart, his order has ${Object.keys(M).length}`); return `opens with Home: cart ${c.options} options, ${c.qty} pcs · catalogue: ${short(cat, 160) || "EMPTY"}`;
    });
    return L.notes.join(" || ") || "nothing wrong";
  };

  // a retailer who books for a long time and changes a lot; the app saves by itself in between. After every few steps the cart is
  // compared with what he did, at the end the portal
  L.soak = async ({ minutes = 40, seed = 1, name = "Long Day", submit = true, weights = {} } = {}) => {
    const r = L.dice(seed * 7919 + 13), M = {}, code = await L.make(name), pool = await L.pool(code, { seed }), by = Object.fromEntries(pool.map((c) => [c.option, c])), end = Date.now() + minutes * 60000, log = []; let bad0 = L.notes.length;
    const one = (l) => l[r(l.length)], booked = () => Object.keys(M).filter((o) => pcs(M[o])), wrong = (t) => found(`step ${log.length}: ${t}`);
    const look = async (o) => { const x = K.shown(); if (!same(x, M[o] || {})) wrong(`${o} opens with ${words(x)}, booked was ${words(M[o])}`); };
    const put = async (o) => { q().press(K.sheet().adds[0].id); if (!(await d.soon((s) => box() || !d.sheetOf(s), 20000))) throw new Error(`${o}: Add to cart does nothing`); if (box()) { const g = box().text; await d.dismiss(); throw new Error(`${o}: the app says "${short(g, 90)}"`); } await d.rest(700); };
    const change = async (o) => { const s = K.sheet(), z = s.boxes.filter((b) => b.enabled).map((b) => b.label.trim()), k = one(z), v = r(5) ? 1 + r(9) : 0, now = { ...M[o].sizes }; if (v) now[k] = v; else delete now[k]; if (!sum(now)) now[k] = 1; await K.type(now); if (!r(5) && s.months.length > 1) { const m = { ...M[o].months }, w = one(s.months.map((x) => x.name)); m[w] = (m[w] || 0) + 1; await K.months(m); } const x = K.shown(); if (x.total !== pcs(x)) wrong(`${o}: the sheet's total is ${x.total}, ${words(x)} are ${pcs(x)}`); await put(o); M[o] = { sizes: x.sizes, months: x.months }; await d.toTabs(); return `${o} -> ${words(M[o])}`; };
    const act = {
      async neu() { const c = pool.find((x) => !M[x.option]); await L.scan(c); const m = K.sheet().months.map((x) => x.name), z = few(r, c.sizes, 1 + r(4)); if (!r(8)) z[one(c.sizes)] = 10 + r(80); await K.type(z); await K.months(r(4) || m.length < 2 ? { [m[0]]: 1 + (r(6) ? 0 : 1) } : { [m[0]]: 1, [m[1]]: 1 + r(2) }); const x = K.shown(); if (x.total !== pcs(x)) wrong(`${c.option}: the sheet's total is ${x.total}, ${words(x)} are ${pcs(x)}`); await put(c.option); M[c.option] = { sizes: x.sizes, months: x.months }; await d.toTabs(); return `${c.option} ${words(M[c.option])}`; },
      async again() { const o = one(booked()); await L.scan(by[o]); await look(o); return change(o); },
      async cart() { const o = one(booked()), c = by[o]; await d.goTab(4); const l = (await d.cartBrands()).flatMap((b) => b.rows).filter((x) => x.category === c.category && x.options > 0); for (const x of l) { await d.goTab(4); await d.openCategory(x); for (let k = 0; k < 30; k++) { const row = d.listRows(read()).find((y) => y.code === o); if (row) { const b = read().nodes.find((n) => n.kind === "button" && String(n.label).trim() === o) || row.btn; if (!b) throw new Error(`${o} cannot be tapped in the cart`); await press(b, 1200); if (!(await d.soon(() => K.sheet(), 12000))) throw new Error(`${o} tapped in the cart: no booking sheet (screen: ${L.scr(200)})`); await d.sheetReady(o); await look(o); return "from the cart: " + await change(o); } const nx = read().icon("next"); if (!nx) break; await press(nx, 700); } } wrong(`${o} (${pcs(M[o])} pcs) is not in the cart's lists`); await d.toTabs(); return ""; },
      async bin() { const o = one(booked()); if (!(await d.removeOption(o))) wrong(`${o} is not in the cart, it cannot be deleted`); delete M[o]; await d.toTabs(); return `${o} deleted`; },
      async zero() { const o = one(booked()); await L.scan(by[o]); await look(o); await K.type({}); q().press(K.sheet().adds[0].id); const g = await d.soon(() => box(), 5000), y = g && g.buttons.find((b) => /^yes$/i.test(b.label)); if (!y) { wrong(`${o} emptied: ${g ? g.text : "no question"}`); await d.toTabs(); return ""; } await press(y, 2000); delete M[o]; await d.toTabs(); return `${o} emptied`; },
      async many() { const f = pool.filter((x) => !M[x.option]), z = f[0].sizes.join("|"), l = f.filter((x) => x.sizes.join("|") === z && x.months.join() === f[0].months.join()).slice(0, 3 + r(4)), s = few(r, f[0].sizes, 2); const no = (await K.scanMany(...l.map((x) => x.qr))).filter(Boolean); if (no.length) throw new Error(no.join(" / ")); const t = await K.scanSheet(s, 1) || await K.scanSave(); if (t && !/saved|success|added/i.test(t)) throw new Error(`Scan Multiple: "${short(t, 90)}"`); for (const c of l) { await L.scan(c); const x = K.shown(); if (some(x.sizes) !== some(s)) wrong(`Scan Multiple: ${c.option} has ${words(x)}, typed was ${JSON.stringify(s)}`); M[c.option] = { sizes: x.sizes, months: x.months }; await d.toTabs(); } return `${l.length} together: ${l.map((x) => x.option).join(", ")}`; },
      async swipe() { await L.swipe(500 + r(4000)); const b = await L.cart(M, true); if (b) wrong("closed and opened: " + b); return "closed and opened"; },
      async kill() { const c = pool.find((x) => !M[x.option]); await L.scan(c); const z = few(r, c.sizes, 3); await K.type(z); await K.months({ [K.sheet().months[0].name]: 1 }); const x = K.shown(); q().press(K.sheet().adds[0].id); await T.restart({ login: false }); T.fell = null; await d.until((s) => s.nav().length === 5, 60000, "Home"); await d.rest(2500); const h = (await d.cartOptionQtys()).find((y) => y.code === c.option); await d.toTabs(); if (h) { M[c.option] = { sizes: x.sizes, months: x.months }; if (h.qty !== pcs(x)) wrong(`closed at Add to cart: ${c.option} ${h.qty} pcs, typed ${pcs(x)}`); } return `closed at Add to cart: ${c.option} ${h ? "is in" : "is not in"}`; },
      async pause() { const s = 20 + r(60); await zz(s * 1000); return `${s}s nothing`; },
      async report() { const n = one(["Brand Report", "MRP Report", "Size Wise Report At Category", "Color Report"]); await L.report(n); const g = (await d.reportGroups()).reduce((a, x) => a + (x.qty || 0), 0); await d.toTabs(); if (g !== total(M)) wrong(`${n}: ${g} pcs, booked ${total(M)}`); return n; },
      async refresh() { await K.menu(/^Refresh$/i); await zz(2000); for (let k = 0; k < 200; k++) { const s = read(); if (s.nav().length === 5 && !T.net && !s.dialog()) break; if (box()) { wrong(`Refresh says ${short(box().text)}`); await d.dismiss(); } await zz(500); } await d.rest(2500); const b = await L.cart(M, true); if (b) wrong("after Refresh: " + b); return "Refresh"; },
    };
    const bag = Object.entries({ neu: 10, again: 5, cart: 2, bin: 2, zero: 1, many: 1, swipe: 1, kill: 1, pause: 1, report: 1, refresh: 1, ...weights }).flatMap(([k, v]) => Array(v).fill(k));
    await L.do(`login of ${code}`, () => L.start(code)); let n = 0;
    while (Date.now() < end) {
      stop(); const k = booked().length < 4 ? "neu" : one(bag); n++;
      try { const t = await act[k](); log.push(`${k}: ${t}`); say(`${n}. ${k}: ${t} [${booked().length} options, ${total(M)} pcs, ${T?.mem?.used} MB]`); } catch (e) {
        if (/asked to stop/.test(e.message)) throw e; log.push(`${k}: x`); wrong(`${k}: ${short(e.message, 260)}`); await L.pic(`soak-${n}-${k}`); if (T?.fell) { for (let j = 0; j < 120 && !T.live(); j++) await zz(1000); T.fell = null; await zz(8000); } try { if (box()) await d.dismiss(); await d.toTabs(); } catch { /* next step */ }
        // what the app really has now is the new start, so that one mistake is told once
        try { const l = await d.cartOptionQtys(); await d.toTabs(); for (const o of Object.keys(M)) if (!l.some((y) => y.code === o)) delete M[o]; for (const y of l) if (!M[y.code] || pcs(M[y.code]) !== y.qty) { await L.scan(by[y.code]); const x = K.shown(); M[y.code] = { sizes: x.sizes, months: x.months }; await d.toTabs(); } } catch (e2) { say("could not read the cart again: " + short(e2.message)); }
        continue;
      }
      if (n % 6 === 0) { const b = await L.cart(M, n % 18 === 0).catch((e) => "could not be read: " + short(e.message)); if (b) wrong(b); }
    }
    const b = await L.cart(M, true); if (b) wrong("at the end: " + b);
    if (submit) { await L.do(`${code} submits`, () => L.finish(code, M)); await L.do("login again", () => L.next(code)); const c = await L.cart(M, true); if (c) wrong("after the next login: " + c); }
    return `${n} steps, ${booked().length} options, ${total(M)} pcs, ${L.notes.length - bad0} things found · ${L.notes.slice(bad0).join(" || ").slice(0, 2500)}`;
  };

  // one of the tradeshow situations (show-steps.js) on this tablet
  L.show = async (id) => {
    const F = {}, V = SH.showPlay({ frame, d, facts: F, live, say: () => {} }), out = [];
    try { await V.run(id, async (name, fn) => { stop(); const a = Date.now(); try { const r = await fn(); out.push(`ok ${name}`); say(`  ok ${secs(Date.now() - a)}s ${name}${r?.note ? " -> " + short(r.note, 260) : ""}`); return r; } catch (e) { say(`  x ${secs(Date.now() - a)}s ${name} -> ${short(e.message, 600)}`); await L.pic(`show-${id}`); throw e; } }); say(`SHOW ${id}: passed · ${L.mem()}`); return `${id} passed`; } catch (e) { if (/asked to stop/.test(e.message)) throw e; found(`${id}: ${short(e.message, 600)}`); if (T?.fell) { for (let j = 0; j < 120 && !T.live(); j++) await zz(1000); T.fell = null; } return `${id} NOT passed`; }
  };
  L.shows = async (...ids) => { const o = []; for (const i of ids) o.push(await L.show(i)); return o.join(" · "); };
  // impatient fingers: two quick taps where one is meant, on a slow tablet
  L.doubles = async (gaps = [90, 220]) => {
    const code = await L.make("Double Tap"), pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 41 }), M = {}, r = L.dice(41), out = [], tell = (t) => { out.push(t); say("  " + t); };
    const pages = async () => { let n = 0; for (let k = 0; k < 8 && read().nav().length !== 5; k++) { if (box()) await d.dismiss(); else await d.goBack(); await d.rest(700); n++; } return n; };   // how many pages lie on top of the tabs
    const twice = async (n, gap) => { await L.taps(n, 2, gap); await zz(2500); await d.rest(1500); };
    await L.do("double tap on LOGIN", async () => { await d.load(); const pw = await K.pw(code), i = read().inputs().sort((a, b) => a.y - b.y); await d.rest(2500); q().setText(i[0].id, code); q().setText(i[1].id, pw); await d.rest(900); const D = L.diary(); await L.taps(read().btn(/^log ?in$/i), 2, 120); await d.soon((s) => s.nav().length === 5 || box(), 90000); await zz(4000); const t = D.end(), b = box(); if (b) { tell(`LOGIN twice: the app says "${short(b.text, 90)}"`); await d.dismiss(); } tell(`LOGIN twice: ${t}`); if (read().nav().length !== 5) await L.start(code); const l = await d.retailerCards().catch(() => []); await d.toTabs(); if (l.length > 1) found(`double tap on LOGIN: ${l.length} retailers are logged in`); });
    for (const gap of gaps) {
      await L.do(`double tap on the scan button (${gap} ms)`, async () => { const c = pool.shift(); await d.toTabs(); K.tags.show(c.qr); await twice(read().nav()[2], gap); await zz(2500); const s = L.scr(160), b = box(), sh = !!K.sheet(); await L.pic(`double-scan-${gap}`); if (b) { tell(`scan twice: "${short(b.text, 80)}"${sh ? " over the booking sheet" : ""}`); await d.dismiss(); } const n = await pages(); tell(`scan twice (${gap}): ${sh ? "booking sheet" : s}, ${n} pages to close`); });
      await L.do(`double tap on Add to cart (${gap} ms)`, async () => { const c = pool.shift(); await L.scan(c); await K.type(few(r, c.sizes)); await K.months({ [K.sheet().months[0].name]: 1 }); const x = K.shown(); if (tab) { await T.stroke(200, Math.round(T.H * 0.45), 200, Math.round(T.H * 0.2)); await d.rest(1200); } await twice(K.sheet().adds[0], gap); const s = L.scr(140); await L.pic(`double-add-${gap}`); const n = await pages(); M[c.option] = { sizes: x.sizes, months: x.months }; const b = await L.cart(M, true); if (b) found(`double tap on Add to cart: ${b}`); tell(`Add to cart twice (${gap}): then ${s} · ${n} pages to close`); });
      await L.do(`double tap on a product (${gap} ms)`, async () => { await d.openBrandById("Mens"); await d.rest(2000); const t = await d.tile(3, null); await twice(t.n, gap); await zz(1500); const s = read(), kind = s.route.kind; let n = 0; const seen = []; for (let k = 0; k < 8 && !d.gridOf(read()); k++) { seen.push(K.sheet() ? "sheet" : read().route.kind); await d.goBack(); await d.rest(800); n++; } tell(`product twice (${gap}): ${kind}, closed one after the other: ${seen.join(", ")}`); if (seen.filter((x) => x === "page").length > 1) found(`double tap on a product opens its page ${seen.filter((x) => x === "page").length} times`); await d.toTabs(); });
      await L.do(`double tap on a category of the cart (${gap} ms)`, async () => { await d.goTab(4); const c = (await d.cartBrands()).flatMap((b) => b.rows).find((x) => x.options > 0), n0 = read().nodes.find((n) => n.kind === "button" && String(n.label).trim() === c.category); if (!n0) return "the category has no button: " + L.btns().slice(0, 300); await twice(n0, gap); const n = await pages(); tell(`cart category twice (${gap}): ${n} pages to close`); if (n > 1) found(`double tap on a category of the cart opens the page ${n} times`); });
      await L.do(`double tap on SAVE (${gap} ms)`, async () => { await d.goTab(4); await d.rest(900); const b = await d.soon((s) => s.btn(/^(SAVE|CONFIRM ORDER)$/i), 8000); await twice(b, gap); await zz(1500); const s = L.scr(120); await L.pic(`double-save-${gap}`); const n = await pages(); tell(`SAVE twice (${gap}): ${s} · ${n} pages to close`); if (n > 1) found(`double tap on SAVE opens the signature page ${n} times`); });
    }
    await L.do("ten quick taps on + of an offer month", async () => { const c = pool.shift(); await L.scan(c); await K.type({ [c.sizes[0]]: 1 }); const m = K.sheet().months[0], v0 = m.value; await L.taps(m.plus, 10, 70); await d.rest(1500); const v = K.sheet().months[0].value; tell(`+ ten times: ${v0} -> ${v}`); if (v !== v0 + 10) found(`ten quick taps on + of an offer month count ${v - v0}`); await L.taps(K.sheet().months[0].minus, 4, 70); await d.rest(1200); tell(`- four times: ${v} -> ${K.sheet().months[0].value}`); await K.type({ [c.sizes[0]]: 2 }); const x = K.shown(); q().press(K.sheet().adds[0].id); await d.soon((s) => !d.sheetOf(s), 15000); await d.toTabs(); M[c.option] = { sizes: x.sizes, months: x.months }; const b = await L.cart(M, true); if (b) found("after quick taps on +: " + b); });
    for (const wait of [0, 150, 400]) await L.do(`typed and at once Add to cart (${wait} ms)`, async () => { const c = pool.shift(); await L.scan(c); await K.months({ [K.sheet().months[0].name]: 1 }); await K.type({ [c.sizes[0]]: 1 }); const b = K.sheet().boxes.filter((x) => x.enabled)[1]; q().setText(b.id, "7"); if (wait) await zz(wait); q().press(K.sheet().adds[0].id); await d.soon((s) => !d.sheetOf(s), 15000); await d.toTabs(); const l = (await d.cartOptionQtys()).find((y) => y.code === c.option); await d.toTabs(); M[c.option] = { sizes: { [c.sizes[0]]: 1, [c.sizes[1]]: 7 }, months: { x: 1 } }; tell(`7 typed, Add to cart after ${wait} ms: ${l?.qty} of 8 pcs`); if (l?.qty !== 8) { found(`a number typed ${wait} ms before Add to cart is lost: ${l?.qty} of 8 pcs`); M[c.option] = { sizes: { a: l?.qty || 0 }, months: { x: 1 } }; } });
    await L.do("quick taps on the bottom bar", async () => { await d.toTabs(); const nav = read().nav(); for (const i of [1, 3, 4, 0, 4, 3, 1, 4, 0, 3, 4]) { const n = nav[i]; await L.finger(n.x + n.w / 2, n.y + n.h / 2); await zz(120); } await d.rest(2500); await L.pic("bar"); tell("after 11 quick taps, last on the cart: " + L.scr(120)); });
    await L.do("double tap on Submit", async () => { const no = await K.sign(); if (no) return no; const n = d.cartTotals ? Object.values(M).reduce((a, x) => a + pcs(x), 0) : 0; await L.taps(read().btn(/^Submit$/), 2, 150); const ok = await d.soon((s) => s.has(/submitted\s+successfully/i) || box(), 60000); await zz(3000); tell(`Submit twice: ${L.scr(160)}`); await L.pic("double-submit"); if (box()) await d.dismiss(); if (!read().has(/submitted\s+successfully/i)) return "not submitted: " + L.scr(200) + (ok ? "" : " (timeout)"); const l = await live(code); tell(`Live Orders ${l.listed ? l.quantity : 0} pcs, booked ${n}`); if ((l.listed ? l.quantity : 0) !== n) found(`double tap on Submit: Live Orders ${l.listed ? l.quantity : 0} pcs, booked ${n}`); });
    await L.do("double tap on Logout", async () => { const b = await d.soon((s) => s.btn(/^Logout$/i), 20000); if (!b) return "no Logout"; await L.taps(b, 2, 150); await zz(6000); await d.rest(2000); tell("Logout twice: " + L.scr(160)); await L.pic("double-logout"); });
    return out.join(" || ").slice(0, 3500);
  };

  // codes that are no product tag: in the booking and on the first page after Logout
  L.odd = async () => {
    const code = await L.make("Odd Codes"), pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 51 }), good = pool[0], out = [], tell = (t) => { out.push(t); say("  " + t); };
    const codes = { "unknown number": "99887766554433", "web address": "https://www.example.com/shop?id=1", "payment code": "upi://pay?pa=test@example&pn=Shop&am=1", "tag with a blank behind it": good.qr + " ", "tag with a new line behind it": good.qr + "\n", "tag in small letters": good.qr.toLowerCase(), "login code": JSON.stringify({ LU: "https://debug.qartsolutions.com", RC: "0", PS: "0" }), "very long text": "A1".repeat(600), "Hindi text": "\u0936\u0930\u094d\u091f 42", "one digit": "7", "percent signs": "%%%\'\"<b>" };
    await L.do(`login of ${code}`, () => L.start(code));
    for (const [name, c] of Object.entries(codes)) await L.do(`scan: ${name}`, async () => {
      await d.toTabs(); await d.goTab(0); K.tags.show(c); q().press(read().nav()[2].id); await zz(2500); const s = await d.soon((x) => box() || K.sheet() || (T && !T.away && T.tags === 0 && x.nav().length === 5 ? null : null), 9000); await d.rest(1200); const b = box(), what = b ? `"${short(b.text, 90)}"` : K.sheet() ? `booking sheet of ${K.sheet().code}` : L.scr(110); if (!s) await L.pic(`odd-${name}`); if (b) await d.dismiss(); await d.toTabs();
      const ok = await L.scan(good).then(() => true).catch(() => false); await d.toTabs(); tell(`${name}: ${what}${ok ? "" : " · the next right tag does NOT open"}`); if (!ok) found(`after the scan of "${name}" the next right tag does not open`);
    });
    await L.do("book one and submit", async () => { const M = {}; await L.book(pool[1], { [pool[1].sizes[0]]: 1 }, null, M); return L.finish(code, M); });
    for (const [name, c] of Object.entries({ "a product tag": good.qr, "web address": "https://www.example.com/shop?id=1", "payment code": "upi://pay?pa=test@example&pn=Shop&am=1", "closed without a scan": null, "JSON without a portal": "{}", "JSON of something else": '{"id":5}' })) await L.do(`first page, scan: ${name}`, async () => {
      await d.until((s) => s.has(/^Scan QR Code here$/i) || d.loginPage(s), 40000, "the first page"); const s = read(), t = s.text(/^Scan QR Code here$/i); if (!t) { tell(`${name}: the login page is open instead of the first page`); return ""; }
      const b = s.nodes.filter((n) => n.kind === "button" && n.y > t.y && n.w > 40 && n.h > 40).sort((a, z) => a.y - z.y)[0]; if (c == null) K.tags.show(); else K.tags.show(c); q().press(b.id); await zz(5000); await d.rest(2000); const what = d.loginPage(read()) ? "the login page opens" : L.scr(200); await L.pic(`first-${name}`); tell(`first page, ${name}: ${what}`); if (box()) await d.dismiss(); if (d.loginPage(read())) { const i = read().inputs().map((x) => `${x.label}=${/pass/i.test(x.label) ? "?" : x.value}`).join(", "); tell(`   its boxes: ${i}`); await d.goBack(); await d.rest(1500); }
    });
    await L.do("the next retailer after all that", () => L.next(code)); return out.join(" || ").slice(0, 3500);
  };

  // which part of the app keeps memory: each is done many times, the memory is read before and after
  L.leaks = async (code, only) => {
    await L.do(`login of ${code}`, () => L.start(code)); const pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 61 }), rows = []; let n = 0; const settle = async () => { await d.toTabs(); await zz(11000); return { ...(T.mem || {}) }; };
    const parts = {
      "scanner opened and closed": [40, async () => { await d.toTabs(); K.tags.show(); q().press(read().nav()[2].id); await zz(2600); if (box()) await d.dismiss(); }],
      "option opened by scan, not booked": [40, async () => { await L.scan(pool[n++ % pool.length]); await d.toTabs(); }],
      "option opened by search": [30, async () => { await K.open(pool[n++ % pool.length].option); await d.toTabs(); }],
      "brand page opened": [30, async () => { await d.openBrandById(n++ % 2 ? "Mens" : "Womens"); await zz(1500); await d.toTabs(); }],
      "brand page scrolled 60 products": [15, async () => { await d.openBrandById("Mufti"); await zz(800); for (let i = 5; i < 60; i += 6) { const g = d.gridOf(read()); if (!g) break; q().showItem(g.i, Math.min(g.count - 1, i)); await zz(350); } await d.toTabs(); }],
      "report opened": [30, async () => { await L.report(["Brand Report", "MRP Report", "Color Report"][n++ % 3]); await d.toTabs(); }],
      "cart and its first category": [30, async () => { await d.goTab(4); const c = (await d.cartBrands()).flatMap((b) => b.rows).find((x) => x.options > 0); if (c) await d.openCategory(c); await d.toTabs(); }],
      "signature page": [25, async () => { const no = await K.sign(); await d.toTabs(); if (no) throw new Error(no); }],
      "menu": [40, async () => { await d.toTabs(); await d.openMenu(); await zz(500); await d.toTabs(); }],
      "Refresh": [8, async () => { await K.menu(/^Refresh$/i); await zz(2500); for (let k = 0; k < 160; k++) { const s = read(); if (s.nav().length === 5 && !T.net && !s.dialog()) break; if (box()) await d.dismiss(); await zz(500); } await d.rest(1500); }],
      "app sent home and the option page left open": [0, async () => {}],
    };
    if (!(await d.cartTotals()).options) for (const c of pool.slice(-6)) await L.book(c, { [c.sizes[0]]: 1 }, null, {}).catch(() => {});
    for (const [name, [times, fn]] of Object.entries(parts)) { if (!times || (only && !new RegExp(only, "i").test(name))) continue; stop(); const a = await settle(); let done = 0; await L.do(`${times} times: ${name}`, async () => { for (; done < times; done++) { stop(); await fn(); } }); const b = await settle(); const row = `${name}: ${done}x, ${a.used} -> ${b.used} MB (${((b.used - a.used) / (done || 1)).toFixed(1)} each; graphics ${a.graphics} -> ${b.graphics}, native ${a.native} -> ${b.native}, files ${a.files} -> ${b.files}, threads ${a.threads} -> ${b.threads})`; rows.push(row); say("LEAK " + row); }
    return rows.join(" || ").slice(0, 3500);
  };

  // pictures of the pages at the real size of this tablet, with a cart that has something in it
  L.pages = async (code) => {
    await L.do(`login of ${code}`, () => L.start(code)); const p = async (n, ms = 1500) => { await zz(ms); await L.pic(n); }; await d.goTab(0); await p("p01-home");
    await L.do("pages", async () => {
      await d.goTab(1); await p("p02-catalogue"); await d.openBrandById("Mens"); await p("p03-brand", 3000); const t = await d.tile(2, null); q().press(t.n.id); await d.sheetReady(""); await p("p04-sheet", 2500); const b = K.sheet()?.boxes.filter((x) => x.enabled); if (b?.length) { q().setText(b[b.length - 1].id, "3"); await p("p05-sheet-keyboard", 2500); say("keyboard: " + L.btns().slice(0, 700)); } await d.goBack(); await p("p06-product"); await d.toTabs();
      await d.goTab(3); await p("p07-reports"); for (const [i, n] of ["Brand Report", "Size Wise Report At Category", "OfferMonth Report", "Target VS Booking Report", "QPS Report"].entries()) { try { await L.report(n); await p(`p1${i}-${n}`); } catch (e) { say(`${n}: ${short(e.message)}`); } await d.toTabs(); }
      await d.goTab(4); await p("p20-cart"); const c = (await d.cartBrands()).flatMap((x) => x.rows).find((x) => x.options > 0); if (c) { await d.openCategory(c); await p("p21-cart-list"); } await d.toTabs(); await d.openMenu(); await p("p22-menu"); await d.toTabs(); await d.openRetailers().catch(() => {}); await p("p23-retailers"); await d.toTabs(); await K.sign(); await p("p24-signature"); await d.toTabs();
    }); return `${window.__pics.length} pictures`;
  };

  // the tablet lies there for a while with an order that is not finished, then he goes on
  L.idle = async (code, minutes = 60) => {
    const M = {}, r = L.dice(71), c = code || (await L.make("Long Break")), pool = await L.pool(c, { seed: 71 }); await L.do(`login of ${c}`, () => L.start(c)); for (const x of pool.splice(0, 5)) await L.do(`book ${x.option}`, () => L.book(x, few(r, x.sizes), null, M)); say(`now nothing for ${minutes} minutes`);
    for (let k = 0; k < minutes; k++) { stop(); await zz(60000); if (k % 10 === 9) say(`${k + 1} minutes: ${T.state}, ${L.mem()}`); } if (T.state !== "on") for (let k = 0; k < 300 && T.state !== "on"; k++) await zz(1000);
    for (const x of pool.splice(0, 5)) await L.do(`book ${x.option}`, () => L.book(x, few(r, x.sizes), null, M)); const b = await L.cart(M, true); if (b) found("after the break: " + b); return L.finish(c, M, "after the break: ");
  };
  // the app saves by itself every 5 minutes. What if a booked option is open at that moment, and is changed after it?
  // how: "sheet" its booking sheet is open · "list" the cart's list is open, he taps the option after the save · "same" the sheet is
  // open and he adds it again without a change · "bin" the cart's list is open, he deletes · "press" Add to cart in the moment of the save
  L.saveOpen = async ({ ways = ["sheet", "list", "same", "press", "bin"], before = 14000, after = 14000 } = {}) => {
    const code = await L.make("Save While Open"), pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 83, sizes: 4 }), M = {}, out = [], tell = (t) => { out.push(t); say("SAVE " + t); };
    await L.do(`login of ${code}`, () => L.start(code));
    const look = async (c, note) => { const l = (await d.cartOptionQtys()).find((y) => y.code === c.option); await d.toTabs(); await L.scan(c); const x = K.shown(), s = K.sheet(); await L.pic(`save-${note}`); await d.toTabs(); return { qty: l ? l.qty : 0, x, total: s.total, boxes: s.boxes.length }; };
    const done = [], later = async () => { if (!done.length) return; const x = done[done.length - 1], b = await look(x.c, x.how + "-later"), w = pcs(M[x.c.option]), pt = await L.portal(code, M); tell(`${x.how}, after the next save: ${x.c.option} should have ${w} pcs, cart ${b.qty}, the sheet shows ${words(b.x)}, its total ${b.total} · the whole order on the portal: ${pt || "right"}`); };
    for (const how of ways) await L.do(`the app saves while: ${how}`, async () => {
      if (L.nextSave(75000) !== L.nextSave()) await L.until(L.nextSave() + 6000);                    // the option has to be booked in the same five minutes
      const at = L.nextSave(75000), c = pool.shift(), z = c.sizes, row = async () => { await d.goTab(4); for (const x of (await d.cartBrands()).flatMap((b) => b.rows).filter((y) => y.category === c.category && y.options > 0)) { await d.goTab(4); await d.openCategory(x); for (let k = 0; k < 30; k++) { if (d.listRows(read()).some((y) => y.code === c.option)) return true; const nx = read().icon("next"); if (!nx) break; await press(nx, 700); } } throw new Error("not in the cart's list"); };
      await L.until(at - 70000); await L.book(c, { [z[0]]: 2, [z[1]]: 2 }, null, M); const m0 = Object.keys(M[c.option].months)[0], now = { sizes: { [z[0]]: 5, [z[1]]: 2 }, months: { [m0]: 1 } }; say(`${c.option}: ${words(M[c.option])}, the next save comes at ${clock(at)}`);
      const add = async () => { q().press(K.sheet().adds[0].id); if (!(await d.soon((s) => box() || !d.sheetOf(s), 15000)) || box()) throw new Error(`Add to cart: ${box()?.text || "nothing happens"}`); };
      await L.until(at - before);
      if (how === "sheet" || how === "same") { await L.scan(c); say("the sheet is open: " + words(K.shown())); await L.until(at + after); say("after the save the sheet shows " + words(K.shown())); if (how === "sheet") await K.type({ [z[0]]: 5 }, true); const x = K.shown(); say(`Add to cart with ${words(x)}, total ${K.sheet().total}`); await add(); await d.toTabs(); M[c.option] = how === "sheet" ? now : M[c.option]; }
      if (how === "list" || how === "bin") { await row(); await L.until(at + after); if (how === "bin") { const r = d.listRows(read()).find((y) => y.code === c.option); await press(r.bin, 1500); await d.toTabs(); delete M[c.option]; } else { const b = read().nodes.find((n) => n.kind === "button" && String(n.label).trim() === c.option); await press(b, 1500); if (!(await d.soon(() => K.sheet(), 12000))) throw new Error("no booking sheet after the tap in the list"); await d.sheetReady(c.option); say("tapped in the list, the sheet shows " + words(K.shown())); await K.type({ [z[0]]: 5 }, true); await add(); await d.toTabs(); M[c.option] = now; } }
      if (how === "press") { await L.scan(c); await K.type({ [z[0]]: 5 }, true); await L.until(at + 250); await add(); await d.toTabs(); M[c.option] = now; }
      await d.rest(1500); const want = M[c.option], w = pcs(want), a = await look(c, how), ok = (v) => (v.qty === w && (how === "bin" || same(v.x, want)) ? "right" : "WRONG");
      tell(`${how}: ${c.option} should have ${w} pcs (${words(want)}). Cart: ${a.qty} pcs, the sheet shows ${words(a.x)}, its total ${a.total} -> ${ok(a)}`); if (ok(a) !== "right") found(`${c.option} was open (${how}) while the app saved by itself: he changed it to ${w} pcs, the cart has ${a.qty}, the sheet shows ${words(a.x)}`);
      await later(); done.push({ c, how });
    });
    await L.do("after the last save", async () => { await L.until(L.nextSave() + 12000); await later(); });
    await L.do("submit at the end", () => L.finish(code, M, "app saved while open: ")); return out.join(" || ").slice(0, 3600);
  };
  // a Rating retailer: grades by scan, changed, taken back, the app closed in between, submitted
  L.rating = async ({ n = 30, seed = 101 } = {}) => {
    const code = await L.make("Rating Day", "Rating"), pool = await L.pool(code, { seed }), by = Object.fromEntries(pool.map((c) => [c.option, c])), G = {}, r = L.dice(seed), out = [], tell = (t) => { out.push(t); say("  " + t); }; await L.do(`login of ${code}`, () => L.start(code));
    const names = () => [...new Set(K.sheet().grades.map((x) => x.label))], tap = async (g) => { const b = K.sheet().grades.filter((x) => x.label === g).sort((a, z) => z.y - a.y)[0]; await press(b, 700); if (box()) { const m = box().text; await d.dismiss(); throw new Error(`grade ${g}: the app says "${short(m, 80)}"`); } }, add = async (o) => { q().press(K.sheet().adds[0].id); if (!(await d.soon((s) => box() || !d.sheetOf(s), 15000)) || box()) { const m = box()?.text; if (m) await d.dismiss(); throw new Error(`${o}: Add to cart: ${short(m || "nothing happens", 90)}`); } await d.toTabs(); };
    const rate = async (c, g) => { await L.scan(c); await tap(g); const s = K.sheet(); if (s.grade && s.grade !== g) found(`${c.option}: ${g} is tapped, the sheet says ${s.grade}`); await add(c.option); G[c.option] = g; };
    const cart = async (when) => { const l = await d.cartOptionQtys().catch(() => []); await d.toTabs(); const c = await d.ratingCart().catch(() => null); await d.toTabs(); const have = Object.keys(G).length; if (c && c.rated !== have) found(`${when}: the cart counts ${c.rated} rated options, rated were ${have}`); return `cart ${c ? `${c.rated} rated, ${c.options} options` : "?"}, ${l.length} rows`; };
    let gs = null; const ms = []; for (const c of pool.slice(0, n)) { stop(); if (!gs) { await L.scan(c); gs = names(); say("grades: " + gs.join(", ")); await L.pic("rating-sheet"); await d.toTabs(); } const a = Date.now(); await rate(c, gs[r(gs.length)]).catch((e) => found(short(e.message, 200))); ms.push(Date.now() - a); if (ms.length % 10 === 0) say(`${ms.length} rated, ${secs(sum(ms.slice(-10)) / 10)}s each, ${L.mem()}`); }
    tell(await cart("after rating")); await L.pic("rating-cart");
    await L.do("five options get another grade", async () => { for (const o of Object.keys(G).slice(0, 5)) { await L.scan(by[o]); const s = K.sheet(); if (s.grade !== G[o]) found(`${o} was rated ${G[o]}, the sheet opens with ${s.grade || "no grade"}`); const g = gs[(gs.indexOf(G[o]) + 1) % gs.length]; await tap(g); await add(o); G[o] = g; } return cart("after five changes"); });
    await L.do("the own grade tapped again", async () => { const o = Object.keys(G)[6]; await L.scan(by[o]); await tap(G[o]); const s = K.sheet(); tell(`own grade ${G[o]} tapped again: the sheet says ${s.grade || "no grade"}`); q().press(s.adds[0].id); await zz(2500); if (box()) { tell(`Add to cart then: "${short(box().text, 90)}"`); const no = box().buttons.find((b) => /^no$/i.test(b.label)); if (no) await press(no); else await d.dismiss(); } await d.toTabs(); await L.scan(by[o]); const g = K.sheet().grade; await d.toTabs(); if (!g) { delete G[o]; } else G[o] = g; return `${o}: ${g || "no grade"} · ${await cart("own grade tapped again")}`; });
    await L.do("three taken out of the cart", async () => { for (const o of Object.keys(G).slice(-3)) { if (await d.removeOption(o)) delete G[o]; await d.toTabs(); } return cart("after three deletes"); });
    await L.do("closed and opened", async () => { await L.swipe(); return cart("after closing the app"); });
    await L.do("closed at the moment of Add to cart", async () => { const c = pool[n + 1]; await L.scan(c); await tap(gs[0]); q().press(K.sheet().adds[0].id); await T.restart({ login: false }); T.fell = null; await d.until((s) => s.nav().length === 5, 60000, "Home"); await d.rest(2500); const has = (await d.cartOptionQtys()).some((x) => x.code === c.option); await d.toTabs(); if (has) G[c.option] = gs[0]; return `${c.option} ${has ? "is in" : "is not in"} the cart`; });
    await L.do("submit", async () => { const x = await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); let bad = ""; for (let k = 0; k < 4; k++) { if (k) await zz(4000); const e = await S.portalAdmin("rating_excel", { retailer: code }), got = Object.fromEntries(e.rows.map((y) => [y.option, y.rating])); bad = [...new Set([...Object.keys(G), ...Object.keys(got)])].filter((o) => (G[o] || "") !== (got[o] || "")).map((o) => `${o}: app ${G[o] || "nothing"}, portal ${got[o] || "nothing"}`).slice(0, 6).join(" · "); if (!bad) break; } if (bad) found(`Rating retailer ${code} after Submit: ${bad}`); return `the app took ${x?.seconds}s, ${Object.keys(G).length} rated options, portal ${bad ? "DIFFERENT" : "the same"}`; });
    await L.do("login again", async () => { await L.next(code); for (const o of Object.keys(G).slice(0, 3)) { await L.scan(by[o]); if (K.sheet().grade !== G[o]) found(`after the next login ${o} shows ${K.sheet().grade || "no grade"}, rated was ${G[o]}`); await d.toTabs(); } return cart("after the next login"); });
    return out.join(" || ") + " || " + L.notes.slice(-6).join(" || ");
  };
  // the app saves by itself while something else is open than the sheet of one option: the sheet for two retailers ("two"), a Rating
  // retailer's sheet ("rating"), the list of Scan Multiple QR Code ("many"), one sheet whose offer month is changed after it ("month")
  L.saveMore = async ({ ways = ["month", "two", "rating", "many"], before = 14000, after = 14000 } = {}) => {
    const out = [], tell = (t) => { out.push(t); say("SAVE " + t); }, now5 = async (room = 80000) => { if (L.nextSave(room) !== L.nextSave()) await L.until(L.nextSave() + 6000); return L.nextSave(room); };
    const add = async () => { q().press(K.sheet().adds[0].id); if (!(await d.soon((s) => box() || !d.sheetOf(s), 15000)) || box()) throw new Error(`Add to cart: ${box()?.text || "nothing happens"}`); };
    const verdict = (how, o, want, got) => { tell(`${how}: ${o} should be ${want}, is ${got} -> ${want === got ? "right" : "WRONG"}`); if (want !== got) found(`${o} was open (${how}) while the app saved by itself: it should be ${want}, it is ${got}`); };
    for (const how of ways) await L.do(`the app saves while: ${how}`, async () => {
      const rating = how === "rating", code = await L.make(`Save ${how}`, rating ? "Rating" : "Booking"), pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 89, sizes: 4 }), M = {}; await L.start(code);
      if (how === "month") {
        const c = pool.find((x) => x.months.length > 1) || pool[0], z = c.sizes, at = await now5(); await L.until(at - 70000); await L.book(c, { [z[0]]: 2, [z[1]]: 2 }, null, M); await L.until(at - before); await L.scan(c); await L.until(at + after); const m = K.sheet().months.map((x) => x.name), want = { sizes: M[c.option].sizes, months: { [m[0]]: 1, [m[1] || m[0]]: 2 } }; await K.months(want.months); await add(); await d.toTabs(); await L.scan(c); const x = K.shown(); await L.pic("save-month"); await d.toTabs(); verdict(how, c.option, words(want), words(x)); M[c.option] = want;
        await L.do("submit", () => L.finish(code, M, "month changed: "));
      }
      if (how === "two") {
        const B2 = await L.make("Save two B"), c = pool[0], z = c.sizes; await K.second(B2); const m0 = (c.months[0]?.OfferMonth || c.months[0]?.offerMonth || c.months[0] || ""), at = await now5(120000); await L.until(at - 110000); await d.openOption(c.option); await d.until((s) => d.multiSheet(s), 15000, "the sheet for two retailers"); const mon = d.multiSheet(read()).months[0].name; await d.toTabs();
        const first = { [code]: { sizes: { [z[0]]: 2, [z[1]]: 2 }, months: { [mon]: 1 } }, [B2]: { sizes: { [z[0]]: 3 }, months: { [mon]: 1 } } }, then = { [code]: { sizes: { [z[0]]: 5, [z[1]]: 2 }, months: { [mon]: 1 } }, [B2]: { sizes: { [z[0]]: 6 }, months: { [mon]: 1 } } };
        say("booked for both: " + JSON.stringify(await K.bookTwo(c.option, first))); await L.until(at - before - 6000); await d.toTabs(); await d.openOption(c.option); await d.until((s) => d.multiSheet(s), 15000, "the sheet for two retailers"); say("the sheet for two is open"); await L.until(at + after);
        const S2 = () => d.multiSheet(read()); for (let t = 0; t < 4; t++) { let n = 0; const s = S2(); for (const y of s.sizes) y.boxes.forEach((b, j) => { const v = String(then[s.codes[j]]?.sizes?.[y.size] ?? ""); if (b && b.enabled && String(b.value || "") !== v) { q().setText(b.id, v); n++; } }); if (!n) break; await d.rest(400); } say("typed after the save: totals " + S2().totals.join(", ")); await press(S2().add); await d.soon((s) => !d.multiSheet(s), 15000); await d.toTabs();
        await d.openOption(c.option); await d.until((s) => d.multiSheet(s), 15000, "the sheet for two retailers"); await d.rest(800); const s = S2(); await L.pic("save-two"); const got = Object.fromEntries(s.codes.map((x, j) => [x, s.totals[j]])); await d.toTabs(); for (const x of [code, B2]) verdict(how, `${c.option} of ${x}`, `${pcs(then[x])} pcs`, `${got[x] ?? "?"} pcs`);
        const l = await d.retailerCards(); await d.toTabs(); say("cards: " + l.map((x) => `${x.code} ${x.qty}`).join(", "));
      }
      if (rating) {
        const c = pool[0], g0 = async () => { await L.scan(c); return [...new Set(K.sheet().grades.map((x) => x.label))]; }, tap = async (g) => press(K.sheet().grades.filter((x) => x.label === g).sort((a, y) => y.y - a.y)[0], 700); const gs = await g0(); await d.toTabs(); const at = await now5(); await L.until(at - 60000); await L.scan(c); await tap(gs[0]); await add(); await d.toTabs(); await L.until(at - before); await L.scan(c); say(`the sheet is open, grade ${K.sheet().grade}`); await L.until(at + after); await tap(gs[2]); await add(); await d.toTabs(); await L.scan(c); const g = K.sheet().grade; await L.pic("save-rating"); await d.toTabs(); verdict(how, c.option, `grade ${gs[2]}`, `grade ${g || "none"}`);
        await L.do("submit", async () => { await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); await zz(5000); const e = await S.portalAdmin("rating_excel", { retailer: code }); return "portal: " + e.rows.map((y) => `${y.option} ${y.rating}`).join(", "); });
      }
      if (how === "many") {
        const z = pool[0].sizes, l = pool.filter((x) => x.sizes.join() === z.join()).slice(0, 3), at = await now5(130000); await L.until(at - 120000); for (const c of l) await L.book(c, { [z[0]]: 2 }, null, M); const no = (await K.scanMany(...l.map((x) => x.qr))).filter(Boolean); if (no.length) throw new Error(no.join(" / ")); say(`three booked options are on the list of Scan Multiple: ${L.scr(200)}`); if (Date.now() > at) say("too late: the save was before the list was full"); await L.until(at + after); const t = await K.scanSheet({ [z[0]]: 6 }, 1) || await K.scanSave(); if (t) say(`the app says "${short(t, 80)}"`); for (const c of l) { await L.scan(c); const x = K.shown(); await d.toTabs(); verdict(how, c.option, "6 pcs", `${pcs(x)} pcs`); M[c.option] = { sizes: { [z[0]]: 6 }, months: M[c.option].months }; } const b = await L.cart(M, true); if (b) say("the cart: " + b);
      }
    });
    return out.join(" || ").slice(0, 3600);
  };

  // more places that keep an old copy of an order while the app saves by itself: an option opened from the cart's list, the size
  // report's Edit Size. And what does the app say when a change is lost?
  L.saveEdit = async ({ ways = ["toast", "list", "report"], before = 14000, after = 14000 } = {}) => {
    const out = [], tell = (t) => { out.push(t); say("SAVE " + t); }, now5 = async (room = 80000) => { if (L.nextSave(room) !== L.nextSave()) await L.until(L.nextSave() + 6000); return L.nextSave(room); };
    for (const how of ways) await L.do(`the app saves while: ${how}`, async () => {
      const code = await L.make(`Save ${how}`), pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 97, sizes: 4 }), M = {}, c = pool[0], z = c.sizes; await L.start(code);
      const at = await now5(100000); await L.until(at - 95000); await L.book(c, { [z[0]]: 2, [z[1]]: 2 }, null, M); await L.book(pool[1], { [pool[1].sizes[0]]: 1 }, null, M); const want = { sizes: { ...M[c.option].sizes, [z[0]]: 5 }, months: M[c.option].months };
      const heard = async (ms) => { const all = new Set(), t0 = Date.now(); let shot = false; while (Date.now() - t0 < ms) { const s = read(); for (const t of [s.toast, ...s.texts().filter((x) => /saved|success|fail|error/i.test(x))]) if (t) all.add(short(t, 90)); if (!shot && all.size) { shot = true; await L.pic(`said-${how}`); } await zz(120); } return [...all].join(" / ") || "nothing"; };
      if (how === "toast") { await L.until(at - before); await L.scan(c); await L.until(at + after); await K.type({ [z[0]]: 5, [z[1]]: 2 }); q().press(K.sheet().adds[0].id); tell(`Add to cart after the save: the app says ${await heard(4000)}`); await d.toTabs(); }
      if (how === "list") {
        const row = () => d.listRows(read()).find((x) => x.code === c.option) || null; await d.goTab(4); await d.rest(900); for (const x of (await d.cartBrands()).flatMap((b) => b.rows).filter((y) => y.options > 0)) { await d.goTab(4); await d.openCategory(x); if (await d.soon(row, 4000)) break; await d.toTabs(); }
        if (!row()) throw new Error(`${c.option} is not in the cart's lists`); say("the cart's list is open"); await L.until(at + after); await press(row().open, 1500); await d.sheetReady(c.option); await K.type({ [z[0]]: 5, [z[1]]: 2 }); q().press(K.sheet().adds[0].id); tell(`changed from the list after the save: the app says ${await heard(4000)}`); await d.toTabs();
      }
      if (how === "report") {
        await K.report("Size Wise Report At Category"); await d.rest(1200); const t = read().tables().find((x) => x.rows.some((r) => String(r.cells[0]).trim() === z[0])), b = t?.rows.find((r) => String(r.cells[0]).trim() === z[0])?.btns[0]; if (!b) throw new Error(`size ${z[0]} is not in the report: ${L.scr(300)}`); await press(b, 2300);
        const a = await d.soon((s) => s.nodes.find((n) => n.kind === "button" && n.label === c.option) || null, 8000); if (!a) throw new Error(`the page of size ${z[0]} does not list ${c.option}: ${L.scr(300)}`); await press(read().nodes.filter((n) => n.kind === "button" && n.checked != null && Math.abs(n.y - a.y) < 20)[0], 700); await press(read().btn(/^Edit Size/i), 900); await d.until((s) => s.btn(/Save Changes/i), 8000, "the Edit Size form"); say("the Edit Size form is open"); await L.until(at + after);
        q().setText(read().inputs()[0].id, "5"); await d.rest(500); q().press(read().btn(/Save Changes/i).id); tell(`Edit Size after the save: the app says ${await heard(4000)}`); for (let k = 0; k < 3 && (box() || read().btn(/Save Changes/i)); k++) { if (box()) await d.dismiss(); else await d.goBack(); await d.rest(600); } await d.toTabs();
      }
      await L.scan(c); const x = K.shown(); await L.pic(`save-${how}`); await d.toTabs(); tell(`${how}: ${c.option} should be ${words(want)}, is ${words(x)} -> ${same(want, x) ? "right" : "WRONG"}`); if (!same(want, x)) found(`${how}: a change of ${c.option} after the app's own save is lost: it should be ${words(want)}, it is ${words(x)}`); M[c.option] = want;
      await L.do("submit", () => L.finish(code, M, `${how}: `));
    });
    return out.join(" || ").slice(0, 3600);
  };

  // two retailers on one tablet: the first changes a size with Edit Size in the report and leaves with "Save and Exit". The app keeps
  // the sizes of an Edit Size by option only: does the other one's booking sheet show the numbers of the one who left?
  L.leftover = async () => {
    const A = await L.make("Edit Size A"), B2 = await L.make("Edit Size B"), pool = await L.pool(A, { brands: /^(mens|womens)$/i, seed: 211, sizes: 4 }), c = pool[0], z = c.sizes, out = [], tell = (t) => { out.push(t); say("LEFT " + t); };
    await L.do("two retailers", async () => { await L.start(A); await K.second(B2); await d.openOption(c.option); await d.until((s) => d.multiSheet(s), 15000, "the sheet for two retailers"); const mon = d.multiSheet(read()).months[0].name; await d.toTabs(); tell("booked for both: " + JSON.stringify(await K.bookTwo(c.option, { [A]: { sizes: { [z[0]]: 2, [z[1]]: 2 }, months: { [mon]: 1 } }, [B2]: { sizes: { [z[0]]: 3 }, months: { [mon]: 1 } } }))); });
    await L.do("Edit Size for the first one", async () => {
      await d.switchRetailer(A); await d.toTabs(); await K.report("Size Wise Report At Category"); await d.rest(1200); const t = read().tables().find((x) => x.rows.some((r) => String(r.cells[0]).trim() === z[0])), b = t?.rows.find((r) => String(r.cells[0]).trim() === z[0])?.btns[0]; if (!b) throw new Error(`size ${z[0]} is not in the report: ${L.scr(300)}`); await press(b, 2300);
      const a = await d.soon((s) => s.nodes.find((n) => n.kind === "button" && n.label === c.option) || null, 8000); if (!a) throw new Error(`the page of the size does not list ${c.option}: ${L.scr(300)}`); await press(read().nodes.filter((n) => n.kind === "button" && n.checked != null && Math.abs(n.y - a.y) < 20)[0], 700); await press(read().btn(/^Edit Size/i), 900); await d.until((s) => s.btn(/Save Changes/i), 8000, "the Edit Size form"); q().setText(read().inputs()[0].id, "5"); await d.rest(500); await press(read().btn(/Save Changes/i), 2500); await d.toTabs(); const l = await d.retailerCards(); await d.toTabs(); return l.map((x) => `${x.code} ${x.qty}`).join(", ");
    });
    await L.do("the first one leaves with Save and Exit", async () => {
      await d.switchRetailer(B2); await d.toTabs(); await d.openRetailers(); await d.retailerCards(); const s = read(), card = s.nodes.find((n) => n.kind === "button" && n.label.includes(A) && n.w > 250), b = card && s.nodes.find((n) => n.kind === "button" && /^Save and Exit$/i.test(n.label) && n.y > card.y && n.y < card.y + card.h); if (!b) throw new Error(`no Save and Exit: ${L.scr(300)}`); await press(b, 1500); const y = box()?.buttons.find((n) => /^(yes|ok|save and exit)$/i.test(n.label)); if (y) await press(y, 1500);
      await d.soon((x) => !x.busy() && !x.dialog() && !x.nodes.some((n) => n.label.includes(A) && n.w > 250), 45000); await d.toTabs(); return L.scr(120);
    });
    await L.do("the other one opens the option", async () => {
      await L.scan(c); const x = K.shown(); await L.pic("leftover"); const right = x.sizes[z[0]] === 3 && !(+x.sizes[z[1]]); tell(`${c.option} of ${B2} should be ${z[0]} 3, the sheet shows ${words(x)} -> ${right ? "right" : "WRONG"}`); if (right) { await d.toTabs(); return; } found(`the booking sheet of ${B2} shows the numbers of ${A}, who has left: ${words(x)} instead of ${z[0]} 3`);
      q().press(K.sheet().adds[0].id); await d.soon((s) => !d.sheetOf(s), 15000); await d.toTabs(); const n = await d.cartTotals(); await d.toTabs(); tell(`Add to cart without a change: his cart has ${n.qty} pcs instead of 3`); await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); await zz(4000); const p = await X.dashboardExcel(B2).then((y) => y.active).catch((e) => e.message); tell(`the portal has: ${JSON.stringify(p).slice(0, 300)}`);
    });
    return out.join(" || ").slice(0, 3000);
  };

  // the known bugs were found in the browser. Which of them does the real tablet have too? Played with the dashboard's own checks, but
  // with new retailers: the app on a tablet saves by itself, so the retailers of the checks would get orders on the portal
  L.known = async (...ids) => {
    const W = P.WHO, was = { A: W.A, B: W.B }, out = [], list = ids.length ? ids : ["edit_minus", "month_bin", "remark_books", "remark_stays", "multi_no", "multi_yes", "multi_replace", "multi_min", "retailer_twice", "remark_one", "scan_replace", "scan_late", "edit_min", "edit_back", "multi_open", "second_targets", "overall_qty", "empty_submit", "edit_one_digit", "scroll_search", "filter_search", "filter_two", "core_stuck", "several_month"];
    try {
      for (const id of list) await L.do(`known bug: ${id}`, async () => {
        W.A = await L.make(`Known ${id}`); if (/second|qty|_one$|twice|two/.test(id)) W.B = await L.make(`Known ${id} B`); const c = B.bugCheck({ frame, d, live, say: () => {} }), t0 = Date.now(); let at = "", res = "", kind = "not there: the check passes";
        try { await c.run(id, async (name, fn) => { at = name; const r = await fn(); if (r?.note) res = r.note; return r; }); } catch (e) { const m = String(e.message || e); if (/asked to stop/.test(m)) throw e; kind = /^App bug/.test(m) ? "ON THE TABLET TOO" : "not clear"; res = `at "${short(at, 90)}": ${short(m, 260)}`; if (kind !== "ON THE TABLET TOO") await L.pic(`known-${id}`); }
        const line = `${id} (${W.A}): ${kind} · ${res} · ${secs(Date.now() - t0)}s`; out.push(line); say("KNOWN " + line); await d.toTabs().catch(() => {}); return kind;
      });
    } finally { Object.assign(W, was); }
    return out.map((x) => x.split(" · ")[0]).join(" | ");
  };

  // the bin of the cart's list after the app's own save: the first tap does nothing. Does the second one really delete the option?
  L.saveBin = async ({ after = 14000 } = {}) => {
    const out = [], tell = (t) => { out.push(t); say("BIN " + t); }, code = await L.make("Save Bin"), pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 97, sizes: 4 }), M = {}, c = pool[0]; await L.do(`login of ${code}`, () => L.start(code));
    await L.do("bin after the save", async () => {
      if (L.nextSave(100000) !== L.nextSave()) await L.until(L.nextSave() + 6000); const at = L.nextSave(100000); await L.until(at - 95000); for (const x of pool.slice(0, 3)) await L.book(x, { [x.sizes[0]]: 2, [x.sizes[1]]: 2 }, null, M);
      const row = () => d.listRows(read()).find((x) => x.code === c.option) || null; await d.goTab(4); await d.rest(900); for (const x of (await d.cartBrands()).flatMap((b) => b.rows).filter((y) => y.options > 0)) { await d.goTab(4); await d.openCategory(x); if (await d.soon(row, 4000)) break; await d.toTabs(); } if (!row()) throw new Error(`${c.option} is not in the cart's lists`);
      await L.until(at + after); let k = 0; while (row() && k < 5) { k++; await press(row().bin, 2500); tell(`tap ${k}: the row ${row() ? "stays" : "is gone"}`); } await L.pic("bin"); await d.toTabs(); const l = await d.cartOptionQtys(); await d.toTabs(); const still = l.find((x) => x.code === c.option); tell(`the cart: ${l.map((x) => `${x.code} ${x.qty}`).join(", ")}${still ? " -> STILL IN THE CART" : ""}`); if (still) found(`${c.option} is gone from the list after ${k} taps, but it is still in the cart with ${still.qty} pcs`); delete M[c.option];
    });
    await L.do("submit", () => L.finish(code, M, "bin: ")); return out.join(" || ");
  };

  // two retailers on one tablet and the other ways to book: Scan Multiple, several options at once. Who gets the pieces?
  L.twoWays = async () => {
    const A = await L.make("Two Ways A"), B2 = await L.make("Two Ways B"), pool = await L.pool(A, { brands: /^(mens|womens)$/i, seed: 223, sizes: 4 }), z = pool[0].sizes, l = pool.filter((x) => x.sizes.join() === z.join()).slice(0, 3), out = [], tell = (t) => { out.push(t); say("TWO " + t); };
    const cards = async () => { const r = await d.retailerCards(); await d.toTabs(); return r.map((x) => `${x.code} ${x.qty}`).join(", "); };
    await L.do("two retailers", async () => { await L.start(A); await K.second(B2); return `open: ${L.scr(60)}`; });
    await L.do("Scan Multiple", async () => { const no = (await K.scanMany(...l.map((x) => x.qr))).filter(Boolean); if (no.length) throw new Error(no.join(" / ")); say("list: " + L.scr(300)); const t = await K.scanSheet({ [z[0]]: 2 }, 1) || await K.scanSave(); await L.pic("two-scan-multiple"); await d.toTabs(); tell(`Scan Multiple, 3 options with 2 pcs${t ? ` (the app says "${short(t, 80)}")` : ""}: ${await cards()}`); });
    await L.do("an option from the list of Scan Multiple", async () => { const c = pool.find((x) => !l.includes(x)); await K.scanMany(c.qr); const n = read().nodes.filter((x) => x.kind === "button" && x.label.includes(c.option)).sort((a, b) => b.w * b.h - a.w * a.h)[0]; if (!n) throw new Error("no tile: " + L.btns().slice(0, 300)); await press(n, 2000); tell(`a tap on one option of the list opens ${d.multiSheet(read()) ? "the sheet for both" : K.sheet() ? "the sheet for one retailer" : L.scr(150)}`); await L.pic("two-list-option"); await d.toTabs(); });
    return out.join(" || ");
  };

  // the reports of a big order against its cart, every report three times: which group is missing?
  L.reports3 = async (code, names = ["Size Wise Report At Category", "Size Wise Report At Fit", "Category Report", "Fit Report"]) => {
    const out = [], tell = (t) => { out.push(t); say("REP " + t); }; await L.do(`login of ${code}`, () => L.next(code)); const c = await d.cartTotals(), b = await d.cartBrands(); await d.toTabs(); tell(`cart: ${c.options} options, ${c.qty} pcs`); const cats = {}; for (const r of b.flatMap((x) => x.rows)) cats[r.category] = (cats[r.category] || 0) + (r.qty || 0);
    for (const n of names) for (let k = 1; k <= 3; k++) await L.do(`${n} ${k}`, async () => { await L.report(n); await d.rest(800); const g = await d.reportGroups(), q = g.reduce((a, x) => a + (x.qty || 0), 0), by = {}; for (const x of g) by[x.name || "?"] = (by[x.name || "?"] || 0) + (x.qty || 0); await L.pic(`rep-${n}-${k}`); await d.toTabs(); const miss = Object.keys(cats).filter((x) => !Object.keys(by).some((y) => y.toLowerCase().includes(x.toLowerCase()))); tell(`${n}, time ${k}: ${q} pcs in ${g.length} groups -> ${q === c.qty ? "right" : `WRONG by ${q - c.qty}`}${q === c.qty ? "" : ` · groups ${JSON.stringify(by).slice(0, 500)} · categories without a group: ${miss.map((x) => `${x} ${cats[x]}`).join(", ") || "-"}`}`); });
    return out.join(" || ").slice(0, 3600);
  };

  // a big order: one size is changed for all its options at once (size report, tick all, Edit Size). How long does the tablet need,
  // and is every option right on the portal afterwards?
  L.editAll = async (code, { size = "L", value = 3 } = {}) => {
    const out = [], tell = (t) => { out.push(t); say("EDIT " + t); }; await L.do(`login of ${code}`, () => L.next(code)); const c0 = await d.cartTotals(); await d.toTabs(); const was = (await X.dashboardExcel(code)).active; tell(`cart: ${c0.options} options, ${c0.qty} pcs, ${Object.keys(was).length} on the portal`);
    const isSize = (l) => l.trim().split(/\s+/).slice(1).join(" ") === size || l.trim().endsWith(" " + size) && l.trim().split(/\s+/).length === 2; let r = null;
    await L.do(`Edit Size ${size}: ${value} for all options`, async () => { const t0 = Date.now(), D = L.diary(); r = await d.sizeEdit("Size Wise Report At Category", size, 0, value, () => {}); tell(`${r.ticked} options of ${r.group}: ${r.oldQty} -> ${r.newQty} pcs in ${secs(Date.now() - t0)}s (${D.end()})`); });
    const c1 = await d.cartTotals(); await d.toTabs(); tell(`cart now ${c1.options} options, ${c1.qty} pcs, it should have ${c0.qty - (r?.oldQty || 0) + (r?.newQty || 0)}`); await L.pic("edit-all");
    await L.do("submit", async () => { await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); await zz(8000); const now = (await X.dashboardExcel(code)).active; let changed = 0, wrong = []; for (const [o, x] of Object.entries(now)) { const w = was[o]; if (!w) { wrong.push(`${o} is new`); continue; } for (const [l, v] of Object.entries(x.lines)) { const before = w.lines[l] || 0; if (v !== before) { changed++; if (!isSize(l) || v % value) wrong.push(`${o} ${l}: ${before} -> ${v}`); } } } for (const o of Object.keys(was)) if (!now[o]) wrong.push(`${o} is gone`); const q = Object.values(now).reduce((a, x) => a + x.qty, 0); tell(`portal: ${Object.keys(now).length} options, ${q} pcs${q === c1.qty ? " like the cart" : ` -> the cart had ${c1.qty}`}, ${changed} lines changed${wrong.length ? `, WRONG: ${wrong.slice(0, 5).join("; ")} (${wrong.length})` : ""}`); if (q !== c1.qty || wrong.length) found(`Edit Size for all: ${out[out.length - 1]}`); });
    return out.join(" || ");
  };

  // the app saves by itself every 5 minutes. What if Submit is pressed in that moment? Then the same options go to the server twice at
  // once. at = how many ms before (-) or after the app's own save Submit is pressed. Every round: a new retailer, options booked just before
  L.race = async ({ at = [-600, 0, 700, 1500], n = 6, seed = 161 } = {}) => {
    const r = L.dice(seed), out = [], tell = (t) => { out.push(t); say("RACE " + t); }; let pool = null, k = 0;
    for (const off of at) {
      stop(); const M = {}, code = await L.make(`Submit Race ${++k}`); pool ||= await L.pool(code, { seed }); await L.do(`round ${k}: ${code} logs in`, () => L.next(code));
      await L.do(`Submit ${off} ms from the app's own save`, async () => {
        const book = async (m) => { for (let i = 0; i < m; i++) { const c = pool.shift(); await L.book(c, few(r, c.sizes), null, M); } }; const T0 = L.nextSave(n * 9000 + 25000); await L.until(T0 - n * 9000 - 25000); await book(n);
        await d.goTab(4); q().press((await d.until((s) => s.btn(/^(SAVE|CONFIRM ORDER)$/i), 15000, "SAVE")).id); await d.until((s) => s.btn(/^Submit$/i), 20000, "the signature page"); await d.rest(900); await K.sign(); const left = T0 - Date.now(); if (left < 300) return `too late (${left} ms)`;
        await L.until(T0 + off); const b = read().btn(/^Submit$/i), t0 = Date.now(); q().press(b.id); const D = L.diary(); let said = "";
        await d.until((s) => { if (s.has(/submitted\s+successfully/i)) return true; const g = s.dialog(); if (g && !/^(saving|submitting|please wait|loading)/i.test(g.text.trim()) && g.text.length > 12 && !/Saving Order|Confirming/i.test(g.text)) { said = g.text; return true; } return false; }, 120000, "the app's answer"); const s1 = secs(Date.now() - t0);
        if (said) { await L.pic(`race-${k}-said`); await d.dismiss(); found(`Submit ${off} ms from the own save: the app says "${short(said, 200)}"`); await d.rest(1500); await d.confirmOrder(() => {}); }
        const line = D.end(); await d.logoutAfterSubmit(); await zz(9000); const bad = await L.portal(code, M); if (bad) found(`Submit ${off} ms from the own save (${code}): ${bad}`); tell(`${off} ms: ${said ? `"${short(said, 120)}"` : "submitted"} after ${s1}s, portal ${bad ? "DIFFERENT" : "the same"} · ${short(line, 200)}`);
        const again = await L.next(code), c = await L.cart(M, true); if (c) found(`${code} logs in again: ${c}`); return `again: ${short(again, 80)} · cart ${c || "the same"}`;
      });
      await L.do("log out again", async () => { await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); });
    }
    return out.join(" || ");
  };
  // the same for the server alone, in the browser: every order the app sends goes out twice at the same moment. First new options, then
  // the same retailer with changed ones. What do both answers say, and is the order right afterwards?
  L.twice = async ({ n = 8, seed = 171, gap = 0 } = {}) => {
    if (tab) return "only in the browser"; const r = L.dice(seed), M = {}, out = [], tell = (t) => { out.push(t); say("TWICE " + t); }; let log = [], on = false;
    const hook = () => { const w = frame.contentWindow, P = w.XMLHttpRequest.prototype; if (P.__twice) return; P.__twice = true; const { open, send, setRequestHeader: head } = P;
      P.open = function (m, u) { this.__m = m; this.__u = String(u); this.__h = []; return open.apply(this, arguments); }; P.setRequestHeader = function (a, b) { this.__h?.push([a, b]); return head.apply(this, arguments); };
      P.send = function (body) { if (!on || !/\/Order\/Save(\?|$)/i.test(this.__u || "") || this.__copy) return send.apply(this, arguments);
        const say1 = (x, who, t0) => { let t = ""; try { const v = x.response; t = typeof v === "string" ? v : v?.byteLength != null ? new TextDecoder().decode(v) : JSON.stringify(v); } catch { /* */ } log.push(`${who} ${x.status} after ${Date.now() - t0} ms: ${short(String(t).replace(/"SyncToken":"[^"]+"/g, '"SyncToken":"…"').replace(/[\w-]{20,}\.[\w-]{20,}\.[\w-]+/g, "…"), 160)}`); };
        const x = new w.XMLHttpRequest(), t0 = Date.now(); x.__copy = true; open.call(x, this.__m, this.__u, true); for (const [a, b] of this.__h || []) try { head.call(x, a, b); } catch { /* */ } x.addEventListener("loadend", () => say1(x, "copy", t0)); this.addEventListener("loadend", () => say1(this, "app", t0)); const go = () => send.call(x, body); if (gap) w.setTimeout(go, gap); else go(); return send.apply(this, arguments); }; };
    const code = await L.make("Twice"), pool = await L.pool(code, { seed }); await L.do(`login of ${code}`, () => L.start(code)); hook();
    const round = async (what, work) => { await L.do(what, async () => { await work(); log = []; on = true; const [ms, x] = await L.ms(() => d.confirmOrder(() => {})); on = false; await d.logoutAfterSubmit(); await zz(5000); const bad = await L.portal(code, M); if (bad) found(`${what}, sent twice at once (${code}): ${bad}`); tell(`${what}: ${log.join(" · ") || "nothing was sent"} · the app: ${x?.notes?.join(" / ") || "submitted"} in ${secs(ms)}s · portal ${bad ? "DIFFERENT" : "the same"}`); await L.start(code); hook(); const c = await L.cart(M, true); if (c) found(`${what}, sent twice at once, next login: ${c}`); }); };
    await round(`${n} new options`, async () => { for (let i = 0; i < n; i++) { const c = pool.shift(); await L.book(c, few(r, c.sizes), null, M); c.was = true; } });
    const had = Object.keys(M).slice(0, 4), byOpt = Object.fromEntries((await L.pool(code, { seed })).map((c) => [c.option, c]));
    await round("4 options changed", async () => { for (const o of had) await L.book(byOpt[o], few(r, byOpt[o].sizes, 3), null, M); });
    await round("2 deleted, 1 new", async () => { for (const o of had.slice(0, 2)) { if (!(await d.removeOption(o))) found(`${o} is not in the cart`); delete M[o]; await d.toTabs(); } const c = pool.shift(); await L.book(c, few(r, c.sizes), null, M); });
    return out.join(" || ");
  };

  // the sheet of an option when several retailers are logged in: everyone's sizes, one set in the first month, Add to cart.
  // plan = { retailer: { size: pieces } }. Tells how the sheet looked before and whether Add to cart closed it
  L.forAll = async (option, plan, { wait = null, tries = 1 } = {}) => {
    await d.toTabs(); const t0 = Date.now(); if (!(await d.openOption(option))) throw new Error(`the search does not find ${option}`); await d.until((x) => d.multiSheet(x), 20000, "the sheet for all retailers"); const open = Date.now() - t0; await d.rest(700); const m0 = d.multiSheet(read()), had = Object.fromEntries(m0.codes.map((c, j) => [c, m0.sizes.reduce((a, z) => a + (+z.boxes[j]?.value || 0), 0)]));
    if (wait) await wait(); const t1 = Date.now();
    for (let t = 0; t < 5; t++) { let n = 0; const m = d.multiSheet(read()); for (const z of m.sizes) z.boxes.forEach((b, j) => { const v = String(plan[m.codes[j]]?.[z.size] ?? ""); if (b && b.enabled && String(b.value || "") !== v) { q().setText(b.id, v); n++; } }); if (!n) break; await d.rest(350); }
    for (let t = 0; t < 30; t++) { let hit = null; d.multiSheet(read()).months.forEach((x, i) => x.cells.forEach((c, j) => { const v = i === 0 && plan[d.multiSheet(read()).codes[j]] ? 1 : 0; if (c.value !== v) hit ||= c.value < v ? c.plus : c.minus; })); if (!hit) break; await press(hit, 220); }
    let closed = false, k = 0; const t2 = Date.now(); while (!closed && k < tries) { k++; await press(d.multiSheet(read()).add); closed = !!(await d.soon((x) => !d.multiSheet(x), 10000)); }
    const r = { had, open, type: t2 - t1, add: Date.now() - t2, closed, k, said: box() ? short(box().text, 90) : "" }; if (closed) await d.toTabs(); return r;
  };
  // the app was closed (battery, too little memory) and is opened again with several retailers: it saves for one after the other, about
  // 4 s each. An option that is opened in this time: does Add to cart work, and what is on the portal afterwards?
  L.openFast = async ({ n = 4, seed = 241 } = {}) => {
    const codes = [], out = [], tell = (t) => { out.push(t); say("FAST " + t); }; for (let i = 0; i < n; i++) codes.push(await L.make(`Open Again ${i + 1}`));
    const pool = await L.pool(codes[0], { brands: /^(mens|womens)$/i, seed, sizes: 3 }), M = Object.fromEntries(codes.map((c) => [c, {}])), put = async (c, f, o) => { const p = Object.fromEntries(codes.map((x, i) => [x, f(i)])), r = await L.forAll(c.option, p, o); if (r.closed) for (const x of codes) M[x][c.option] = { sizes: p[x], months: { x: 1 } }; return r; };
    await L.do(`${n} retailers log in`, async () => { await L.start(codes[0]); for (const c of codes.slice(1)) await K.second(c); return codes.join(", "); }); const [a, b] = pool, z = (c, i, v) => ({ [c.sizes[i % 2]]: v });
    await L.do("two options for all", async () => { await put(a, (i) => z(a, 0, 2 + i)); await put(b, (i) => z(b, 1, 3 + i)); });
    await L.do("closed, opened again, the first option at once", async () => {
      await L.swipe(1500); const since = () => secs(Date.now() - L.up); let when = ""; const r = await put(a, (i) => z(a, 0, 7 + i), { tries: 3, wait: async () => { when = since(); await L.until(L.up + 4300 * n + 9000); } });
      await L.pic("fast-add"); tell(`sheet open ${when}s after the start, it showed ${JSON.stringify(Object.values(r.had))}, Add to cart after ${since()}s: ${r.closed ? `closed after ${r.k} tap(s)` : `${r.k} taps, the sheet stays open${r.said ? `, "${r.said}"` : ", no message"}`}`); if (!r.closed || r.k > 1) found(`opened again with ${n} retailers, the first option at once: Add to cart does nothing (${r.k} taps)`);
      if (!r.closed) await d.toTabs(); const l = await d.retailerCards(); await d.toTabs(); tell(`carts ${l.map((x) => `${x.code} ${x.qty}`).join(", ")} · should be ${codes.map((c) => total(M[c])).join(", ")}`);
      const again = await put(a, (i) => z(a, 0, 7 + i)); tell(`the same once more: ${again.closed ? "works" : "does nothing"}, it showed ${JSON.stringify(Object.values(again.had))}`);
    });
    await L.do("submit", async () => { await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); await zz(8000); for (const c of codes) { const bad = await L.portal(c, M[c]); if (bad) found(`opened again: ${c}: ${bad}`); tell(`${c}: portal ${bad ? "DIFFERENT" : "the same"}`); } });
    return out.join(" || ");
  };
  // a group with two big orders on one tablet: login, cart, change of the retailer, booking for both, the app's own save, Submit
  L.heavy = async (a = "20062", b = "26566", { books = 4 } = {}) => {
    const out = [], tell = (t) => { out.push(t); say("HEAVY " + t); }, mem = () => `${T?.mem?.used || "?"} MB`, was = {}; for (const c of [a, b]) was[c] = (await X.dashboardExcel(c)).active; tell(`on the portal: ${[a, b].map((c) => `${c} ${Object.keys(was[c]).length} options`).join(", ")}`);
    await L.do(`login of ${a}`, async () => { const t = await L.start(a); tell(`login ${a}: ${short(t.split(" > ").pop(), 60)}, ${mem()}`); }); await L.do(`${b} added`, async () => { const [ms] = await L.ms(() => K.second(b)); tell(`second retailer added in ${secs(ms)}s, ${mem()}`); });
    for (const c of [a, b]) await L.do(`change to ${c}`, async () => { const [m1] = await L.ms(() => d.switchRetailer(c)); const [m2, x] = await L.ms(() => d.cartTotals()); await L.pic(`heavy-${c}`); await d.toTabs(); const n = Object.keys(was[c]).length, q0 = Object.values(was[c]).reduce((s, y) => s + y.qty, 0); if (x.options !== n || x.qty !== q0) found(`${c} with a second retailer: the cart says ${x.options} options, ${x.qty} pcs, the portal ${n}, ${q0}`); tell(`${c}: changed in ${secs(m1)}s, cart ${x.options} options, ${x.qty} pcs in ${secs(m2)}s, ${mem()}`); });
    const pool = (await L.pool(a, { brands: /^mufti$/i, seed: 251 })).filter((c) => !was[a][c.option] && !was[b][c.option]).slice(0, books), M = { [a]: {}, [b]: {} };
    await L.do(`${books} options for both`, async () => { for (const c of pool) { const p = { [a]: { [c.sizes[0]]: 2 }, [b]: { [c.sizes[1]]: 3 } }, r = await L.forAll(c.option, p); if (!r.closed) found(`${c.option} for both: Add to cart does nothing`); else for (const x of [a, b]) M[x][c.option] = 1; tell(`${c.option}: sheet after ${secs(r.open)}s, typed ${secs(r.type)}s, Add to cart ${secs(r.add)}s`); } });
    await L.do("the app's own save with both", async () => { const at = L.nextSave(8000); await d.goTab(0); await L.until(at - 4000); tell(`own save: ${await L.block(40000)}, ${mem()}`); });
    await L.do("submit both", async () => { const [ms, x] = await L.ms(() => d.confirmOrder(() => {})); await d.logoutAfterSubmit(); tell(`submitted in ${secs(ms)}s (the app ${x?.seconds}s)${x?.notes?.length ? ` · ${x.notes.join(" / ")}` : ""}`); await zz(8000); for (const c of [a, b]) { const now = (await X.dashboardExcel(c)).active, want = Object.keys(was[c]).length + Object.keys(M[c]).length, lost = Object.entries(was[c]).filter(([o, y]) => now[o]?.qty !== y.qty).map(([o]) => o); if (Object.keys(now).length !== want || lost.length) found(`${c} after Submit of both: ${Object.keys(now).length} options, ${want} expected; changed: ${lost.slice(0, 5).join(", ")}`); tell(`${c}: portal ${Object.keys(now).length} of ${want} options, ${lost.length} changed`); } });
    return out.join(" || ").slice(0, 3500);
  };

  // he logs in again with an order, changes a little and then does nothing. What does the app send at its own saves? (looked up in the
  // portal's database afterwards: once is right, the same lines again and again is not)
  L.resend = async (code = "51485", { saves = 2 } = {}) => {
    const out = [], tell = (t) => { out.push(t); say("RESEND " + t); }; await L.do(`login of ${code}`, () => L.start(code)); const pool = await L.pool(code, { seed: 131 }), by = Object.fromEntries(pool.map((c) => [c.option, c])), had = (await d.cartOptionQtys()).filter((x) => by[x.code]); await d.toTabs(); tell(`${had.length} options in his cart`);
    await L.do("2 changed, 1 deleted, 1 new", async () => { for (const x of had.slice(0, 2)) { const c = by[x.code]; await L.scan(c); await K.type({ [c.sizes[0]]: 5 }); q().press(K.sheet().adds[0].id); await d.soon((s) => !d.sheetOf(s), 15000); await d.toTabs(); tell(`${x.code} changed`); } const g = had[2]; if (await d.removeOption(g.code)) tell(`${g.code} deleted`); await d.toTabs(); const n = pool.find((c) => !had.some((x) => x.code === c.option)); await L.book(n, { [n.sizes[0]]: 1 }, null, {}); tell(`${n.option} new`); });
    await d.goTab(0); for (let i = 0; i < saves; i++) { const at = L.nextSave(3000); await L.until(at + 20000); tell(`own save ${i + 1} at ${new Date(at).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata" })}`); }
    await L.do("submit", async () => { await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); }); return out.join(" || ");
  };

  // he submits and comes back later the same day: login again, changes, deletes, adds, submits again, and a third time
  L.again = async ({ seed = 131 } = {}) => {
    const code = await L.make("Comes Back"), pool = await L.pool(code, { seed }), by = Object.fromEntries(pool.map((c) => [c.option, c])), M = {}, r = L.dice(seed), out = [], tell = (t) => { out.push(t); say("  " + t); }; let k = 0;
    const cart = async (when) => { const b = await L.cart(M, true); if (b) found(`${when}: ${b}`); tell(`${when}: ${b || `the cart is right, ${Object.keys(M).length} options, ${total(M)} pcs`}`); };
    const change = async (o) => { await L.scan(by[o]); const x = K.shown(); if (!same(x, M[o])) found(`${o} opens with ${words(x)}, booked was ${words(M[o])}`); const z = few(r, by[o].sizes, 3); await K.type(z); const y = K.shown(); q().press(K.sheet().adds[0].id); if (!(await d.soon((s) => box() || !d.sheetOf(s), 15000)) || box()) throw new Error(`${o}: ${box()?.text || "Add to cart does nothing"}`); await d.toTabs(); M[o] = { sizes: y.sizes, months: y.months }; };
    await L.do(`login of ${code}`, () => L.start(code)); for (let i = 0; i < 10; i++) { const c = pool[k++]; await L.book(c, few(r, c.sizes, 3), null, M); } await L.do("first Submit", () => L.finish(code, M, "first Submit: "));
    for (let round = 2; round <= 3; round++) {
      await L.do(`login number ${round}`, () => L.next(code)); await cart(`login ${round}`); await L.do(`round ${round}: 3 changed, 2 deleted, 4 new`, async () => { const l = Object.keys(M); for (const o of l.slice(0, 3)) await change(o); for (const o of l.slice(3, 5)) { if (!(await d.removeOption(o))) found(`${o} is not in the cart`); await d.toTabs(); delete M[o]; } for (let i = 0; i < 4; i++) { const c = pool[k++]; await L.book(c, few(r, c.sizes, 2), null, M); } }); await cart(`round ${round}, before Submit`);
      if (round === 3) { await L.do("closed and opened before Submit", async () => { await L.swipe(); await cart("after closing the app"); }); } await L.do(`Submit number ${round}`, () => L.finish(code, M, `Submit ${round}: `));
    }
    await L.do("login number 4", () => L.next(code)); await cart("login 4"); return out.join(" || ").slice(0, 3000);
  };
  // the big picture of an option, as retailers open it to show it to somebody: opened from the booking sheet, swiped, closed, the next one
  L.viewer = async (code, { n = 40, brands = /^(mens|womens)$/i } = {}) => {
    await L.do(`login of ${code}`, () => L.start(code)); const pool = await L.pool(code, { brands, seed: 71 }); say(`before: ${L.mem()}`); let done = 0;
    await L.do(`${n} big pictures`, async () => {
      for (let i = 0; i < n; i++) {
        stop(); await L.scan(pool[i]); const s = read(), y0 = Math.min(...K.sheet().boxes.map((b) => b.y)), b = s.nodes.filter((x) => x.kind === "button" && x.y < y0 && x.w > 50 && x.h > 50 && !/[A-Za-z]{3}/.test(x.label)).sort((a, z) => z.w * z.h - a.w * a.h)[0]; if (!b) { say("no picture to tap: " + L.btns().slice(0, 500)); return `${done} opened`; }
        await press(b, 1500); if (i < 2) { await zz(3500); await L.pic(`viewer-${i + 1}`); say("viewer: " + L.scr(160) + " ## " + L.btns().slice(0, 300)); }
        for (let k = 0; k < 3; k++) { await T.stroke(330, 400, 60, 400); await zz(600); } done++; if (i % 5 === 4) say(`${i + 1} big pictures: ${L.mem()}`); await d.goBack(); await d.rest(400); await d.toTabs();
      }
      return `${done} opened`;
    });
    await zz(10000); return `after ${done} big pictures: ${L.mem()}`;
  };
  // how long a login is good for: only the times in the server's answer are told, nothing else of it (web build)
  L.token = async (code) => {
    const out = [], hours = (p) => (p.exp && p.iat ? `${((p.exp - p.iat) / 3600).toFixed(2)} h` : p.exp ? `${((p.exp - Date.now() / 1000) / 3600).toFixed(2)} h from now` : "without an end");
    const dig = (v, k = "") => { if (typeof v === "string") { const m = v.match(/^[\w-]+\.([\w-]+)\.[\w-]+$/); if (m) try { out.push(`${k}: ${hours(JSON.parse(atob(m[1].replace(/-/g, "+").replace(/_/g, "/"))))}`); } catch { /* no token */ } } else if (v && typeof v === "object") for (const [a, b] of Object.entries(v)) dig(b, a); };
    await K.enter(code, { see: [[/\/Login(_2)?$/i, (j) => { dig(j); return false; }]] }); await d.toTabs(); return `login of ${code} is good for: ${out.join(" · ") || "no token with a time in the answer"}`;
  };
  // the tablet's own keyboard: a finger taps a size box, the keyboard opens, what can still be reached? Then the search on Home
  L.keyboard = async (code) => {
    await L.do(`login of ${code}`, () => L.start(code)); const pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 77, sizes: 6 }), at = (n) => (n ? `${n.label || n.icon}@${n.x},${n.y},${n.w}x${n.h}` : "not there"), out = [], tell = (t) => { out.push(t); say("  " + t); }, addOf = () => read().btn(/^Add to cart$/i);
    await L.do("booking sheet", async () => {
      await L.scan(pool[0]); await d.rest(800); await L.pic("kb1-sheet"); tell(`screen ${read().size?.join("x") || T.H}, without the keyboard: ${at(addOf())}`); const b = K.sheet().boxes.filter((x) => x.enabled)[0]; await L.finger(b.x + b.w / 2, b.y + b.h / 2); await zz(2500); await L.pic("kb2-first-size"); tell(`with the keyboard: ${at(addOf())} · size box ${at(K.sheet()?.boxes.filter((x) => x.enabled)[0])}`);
      q().setText(K.sheet().boxes.filter((x) => x.enabled)[0].id, "3"); await zz(1200); const l = K.sheet().boxes.filter((x) => x.enabled), z = l[l.length - 1]; await L.finger(z.x + z.w / 2, z.y + z.h / 2); await zz(1500); await L.pic("kb3-last-size"); tell(`last size box ${at(z)}`);
      await T.stroke(200, Math.round(T.H * 0.45), 200, Math.round(T.H * 0.2)); await zz(1200); await L.pic("kb4-scrolled"); tell(`after a swipe up: ${at(addOf())}`); const m = K.sheet().months[0]; tell(`first month ${m.name}: ${at(m.plus)}`); const v = m.value; await L.finger(m.plus.x + m.plus.w / 2, m.plus.y + m.plus.h / 2); await zz(900); tell(`a finger on + : ${v} -> ${K.sheet()?.months[0].value}`); const a = addOf(); await L.finger(a.x + a.w / 2, a.y + a.h / 2); await zz(3000); await L.pic("kb5-added"); const g = box(); tell(`a finger on Add to cart: ${g ? `"${short(g.text, 80)}"` : K.sheet() ? "the sheet is still open" : "the sheet is closed"}`); if (g) await d.dismiss(); await d.toTabs(); const c = await d.cartTotals(); await d.toTabs(); tell(`cart: ${c.options} options, ${c.qty} pcs`);
    });
    await L.do("search on Home", async () => { await d.goTab(0); const i = read().nodes.find((n) => n.y > 80 && n.y < 260 && /search/i.test(String(n.label))); tell("search box " + at(i)); if (i) { await L.finger(i.x + i.w / 2, i.y + i.h / 2); await zz(2500); await L.pic("kb6-search"); const t = read().inputs()[0]; if (t) { q().setText(t.id, pool[1].option.slice(0, 4)); await zz(2500); await L.pic("kb7-hits"); tell("hits: " + L.scr(300)); } } await d.toTabs(); });
    return out.join(" || ").slice(0, 3000);
  };
  // the moment of the app's own save: how long does the app not react to a finger?
  L.stall = async (code, { saves = 2 } = {}) => {
    await L.do(`login of ${code}`, () => L.start(code)); const c = await d.cartTotals(); await d.toTabs(); const pool = await L.pool(code, { brands: /^mufti$/i, seed: 97 }), out = []; let k = 0;
    say(`no save at the moment, ${c.options} options in the cart: ${await L.block(12000)}`);
    for (let i = 0; i < saves; i++) { const at = L.nextSave(45000); await L.until(at - 40000); for (let j = 0; j < 2; j++) { const p = pool[k++]; await L.book(p, { [p.sizes[0]]: 1 }, null, {}).catch((e) => say(short(e.message))); } await d.goTab(0); await L.until(at - 4000); const t = await L.block(26000); out.push(`save ${i + 1}, ${c.options} options in the cart: ${t}`); say("STALL " + out[out.length - 1]); }
    return out.join(" || ");
  };
  // a page he comes back to: does it show what was booked, changed or deleted in between? Nothing is opened again, the page that
  // stands there is only looked at
  L.stale = async () => {
    const code = await L.make("Page Again"), pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 141 }), M = {}, r = L.dice(141), out = []; let k = 0;
    const all = () => read().texts().join(" | "), n = (t) => +String(t ?? "").replace(/[^\d]/g, ""), sumOf = (l) => l.reduce((a, x) => a + x, 0);
    const cartNow = () => { const m = all().match(/Total Qty:?\s*\|?\s*([\d,]+)/i); return m ? n(m[1]) : 0; }, homeNow = () => { const m = all().match(/Quantity Summary \|(.*?)\| More Details/i); return m ? sumOf(m[1].split("|").map((x) => x.trim()).filter((x) => /^[\d,]+$/.test(x)).map(n)) : 0; }, row = (o) => d.listRows(read()).find((x) => x.code === o) || null;
    const check = async (name, fn, want) => { const ok = await d.soon(() => fn() === want || null, 6000), v = fn(); out.push(`${name}: ${v}${ok ? "" : ` instead of ${want}`}`); say(`  ${name}: ${v}${ok ? " right" : ` WRONG, should be ${want} · ${L.scr(260)}`}`); if (!ok) { found(`${name} shows ${v}, it should be ${want}`); await L.pic("stale-" + name); } return !!ok; };
    const put = async (o) => { if (!(await d.soon(() => K.sheet(), 12000))) throw new Error(`${o}: no booking sheet (screen: ${L.scr(200)})`); await d.sheetReady(o); const c = pool.find((x) => x.option === o); await K.type(few(r, c.sizes, 3)); const x = K.shown(); q().press(K.sheet().adds[0].id); if (!(await d.soon((y) => box() || !d.sheetOf(y), 15000)) || box()) throw new Error(`${o}: ${box()?.text || "Add to cart does nothing"}`); M[o] = { sizes: x.sizes, months: x.months }; await d.rest(1500); };
    const tapRow = async (o) => { const b = read().nodes.find((x) => x.kind === "button" && String(x.label).trim() === o) || row(o)?.open; if (!b) throw new Error(`${o} cannot be tapped (screen: ${L.scr(200)})`); await press(b, 1200); };
    const where = async (what, there) => { await d.rest(800); if (there()) return true; say(`  ${what}: he is on another page now: ${L.scr(140)}`); return false; };
    await L.do(`login of ${code}`, () => L.start(code)); for (let i = 0; i < 4; i++) { const c = pool[k++]; await L.book(c, few(r, c.sizes, 2), null, M); } const [A, B, C, D] = Object.keys(M), cat = (o) => pool.find((x) => x.option === o).category;
    await L.do("the cart stays open, one option more by scan", async () => { await d.goTab(4); await d.rest(1500); await check("Cart", cartNow, total(M)); const c = pool[k++]; await L.book(c, few(r, c.sizes, 2), null, M); if (await where("after the scan", () => /Total Qty/i.test(all()))) await check("Cart after a scan", cartNow, total(M)); });
    await L.do("Home stays open, one option more by scan", async () => { await d.goTab(0); await d.rest(1500); await check("Home", homeNow, total(M)); const c = pool[k++]; await L.book(c, few(r, c.sizes, 2), null, M); if (await where("after the scan", () => /Quantity Summary/i.test(all()))) await check("Home after a scan", homeNow, total(M)); });
    const openCat = async (o) => { await d.goTab(4); for (const x of (await d.cartBrands()).flatMap((b) => b.rows).filter((y) => y.category === cat(o) && y.options > 0)) { await d.goTab(4); await d.openCategory(x); if (await d.soon(() => row(o), 4000)) return; } throw new Error(`${o} is not in the cart's lists`); };
    await L.do("changed from the cart's list", async () => { await openCat(A); await tapRow(A); await put(A); for (let i = 0; i < 3 && !row(A); i++) { await d.goBack(); await d.rest(700); } if (await where("back in the list", () => row(A))) await check("List of the cart after a change", () => row(A)?.qty, pcs(M[A])); if (read().nav().length !== 5) await d.goBack(); if (await where("back", () => /Total Qty/i.test(all()))) await check("Cart after a change in its list", cartNow, total(M)); });
    await L.do("deleted in the cart's list", async () => { await openCat(B); const l = d.listRows(read()).length; await press(row(B).bin, 1500); delete M[B]; await check("List of the cart after the bin", () => d.listRows(read()).length, l - 1); await d.goBack(); if (await where("back", () => /Total Qty|Cart is empty/i.test(all()))) await check("Cart after the bin in its list", cartNow, total(M)); await d.goTab(0); await check("Home after the bin", homeNow, total(M)); });
    await L.do("changed from a report", async () => {
      await L.report("Brand Report"); const s0 = async () => sumOf((await d.reportGroups()).map((g) => g.qty || 0)); say(`  the report: ${await s0()} of ${total(M)}`); await K.row(new RegExp(`^${cat(C).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)); if (!(await d.soon(() => row(C), 5000))) throw new Error(`${C} is not on the report's page: ${L.scr(200)}`);
      await tapRow(C); await put(C); for (let i = 0; i < 3 && !row(C); i++) { await d.goBack(); await d.rest(700); } if (await where("back in the list", () => row(C))) await check("List of the report after a change", () => row(C)?.qty, pcs(M[C])); await d.goBack(); await d.rest(1500); const g = await s0(); await check("Brand Report after a change in its list", () => g, total(M));
    });
    await L.do("deleted in a report", async () => { await d.toTabs(); await L.report("Brand Report"); await K.row(new RegExp(`^${cat(D).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)); await d.soon(() => row(D), 5000); const l = d.listRows(read()).length; await press(row(D).bin, 1800); delete M[D]; await check("List of the report after the bin", () => d.listRows(read()).length, l - 1); await d.goBack(); await d.rest(1500); const g = sumOf((await d.reportGroups()).map((x) => x.qty || 0)); await check("Brand Report after the bin", () => g, total(M)); await d.toTabs(); await d.goTab(0); await check("Home after the bin in the report", homeNow, total(M)); });
    await L.do("the brand page after a booking", async () => { const c = pool.find((x) => x.option === A); await d.openBrandById(c.brand); await d.rest(2500); await L.pic("stale-brand"); say("  brand page: " + L.scr(500)); await d.toTabs(); });
    const b = await L.cart(M, true); if (b) found("at the end: " + b); return out.join(" || ") + (L.notes.length ? " || !! " + L.notes.slice(-8).join(" || ") : "");
  };
  // the web build on a screen of another size, in real size on this page (K9: 711 x 1191, turned: 1191 x 711)
  L.screen = async (w, h) => {
    await window.qView?.(Math.max(1600, w + 40), Math.max(940, h + 40)); for (let e = frame.parentElement; e && e !== document.body; e = e.parentElement) Object.assign(e.style, { transform: "none", filter: "none", perspective: "none", contain: "none", overflow: "visible", willChange: "auto", clipPath: "none", backdropFilter: "none" });
    frame.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;max-width:none;max-height:none;z-index:2147483000;border:0;border-radius:0;background:#fff;transform:none`; await zz(1500); const r = frame.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)} at ${Math.round(r.left)},${Math.round(r.top)}, the app says ${frame.contentWindow.innerWidth}x${frame.contentWindow.innerHeight}`;
  };
  // the tablet is turned: every page once, what can be reached and what not. Pictures of all
  L.turned = async (w = 1191, h = 711, name = "Turned") => {
    const code = await L.make(name), pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 151 }), M = {}, out = [], tell = (t) => { out.push(t); say("  " + t); }; say("screen " + await L.screen(w, h)); const H = h;
    const at = (n) => (n ? `${Math.round(n.x)},${Math.round(n.y)} ${Math.round(n.w)}x${Math.round(n.h)}${n.y + n.h > H ? " BELOW THE SCREEN" : n.x + n.w > w + 2 ? " BESIDE THE SCREEN" : ""}` : "not there"), pg = async (n, ms = 1200) => { if (frame.contentWindow.innerWidth !== w) { say("  the screen again: " + await L.screen(w, h)); await d.rest(1500); } await zz(ms); await L.pic(`${w}-${n}`); const off = read().nodes.filter((x) => x.kind === "button" && x.label && (x.y + x.h > H + 2 || x.x + x.w > w + 2)).map((x) => `${x.label}@${x.x},${x.y}`).slice(0, 8); tell(`${n}: ${off.length ? "outside: " + off.join(", ") : "ok"}`); };
    await L.do("login page", async () => { K.E.wipe(); if (!L.tagsOn) { L.tagsOn = true; await K.tags.on(); } await d.load(); await L.screen(w, h); await d.rest(1500); await pg("01-login"); const b = read().btn(/^log ?in$/i); tell("LOGIN " + at(b)); }); await L.do(`login of ${code}`, async () => { await d.login(code, await K.pw(code)); }); await pg("02-home", 2500);
    for (let i = 0; i < 3; i++) await L.do(`book ${pool[i].option}`, () => L.book(pool[i], { [pool[i].sizes[0]]: 2 }, null, M));
    await L.do("catalogue", async () => { await d.goTab(1); await pg("03-catalogue"); await d.openBrandById("Mens"); await pg("04-brand", 2500); const t = await d.tile(1, null); q().press(t.n.id); await d.sheetReady(""); await pg("05-sheet", 2000); tell(`sheet: Add to cart ${at(K.sheet().adds[0])} · first month ${at(K.sheet().months[0]?.plus)}`); await K.swipe(w / 2, H * 0.85, H * 0.45); await pg("06-sheet-scrolled"); tell(`after a swipe: Add to cart ${at(K.sheet()?.adds[0])}`); await d.goBack(); await pg("07-product"); await d.toTabs(); });
    await L.do("scan several", async () => { await K.scanMany(pool[4].qr, pool[5].qr); await pg("08-several"); await K.tap(/^(Book Now|Edit)$/i); await pg("09-several-sheet"); for (let i = 0; i < 6 && read().nav().length !== 5; i++) { if (box()) await press(box().buttons.find((b) => /^(exit|yes)$/i.test(b.label)) || box().buttons[0], 1200); else await d.goBack(); await d.rest(700); } });
    await L.do("cart", async () => { await d.goTab(4); await pg("10-cart"); const c = (await d.cartBrands()).flatMap((x) => x.rows).find((x) => x.options > 0); if (c) { await d.openCategory(c); await pg("11-cart-list"); } await d.toTabs(); });
    await L.do("reports", async () => { await d.goTab(3); await pg("12-reports"); for (const n of ["Brand Report", "Size Wise Report At Category", "Target VS Booking Report"]) { try { await L.report(n); await pg(`13-${n}`); } catch (e) { say(`${n}: ${short(e.message)}`); } } await d.toTabs(); });
    await L.do("menu and retailers", async () => { await d.openMenu(); await pg("14-menu"); await d.toTabs(); await d.openRetailers(); await pg("15-retailers"); await d.toTabs(); });
    await L.do("signature", async () => { const no = await K.sign(); await pg("16-signature"); const s = read(), c = s.btn(/^Clear$/), b = s.btn(/^Submit$/); tell(`signature: ${no || "drawn"}, Clear ${at(c)}, Submit ${at(b)}`); await d.toTabs(); });
    await L.do("submit", async () => { const r = await d.confirmOrder(() => {}); await pg("17-submitted", 1500); tell(`submitted in ${r?.seconds}s, Logout ${at(read().btn(/^Logout$/i))}`); await d.logoutAfterSubmit(); await pg("18-after-logout", 2500); const bad = await L.portal(code, M); tell("portal: " + (bad || "right")); });
    return out.join(" || ").slice(0, 3600);
  };
  // the signature field: where does it take ink, and what happens when somebody signs only in its lowest part?
  L.ink = async (code) => {
    const M = {}, out = [], tell = (t) => { out.push(t); say("  " + t); }, pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 161 }); await L.do(`login of ${code}`, () => L.start(code)); await L.book(pool[0], { [pool[0].sizes[0]]: 1 }, null, M);
    const clear = async () => { await press(read().btn(/^Clear$/), 900); }, W = frame.contentWindow.innerWidth;
    await L.do("signature field", async () => {
      await K.sign(); await L.pic("ink0-normal"); const c = read().btn(/^Clear$/), H = frame.contentWindow.innerHeight, top = Math.round(H * 0.12), low = c.y - 14; tell(`screen ${W}x${H}, Clear and Submit at ${c.y}, the field ends at about ${low}`); await clear();
      for (let i = 0; i < 6; i++) { const x = W * (0.14 + i * 0.14); await T.stroke(x, top, x, low); await zz(350); } await zz(900); await L.pic("ink1-top-to-bottom"); await clear();
      for (let i = 0; i < 5; i++) await T.stroke(W * 0.2, H * (0.66 + i * 0.045), W * 0.8, H * (0.66 + i * 0.045)); await zz(900); await L.pic("ink2-lines-66-to-84-percent"); await clear();
      const y = low - H * 0.1; await T.stroke(W * 0.25, y, W * 0.5, y + H * 0.06); await T.stroke(W * 0.5, y + H * 0.06, W * 0.75, y); await zz(900); await L.pic("ink3-signed-at-the-bottom"); q().press(read().btn(/^Submit$/).id); await zz(2500); const b = box(); await L.pic("ink4-submit"); tell(`signed only at the bottom, Submit: ${b ? `"${short(b.text, 90)}"` : L.scr(140)}`); if (b) await d.dismiss();
    });
    return out.join(" || ");
  };
  // how big the photos are that the catalogue loads (pixels, and the memory one of them takes when it is drawn)
  L.photoSizes = async (code, { brands = ["Womens", "Mens"], n = 30 } = {}) => {
    const all = await S.catalogueFor(code), out = [], size = (u) => new Promise((ok) => { if (!u) return ok(null); const i = new Image(); i.onload = () => ok([i.naturalWidth, i.naturalHeight]); i.onerror = () => ok(null); i.src = u; setTimeout(() => ok(null), 20000); });
    for (const b of brands) { const l = all.filter((p) => p.Brand === b), pick = Array.from({ length: Math.min(n, l.length) }, (_, i) => l[Math.floor(i * l.length / Math.min(n, l.length))]); if (pick[0]) say(`${b}: photo ${String(pick[0].ImageUrl).split("?")[0]} · small one ${String(pick[0].ImageThumbNail).split("?")[0]}`); for (const [name, k] of [["photo", "ImageUrl"], ["small one", "ImageThumbNail"]]) { const z = (await Promise.all(pick.map((p) => size(p[k])))).filter(Boolean), mb = z.map(([w, h]) => w * h * 4 / 1048576).sort((a, c) => a - c); const kb = []; if (window.qBytes) for (const p of pick.slice(0, 20)) { const v = await window.qBytes(p[k]); if (v) kb.push(v / 1024); } kb.sort((a, c) => a - c); const row = `${b}, ${name}: ${kb.length ? `file middle ${Math.round(kb[Math.floor(kb.length / 2)])} KB, biggest ${Math.round(kb[kb.length - 1])} KB · ` : ""}${z.length} of ${pick.length} loaded, ${mb.length ? `middle ${mb[Math.floor(mb.length / 2)].toFixed(1)} MB each, biggest ${mb[mb.length - 1].toFixed(1)} MB` : ""} · ${[...new Set(z.map((x) => x.join("x")))].slice(0, 8).join(", ")}`; out.push(row); say("  " + row); } }
    return out.join(" || ");
  };
  // the catalogue as a retailer looks through it: swipes, a look, now and then a product is opened and closed again, at the end of a brand
  // the next one. Until the app closes or the time is over; then once more from the start. look = ms between two swipes
  L.browse = async (code, { list = ["Womens", "Mens"], minutes = 6, look = 450, every = 8, tries = 3, brands = 0 } = {}) => {
    const out = []; let M = {}; const pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 171 }); await L.do(`login of ${code}`, () => L.start(code)); for (const c of pool.slice(0, 3)) await L.book(c, { [c.sizes[0]]: 2 }, null, M).catch(() => {});
    for (let t = 1; t <= tries; t++) {
      let swipes = 0, opened = 0, top = 0, where = "", at = 0, over = false; const t0 = Date.now(), min = () => ((Date.now() - t0) / 60000).toFixed(1), peaks = []; T.fell = null;
      (async () => { while (!over) { const m = T.mem; if (m) { if (m.used > top) top = m.used; const l = peaks[peaks.length - 1]; if (!l || m.used > l[1] + 250 || m.used < l[1] - 250) peaks.push([min(), m.used, m.free]); } await zz(400); } })();
      const r = await L.do(`try ${t}: looking through the catalogue`, async () => {
        for (let k = 0; !brands || k < brands; k++) {
          const b = list[k % list.length]; where = b; await d.toTabs(); await d.openBrandById(b); await zz(2000);
          for (let same = 0, last = -1; same < 4;) {
            stop(); if (T.fell) throw new Error("the app closed by itself"); if (Date.now() - t0 > minutes * 60000) return `${minutes} minutes over, ${swipes} swipes, ${opened} products opened`;
            await T.stroke(210, T.H * 0.82, 200, T.H * 0.25); await zz(look); const g = d.gridOf(read()); if (!g) { await d.goBack(); await zz(600); if (!d.gridOf(read())) break; continue; } if (g.last === last) { same++; await zz(900); } else same = 0; last = g.last; at = g.last + 1; swipes++;
            if (swipes % 15 === 0) say(`${b}, ${swipes} swipes, product ${at} of ${g.count}, ${min()} min: ${L.mem()}`);
            if (every && swipes % every === 0) { const x = read().item(g.i, Math.min(g.last, g.first + 1)).filter((n) => n.kind === "button").sort((a, c) => c.w * c.h - a.w * a.h)[0]; if (x) { q().press(x.id); await d.soon(() => K.sheet(), 7000); await zz(1000); for (let j = 0; j < 4 && !d.gridOf(read()); j++) { await d.goBack(); await d.rest(450); } opened++; } }
          }
        }
        return `${brands} brands seen, ${swipes} swipes, ${opened} products opened`;
      });
      over = true; out.push(`try ${t}: ${r || `CLOSED BY ITSELF after ${min()} minutes, ${swipes} swipes, ${opened} products opened, in ${where} at product ${at}`}, highest ${top} MB`); say("BROWSE " + out[out.length - 1]); say("  memory (minute, MB used, MB free): " + peaks.map((x) => x.join("/")).join(" ").slice(0, 900));
      if (T.fell) T.fell = null; await zz(4000); const b = await L.cart(M, true).catch((e) => short(e.message)); say(`the cart afterwards: ${b || "complete"}`);
    }
    return out.join(" || ");
  };
  // the app is closed while the products are loading after LOGIN (a slow wifi, somebody thinks that it hangs), then opened again. What can
  // he do then, and how does he get out of it? He has an order already (4 options), so his cart has to come back too
  L.loginCut = async ({ waits = [2500, 7000] } = {}) => {
    const code = await L.make("Closed At Login"), pool = await L.pool(code, { brands: /^(mens|womens)$/i, seed: 181 }), M = {}, r = L.dice(181), out = [], tell = (t) => { out.push(t); say("CUT " + t); }; let k = 0;
    await L.do(`login of ${code}`, () => L.start(code)); for (let i = 0; i < 4; i++) { const c = pool[k++]; await L.book(c, few(r, c.sizes), null, M); } await L.do("first order", () => L.finish(code, M));
    const look = async () => { await d.toTabs(); await d.goTab(0); await d.rest(1200); const home = L.scr(170), c = await d.cartTotals().catch(() => ({ options: "?", qty: "?" })); await d.toTabs(); q().press(read().nav()[1].id); await zz(2500); const n = read().nodes.filter((x) => x.kind === "button" && /options?$/i.test(x.label)).length; await d.goTab(0).catch(() => {}); return { home, cart: `${c.options} options, ${c.qty} pcs`, brands: n }; };
    const scan = async (c) => { await d.toTabs(); K.tags.show(c.qr); q().press(read().nav()[2].id); await d.soon(() => K.sheet() || box(), 15000); await d.rest(900); const t = K.sheet() ? `the booking sheet of ${K.sheet().code} opens` : box() ? `"${short(box().text, 80)}"` : L.scr(120); if (box()) await d.dismiss(); await d.toTabs(); return t; };
    for (const w of waits) await L.do(`closed ${w} ms after LOGIN`, async () => {
      await d.load(); const pw = await K.pw(code), i = read().inputs().sort((a, b) => a.y - b.y); await d.rest(2500); q().setText(i[0].id, code); q().setText(i[1].id, pw); await d.rest(700); q().press(read().btn(/^log ?in$/i).id); await zz(w); const at = L.scr(80); await T.restart({ login: false }); T.fell = null; await zz(5000); await d.soon((s) => s.nav().length === 5 || d.loginPage(s) || s.has(/^Scan QR Code here$/i), 60000); await d.rest(3000);
      if (read().nav().length !== 5) return tell(`${w} ms (${at}): opens with ${L.scr(120)}`); const a = await look(); await L.pic(`cut-${w}-home`); q().press(read().nav()[1].id); await zz(2000); await L.pic(`cut-${w}-catalogue`); await d.goTab(0).catch(() => {}); tell(`${w} ms (${at}): opens with Home, cart ${a.cart} (his order: ${Object.keys(M).length} options, ${total(M)} pcs), ${a.brands} brands in the catalogue`); const s1 = await scan(pool[k]); await L.pic(`cut-${w}-scan`); tell(`a right tag is scanned: ${s1}`);
      if (a.brands) return "";
      found(`closed ${w} ms after LOGIN: the app opens as logged in, but without products (scan: ${s1}) and without his order`);
      await L.do("closed and opened once more", async () => { await L.swipe(); const x = await look(); tell(`closed and opened once more: ${x.brands} brands, cart ${x.cart}`); });
      await L.do("Refresh", async () => { await K.menu(/^Refresh$/i); await zz(2500); for (let j = 0; j < 200; j++) { const s = read(); if (s.nav().length === 5 && !T.net && !s.dialog()) break; if (box()) { tell(`Refresh says "${short(box().text, 80)}"`); await d.dismiss(); } await zz(500); } await d.rest(2500); const x = await look(); tell(`after Menu > Refresh: ${x.brands} brands, cart ${x.cart}`); });
      const c = pool[k++], N = {}; await L.do("book one option and submit", async () => { await L.book(c, { [c.sizes[0]]: 3 }, null, N); const n = await d.cartTotals(); await d.toTabs(); tell(`one more option booked: cart ${n.options} options, ${n.qty} pcs`); await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); await zz(4000); Object.assign(M, N); const bad = await L.portal(code, M); tell(`submitted: the portal ${bad ? "is different: " + bad : `has all ${Object.keys(M).length} options, ${total(M)} pcs`}`); });
      return "";
    });
    await L.do("the next login", async () => { await L.next(code); const b = await L.cart(M, true); tell(`the next login: ${b || "his whole order is in the cart"}`); }); return out.join(" || ").slice(0, 3600);
  };
  return `lab ready: ${tab ? "tablet " + T.info?.model : "web build"}`;
})()
