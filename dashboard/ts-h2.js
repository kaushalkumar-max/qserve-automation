// lab: third round of hunts
const W = window.W, d = W.d, T = () => W.T, zz = W.zz, win = () => W.frame.contentWindow, rd = () => d.read();
const step = (out) => (t) => { out.push(t); W.say(t); };
const cart = async () => { await d.toTabs(); const c = await d.cartTotals(); const o = await d.cartOptionQtys(); await d.toTabs(); return `${c.options} opt ${c.qty} pcs ₹${c.amount} (${o.map((x) => x.code + " " + x.qty).join(", ")})`; };
const empty = async () => { if (T().E.kept("OrderItem")) { await d.removeOptions(0); await d.toTabs(); } };
const mon = async (code) => { await T().open(code); const x = T().shown(); await d.toTabs(); return code + " " + JSON.stringify(x).slice(0, 160); };
const page = (n = 300) => rd().texts().join(" | ").slice(0, n);
Object.assign(W, { h2: { step, cart, empty, mon, page } });
// typing as a keyboard does it: one key after the other at the place of the cursor
W.typer = () => { const doc = win().document; let e = doc.activeElement; while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; return e && /^(input|textarea)$/i.test(e.tagName) ? e : null; };
W.keys = async (s) => { for (const ch of String(s)) { const e = W.typer(); if (!e) return "no box has the cursor"; e.setRangeText(ch, e.selectionStart, e.selectionEnd, "end"); e.dispatchEvent(new (win().InputEvent)("input", { data: ch, inputType: "insertText", bubbles: true })); await zz(350); } return "typed"; };
W.touch = async (n) => { const ev = T().finger ? T().finger() : null; const x = n.x + n.w / 2, y = n.y + n.h / 2; if (ev) { ev("pointerdown", x, y, true); await zz(60); ev("pointerup", x, y, false); } else await T().hold(x, y, 60); await zz(500); };
const boxes = () => rd().inputs().map((n) => `${String(n.label).trim()}=${n.value || "-"}`).join(" ");
Object.assign(W.H, {
  // two digits typed one after the other: the normal sheet, then the sheet of several options
  async type_two() {
    const out = [], say = step(out); await T().enter("26789"); await empty();
    await T().open("HTPLAIN-001"); await T().tap(/^Double Digit$/i); await d.rest(500); let b = T().sheet().boxes.find((x) => x.label.trim() === "M"); await W.touch(rd().inputs().find((n) => n.id === b.id) || b); say("normal sheet: " + await W.keys("12") + " -> " + boxes()); await d.toTabs();
    await T().pick("HTPLAIN-001", "HTPLAIN-002"); await T().tap(/^OK$/); await d.rest(1200); say("several: " + boxes()); await T().tap(/^Double Digit$/i); await d.rest(500); const i = rd().inputs().find((n) => n.label.trim() === "M"); await W.touch(i); say("several at once: " + await W.keys("12") + " -> " + boxes() + " | " + page(160)); return out.join(" || ");
  },
});

const w3 = (x) => Object.entries(x).map(([m, z]) => `${m}: ${T().list(z) || "-"}`).join(" · ");
const opCart = async () => { await d.toTabs(); const c = await d.cartTotals(); await d.toTabs(); return `${c.options} opt ${c.qty} pcs`; };
Object.assign(W.H, {
  // Open Portal: Offer Month report, the bin of one month
  async op_bin() {
    const out = [], say = step(out); await T().enter("18038");
    for (const [code, a, b] of [["HTPLAIN-001", { S: 2 }, { M: 3 }], ["HTPLAIN-003", { S: 4 }, { S: 7 }]]) {
      await T().opAdd(code, "October", a); await T().opAdd(code, "November", b); await d.toTabs(); say(`${code} booked: cart ${await opCart()} · ${w3(await T().opShown(code))}`); await d.toTabs();
      await T().report("OfferMonth Report"); await d.rest(800); say("report " + (await d.reportGroups()).map((g) => g.name + " {" + g.rows.map((r) => r.cells.join("/")).join(" ; ") + "}").join(" ").slice(0, 300));
      await T().groupRow(/October/, /Core Shirts/); say("page " + page(260)); say("rows " + T().optRows().map((r) => `${r.code} bin@${Math.round(r.bin.x)},${Math.round(r.bin.y)}`).join(" , "));
      const said = await T().bin(code); say(`bin of ${code}: ${said || "no question"} -> page ${page(200)}`); const g = rd().dialog(); if (g) await T().press(g.buttons.find((x) => /^(yes|ok|delete)$/i.test(x.label)) || g.buttons[0], 1500);
      say("cart " + await opCart() + " · " + w3(await T().opShown(code))); await d.toTabs();
    }
    return out.join(" || ");
  },
});

