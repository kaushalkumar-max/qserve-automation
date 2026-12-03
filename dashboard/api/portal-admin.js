// Portal admin actions for test cases, done as the debug admin (PORTAL_USER / PORTAL_PASSWORD in Vercel):
//   create_retailer  - Manage Retailers > + Add New Retailer (only the required fields; the portal makes the code and password)
//   find_retailer    - look a retailer up by code or name (gives its password so the app can log in with it)
//   report           - the Reports icons on Manage Retailers: Excel / PDF download, or "Mail" them
//   copy             - Dashboard > Copy Order: Venue, Venue With Category, or Copy Ratings
const BASE = "https://debug.qartsolutions.com";
const TYPES = { booking: 1, rating: 2, mf: 3, mfstore: 4, mfebo: 5, rtb: 6 };
const TYPE_NAME = { 1: "Booking", 2: "Rating", 3: "MF", 4: "MFStore", 5: "MFEbo", 6: "RTB" };
const COPY = {
  venue: { index: "/Manage/CopyOrderWithHierarchy/Index?isVenue=true", what: "order" },
  category: { index: "/Manage/CopyOrderWithHierarchyCategory/Index", what: "order" },
  ratings: { index: "/Manage/CopyRatingsWithHierarchy/Index", what: "ratings" },
};

