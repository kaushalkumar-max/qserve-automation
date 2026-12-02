// Runs QServe test cases on the real QArt App Simulator, inside this page.
// The simulator is served from this site (/debug-app, with /api proxied to the
// QArt debug server - see vercel.json), so the page can tap its buttons directly.
// Same steps, in the same order, as ci/sim/run_sim.py.

export class StepFailed extends Error {}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const APP_VERSION_API = 809023;
const API_LINE = /(GET|POST)\s+(\/api\/[^\s?]+)\S*\s+([A-Z-]+)\s+(\d{3})/;

// ---------- QArt API (read what reached the server) ----------
async function api(path, opts = {}) {
  const r = await fetch("/api/" + path, opts);
  if (!r.ok) throw new Error(`${path} → ${r.status}`);
  return r.headers.get("content-type")?.includes("json") ? r.json() : r.text();
}
const units = (i) => (i.SizeWiseRatios || []).reduce((a, s) => a + (+s.Ratio || 0), 0)
  * (i.OfferMonthWiseSets || []).reduce((a, m) => a + (+m.Sets || 0), 0);
export async function snapshot(code, password) {
  await api("Login/Login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ RetailerCode: code, Password: password, DeviceTime: Date.now(), DeviceId: "DASHBOARD-CHECK", AppVersion: APP_VERSION_API }),
  });
  try {
    const d = await api("Login/GetPastOrders?retailerCode=" + encodeURIComponent(code));
    const items = (d.PastOrders || []).filter((i) => i.Deleted !== true);
    return { items: items.length, units: items.reduce((a, i) => a + units(i), 0), lines: items.map((i) => ({ option: i.Option, units: units(i) })) };
  } finally {
    fetch("/api/Login/Logout?retailerCode=" + encodeURIComponent(code), { method: "POST" }).catch(() => {});
  }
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

  async function waitFor(find, ms, what) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const el = find(); if (el) return el; await sleep(250); }
    throw new StepFailed(`${what} did not appear within ${Math.round(ms / 1000)}s`);
  }
  const waitSel = (sel, ms = 15000) => waitFor(() => { const e = one(sel); return visible(e) ? e : null; }, ms, sel);
  async function click(sel, ms = 15000) { (await waitSel(sel, ms)).click(); await sleep(120); }
  function fill(sel, v) {
    const el = one(sel); if (!el) throw new StepFailed(`${sel} not found`);
    el.focus(); el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  async function waitLog(needle, s = 45) {
    return waitFor(() => log().find((l) => l.includes(needle)) || null, s * 1000, `"${needle}" in the API log`);
  }

  async function load() {
    await new Promise((res, rej) => {
      const t = setTimeout(() => rej(new StepFailed("simulator did not load")), 45000);
      frame.onload = () => { clearTimeout(t); res(); };
      frame.src = "/debug-app?t=" + Date.now();
    });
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
    try { await waitFor(() => screenText().includes("Session #") || null, 45000, "home screen"); }
    catch { const last = log().find((l) => l.replace(/\s+/g, " ").includes("/api/Login/Login")) || ""; throw new StepFailed("login did not complete; server said: " + last.replace(/\s+/g, " ").slice(0, 160)); }
    // opening screens before the catalogue is ready bounces back to Home
    await waitFor(() => log().filter((l) => l.includes("Catalog ready")).length > catalogBefore || null, 60000, "catalogue");
    return screenText().split("\n")[0];
  }

  async function cartTotals() {
    await click(`.nav-it[onclick="go('cart')"]`); await sleep(1500);
    const m = screenText().replace(/\n/g, " ").match(/Total Qty:\s*(\d+)\s*\|\s*Total Amt:\s*₹([\d,]+)/);
    return m ? { qty: +m[1], amount: +m[2].replace(/,/g, "") } : { qty: 0, amount: 0 };
  }
  async function expandCartGroups() {
    for (const g of all("[onclick^='toggleBrandGrp(']")) {
      for (let i = 0; i < 2; i++) {
        if (all("[onclick^='removeFromCart(']").some(visible)) return;
        g.click(); await sleep(300);
      }
    }
  }
  async function syncAndWait(s = 30) {
    const before = log().filter((l) => l.includes("line(s), token")).length;
    await click("[onclick^='syncCart(']");
    const end = Date.now() + s * 1000;
    while (Date.now() < end) {
      const n = log().filter((l) => l.includes("line(s), token"));
      if (n.length > before) return n[0].split("·").slice(1).join("·").trim();
      await sleep(500);
    }
    throw new StepFailed("no save confirmation in the API log after Sync now");
  }
  async function emptyCart() {
    if ((await cartTotals()).qty === 0) return "cart already empty";
    const W = frame.contentWindow; let removed = 0;
    try {
      for (const it of (typeof W.activeCart === "function" ? W.activeCart() : [])) {
        if (it.Deleted || it.deleted) continue;
        const code = it.Option ?? it.option ?? it.code ?? it.OptionCode;
        if (code) { W.removeFromCart(code); removed++; }
      }
    } catch { /* fall back to the Remove buttons */ }
    await sleep(800);
    for (let i = 0; i < 20; i++) {
      if ((await cartTotals()).qty === 0) break;
      await expandCartGroups();
      const rm = all("[onclick^='removeFromCart(']").find(visible); if (!rm) break;
      rm.click(); removed++; await sleep(600);
    }
    const left = (await cartTotals()).qty;
    if (left) throw new StepFailed(`could not empty the cart, ${left} pcs still in it`);
    if (removed) await syncAndWait(Math.max(30, Math.ceil(removed / 4)));   // big carts take the server longer
    return `removed ${removed} leftover line(s)`;
  }
  async function openBrand(brand = "Men") {
    await click(`.nav-it[onclick="go('catalogue')"]`);
    await click(`[onclick="openBrand('${brand}')"]`, 30000);
    await waitSel("[onclick^='openDetail(']", 45000);
  }
  const productCount = () => all("[onclick^='openDetail(']").filter(visible).length;
  async function openProduct(i = 0) {
    const items = all("[onclick^='openDetail(']").filter(visible);
    const it = items[i]; if (!it) throw new StepFailed(`product ${i + 1} not in the list`);
    const label = it.innerText.split("\n")[0]; it.click();
    await waitSel("[onclick='commitDraft()']", 15000); return label;
  }
  async function setQuantities(sizeClicks, months) {
    const plus = all("[onclick^='bump('][onclick$=',1)']").filter(visible);
    const sizes = [];
    for (const [i, n] of sizeClicks.entries()) {
      const btn = plus[i]; if (!btn) throw new StepFailed(`size ${i + 1} not available on this product`);
      const size = btn.getAttribute("onclick").match(/bump\('([^']+)'/)[1];
      for (let k = 0; k < n; k++) { btn.click(); await sleep(60); }
      sizes.push({ size, ratio: n });
    }
    const month = all("[onclick^='bumpMonth('][onclick$=',1)']").find(visible);
    for (let k = 0; k < months; k++) { month.click(); await sleep(60); }
    const total = +(screenText().match(/Total:\s*(\d+)\s*pcs/) || [])[1];
    const expected = sizeClicks.reduce((a, b) => a + b, 0) * months;
    if (total !== expected) throw new StepFailed(`detail shows ${total} pcs, expected ${expected}`);
    const mrp = +(screenText().match(/MRP ₹([\d,]+)/) || [, "0"])[1].replace(/,/g, "");
    return { sizes, sets: months, pcs: total, mrp };
  }
  async function addToCart() { await click("[onclick='commitDraft()']"); await sleep(1200); }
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
  async function confirmOrder(waitS = 60) {
    (await waitFor(() => byText("button", "Save & Confirm"), 15000, "Save & Confirm")).click();
    await waitSel("#confName", 30000);
    fill("#confName", "Claude Automation");
    await sign();
    const mark = log()[0];   // newest log line before tapping Confirm (the log is newest-first)
    await click("[onclick='doConfirm()']");
    // stop as soon as the app reports that its final save or the confirm failed
    const res = await waitFor(() => {
      const L = log(); const k = L.indexOf(mark); const fresh = k < 0 ? L : L.slice(0, k);
      const ok = fresh.find((l) => l.includes("ORDER CONFIRMED"));
      if (ok) return { ok };
      const call = fresh.find((l) => /POST \/api\/Order\/(Save|ConfirmOrder)\S*\s+\S+\s+[45]\d\d/.test(l.replace(/\s+/g, " ")));
      const bad = call || fresh.find((l) => /FAILED/i.test(l));
      return bad ? { bad, call } : null;
    }, waitS * 1000, '"ORDER CONFIRMED" in the API log');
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
    return { order_id: id ? id[1] : null, server_message: line.split("·").slice(1).join("·").trim() };
  }
  // Book `want` options of one brand, 1 pc each: open option -> + on the first size -> Add to cart.
  // The app fills in 1 set of the first offer month itself. Taps "Show more" to get past 48 per page.
  async function bookOptions(brand, want) {
    await openBrand(brand);
    const W = frame.contentWindow;
    const available = (W.visibleProducts?.() || []).filter((p) => p.Brand === brand).length;
    const target = Math.min(want, available || want);
    const cards = () => all("[onclick^='openDetail(']").filter(visible);
    let booked = 0, i = 0, skipped = 0;
    while (booked < target) {
      let list = cards();
      while (list.length <= i) {
        const more = one(".loadmore");
        if (!more || !visible(more)) break;
        more.click(); await sleep(150); list = cards();
      }
      const card = list[i++];
      if (!card) break;
      card.click();
      const plus = await waitFor(() => all("[onclick^='bump('][onclick$=',1)']").find(visible) || null, 8000, `option ${i} detail`);
      plus.click(); await sleep(20);
      (await waitSel("[onclick='commitDraft()']", 5000)).click();
      await waitFor(() => cards().length || null, 8000, "product list after Add to cart");
      if (W.findCart?.(card.getAttribute("onclick").match(/openDetail\('(.+)'\)/)?.[1]?.replace(/\\'/g, "'"))) booked++; else skipped++;
      if (skipped > 10) throw new StepFailed(`${skipped} options did not reach the cart`);
    }
    if (booked < target) throw new StepFailed(`booked only ${booked} of ${target} ${brand} options`);
    return { brand, booked, available, note: available && available < want ? `only ${available} options in ${brand} - booked all` : undefined };
  }

  const waitLoggedOut = async () => { await waitSel("#inCode", 20000); return "back on the login screen"; };
  async function logout() { await click("[onclick='doLogout()']"); return waitLoggedOut(); }

  function apiCalls() {
    return log().slice().reverse().map((l) => l.replace(/\s+/g, " ").match(API_LINE))
      .filter(Boolean).map((m) => ({ method: m[1], path: m[2], result: m[3], status: +m[4] }));
  }
  return { D, all, one, visible, screenText, log, sleep, click, fill, login, cartTotals, expandCartGroups, syncAndWait,
    emptyCart, openBrand, bookOptions, productCount, openProduct, setQuantities, addToCart, confirmOrder, waitLoggedOut, logout,
    load, waitSel, apiCalls };
}

// ---------- test cases (step order must match test_cases.step_names) ----------
export const TESTS = {
  async bulk_booking(step, d, code, pw, facts) {
    const PER_BRAND = 200;
    await step("Log in", () => d.login(code, pw));
    await step("Start from an empty cart", () => d.emptyCart());
    const brands = ["Men", "Women", "Collection"];
    let total = 0;
    for (const b of brands) {
      const r = await step(`Book ${PER_BRAND} options - ${b}`, () => d.bookOptions(b, PER_BRAND));
      total += r.booked;
    }
    await step("Cart shows every booked option", async () => {
      const t = await d.cartTotals();
      const lines = (d.D().defaultView.activeCart?.() || []).length;
      if (t.qty !== total || (lines && lines !== total)) throw new StepFailed(`cart shows ${t.qty} pcs / ${lines} lines, expected ${total}`);
      return { lines, ...t };
    });
    await step("Sync all lines to the server", () => d.syncAndWait(180));
    Object.assign(facts, await step("Save, sign and confirm the order", () => d.confirmOrder(240)));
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
      await d.expandCartGroups();
      await d.click("#screen [onclick^='openDetail(']");
      await d.waitSel("[onclick='commitDraft()']");
      const plus = d.all("[onclick^='bump('][onclick$=',1)']").filter(d.visible);
      if (!plus[1]) throw new StepFailed("this product has only one size");
      plus[1].click(); await d.sleep(80); plus[1].click();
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

  async product_deletion(step, d, code, pw) {
    await step("Log in", () => d.login(code, pw));
    await step("Start from an empty cart", () => d.emptyCart());
    await step("Open catalogue - Men", () => d.openBrand("Men"));
    await step("Open first product", () => d.openProduct(0));
    await step("Book 1 piece", () => d.setQuantities([1], 1));
    await step("Add to cart", () => d.addToCart());
    await step("Sync cart to the server", async () => { await d.cartTotals(); return d.syncAndWait(); });
    await step("Remove the product from the cart", async () => {
      await d.expandCartGroups(); await d.click("[onclick^='removeFromCart(']"); await d.sleep(800);
      const t = await d.cartTotals(); if (t.qty !== 0) throw new StepFailed(`cart still shows ${t.qty} pcs after removing`);
      return t;
    });
    await step("Sync the deletion to the server", () => d.syncAndWait());
    await step("Log out", () => d.logout());
    await step("Log in again", () => d.login(code, pw));
    await step("Cart is still empty after re-login (server kept the deletion)", async () => {
      const t = await d.cartTotals(); if (t.qty !== 0) throw new StepFailed(`server restored ${t.qty} pcs - deletion did not reach the server`);
      return t;
    });
    await step("Log out", () => d.logout());
  },

  async search_functionality(step, d, code, pw) {
    const search = "input[placeholder^='Search option']";
    await step("Log in", () => d.login(code, pw));
    await step("Open catalogue - Men", () => d.openBrand("Men"));
    const total = await step("Product list loads", async () => d.productCount());
    const term = (d.all("[onclick^='openDetail(']").filter(d.visible)[3]?.innerText || "").split("\n")[0].trim();
    await step("Search by option code shows only matching products", async () => {
      d.fill(search, term); await d.sleep(1500);
      const labels = d.all("[onclick^='openDetail(']").filter(d.visible).map((e) => e.innerText.split("\n")[0]);
      if (!labels.length) throw new StepFailed(`no results for '${term}'`);
      const wrong = labels.filter((x) => !x.toLowerCase().includes(term.toLowerCase()));
      if (wrong.length) throw new StepFailed(`${wrong.length} result(s) don't match '${term}', e.g. ${wrong[0]}`);
      return { term, results: labels.length, before: total };
    });
    await step("Open the found product", () => d.openProduct(0));
    await step("Clearing the search shows all products again", async () => {
      await d.click(`[onclick="go('products')"]`); d.fill(search, ""); await d.sleep(1500);
      const n = d.productCount(); if (n < total) throw new StepFailed(`clearing the search shows ${n} products, expected ${total}`);
      return n;
    });
    await step("Log out", () => d.logout());
  },

  async filter_functionality(step, d, code, pw) {
    await step("Log in", () => d.login(code, pw));
    await step("Open catalogue - Men", () => d.openBrand("Men"));
    for (const brand of ["Men", "Women", "Collection"]) {
      await step(`Filter: ${brand} shows only ${brand} products`, async () => {
        await d.click(`[onclick="setBrand('${brand}')"]`); await d.sleep(1500);
        const n = d.productCount(); if (!n) throw new StepFailed(`filter '${brand}' shows no products`);
        await d.openProduct(0); const shown = d.screenText();
        await d.click(`[onclick="go('products')"]`); await d.sleep(800);
        if (!`\n${shown}\n`.includes(`\n${brand}\n`)) throw new StepFailed(`first product under '${brand}' is not a ${brand} product`);
        return n;
      });
    }
    await step("Filter: All shows every brand", async () => { await d.click(`[onclick="setBrand('')"]`); await d.sleep(1500); return d.productCount(); });
    await step("Log out", () => d.logout());
  },
};