Object.assign(W.H, {
  // Open Portal: deleted in different places, then opened again
  async op_deleted() {
    const out = [], say = step(out); await T().enter("18038"); const code = "HTPLAIN-003";
    for (const how of ["cart", "Brand Report", "OfferMonth Report"]) {
      await T().opAdd(code, "October", { S: 4 }); await d.toTabs(); const a = await opCart();
      if (how === "cart") { await d.goTab(4); const k = (await d.cartBrands()).flatMap((b) => b.rows).find((r) => /Core Shirts/.test(r.category)); await d.goTab(4); await d.openCategory(k); await d.rest(600); }
      else { await T().report(how); await d.rest(800); await T().groupRow(/./, /Core Shirts/); }
      say(`${how}: page ${page(140)}`); const said = await T().bin(code); await d.toTabs(); say(`${how}: ${a} -> ${await opCart()} (${said || "no question"}), sheet: ${w3(await T().opShown(code))} | ${page(60)}`); await d.toTabs();
    }
    return out.join(" || ");
  },
});

// two phones one after the other in the same frame: what a phone keeps is put aside and given back
const copy = (m) => { const o = new Map(); for (const [k, v] of m) o.set(k, typeof v === "string" ? v : structuredClone(v)); return o; };
W.phoneOff = async () => { const E = T().E; await E.close(); return { prefs: copy(E.prefs), disk: copy(E.disk) }; };
W.phoneOn = async (k) => { const E = T().E; E.prefs.clear(); E.disk.clear(); for (const [a, b] of copy(k.prefs)) E.prefs.set(a, b); for (const [a, b] of copy(k.disk)) E.disk.set(a, b); await E.open(); await d.until((s) => s.nav().length === 5, 60000, "the home page"); await d.rest(2500); T().listen(); };
const refresh = async () => { await T().menu(/^Refresh$/i); await d.until((s) => s.nav().length === 5 && !s.busy(), 90000, "the end of Refresh").catch(() => {}); await d.rest(2500); const g = rd().dialog(); if (g) { await T().press(g.buttons[0], 700); return "dialog " + g.text.slice(0, 80); } return "saved"; };
Object.assign(W.H, {
  // one login on two phones: A has deleted an option, B books it afterwards, A saves again
  async two_delete() {
    const out = [], say = step(out), code = await W.make("Booking", "Claude Hunt two phones"); W.two = code;
    await T().enter(code); await T().book("HTPLAIN-001", { S: 3 }, { October: 1 }); await T().book("HTPLAIN-002", { S: 2 }, { October: 1 }); await d.toTabs(); say(`${code} phone A: ${await cart()} · ${await refresh()}`);
    await d.goTab(4); const k = (await d.cartBrands()).flatMap((b) => b.rows).find((r) => /Core Shirts/.test(r.category)); await d.goTab(4); await d.openCategory(k); await d.rest(600); await T().bin("HTPLAIN-001"); await d.toTabs(); say(`phone A deleted 001: ${await cart()} · ${await refresh()}`);
    const A = await W.phoneOff(); await T().enter(code); say(`phone B logs in: ${await cart()}`); await T().book("HTPLAIN-001", { S: 5 }, { October: 1 }); await d.toTabs(); say(`phone B: ${await cart()} · ${await refresh()}`);
    const B = await W.phoneOff(); await W.phoneOn(A); say(`phone A again: ${await cart()}`); await T().book("HTPLAIN-003", { S: 1 }, { October: 1 }); await d.toTabs(); say(`phone A: ${await cart()} · ${await refresh()}`);
    await W.phoneOff(); await W.phoneOn(B); say(`phone B again: ${await cart()} · ${await refresh()}`); await d.confirmOrder(() => {}); say("phone B: submitted"); await zz(2500); const l = await W.live(code); say(`Live Orders ${l.quantity} pcs (${(l.items || []).map((x) => (x.option || x.code) + " " + (x.quantity || x.qty)).join(", ")})`); return out.join(" || ");
  },
});

