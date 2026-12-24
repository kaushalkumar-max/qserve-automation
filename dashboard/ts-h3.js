// lab: fourth round. The app has a mode of its own for some portals (setting "appType" on the phone); here it is set on this phone only
const W = window.W, d = W.d, T = () => W.T, zz = W.zz, rd = () => d.read();
const { step, cart, empty, page } = W.h2;
W.modeNow = null; W.mode = (m) => { W.modeNow = m || null; return m || "normal"; };
const enter = async (...a) => { const E = T().E; if (!E.wipe0) { E.wipe0 = E.wipe; E.wipe = () => { E.wipe0(); if (W.modeNow) E.prefs.set("flutter.appType", JSON.stringify(W.modeNow)); }; } return T().enter(...a); };
W.nodes = (f = () => true) => rd().nodes.filter(f).map((n) => `${n.kind[0]}:${String(n.label || n.icon || n.value || "").slice(0, 26)}@${Math.round(n.x)},${Math.round(n.y)}`).join(" ");
W.all = (n = 900) => rd().texts().join(" | ").slice(0, n);
const see = async (code) => { await d.toTabs(); await d.openOption(code); await d.rest(2500); return W.all(700); };
Object.assign(W.H, {
  // what the booking sheet looks like in this mode
  async mode_sheet() { const out = [], say = step(out); await enter(W.who || "26789"); say("mode " + T().E.prefs.get("flutter.appType")); say("sheet " + (await see("HTPLAIN-001"))); say("nodes " + W.nodes((n) => n.kind !== "text").slice(0, 500)); return out.join(" || "); },
});
const near = (t, re, dy = 26) => rd().nodes.find((n) => n.kind === "button" && re.test(String(n.label)) && Math.abs(n.y + n.h / 2 - t.y - t.h / 2) < dy);
const monthText = (m) => rd().nodes.find((n) => n.kind === "text" && n.label.trim() === m);
const boxOf = (z) => rd().inputs().find((n) => String(n.label).trim() === z);
const put = async (o) => { for (const [z, v] of Object.entries(o)) { const b = boxOf(z); if (!b) { W.say("no box " + z); continue; } W.T.q().setText(b.id, String(v)); await zz(500); } await d.rest(500); };
const seen = () => rd().inputs().map((n) => `${String(n.label).trim()}=${n.value || "-"}`).join(" ");
const save1 = async (m) => { const t = monthText(m); if (!t) return "no month " + m; const b = near(t, /^Save$/); if (!b) return `no Save at ${m}`; await T().press(b, 1200); return near(monthText(m) || t, /^Saved$/) ? "Saved" : "Save pressed"; };
Object.assign(W, { put, seen, save1, near, monthText });
const ONE = { October: 1 };
Object.assign(W.H, {
  // Edit Size in the size report, then the same option booked another way, then the normal sheet
  async cache_after() {
    const out = [], say = step(out); await enter("26789"); await empty(); await T().book("HTPLAIN-001", { S: 1, M: 1 }, ONE); say("booked " + await cart());
    const r = await T().editSize("S", "HTPLAIN-001", "5"); say("Edit Size S 5: " + JSON.stringify(r) + " " + await cart());
    await T().pick("HTPLAIN-001"); await T().several("S", 2, 1); say("several at once S 2: " + page(120)); say("cart " + await cart());
    await T().open("HTPLAIN-001"); say("sheet " + JSON.stringify(T().shown())); await d.goBack(); await d.toTabs(); say("cart after Back " + await cart()); await T().open("HTPLAIN-001"); say("sheet 2nd time " + JSON.stringify(T().shown())); const a = await T().add(); say(`Add to cart (${a || "ok"}) -> ` + await cart()); return out.join(" || ");
  },
  async cache_add() {
    const out = [], say = step(out); await enter("26789"); await empty(); await T().book("HTPLAIN-001", { S: 1, M: 1 }, ONE); await T().editSize("S", "HTPLAIN-001", "5"); say("after Edit Size " + await cart());
    await T().pick("HTPLAIN-001"); await T().several("S", 2, 1); say("several at once S 2: " + await cart()); await T().open("HTPLAIN-001"); say("sheet " + JSON.stringify(T().shown())); const a = await T().add(); say(`Add to cart (${a || "ok"}) -> ` + await cart()); return out.join(" || ");
  },
  // the mode with "Save" at every month
  async save_clear() {
    const out = [], say = step(out); await enter("26789"); await empty(); await d.openOption("HTPLAIN-001"); await d.rest(2500); say("sheet " + W.all(260)); await put({ S: 2 }); say("typed " + seen() + " · October " + await save1("October")); await d.toTabs(); say("cart " + await cart());
    await d.openOption("HTPLAIN-001"); await d.rest(2500); say("again " + seen()); await put({ S: "" }); say("S emptied: " + W.all(260)); await d.toTabs(); say("cart " + await cart()); await d.openOption("HTPLAIN-001"); await d.rest(2500); say("third time " + W.all(200)); await d.toTabs(); return out.join(" || ");
  },
  async save_remark() {
    const out = [], say = step(out); await enter("26789"); await empty(); await d.openOption("HTPLAIN-001"); await d.rest(2500); await put({ S: 2 }); await save1("October"); await T().remark("please send early"); await d.rest(800); say("after the remark " + W.all(260));
    const t = rd().nodes.find((n) => n.kind === "text" && n.label.trim() === "S2"), b = t && rd().nodes.filter((n) => n.kind === "button" && n.x < t.x && Math.abs(n.y + n.h / 2 - t.y - t.h / 2) < 30).sort((x, y) => y.x - x.x)[0]; if (b) await T().press(b, 1200); say("S2 " + (b ? `pressed @${Math.round(b.x)}` : "not found")); say("remark now: " + await T().remark(null)); await d.toTabs(); return out.join(" || ");
  },
  async save_cache() {
    const out = [], say = step(out); await enter("26789"); await empty(); await d.openOption("HTPLAIN-001"); await d.rest(2500); await put({ S: 5 }); await save1("October"); await d.toTabs(); say("booked " + await cart());
    await T().pick("HTPLAIN-001"); await T().several("S", 2, 1); say("several at once S 2: " + await cart()); await d.openOption("HTPLAIN-001"); await d.rest(2500); say("sheet " + seen() + " | " + W.all(200)); await put({ M: 1 }); await d.toTabs(); say("M 1 typed -> " + await cart()); return out.join(" || ");
  },
  // typed, not saved, then opened again
  async save_typed() {
    const out = [], say = step(out); await enter("26789"); await empty(); await d.openOption("HTPLAIN-002"); await d.rest(2500); await put({ S: 4 }); await d.toTabs(); say("typed S 4, Back: " + await cart()); await d.openOption("HTPLAIN-002"); await d.rest(2500); say("again " + seen() + " | " + W.all(200)); await d.toTabs(); return out.join(" || ");
  },
});
Object.assign(W.H, {
  // Edit Size, then the same option scanned with "Scan Multiple QR Code" (its sheet is never opened in between)
  async cache_scan() {
    const out = [], say = step(out); await W.scanOn(); await enter("26789", { config: { Enable_Multiple_Product_Scanning: true } }); await empty(); await T().book("HTPLAIN-001", { S: 1, M: 1 }, ONE); await T().editSize("S", "HTPLAIN-001", "5"); say("after Edit Size " + await cart());
    say(await W.multi(["HTPLAIN-001"])); await T().tap(/^(Book Now|Edit)$/i); await d.rest(1000); await W.mtype({ S: 2 }, 1); await T().tap(/^Add to cart$/i); await d.rest(1000); say("list " + page(200)); await T().tap(/^Save$/); await d.rest(1500); say("scanned, S 2: " + await cart());
    await T().open("HTPLAIN-001"); say("sheet " + JSON.stringify(T().shown())); const a = await T().add(); say(`Add to cart (${a || "ok"}) -> ` + await cart()); return out.join(" || ");
  },
});