const norm = (x) => String(x ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const code = (x) => String(x ?? "").trim().replace(/[^\w-]/g, "").slice(0, 30);
const decode = (s) => String(s).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const text = (html) => decode(String(html).replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

// ---- tiny HTML helpers (the portal pages are plain server-rendered forms) ----
const attr = (tag, name) => decode((tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i")) || [])[1] ?? "");
function input(html, name) {
  const tag = (html.match(new RegExp(`<input[^>]*name="${name}"[^>]*>`, "i")) || [])[0];
  return tag ? attr(tag, "value") : null;
}
function options(html, name) {
  const sel = (html.match(new RegExp(`<select[^>]*name="${name}"[\\s\\S]*?<\\/select>`, "i")) || [])[0] || "";
  return [...sel.matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/gi)].map((m) => ({ value: attr(m[1], "value") || text(m[2]), label: text(m[2]) }));
}
// the message the portal prints on the page after a form post (between the menu and the footer links)
function pageMessage(html) {
  const errs = [...String(html).matchAll(/class="[^"]*(?:field-validation-error|validation-summary-errors|text-danger|alert[^"]*)"[^>]*>([\s\S]*?)<\/(?:span|div|ul)>/gi)]
    .map((m) => text(m[1])).filter(Boolean);
  if (errs.length) return errs.join(" ");
  const t = text(html); const i = t.indexOf("Log Out"); const j = t.indexOf("QR Code for App");
  return (i >= 0 ? t.slice(i + 7, j > i ? j : i + 300) : t.slice(0, 300)).trim();
}

// ---- admin session ----
function session() {
  const jar = new Map();
  const keep = (r) => {
    for (const c of (typeof r.headers.getSetCookie === "function" ? r.headers.getSetCookie() : [])) {
      const [pair] = c.split(";"); const i = pair.indexOf("=");
      if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    return r;
  };
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const go = async (path, opts = {}) => keep(await fetch(BASE + path, { redirect: "manual", ...opts, headers: { Cookie: cookie(), ...(opts.headers || {}) } }));
  return {
    go,
    async login() {
      const user = process.env.PORTAL_USER, pass = process.env.PORTAL_PASSWORD;
      if (!user || !pass) throw new Error("Portal login is not set up");
      await go("/Account/Login");
      const r = await go("/Account/EmailLogin", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ Email: user, Password: pass }) });
      let j = null; try { j = await r.json(); } catch { /* not JSON */ }
      if (!j?.success) throw new Error("Portal admin login failed" + (j?.message ? ": " + j.message : ""));
    },
    async html(path, opts) { const r = await go(path, opts); return { status: r.status, location: r.headers.get("location") || "", body: await r.text() }; },
    async json(path) { const r = await go(path, { headers: { Accept: "application/json" } }); return r.json(); },
    post(path, fields) {
      const body = new URLSearchParams(); for (const [k, v] of fields) body.append(k, v ?? "");
      return this.html(path, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body });
    },
    logout() { go("/Account/Logout").catch(() => {}); },
  };
}

async function findRetailer(s, q) {
  q = String(q || "").trim(); if (!q) return null;
  const d = await s.json(`/Manage/Retailer/GetRetailersData?pageNumber=1&pageSize=20&searchTerm=${encodeURIComponent(q)}`);
  const list = d?.Retailers || [];
  const ms = (x) => +(String(x.CreatedAt || "").match(/-?\d+/) || [0])[0];
  const r = list.find((x) => String(x.RetailerCode).toLowerCase() === q.toLowerCase())
    || list.filter((x) => norm(x.RetailerName) === norm(q)).sort((a, b) => ms(b) - ms(a))[0]
    || (list.length === 1 ? list[0] : null);
  return r && { code: String(r.RetailerCode), name: r.RetailerName, type: TYPE_NAME[r.RetailerType] || String(r.RetailerType),
    type_id: r.RetailerType, password: r.Password, email: r.Email, asm: r.ASMEmailId, region: r.Region };
}

async function createRetailer(s, b) {
  const page = await s.html("/Manage/Retailer/Create_New");
  const token = input(page.body, "__RequestVerificationToken");
  if (!token) throw new Error("Couldn't open Add New Retailer in the portal");
  const types = options(page.body, "RetailerType").filter((o) => o.value && o.value !== "0");
  const want = norm(b.type || "Booking");
  const type = types.find((o) => norm(o.label) === want) || types.find((o) => o.value === String(TYPES[want] || ""))
    || types.find((o) => norm(o.label).startsWith(want)) || types[0];
  const pick = (name, prefer) => {
    const o = options(page.body, name).filter((x) => x.value);
    return (o.find((x) => norm(x.value) === norm(prefer) || norm(x.label) === norm(prefer)) || o[0] || { value: prefer || "" }).value;
  };
  const tag = Date.now().toString(36).slice(-5);
  const name = String(b.name || "").replace(/[^\w .-]/g, "").trim().slice(0, 40) || `Test ${tag}`;
  const res = await s.post("/Manage/Retailer/Create_New", [
    ["__RequestVerificationToken", token], ["RetailerCode", ""], ["RetailerType", type.value], ["RetailerName", name],
    ["CSACode", pick("CSACode", "1234")], ["Channel", pick("Channel", "Test")], ["ASMEmailId", pick("ASMEmailId", "asm@test.com")],
    ["MSF", ""], ["Address", ""], ["AreaCode", ""], ["Location", ""], ["State", ""], ["Region", pick("Region", b.region || "North")],
    ["Email", `test.${tag}@test.com`], ["PhoneNumber", ""], ["Distributer", pick("Distributer", "")],
  ]);
  if (res.status !== 302) throw new Error("The portal did not create the retailer: " + pageMessage(res.body).slice(0, 200));
  const r = await findRetailer(s, name);
  if (!r) throw new Error(`Created "${name}" but couldn't find it in Manage Retailers`);
  return r;
}

async function report(s, b) {
  const r = await findRetailer(s, b.retailer);
  if (!r) throw new Error(`Retailer ${b.retailer} not found in Manage Retailers`);
  const rating = r.type_id === 2;
  const fmt = norm(b.format || "excel");
  if (fmt.startsWith("email")) {
    const to = String(b.email || "").trim() || r.email || r.asm;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error("No email address to send the report to");
    const path = fmt.includes("pdf") ? "/Manage/PrintEmail/RequestEmail" : "/Manage/PrintEmail/RequestEmailExcel";
    const res = await s.go(path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ RetailerCode: r.code, Email: to }) });
    let j = null; try { j = await res.json(); } catch { /* not JSON */ }
    if (!res.ok) throw new Error(`The portal refused the email (${res.status})`);
    return { retailer: r.code, message: (j?.Message || "Email requested") + ` - to ${to}` };
  }
  const pdf = fmt.includes("pdf");
  const path = pdf
    ? (rating ? "/Manage/PrintEmail/GetRatingPdfWithImageViewData" : "/Manage/PrintEmail/OrderSummary") + `?custId=${encodeURIComponent(r.code)}&pdf=1`
    : (rating ? "/Reports/DumpReports/OptionWiseRatingsForMSF" : "/Reports/DumpReports/SizeWiseQuantitiesForRetailer") + `?retailerCode=${encodeURIComponent(r.code)}`;
  const res = await s.go(path);
  const type = res.headers.get("content-type") || "";
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok || /text\/html/i.test(type)) {
    const msg = pageMessage(buf.toString("utf8")).slice(0, 160);
    throw new Error(`The portal gave no ${pdf ? "PDF" : "Excel"} for ${r.code}${msg ? `: ${msg}` : ""}`);
  }
  if (buf.length > 4_000_000) throw new Error("The report is too big to pass through (over 4 MB)");
  const filename = ((res.headers.get("content-disposition") || "").match(/filename\*?="?([^";]+)"?/i) || [])[1]
    || `${r.code}.${pdf ? "pdf" : "xlsx"}`;
  return { retailer: r.code, filename: decodeURIComponent(filename), content_type: type.split(";")[0], size: buf.length, base64: buf.toString("base64") };
}