Object.assign(W.H, {
  // two retailers: minimum quantity 12
  async two_min() { const out = [], say = step(out); await T().enter("26789"); await empty(); await T().second("90198"); await d.toTabs(); await T().bookTwo("HTMIN-001", { 26789: { sizes: { L: 1 }, months: { October: 1 } }, 90198: { sizes: { L: 2 }, months: { October: 1 } } }).then((r) => say("bookTwo " + JSON.stringify(r ?? "ok").slice(0, 160)), (e) => say("bookTwo ERR " + e.message.slice(0, 160))); await d.toTabs(); say("current retailer: " + await cart()); return out.join(" || "); },
});

Object.assign(W.H, {
  // Rating retailer: every report opens
  async rating_target() { const out = [], say = step(out); await T().enter("13750"); await empty(); await T().open("HTPLAIN-001"); await T().press(T().sheet().grades.find((x) => x.label === "A"), 900); await T().add(); await d.toTabs(); await d.goTab(3); await d.rest(1200); say("reports: " + page(700)); for (const n of ["Target vs Booking Report", "Booking Vs Capping Report"]) { try { await T().report(n); await d.rest(2500); say(`${n}: ${page(240)}`); } catch (e) { say(`${n}: ${e.message.slice(0, 120)}`); } await d.toTabs(); } return out.join(" || "); },
});

Object.assign(W.H, {
  // Edit Size below the minimum of 12
  async min_edit() { const out = [], say = step(out); await T().enter("26789"); await empty(); await T().book("HTMIN-001", { S: 12 }, { October: 1 }); await d.toTabs(); say("booked " + await cart()); const r = await T().editSize("S", "HTMIN-001", "2", 1); say(`Edit Size 2: ${r.said || "no message"}`); await d.toTabs(); say("after " + await cart()); return out.join(" || "); },
  // related products of a look or product that are not in the catalogue
  async names() { const out = [], say = step(out); await T().enter("26789"); await d.goTab(3); await d.rest(1500); say("reports " + page(900)); return out.join(" || "); },
});

const LIMIT = (a) => ({ config: { Capping_on_Grading: true, RattingPecentageList: [["A", a], ["B", 9], ["C", 9], ["D", 9], ["E", 9], ["F", 9]].map(([Grade, Value]) => ({ Grade, Value, Rating: Grade, Percentage: Value })) } });
const noTable = async () => { const g = rd().dialog(); if (g) { await d.goBack(); await d.rest(700); } };
const grade = async (o, ...gs) => { await T().open(o); let said = ""; for (const g of gs) { const n = (T().sheet()?.grades || []).find((x) => x.label === g); if (!n) return `no grade ${g} (${page(80)})`; await T().press(n, 900); const b = rd().dialog(); if (b) { said += `${g}: ${b.text.slice(0, 60)} `; await T().press(b.buttons[0], 700); } } const r = await T().add(); if (r) said += "add: " + r.slice(0, 60); const g2 = rd().dialog(); if (g2) await T().press(g2.buttons[0], 700); await d.toTabs(); return said || "ok"; };
const grades = async () => { await d.toTabs(); await d.goTab(4); await d.rest(900); const t = page(230); await d.goTab(0); await d.rest(400); return t; };
Object.assign(W.H, {
  // grade limits: the option's own grade, and the count after a new login
  async limit_own() {
    const out = [], say = step(out), code = await W.make("Rating", "Claude Hunt grade limits"); await T().enter(code, LIMIT(2)); await noTable();
    say(`${code}: 001 A ${await grade("HTPLAIN-001", "A")}, 002 A ${await grade("HTPLAIN-002", "A")}, 003 A ${await grade("HTPLAIN-003", "A")}`); say("cart " + await grades());
    say("001 has A: tap C, then A again: " + await grade("HTPLAIN-001", "C", "A")); say("cart " + await grades());
    say("001 back to A: " + await grade("HTPLAIN-001", "A")); say("cart " + await grades());
    await d.confirmOrder(() => {}); await d.logoutAfterSubmit(); await zz(1000); await d.login(code, await T().pw(code)).catch((e) => say("login: " + e.message.slice(0, 90))); await d.rest(2000); await noTable(); T().listen(); say("after submit and login: " + await grades()); say("003 A: " + await grade("HTPLAIN-003", "A")); say("cart " + await grades());
    return out.join(" || ");
  },
});