Object.assign(W.H, {
  // emptied in the sheet, then the app is closed and opened, then submitted
  async save_clear2() {
    const out = [], say = step(out); await enter("26789"); await empty(); await d.openOption("HTPLAIN-001"); await d.rest(2500); await put({ S: 2 }); await save1("October"); await d.toTabs(); say("booked " + await cart());
    await d.openOption("HTPLAIN-001"); await d.rest(2500); await put({ S: "" }); say("emptied: " + seen()); await d.toTabs(); await T().E.close(); await zz(800); await T().E.open(); T().listen(); await d.until((s) => s.nav().length === 5, 60000, "the app"); await d.rest(3000);
    say("opened again: cart " + await cart()); await d.openOption("HTPLAIN-001"); await d.rest(2500); say("sheet " + seen() + " | " + W.all(200)); await d.toTabs(); return out.join(" || ");
  },
  // the mode that saves when the sheet is closed
  async close_save() {
    const out = [], say = step(out); await enter("26789"); await empty(); await d.openOption("HTPLAIN-001"); await d.rest(2500); await put({ S: 2 }); await d.toTabs(); say("S 2 typed, Back: " + await cart());
    await d.openOption("HTPLAIN-001"); await d.rest(2500); say("again " + seen()); await d.toTabs(); say("only looked: " + await cart()); await d.openOption("HTPLAIN-001"); await d.rest(2500); await put({ S: "" }); await d.toTabs(); say("emptied: " + await cart());
    await d.openOption("HTPLAIN-002"); await d.rest(2500); await put({ S: 1 }); await T().remark("note"); await d.toTabs(); say("002 with a remark: " + await cart()); await T().pick("HTPLAIN-003"); say("several: " + W.all(200)); await T().several("S", 2, 3); say("003 several at once S 2 x 3 sets: " + await cart()); await d.openOption("HTPLAIN-003"); await d.rest(2500); say("looked at: " + seen()); await d.toTabs(); say("after looking: " + await cart()); return out.join(" || ");
  },
});
// choosing several options when the mode has a booking sheet of its own
const pick2 = async (first, ...more) => {
  await d.toTabs(); await d.openOption(first); await d.rest(2500); await d.goBack(); await d.until((s) => s.text(/Options? \(Tap to book\)/i) && !s.btn(/^Double Digit$/i), 8000, "the product's page"); await d.rest(1200);
  const ticks = () => rd().nodes.filter((n) => n.checked != null), t = rd().nodes.find((n) => n.kind === "text" && n.label.trim() === first && n.y > 150 && n.h < 24);
  for (const dy of [12, 95, 30, 75, 50]) { if (ticks().length) break; await T().hold(t.x + t.w / 2, t.y - dy, 1500); if (ticks().length) W.say("held " + dy + " points above the code"); }
  for (const c of more) { const it = d.optionItems(rd()).find((x) => x.code === c); await T().press(it.btn, 600); }
  await T().tap(/^OK$/); await d.until((s) => s.has(/Products? Selected/i) && s.inputs().length, 10000, "the sheet for several options"); await d.rest(900);
};
W.pick2 = pick2;
Object.assign(W.H, {
  async save_cache2() {
    const out = [], say = step(out); await enter("26789"); await empty(); await d.openOption("HTPLAIN-001"); await d.rest(2500); await put({ S: 5 }); await save1("October"); await d.toTabs(); say("booked " + await cart());
    await pick2("HTPLAIN-001"); await T().several("S", 2, 1); say("several at once S 2: " + await cart()); await d.openOption("HTPLAIN-001"); await d.rest(2500); say("sheet " + seen()); await put({ M: 1 }); await d.toTabs(); say("M 1 typed -> " + await cart()); return out.join(" || ");
  },
  async close_sets() {
    const out = [], say = step(out); await enter("26789"); await empty(); for (const o of ["HTMONTH-002", "HTPLAIN-003"]) { await pick2(o); const z = rd().inputs()[0]; await T().several(String(z.label).trim(), 2, 3); say(`${o} several at once 2 x 3 sets: ` + await cart()); await d.openOption(o); await d.rest(2500); say("looked at: " + seen() + " | " + W.all(200)); await d.toTabs(); say("after looking: " + await cart()); } return out.join(" || ");
  },
  // the mode where a scan asks which colours: one of them is on the list already
  async pick_colours() {
    const out = [], say = step(out); await W.scanOn(); await enter("26789", { config: { Enable_Multiple_Product_Scanning: true } }); await empty(); await d.toTabs(); await d.goTab(0); await d.rest(900); W.frame.contentWindow.__qr = ["HTPLAIN-001"]; await T().tap(/Multiple QR/i); await d.until((s) => s.btn(/SCAN PRODUCTS/i), 8000, "the multi scan page"); await T().tap(/SCAN PRODUCTS/i); await d.rest(2500); say("after the scan: " + W.all(300));
    const tapCode = async (c) => { const t = rd().nodes.find((n) => n.label && String(n.label).includes(c)); if (!t) return say("no " + c); await T().press(rd().nodes.filter((n) => n.kind === "button" && Math.abs(n.x + n.w / 2 - t.x - t.w / 2) < 60 && n.y <= t.y + 5 && n.y + n.h >= t.y - 5)[0] || t, 700); };
    await tapCode("HTPLAIN-001"); await T().tap(/^Confirm$/i); await d.rest(1500); say("001 confirmed: " + W.all(250)); let g = rd().dialog(); if (g) await T().press(g.buttons.find((b) => /^no$/i.test(b.label)) || g.buttons[0], 900); say("list " + W.all(200));
    W.frame.contentWindow.__qr = ["HTPLAIN-002"]; await T().tap(/^Rescan$/i); await d.rest(2500); for (const c of ["HTPLAIN-001", "HTPLAIN-002", "HTPLAIN-003"]) await tapCode(c); await T().tap(/^Confirm$/i); await d.rest(2000); say("all three confirmed: " + W.all(300)); g = rd().dialog(); if (g) await T().press(g.buttons.find((b) => /^no$/i.test(b.label)) || g.buttons[0], 900); say("list " + W.all(300)); return out.join(" || ");
  },
});