async function copy(s, b) {
  const kind = norm(b.kind).includes("rating") ? "ratings" : norm(b.kind).includes("categor") ? "category" : "venue";
  const C = COPY[kind];
  const from = code(b.from), to = code(b.to);
  if (!from || !to) throw new Error("Copy needs a retailer to copy from and one to copy to");
  // 1. pick the source retailer and press Get Data -> the "Copy To" link of its latest order
  const idx = await s.post(C.index, [["RetailerCode", from]]);
  const sources = options(idx.body, "RetailerCode").map((o) => o.value);
  if (!sources.includes(from)) throw new Error(`${from} isn't in the "copy from" list of ${kind === "ratings" ? "Copy Ratings" : "Copy Order"}`
    + (kind === "ratings" ? " (only Rating retailers are listed)" : ""));
  const link = (idx.body.match(/href="([^"]*\/Confirm\?[^"]*)"/i) || [])[1];
  if (!link) throw new Error(`${from} has no ${C.what} to copy`);
  // 2. the Copy To form
  const conf = await s.html(decode(link));
  const token = input(conf.body, "__RequestVerificationToken");
  const targets = options(conf.body, "RetailerCode").map((o) => o.value);
  if (!targets.includes(to)) throw new Error(`${to} isn't in the "copy to" list` + (kind === "ratings" ? " (Copy Ratings goes to Rating retailers)" : " (Copy Order goes to Booking retailers)"));
  const target = await findRetailer(s, to);
  if (!target?.password) throw new Error(`Couldn't read the password of ${to}`);
  const brands = options(conf.body, "BrandList").map((o) => o.value);
  const wantBrand = norm(b.brand);
  const useBrands = !wantBrand || wantBrand === "all" ? brands : brands.filter((x) => norm(x) === wantBrand);
  if (!useBrands.length) throw new Error(`Brand "${b.brand}" isn't one of ${brands.join(", ")}`);
  const fields = [["__RequestVerificationToken", token], ["OrderNumber", input(conf.body, "OrderNumber") || ""]];
  const fromHidden = input(conf.body, "CopyFromRetailerCode"); if (fromHidden != null) fields.push(["CopyFromRetailerCode", fromHidden]);
  fields.push(["RetailerCode", to], ["Password", target.password], ...useBrands.map((x) => ["BrandList", x]));
  let usedCats = [];
  if (kind === "category") {
    const cats = options(conf.body, "CategoryList").map((o) => o.value);
    const want = String(b.category || "").split(/[,/]/).map(norm).filter((x) => x && x !== "all" && x !== "any");
    usedCats = want.length ? cats.filter((c) => want.includes(norm(c))) : cats;
    if (!usedCats.length) usedCats = cats;
    fields.push(...usedCats.map((c) => ["CategoryList", c]));
  }
  if (/name="Mul"/.test(conf.body)) fields.push(["Mul", String(Math.min(4, Math.max(1, Math.round(+b.multiply) || 1)))]);
  const done = await s.post(decode(link), fields);
  const msg = pageMessage(done.body);
  if (!/success/i.test(msg)) throw new Error("The portal did not copy: " + (msg || `status ${done.status}`).slice(0, 200));
  return { message: msg.slice(0, 120), kind, from, to, order: input(conf.body, "OrderNumber"), brands: useBrands, categories: usedCats,
    multiply: kind === "ratings" ? null : Math.min(4, Math.max(1, Math.round(+b.multiply) || 1)) };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  let b = {};
  try { b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {}; } catch { /* empty */ }
  const s = session();
  try {
    await s.login();
    let out;
    if (b.action === "create_retailer") out = await createRetailer(s, b);
    else if (b.action === "find_retailer") {
      out = await findRetailer(s, b.query);
      if (!out) throw new Error(`No retailer "${b.query}" in Manage Retailers`);
    } else if (b.action === "report") out = await report(s, b);
    else if (b.action === "copy") out = await copy(s, b);
    else throw new Error("Unknown action");
    s.logout();
    if (out && "type_id" in out) delete out.type_id;
    return res.status(200).json(out);
  } catch (e) {
    s.logout();
    return res.status(502).json({ error: String(e?.message || e) });
  }
};