const ALLREP = { app: { ShouldShowTargetVsAchievement: true, Core_Product_Summary: true, QPS_Summary: true, Brand_Summary: true, Gender_Summary: true, Offer_Month_Summary: true, Subcategory_Summary: true, Fit_Summary: true, Color_Summary: true, Collection_Summary: true, Size_Wise_Summary_At_Category: true, Size_Wise_Summary_At_Fit: true, Must_Buys: true, Recommended: true, Adshoot: true, Mood: true, Fabric: true, Trending_Summary: true, MRP_Wise_Summary: true, WSP_Wise_Summary: true, Booking_Capping_Summary: true } };
Object.assign(W.H, {
  // every report against the cart
  async all_reports() {
    const out = [], say = step(out); await T().enter("26789", ALLREP); await empty(); const M2 = { October: 1, November: 2 };
    for (const [o, z, m] of [["HTPLAIN-001", { S: 2 }, M2], ["HTPLAIN-002", { M: 1, L: 4 }, { October: 1 }], ["HTPRICE-001", { M: 3 }, { October: 1 }], ["HTPRICE-002", { S: 1 }, { November: 1 }], ["HTADSHOOT-001", { S: 2 }, { October: 1 }], ["HTQPS-001", { S: 5 }, { October: 2 }], ["HTKIDS-001", { "3-4Y": 2 }, { October: 1 }], ["HTPAGE-001", { S: 3 }, { October: 1 }]]) { try { await T().book(o, z, m); } catch (e) { say(`${o}: ${e.message.slice(0, 90)}`); } await d.toTabs(); }
    const c = await d.cartTotals(); await d.toTabs(); say(`cart ${c.options} opt ${c.qty} pcs ₹${c.amount}`); const seen = ["Core Products Report", "Brand Report", "Target vs Booking Report", "Booking vs Capping Report", "SubCategory Report", "Collection Report", "OfferMonth Report", "Gender Report", "Fit Report", "Color Report", "MRP Report", "WSP Wise Report", "Size Wise Report At Category", "Size Wise Report At Fit", "Mood", "Must Buys", "Fabric", "AdShoot", "Recommended", "QPS Report"];
    W.reps = {};
    for (const n of seen) { let r; try { await T().report(n); await d.rest(1500); const g = await d.reportGroups().catch(() => []); const rows = g.flatMap((x) => x.rows.map((y) => y.cells)); W.reps[n] = { rows: g.map((x) => x.name + " {" + x.rows.map((y) => y.cells.join("/")).join(" ; ") + "}").join(" "), scr: page(500) }; r = `${n}: ${rows.length} rows`; } catch (e) { r = `${n}: ERR ${e.message.slice(0, 90)}`; W.reps[n] = { rows: "", scr: page(400) }; try { await d.toTabs(); } catch { await d.goBack(); } } W.say(r); }
    await d.toTabs(); return out.join(" || ");
  },
});

Object.assign(W.H, {
  // "View Related" when none of the related products is in the catalogue
  async related() { const out = [], say = step(out); await T().enter("26789", { product: (p) => { if (p.Option === "HTPLAIN-001") p.RelatedProducts = ["NOTHERE-1", "NOTHERE-2"]; if (p.Option === "HTPLAIN-002") p.RelatedProducts = ["HTPRICE-001", "NOTHERE-2"]; } }); for (const o of ["HTPLAIN-002", "HTPLAIN-001"]) { await T().open(o); say(`${o}: ` + page(200)); await T().tap(/View Related/i); await d.rest(500); await zz(6000); say(`related of ${o}: ` + page(200) + " busy " + rd().busy()); if (o === "HTPLAIN-002") { await d.goBack(); await d.rest(600); await d.toTabs(); } } return out.join(" || "); },
});

