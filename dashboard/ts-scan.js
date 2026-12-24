// lab: a QR scan in the web build. The scanner plugin has no web part, so the app's own "scan" gets its answer from here (this browser only)
const W = window.W, d = W.d, T = () => W.T, zz = W.zz;
const SCAN = /(case 0:)(s=3\nreturn A\.d\(A\.\w+\(\),\$async\$\w+\)\ncase 3:q=b\.b\ns=1\nbreak)/;
const SCAN1 = /(case 0:)(p=4\ns=7\nreturn A\.d\(A\.\w+\(\),\$async\$\w+\)\ncase 7:n=b\nm=n\.b\nq=m)/, ASK = '$1if(globalThis.__qr){q=globalThis.__qr.length?globalThis.__qr.shift():"";s=1;break}$2';
W.scanReady = async () => { if (W.mainUrl) return; const t = await (await fetch("/app/main.dart.js")).text(); if (!SCAN.test(t) || !SCAN1.test(t)) throw new Error("the app's scan was not found"); const OS = /throw A\.\w+\(A\.\w+\("Platform\._operatingSystem"\)\)/g; W.osHits = (t.match(OS) || []).length; W.mainUrl = URL.createObjectURL(new Blob([t.replace(OS, 'return "android"').replace(SCAN, ASK).replace(SCAN1, ASK)], { type: "text/javascript" })); };
W.scanOn = async () => {
  await W.scanReady(); const b = W.frame.__qBoot; if (b && b.__scan) return;
  const n = (w) => { if (b) b(w); w.__qr = []; W.errs = []; w.addEventListener("error", (e) => { const x = e.error; W.errs.push(new Date().toTimeString().slice(0, 8) + " " + String(e.message).slice(0, 80) + " | " + String(x && (x.dartException || x)).slice(0, 260) + " | " + String(x && x.stack || "").split("\n").slice(0, 5).map((y) => y.trim().replace(/\(?blob:\S+/, "")).join(" < ").slice(0, 300)); }); const D = Object.getOwnPropertyDescriptor(w.HTMLScriptElement.prototype, "src"); Object.defineProperty(w.HTMLScriptElement.prototype, "src", { configurable: true, get() { return D.get.call(this); }, set(v) { D.set.call(this, /main\.dart\.js/.test(String(v)) ? W.mainUrl : v); } }); };
  n.__scan = true; W.frame.__qBoot = n;
};
const win = () => W.frame.contentWindow, rd = () => d.read();
const MULTI = { config: { Enable_Multiple_Product_Scanning: true } };
// one tag with the middle button
W.scan1 = async (code) => { await d.toTabs(); await d.goTab(0); await d.rest(700); win().__qr = [code]; const n = rd().nav(); await T().press(n[2], 1800); await d.rest(900); const g = rd().dialog(); return g ? "dialog: " + g.text : "[" + (rd().route.kind || "") + "] " + rd().texts().join(" | ").slice(0, 220); };
// several tags one after the other; keep = stay on the page
W.multi = async (codes) => {
  const said = []; await d.toTabs(); await d.goTab(0); await d.rest(900); win().__qr = codes.slice();
  await T().tap(/Multiple QR/i); await d.until((s) => s.btn(/SCAN PRODUCTS/i), 8000, "the multi scan page"); await T().tap(/SCAN PRODUCTS/i);
  for (let i = 0; i < codes.length; i++) { const g = await d.soon((s) => s.dialog(), 6000); if (!g) { said.push(`${codes[i]}: no question`); break; } said.push(`${codes[i]}: ${g.text.slice(0, 60)}`); if (/not found/i.test(g.text)) { await T().press(g.buttons[0], 900); break; } await T().press(g.buttons.find((b) => (i < codes.length - 1 ? /^yes$/i : /^no$/i).test(b.label)), 900); }
  await d.rest(800); return said.join(" · ");
};
W.rescan = async (code) => { win().__qr = [code]; await T().tap(/^Rescan$/i); const g = await d.soon((s) => s.dialog(), 6000); if (g) { const n = g.buttons.find((b) => /^(no|cancel)$/i.test(b.label)); await T().press(n || g.buttons[0], 900); } return g ? g.text.slice(0, 60) : "no question"; };
W.page = () => rd().texts().join(" | ").slice(0, 300);
// the sheet of all scanned options: sizes, sets, Add to cart
W.mtype = async (sizes, sets) => { const s = rd(), q = T().q(); for (const [k, v] of Object.entries(sizes)) { const i = rd().inputs().find((n) => new RegExp("^" + k + "$").test(String(n.label).trim())); if (!i) throw new Error("no size " + k + " (" + W.page() + ")"); q.setText(i.id, String(v)); await zz(250); } await d.rest(400); for (let k = 0; k < sets; k++) { const b = rd().nodes.filter((n) => n.kind === "button" && n.y > 200 && n.w < 60).sort((a, z) => a.y - z.y || z.x - a.x); const plus = W.plus(); await T().press(plus, 300); } return W.page(); };
W.plus = () => { const t = rd().nodes.find((n) => n.kind === "text" && /^\d+$/.test(n.label) && n.w < 40 && rd().nodes.some((b) => b.kind === "button" && Math.abs(b.y + b.h / 2 - n.y - n.h / 2) < 14 && b.x > n.x)); if (!t) throw new Error("no set count (" + W.page() + ")"); return rd().nodes.filter((b) => b.kind === "button" && Math.abs(b.y + b.h / 2 - t.y - t.h / 2) < 14 && b.x > t.x).sort((a, z) => a.x - z.x)[0]; };
const cart = async () => { await d.toTabs(); const c = await d.cartTotals(); const o = await d.cartOptionQtys(); await d.toTabs(); return `${c.options} opt ${c.qty} pcs (${o.map((x) => x.code + " " + x.qty).join(", ")})`; };
const mon = async (code) => { await T().open(code); const x = T().shown(); await d.toTabs(); return code + " " + JSON.stringify(x).slice(0, 160); };
const empty = async () => { if (T().E.kept("OrderItem")) { await d.removeOptions(0); await d.toTabs(); } };
Object.assign(W.H, {
  async scan_one() { const out = []; await W.scanOn(); await T().enter("26789"); for (const c of ["HTPLAIN-001", "HTPLAIN-001 ", "zzz", "", "HTPLAIN-0"]) { let r; try { r = await W.scan1(c); } catch (e) { r = "ERR " + e.message; } out.push(`"${c}" -> ${r}`); W.say(out[out.length - 1]); const g = rd().dialog(); if (g) await T().press(g.buttons[0], 700); await d.toTabs(); } return out.join(" || "); },
  async ms_basic() { const out = []; await W.scanOn(); await T().enter("26789", MULTI); await empty(); out.push(await W.multi(["HTPLAIN-001", "HTPLAIN-002"])); W.say(out[0]); out.push(W.page()); W.say(out[1]); await T().tap(/^Book Now$/i); await d.rest(900); out.push("sheet: " + W.page()); W.say(out[2]); out.push(await W.mtype({ S: 2, M: 1 }, 1)); W.say(out[3]); await T().tap(/^Add to cart$/i); await d.rest(900); out.push("list: " + W.page()); W.say(out[4]); await T().tap(/^Save$/); await d.rest(1500); out.push("cart " + await cart()); W.say(out[5]); out.push(await mon("HTPLAIN-001")); W.say(out[6]); return out.join(" || "); },
});

const S3 = { S: 3 }, both = { October: 1, November: 2 };
const step = (out) => (t) => { out.push(t); W.say(t); };
const list = () => W.page();
const book = async (o, z, m) => { const r = await T().book(o, z, m); await d.toTabs(); return r; };
const saveAll = async () => { await T().tap(/^Save$/); await d.rest(1500); const g = rd().dialog(); return g ? "dialog " + g.text.slice(0, 90) : "saved"; };
const sheetOf = async () => { await T().tap(/^(Book Now|Edit)$/i); await d.rest(1000); };
const add = async () => { await T().tap(/^Add to cart$/i); await d.rest(1000); const g = rd().dialog(); return g ? "dialog " + g.text.slice(0, 90) : "ok"; };
Object.assign(W.H, {
  // an option that is booked already is scanned with a new one
  async ms_booked() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789"); await empty(); await book("HTPLAIN-003", { S: 5, M: 5 }, both); say("before " + await cart()); say(await W.multi(["HTPLAIN-003", "HTPLAIN-002"])); say("list " + list()); await sheetOf(); say("sheet " + W.page()); await W.mtype({ L: 1 }, 1); say("typed " + W.page()); say("add " + await add()); say("list " + list()); say(await saveAll()); say("after " + await cart()); say(await mon("HTPLAIN-003")); return out.join(" || "); },
  // sizes typed, then one more tag is scanned
  async ms_rescan() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789"); await empty(); say(await W.multi(["HTPLAIN-001", "HTPLAIN-002"])); await sheetOf(); await W.mtype({ S: 2, M: 1 }, 1); say("add " + await add()); say("list " + list()); say("rescan " + await W.rescan("HTPLAIN-003")); say("list " + list()); await sheetOf(); say("sheet " + W.page()); await d.goBack(); await d.rest(800); say(await saveAll()); say("after " + await cart()); return out.join(" || "); },
  // minimum quantity 12
  async ms_min() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789"); await empty(); say(await W.multi(["HTMIN-001"])); await sheetOf(); await W.mtype({ L: 1 }, 1); say("add " + await add()); say(await saveAll()); say("after " + await cart()); return out.join(" || "); },
  // options with other sizes and other months
  async ms_mixed() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789"); await empty(); say(await W.multi(["HTPLAIN-001", "HTKIDS-001", "HTMONTH-002"])); await sheetOf(); say("sheet " + W.page()); await W.mtype({ S: 2 }, 1); say("add " + await add()); say("list " + list()); say(await saveAll()); say("after " + await cart()); return out.join(" || "); },
  // the same tag twice, an unknown tag in the middle, a scan that is cancelled
  async ms_odd() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789"); await empty(); say(await W.multi(["HTPLAIN-001", "zzz"])); say("list " + list()); say("again the same " + await W.rescan("HTPLAIN-001")); await d.rest(1500); say("list " + list()); say("cancel " + await W.rescan("")); say("list " + list()); await d.goBack(); await d.rest(900); const g = rd().dialog(); say("Back: " + (g ? g.text : "no question")); if (g) { await T().press(g.buttons.find((b) => /^no$/i.test(b.label)), 800); say("after No: " + list()); } return out.join(" || "); },
});

const RATE = async (o, g) => { await T().open(o); const n = (T().sheet()?.grades || []).find((x) => x.label === g); if (!n) throw new Error("no grade " + g); await T().press(n, 900); const r = await T().add(); await d.toTabs(); return r || "ok"; };
const off = (...codes) => ({ product: (p) => { if (codes.includes(p.Option)) p.Deactivated = true; } });
const cartText = async () => { await d.toTabs(); await d.goTab(4); await d.rest(900); const t = rd().texts().join(" | ").slice(0, 260); await d.goTab(0); await d.rest(500); return t; };
const press1 = async (code, wait = 2500) => { win().__qr = [code]; const n = rd().nav()[2]; if (!n) return "no scan button (" + W.page().slice(0, 80) + ")"; await T().press(n, wait); const left = win().__qr.length, g = rd().dialog(); return `${left ? "the button does not react" : "scanned"}${g ? ", " + g.text.slice(0, 60) : ""} [${W.page().slice(0, 60)}]`; };
Object.assign(W.H, {
  // an unknown code while the wifi hangs, then a right one
  async scan_hang() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789"); await d.toTabs(); await d.goTab(0); await d.rest(900); T().E.internet("silent"); say("wifi hangs, unknown code: " + await press1("zzz")); for (let i = 0; i < 3; i++) say(`right code (${i * 5 + 5} s): ` + await press1("HTPLAIN-001", 5000)); T().E.internet("on"); await d.rest(2500); say("internet back: " + W.page().slice(0, 100)); const g = rd().dialog(); if (g) await T().press(g.buttons[0], 800); say("right code: " + await press1("HTPLAIN-001")); return out.join(" || "); },
  async scan_off() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789"); await d.toTabs(); await d.goTab(0); await d.rest(900); T().E.internet("off"); say("no wifi, unknown code: " + await press1("zzz")); let g = rd().dialog(); if (g) await T().press(g.buttons[0], 800); say("right code: " + await press1("HTPLAIN-001")); T().E.internet("on"); return out.join(" || "); },
  // a tag of an option that is switched off
  async scan_deact() { const out = [], say = step(out); await W.scanOn(); for (const show of [false, true]) { await T().enter("26789", { config: { ShowProductDeactivation: show }, ...off("HTPLAIN-002") }); say(`show deactivated ${show}: single ` + await W.scan1("HTPLAIN-002")); let g = rd().dialog(); if (g) await T().press(g.buttons[0], 800); await d.toTabs(); say("several " + await W.multi(["HTPLAIN-001", "HTPLAIN-002"])); say("list " + list()); await sheetOf(); await W.mtype({ S: 2 }, 1); say("add " + await add()); say("list " + list()); say(await saveAll()); say("after " + await cart()); await empty(); } return out.join(" || "); },
  // rating: an option that has a grade is scanned with new ones
  async ms_rating() { const out = [], say = step(out); await W.scanOn(); await T().enter("13750"); await empty(); say("rate 001 A " + await RATE("HTPLAIN-001", "A")); say(await W.multi(["HTPLAIN-001", "HTPLAIN-002", "HTPLAIN-003"])); say("list " + list()); await sheetOf(); say("sheet " + W.page()); await T().tap(/^C$/); say("C: " + W.page().slice(0, 120)); say("add " + await add()); say("list " + list()); say(await saveAll()); say("cart " + await cartText()); return out.join(" || "); },
  // rating with limits: at most 2 options A
  async ms_limit() { const out = [], say = step(out); await W.scanOn(); await T().enter("13750", { config: { Capping_on_Grading: true, RattingPecentageList: [["A", 2], ["B", 9], ["C", 9], ["D", 9], ["E", 9], ["F", 9]].map(([Grade, Value], i) => ({ Grade, Value, Rating: Grade, Percentage: Value })) } }); say("login " + W.page().slice(0, 100)); let g = rd().dialog(); if (g) { await d.goBack(); await d.rest(600); } await empty(); say(await W.multi(["HTPLAIN-001", "HTPLAIN-002", "HTPLAIN-003"])); await sheetOf(); await T().tap(/^A$/); say("add " + await add()); say("list " + list()); say(await saveAll()); say("cart " + await cartText()); return out.join(" || "); },
  // RTB retailer
  async ms_rtb() { const out = [], say = step(out); await W.scanOn(); await T().enter("52716"); await empty(); say("home " + W.page().slice(0, 200)); say(await W.multi(["HTPRICE-001", "HTPRICE-002"])); say("list " + list()); await sheetOf(); say("sheet " + W.page()); await W.mtype({ S: 2, M: 1 }, 1); say("add " + await add()); say("list " + list()); say(await saveAll()); say("cart " + await cartText()); return out.join(" || "); },
  // 31 tags
  async ms_30() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789"); await empty(); const all = []; for (let i = 1; i <= 11; i++) all.push("HTPAGE-" + String(i).padStart(3, "0")); all.push("HTPAGE-012", "HTPLAIN-001", "HTPLAIN-002", "HTPLAIN-003", "HTCORE-001", "HTCORE-002", "HTCORE-003", "HTMUST-001", "HTMUST-002", "HTMIN-001", "HTMIN-002", "HTPROMO-001", "HTADSHOOT-001", "HTSIZES-001", "HTONE-001", "HTKIDS-001", "HTFREE-001", "HTMONTH-001", "HTMONTH-002", "HTQPS-001", "HTQPS-002"); say("tags " + all.length); const r = await W.multi(all); say(r.slice(-240)); say("list " + list()); return out.join(" || "); },
});

const w3 = (x) => Object.entries(x).map(([m, z]) => `${m}: ${T().list(z) || "-"}`).join(" · ");
const opCart = async () => { await d.toTabs(); const c = await d.cartTotals(); await d.toTabs(); return `${c.options} opt ${c.qty} pcs`; };
Object.assign(W.H, {
  async scan_look() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789", off("HTQPS-003")); for (const c of ["LOOKW1", "lookw2", "LOOKW10"]) { say(`${c}: ` + await W.scan1(c)); const g = rd().dialog(); if (g) await T().press(g.buttons[0], 800); await d.toTabs(); } say("in several: " + await W.multi(["LOOKW1"])); return out.join(" || "); },
  // Open Portal: one tag
  async op_scan() { const out = [], say = step(out); await W.scanOn(); await T().enter("18038", off("HTPLAIN-002")); say("home " + W.page().slice(0, 160)); for (const c of ["HTPLAIN-001", "HTPLAIN-001 ", "zzz", "", "HTPLAIN-002"]) { let r; try { r = await W.scan1(c); } catch (e) { r = "ERR " + e.message; } say(`"${c}" -> ${r}`); const g = rd().dialog(); if (g) await T().press(g.buttons[0], 700); await d.toTabs(); } return out.join(" || "); },
  // Open Portal: several tags, one of them booked
  async op_multi() { const out = [], say = step(out); await W.scanOn(); await T().enter("18038"); say("home " + W.page().slice(0, 160)); say("before " + await opCart()); say("HTPLAIN-001 " + w3(await T().opShown("HTPLAIN-001"))); await d.toTabs(); say(await W.multi(["HTPLAIN-001", "HTPLAIN-003"])); say("list " + list()); await sheetOf(); say("sheet " + W.page()); return out.join(" || "); },
});

Object.assign(W.H, {
  async op_multi2() { const out = [], say = step(out); await W.scanOn(); await T().enter("18038"); await T().opAdd("HTPLAIN-001", "October", { S: 2 }); await T().opAdd("HTPLAIN-001", "November", { M: 3 }); await d.toTabs(); say("before " + await opCart() + " · 001 " + w3(await T().opShown("HTPLAIN-001"))); await d.toTabs(); say(await W.multi(["HTPLAIN-001", "HTPLAIN-003"])); say("list " + list()); await sheetOf(); say("sheet " + W.page()); await W.mtype({ L: 4 }, 0); say("add " + await add()); say("list " + list()); say(await saveAll()); say("after " + await opCart() + " · 001 " + w3(await T().opShown("HTPLAIN-001"))); await d.toTabs(); say("003 " + w3(await T().opShown("HTPLAIN-003"))); return out.join(" || "); },
  // Open Portal: switched-off option (setting of the portal as it is), seen in search, on its page and by scan
  async op_off() { const out = [], say = step(out); await W.scanOn(); await T().enter("18038", off("HTPLAIN-002")); say("calls " + T().E.calls.map((c) => c.path.split("/").slice(-2).join("/")).filter((x, i, a) => a.indexOf(x) === i).join(", ").slice(0, 300)); return out.join(" || "); },
});

Object.assign(W.H, {
  // main app: booked by several tags, deleted in the cart, scanned again
  async ms_deleted() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789"); await empty(); say(await W.multi(["HTPLAIN-001", "HTPLAIN-002"])); await sheetOf(); await W.mtype({ S: 2, M: 1 }, 1); say("add " + await add()); say(await saveAll()); say("after " + await cart()); await empty(); say("all deleted: " + await cart().catch((e) => "empty cart")); say("again " + await W.multi(["HTPLAIN-001"])); say("list " + list()); await sheetOf(); say("sheet " + W.page()); await d.goBack(); await d.toTabs(); const g = rd().dialog(); if (g) { await T().press(g.buttons.find((b) => /exit|yes/i.test(b.label)) || g.buttons[0], 900); } say("one tag: " + await W.scan1("HTPLAIN-001")); return out.join(" || "); },
  // tile tapped on the scan page: one option gets its own numbers, then Edit for all
  async ms_tile() { const out = [], say = step(out); await W.scanOn(); await T().enter("26789"); await empty(); say(await W.multi(["HTPLAIN-001", "HTPLAIN-002", "HTPLAIN-003"])); const t = rd().nodes.find((n) => n.kind === "text" && n.label.trim() === "HTPLAIN-002"); await T().hold(t.x + 10, t.y - 60, 60); await d.rest(1200); say("tile: " + W.page()); await T().type({ S: 5 }); await T().months({ October: 1, November: 1 }); say("add " + (await T().add() || "ok")); await d.rest(900); say("list " + list()); say(await saveAll()); say("after " + await cart()); return out.join(" || "); },
});

Object.assign(W.H, {
  // Rating retailer, the settings of the portal as they are: the tag of a switched-off option
  async scan_rate_off() { const out = [], say = step(out); await W.scanOn(); await T().enter("13750", off("HTPLAIN-002")); say("one tag: " + await W.scan1("HTPLAIN-002")); return out.join(" || "); },
});