Object.assign(W.H, {
  // where can the picture of an option be tapped?
  async tile_taps() {
    const out = [], say = step(out); await enter("26789"); await empty(); await d.openOption("HTPLAIN-001"); await d.rest(2500); await d.goBack(); await d.rest(1500);
    for (const dy of [10, 25, 40, 55, 70, 85, 100]) { const t = rd().nodes.find((n) => n.kind === "text" && n.label.trim() === "HTPLAIN-002" && n.y > 150 && n.h < 24); if (!t) { say("no tile"); break; } const y = t.y - dy; await T().hold(t.x + t.w / 2, y, 60); await d.rest(1500); const on = !!rd().btn(/^Double Digit$/i); say(`${dy} above the code: ${on ? "sheet" : "nothing"}`); if (on) { await d.goBack(); await d.rest(1000); } } say(W.all(200)); return out.join(" || ");
  },
});
Object.assign(W.H, {
  // RTB in two months: sheet, cart, Home, reports, portal
  async rtb_months() {
    const out = [], say = step(out); await enter(W.who || "52716"); await empty(); await T().rtbTable("Core Shirts"); await T().open("HTPLAIN-001"); await T().press(T().sheet().grades.find((x) => x.label === "A"), 1200); say("A tapped: " + JSON.stringify(T().shown()));
    await T().months({ October: 1, November: 1 }); say("two months: " + JSON.stringify(T().shown())); const a = await T().add(); say("Add to cart " + (a || "ok")); await d.toTabs(); await d.goTab(4); await d.rest(1200); say("cart page " + W.all(300)); await d.goTab(0); await d.rest(1200); say("Home " + W.all(260));
    await T().report("Brand Report").catch((e) => say("report " + e.message.slice(0, 80))); await d.rest(800); say("Brand Report " + W.all(260)); await d.toTabs(); return out.join(" || ");
  },
  // RTB: booked only in the second month, opened again, saved again
  async rtb_second() {
    const out = [], say = step(out), s = () => JSON.stringify(T().shown()); await enter("52716"); await empty(); await T().rtbTable("Core Shirts"); await T().open("HTPLAIN-001"); say("fresh sheet " + s()); await T().press(T().sheet().grades.find((x) => x.label === "A"), 1200); await T().months({ November: 1 }); say("A, only November: " + s()); let a = await T().add(); say("Add to cart " + (a || "ok") + " -> " + await cart());
    await T().open("HTPLAIN-001"); say("opened again " + s()); a = await T().add(); say("Add to cart " + (a || "ok") + " -> " + await cart()); return out.join(" || ");
  },
  // RTB: a number changed by hand, opened again
  async rtb_hand() {
    const out = [], say = step(out), s = () => JSON.stringify(T().shown()); await enter("52716"); await empty(); await T().rtbTable("Core Shirts"); await T().open("HTPLAIN-001"); await T().press(T().sheet().grades.find((x) => x.label === "A"), 1200); await T().months({ October: 1 }); await T().type({ S: 9 }, true); say("A, S 9 by hand: " + s()); let a = await T().add(); say("Add to cart " + (a || "ok") + " -> " + await cart());
    await T().open("HTPLAIN-001"); say("opened again " + s()); a = await T().add(); say("Add to cart " + (a || "ok") + " -> " + await cart()); return out.join(" || ");
  },
});
Object.assign(W.H, {
  // Edit Size, then "several at once" from the catalogue: the option's sheet is never opened in between
  async cache_catalog() {
    const out = [], say = step(out); await enter("26789"); await empty(); await T().book("HTPLAIN-001", { S: 1, M: 1 }, ONE); await T().editSize("S", "HTPLAIN-001", "5"); say("after Edit Size " + await cart());
    await d.openBrandById("Hunt Test"); await d.rest(1500); const found = await T().brandSearch("HT PLAIN SHIRT"); const hit = await d.tile(0, null); say(`brand search ${found}, tile ${String(hit.label).slice(0, 60)}`); await T().press(hit.n, 2500); say("page " + W.all(120)); if (rd().btn(/^Double Digit$/i)) say("the sheet is open");
    const ticks = () => rd().nodes.filter((n) => n.checked != null), t = rd().nodes.find((n) => n.kind === "text" && n.label.trim() === "HTPLAIN-001" && n.y > 150 && n.h < 24); for (const dy of [12, 50, 90]) { if (ticks().length) break; await T().hold(t.x + t.w / 2, t.y - dy, 1500); }
    await T().tap(/^OK$/); await d.until((s) => s.has(/Products? Selected/i) && s.inputs().length, 10000, "the sheet for several options"); await d.rest(900); await T().several("S", 2, 1); say("several at once S 2: " + await cart()); await T().open("HTPLAIN-001"); say("sheet " + JSON.stringify(T().shown())); return out.join(" || ");
  },
  async nocart_typed() { const out = [], say = step(out); await enter("26789"); await empty(); await d.openOption("HTPLAIN-001"); await d.rest(2500); await put({ S: 4 }); say("typed " + seen()); await d.toTabs(); say("Back: " + await cart()); await d.openOption("HTPLAIN-001"); await d.rest(2500); say("again " + seen()); await d.toTabs(); return out.join(" || "); },
  async emptied_submit() {
    const out = [], say = step(out), code = await W.make("Booking", "Claude Hunt Emptied"); say("retailer " + code); await enter(code); for (const o of ["HTPLAIN-001", "HTPLAIN-002"]) { await d.openOption(o); await d.rest(2500); await put({ S: 2 }); await save1("October"); await d.toTabs(); } say("booked " + await cart());
    await d.openOption("HTPLAIN-001"); await d.rest(2500); await put({ S: "" }); await d.toTabs(); say("001 emptied: " + await cart()); await d.confirmOrder(() => {}); await zz(3000); const x = await W.live(code); say("Live Orders " + JSON.stringify({ q: x.quantity, o: x.options }).slice(0, 200)); return out.join(" || ");
  },
});
Object.assign(W.H, {
  // takes the options of a random test out of an opened order again and submits
  async op_restore() {
    const out = [], say = step(out), kill = /^(HTPAGE-00[23]|HTPLAIN-00[123]|HTPROMO-001|HTADSHOOT-001|HTMUST-001|HTKIDS-001)$/; await enter("18038"); await d.toTabs(); await d.goTab(4); await d.rest(1200);
    const all = async () => { await d.goTab(4); const l = []; for (const k of (await d.cartBrands()).flatMap((b) => b.rows)) { await d.goTab(4); await d.openCategory(k); await d.rest(500); for (const r of d.listRows(rd())) l.push({ code: r.code, cat: k.category }); await d.toTabs(); } return l; };
    const before = await all(); say("before " + before.map((x) => x.code).join(" "));
    for (let n = 0; n < 40; n++) { const x = (await all()).find((r) => kill.test(r.code)); if (!x) break; await d.goTab(4); const k = (await d.cartBrands()).flatMap((b) => b.rows).find((r) => r.category === x.cat); await d.goTab(4); await d.openCategory(k); await d.rest(500); const r = d.listRows(rd()).find((y) => y.code === x.code); T().q().press(r.bin.id); await d.rest(1800); const g = rd().dialog(); if (g) await T().press(g.buttons.find((b) => /^(yes|ok|delete)$/i.test(b.label)) || g.buttons[0], 1500); await d.toTabs(); say(x.code + " out"); }
    const c = await d.cartTotals(); await d.toTabs(); say(`cart ${c.options} opt ${c.qty} pcs`); if (c.qty === 29 && c.options === 13) { await d.confirmOrder(() => {}); await zz(2500); say("submitted"); } return out.join(" || ");
  },
  async op_submit() { const out = [], say = step(out); await d.toTabs(); await d.confirmOrder(() => {}); await zz(2500); const x = await W.live("18038"); say("submitted, Live Orders " + x.quantity); return out.join(" || "); },
});
Object.assign(W.H, {
  // P20 on this phone: the button "Book All"
  async p20_all() {
    const out = [], say = step(out); T().E.give.config = null; const E = T().E, w0 = E.wipe; E.wipe = () => { w0(); E.wipe = w0; }; await enter("26789", { config: { UseP20: true } }); await empty(); await d.openOption("HTPLAIN-001"); await d.rest(2500); say("after the search: " + W.all(200)); if (rd().btn(/^Double Digit$/i)) await d.goBack(); await d.rest(1200); say("page " + W.nodes((n) => n.kind === "button" && n.y < 130));
    const b = rd().btn(/^Book All$/i); if (!b) { say("no Book All"); return out.join(" || "); } await T().press(b, 2000); say("Book All: " + W.all(300) + " | " + seen()); await T().tap(/^Add to cart$/i); await d.rest(1500); say("nothing typed: " + W.all(200)); let g = rd().dialog(); if (g) { await T().press(g.buttons.find((x) => /^no$/i.test(x.label)) || g.buttons[0], 2500); say("No: " + W.all(200) + " busy " + !!rd().busy()); } return out.join(" || ");
  },
});
Object.assign(W.H, {
  async p20_back() {
    const out = [], say = step(out); await enter("26789", { config: { UseP20: true } }); await empty(); await T().book("HTPLAIN-002", { S: 5, M: 5 }, { October: 1, November: 2 }); await d.toTabs(); say("booked " + await cart()); await d.openOption("HTPLAIN-001"); await d.rest(2500); if (rd().btn(/^Double Digit$/i)) await d.goBack(); await d.rest(1200);
    const b = rd().btn(/^Book All$/i); if (!b) { say("no Book All"); return out.join(" || "); } await T().press(b, 2000); say("Book All: " + W.all(200)); await d.goBack(); await d.rest(1500); say("Back: " + W.all(120) + " ticks " + rd().nodes.filter((n) => n.checked != null).map((n) => n.checked).join(","));
    const t = rd().nodes.find((n) => n.kind === "text" && n.label.trim() === "HTPLAIN-003" && n.y > 150 && n.h < 24); if (t) { await T().hold(t.x + t.w / 2, t.y - 12, 60); await d.rest(1500); say("tap on 003: " + (rd().btn(/^Double Digit$/i) ? "sheet" : "nothing") + " ticks " + rd().nodes.filter((n) => n.checked != null).map((n) => n.checked).join(",")); if (rd().btn(/^Double Digit$/i)) await d.goBack(); }
    await d.toTabs(); await d.openOption("HTPLAIN-001"); await d.rest(2500); if (rd().btn(/^Double Digit$/i)) await d.goBack(); await d.rest(1200); const b2 = rd().btn(/^Book All$/i); if (b2) { await T().press(b2, 2000); const z = rd().inputs().find((n) => n.label.trim() === "L"); T().q().setText(z.id, "1"); await d.rest(500); await T().press(rd().btn(/^\+$/) || rd().nodes.find((n) => n.icon === "add"), 400); await T().tap(/^Add to cart$/i); await d.rest(1800); say("Book All L 1, 1 set: " + W.all(120)); } await d.toTabs(); say("cart " + await cart()); return out.join(" || ");
  },
});
Object.assign(W.H, {
  // settings of the portal that the app gets with the login: which of them change anything?
  async flags() {
    const out = [], say = step(out), names = async () => { await d.toTabs(); await d.goTab(3); await d.rest(1500); const a = rd().texts().join(" | "); return a.slice(0, 700); };
    await enter("26789"); const r0 = await names(); say("reports, normal: " + r0);
    await enter("26789", { config: { MinimumAppVersion: 999999, Trending_Summary: true, Budget_Achievement_Report: true, UsesLikeability: true, Enable_NFC: true, NeedOffermonthWiseSplitInSummaries: true}, root: { OfferMonthDisplays: [{ OfferMonth: "October", DisplayName: "First drop", DisplayOrder: 1 }, { OfferMonth: "November", DisplayName: "Second drop", DisplayOrder: 2 }] }, app: { Trending_Summary: true, Budget_Achievement_Report: true } });
    const r1 = await names(); say("with the settings on: " + (r1 === r0 ? "the same list" : r1)); await d.goTab(0); await d.rest(1000); say("Home " + W.all(260)); const n = rd().btn(/^NFC$/i) || rd().nodes.find((x) => /NFC/i.test(String(x.label))); if (n) { await T().press(n, 3000); say("NFC tapped: " + W.all(160) + " told " + (T().told() || "-")); } await d.openOption("HTPLAIN-001"); await d.rest(2500); say("sheet " + W.all(260)); await d.toTabs(); return out.join(" || ");
  },
});
Object.assign(W.H, {
  async emptied_submit2() {
    const out = [], say = step(out), code = "88843"; await enter(code); say("starts " + await cart()); for (const o of ["HTPLAIN-001", "HTPLAIN-002"]) { await d.openOption(o); await d.rest(2500); await put({ S: 3 }); if (!near(monthText("October"), /^Saved$/)) await save1("October"); await d.toTabs(); } say("booked " + await cart());
    await d.openOption("HTPLAIN-001"); await d.rest(2500); await put({ S: "" }); await d.toTabs(); await T().E.close(); await zz(800); await T().E.open(); T().listen(); await d.until((s) => s.nav().length === 5, 60000, "the app"); await d.rest(3000); say("001 emptied, app closed and opened: " + await cart()); await d.confirmOrder(() => {}); await zz(3000); const x = await W.live(code); say("Live Orders " + x.quantity); return out.join(" || ");
  },
});