const PROD = /GetProductsWithSizes/i, rowsOf = (j) => (Array.isArray(j) ? j : j.Products || j.Data || []);
Object.assign(W.H, {
  // the number of the tag typed into the search
  async qr_search() { const out = [], say = step(out); await T().enter("26789", { product: (p) => { if (p.Option === "HTPLAIN-001") p.QRCode = "8901234567890"; } }); say("by option: " + (await T().homeSearch("HTPLAIN-001")).join(", ").slice(0, 80)); await d.toTabs(); say("by the number of the tag: " + ((await T().homeSearch("8901234567890")).join(", ").slice(0, 80) || "nothing")); await d.toTabs(); await T().open("HTPLAIN-001"); await d.goBack(); await d.rest(800); say("title of its page: " + page(160)); return out.join(" || "); },
  // an option that is taken out of the product master after it was booked
  async gone() {
    const out = [], say = step(out), code = await W.make("Booking", "Claude Hunt option gone"); await T().enter(code); await T().book("HTPLAIN-001", { S: 3 }, { October: 1 }); await T().book("HTPLAIN-002", { S: 2 }, { October: 1 }); await T().book("HTPAGE-001", { S: 4 }, { October: 1 }); await d.toTabs(); say(`${code}: ${await cart()}`);
    T().E.give.answers = [[PROD, (j) => { const a = rowsOf(j), i = a.findIndex((p) => p.Option === "HTPLAIN-001"); if (i >= 0) a.splice(i, 1); return true; }]]; say("Refresh, 001 is not in the catalogue any more: " + await refresh()); await d.toTabs(); await d.goTab(0); await d.rest(1200); say("home " + page(200)); let c; try { c = await cart(); } catch (e) { c = "ERR " + e.message.slice(0, 100) + " " + page(200); } say("cart " + c);
    await d.toTabs(); say("brand report " + await W.rep("Brand Report")); await d.goTab(4); const k = (await d.cartBrands()).flatMap((b) => b.rows).find((r) => /Core Shirts/.test(r.category)); if (k) { await d.goTab(4); await d.openCategory(k); await d.rest(700); say("cart > Core Shirts: " + page(260)); const r = T().optRows().map((x) => x.code); say("rows " + r.join(", ")); if (r.includes("HTPLAIN-001")) { const t = rd().nodes.find((n) => n.label.trim() === "HTPLAIN-001"); await T().press(t, 1500); say("tap on 001: " + page(120)); await d.toTabs(); await d.goTab(4); await d.openCategory(k); await d.rest(600); await T().bin("HTPLAIN-001"); say("bin: " + page(160)); } await d.toTabs(); say("cart " + await cart().catch((e) => e.message.slice(0, 80))); }
    await d.confirmOrder(() => {}); await zz(2500); const l = await W.live(code); say(`submitted, Live Orders ${l.quantity} pcs`); return out.join(" || ");
  },
});

Object.assign(W.H, {
  // six retailers on one phone, a seventh is refused
  async six() {
    const out = [], say = step(out), codes = []; for (let i = 1; i <= 7; i++) codes.push(await W.make("Booking", "Claude Hunt six " + i)); say("retailers " + codes.join(" "));
    await T().enter(codes[0]); for (const c of codes.slice(1, 6)) await T().second(c); await d.toTabs(); say("six on the phone"); let m7 = ""; try { await T().second(codes[6]); m7 = "taken"; } catch (e) { m7 = e.message.slice(0, 100); } const g = rd().dialog(); if (g) await T().press(g.buttons[0], 700); await d.toTabs(); say("the seventh: " + m7);
    await d.openOption("HTPLAIN-001"); await d.until((s) => d.multiSheet(s), 15000, "the sheet"); await d.rest(1200); const M = d.multiSheet(rd()); say(`sheet: columns ${M.codes.join(" ")} | ` + page(260)); W.six = codes; await zz(9000);
    const plan = Object.fromEntries(codes.slice(0, 6).map((c, i) => [c, { sizes: { S: i + 1 }, months: { October: 1 } }])); await d.toTabs(); try { const r = await T().bookTwo("HTPLAIN-001", plan); say("booked " + JSON.stringify(r)); } catch (e) { say("bookTwo: " + e.message.slice(0, 160)); }
    await d.toTabs(); say("current " + await cart().catch((e) => e.message.slice(0, 80))); await d.openRetailers(); await d.rest(900); say("cards " + page(420)); await d.toTabs(); await d.confirmOrder(() => {}); await zz(3000); const l = []; for (const c of codes.slice(0, 6)) { const x = await W.live(c); l.push(`${c} ${x.quantity ?? "-"}`); } say("Live Orders " + l.join(", ")); return out.join(" || ");
  },
});
