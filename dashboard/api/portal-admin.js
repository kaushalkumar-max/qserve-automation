// Portal admin actions for test cases, done as the debug admin (PORTAL_USER / PORTAL_PASSWORD in Vercel):
//   create_retailer  - Manage Retailers > + Add New Retailer (only the required fields; the portal makes the code and password)
//   find_retailer    - look a retailer up by code or name (gives its password so the app can log in with it)
//   report           - the Reports icons on Manage Retailers: Excel / PDF download, or "Mail" them
//   copy             - Dashboard > Copy Order: Venue, Venue With Category, or Copy Ratings
//   set_targets      - Data Upload > Targets: upload rows (last year's sales, targets) for one retailer
//   set_country      - Data Upload > Retailer: upload this retailer's one row with a new Country (= its WSP price slot C1-C10)
//   upload_status    - the upload log on a Data Upload page (Prelim... / Insertion...) for a file we uploaded
//   order_status     - the retailer's order on its ASM's Retailer Status page (1 venue / 2 open portal / 3 post venue)
//   order_module     - Order Module on that page (QA portal): download the order as Excel (row or column wise), type
//                      quantities into its quantity cells and upload it again
//   deactivate       - Data Upload > Product: only the chosen options' rows, with "Product IsDeactivated" / "Size IsDeactivated" set
//   open_portal      - OPEN PORTAL on that page: the venue order becomes "Open for Post Venue Booking"
//   rating_excel     - Manage Retailers > the Rating retailer's Excel (Option Wise Ratings): its rated options, read
//   rtb_dump         - Dashboard > Dump Downloads > Download (NSM level) > NSM wise RTB Dump: Request (once an hour),
//                      then download every NSM's file and keep this retailer's rows
//   size_dump        - the same page's "Download Size Wise": one row per option, offer month and size
const zlib = require("zlib");

// which portal: the dashboard's Debug/QA switch (cookie qportal, or "portal" in the request) - same admin login on both
const PORTALS = { debug: "https://debug.qartsolutions.com", qa: "https://qa.qartsolutions.com" };
function portalOf(req, b) {
  const c = (String(req.headers?.cookie || "").match(/(?:^|;\s*)qportal=(\w+)/) || [])[1];
  const p = String((b && b.portal) || req.query?.portal || c || "debug").toLowerCase();
  return PORTALS[p] ? p : "debug";
}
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
function session(BASE) {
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


// ---- a minimal .xlsx writer (one sheet "Sample Sheet", header row coloured like the portal's templates) ----
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function zip(files) {
  const parts = [], central = []; let off = 0;
  for (const [name, str] of files) {
    // an entry is text, or { comp, crc, size } already deflated (the big product sheet, made as a stream)
    const pre = str && typeof str === "object" && !Buffer.isBuffer(str) && str.comp;
    const data = pre ? null : Buffer.from(str, "utf8"), comp = pre ? str.comp : zlib.deflateRawSync(data), nm = Buffer.from(name), crc = pre ? str.crc : crc32(data);
    const size = pre ? str.size : data.length;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(8, 8);
    h.writeUInt32LE(0, 10); h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(size, 22); h.writeUInt16LE(nm.length, 26); h.writeUInt16LE(0, 28);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0, 8); c.writeUInt16LE(8, 10);
    c.writeUInt32LE(0, 12); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(size, 24); c.writeUInt16LE(nm.length, 28);
    c.writeUInt32LE(off, 42);
    parts.push(h, nm, comp); central.push(c, nm); off += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, e]);
}
const xesc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const colName = (i) => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
function xlsx(header, rows, mandatory) {
  const cell = (v, r, c, st) => {
    const ref = colName(c) + r, s = st ? ` s="${st}"` : "";
    if (v === null || v === undefined || v === "") return st ? `<c r="${ref}"${s}/>` : "";
    if (typeof v === "number" && isFinite(v)) return `<c r="${ref}"${s}><v>${v}</v></c>`;
    return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
  };
  const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    `<row r="1">${header.map((h, c) => cell(h, 1, c, mandatory.includes(h) ? 1 : 2)).join("")}</row>` +
    rows.map((row, i) => `<row r="${i + 2}">${row.map((v, c) => cell(v, i + 2, c)).join("")}</row>`).join("") + "</sheetData></worksheet>";
  const fill = (rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
  return zip([
    ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sample Sheet" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ["xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ["xl/styles.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
      `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill("FF90EE90")}${fill("FFADD8E6")}</fills>` +
      '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fillId="2" applyFill="1"/><xf fillId="3" applyFill="1"/></cellXfs></styleSheet>'],
    ["xl/worksheets/sheet1.xml", sheet],
  ]);
}
async function uploadFile(s, path, filename, buf) {
  const fd = new FormData();
  fd.append("file", new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
  const r = await s.go(path, { method: "POST", body: fd });
  if (r.status === 302 || r.status === 301) {   // accepted: the portal redirects back to the upload page, which shows the message
    const loc = r.headers.get("location") || "";
    const back = await s.html(loc.startsWith("http") ? new URL(loc).pathname + new URL(loc).search : loc || path.replace(/\/Upload([A-Z]\w+)$/, "/$1"));
    return pageMessage(back.body) || "accepted";
  }
  const body = await r.text();
  const msg = pageMessage(body);
  if (r.status >= 400) throw new Error(`The portal refused ${filename} (${r.status}): ${msg.slice(0, 200)}`);
  return msg;
}
// read every input / select / textarea value of the first form on a page
function formValues(html) {
  const f = (String(html).match(/<form[\s\S]*?<\/form>/i) || [""])[0], out = {};
  for (const m of f.matchAll(/<input([^>]*)>/gi)) {
    const n = attr(m[1], "name"); if (!n || n === "__RequestVerificationToken") continue;
    const type = attr(m[1], "type").toLowerCase();
    if ((type === "checkbox" || type === "radio") && !/\bchecked\b/i.test(m[1])) { if (!(n in out)) out[n] = type === "checkbox" ? "False" : ""; continue; }
    if (type === "hidden" && n in out) continue;
    out[n] = type === "checkbox" ? "True" : attr(m[1], "value");
  }
  for (const m of f.matchAll(/<select([^>]*)>([\s\S]*?)<\/select>/gi)) {
    const n = attr(m[1], "name"); if (!n) continue;
    const sel = [...m[2].matchAll(/<option([^>]*)>([\s\S]*?)<\/option>/gi)].find((o) => /\bselected\b/i.test(o[1]));
    out[n] = sel ? (attr(sel[1], "value") || text(sel[2])) : "";
  }
  for (const m of f.matchAll(/<textarea([^>]*)>([\s\S]*?)<\/textarea>/gi)) out[attr(m[1], "name")] = decode(m[2]).trim();
  return out;
}

const TARGET_HEAD = ["Retailer Code", "Brand", "Category", "LS Sales Qty", "LS Sales Val", "LTLS Sales Qty", "LTLS Sales Val", "Target Qty", "Target Val", "Growth Expectation", "ICM Percentage", "Capping"];
async function setTargets(s, b) {
  const r = await findRetailer(s, b.retailer);
  if (!r) throw new Error(`Retailer ${b.retailer} not found in Manage Retailers`);
  const rows = (b.rows || []).map((x) => {
    if (!x.brand || !x.category) throw new Error("each target row needs a brand and a category");
    if (!(+x.target_qty >= 0)) throw new Error("Target Qty is mandatory in the target file");
    const n = (v) => (v === "" || v == null || isNaN(+v) ? "" : +v);
    return [r.code, String(x.brand), String(x.category), n(x.ly_qty), n(x.ly_value), n(x.ltly_qty), n(x.ltly_value), +x.target_qty, n(x.target_value), "", "", ""];
  });
  if (!rows.length) throw new Error("no target rows to upload");
  const file = `Targets_${r.code}_${Date.now().toString(36)}.xlsx`;
  const msg = await uploadFile(s, "/DataUpload/Upload/UploadTarget", file, xlsx(TARGET_HEAD, rows, ["Retailer Code", "Brand", "Target Qty"]));
  return { retailer: r.code, file, rows: rows.length, message: msg.slice(0, 200) };
}

const RETAILER_HEAD = ["Retailer Code", "Retailer Type", "Retailer Name", "Retailer Class", "Retailer Cluster", "CSA Code", "Channel Manager", "Region", "Channel", "Channel Head",
  "Location", "State", "Country", "Address", "Email", "Email CC1", "Email CC2", "Area Code", "Distributor", "ASM Name", "ASM Email Id", "MSF Code", "Password", "Phone Number",
  "Expected DOA", "BaseStock Volume", "BaseStock Option", "OTB Volume", "OTB Option", "Store Area", "Margin", "R1", "R2", "R3", "R4", "R5", "R6", "Currency"];
async function setCountry(s, b) {
  const r = await findRetailer(s, b.retailer);
  if (!r) throw new Error(`Retailer ${b.retailer} not found in Manage Retailers`);
  const country = /^c([1-9]|10)$/i.test(String(b.country || "").trim()) ? String(b.country).trim().toUpperCase() : "Default";
  const page = await s.html(`/Manage/Retailer/Edit?retailerCode=${encodeURIComponent(r.code)}`);
  const v = formValues(page.body);
  if (!v.RetailerCode) throw new Error(`Couldn't open ${r.code} in Manage Retailers > Edit`);
  // the retailer's current values (Edit page) so the upload changes only Country
  const row = {
    "Retailer Code": r.code, "Retailer Type": TYPE_NAME[+v.RetailerType] || r.type, "Retailer Name": v.RetailerName || r.name, "Retailer Class": v.RetailerClass,
    "Retailer Cluster": v.RetailerCluster, "CSA Code": v.CSACode, "Region": v.Region, "Channel": v.Channel, "Channel Head": v.ChannelHead, "Location": v.Location,
    "State": v.State, "Country": country, "Address": v.Address, "Email": v.Email, "Email CC1": v.EmailCC1, "Email CC2": v.EmailCC2, "Area Code": v.AreaCode,
    "Distributor": v.Distributer, "ASM Email Id": v.ASMEmailId, "MSF Code": v.MSF, "Password": r.password, "Phone Number": v.PhoneNumber,
    "BaseStock Volume": 0, "BaseStock Option": 0, "OTB Volume": 0, "OTB Option": 0, "Margin": 0, "R2": v.R2, "R4": v.R4, "Currency": "Default",
  };
  for (const k of ["Retailer Type", "Retailer Name", "CSA Code", "Region", "Channel", "Email", "ASM Email Id"]) if (!row[k]) throw new Error(`${r.code} has no ${k} - the retailer file needs it`);
  const file = `Retailer_${r.code}_${country}_${Date.now().toString(36)}.xlsx`;
  const msg = await uploadFile(s, "/DataUpload/Upload/UploadRetailer", file, xlsx(RETAILER_HEAD, [RETAILER_HEAD.map((h) => row[h] ?? "")],
    ["Retailer Code", "Retailer Type", "Retailer Name", "CSA Code", "Region", "Channel", "Email", "ASM Email Id"]));
  // the log on the upload page is the real answer (Prelim... / Insertion...): the test polls it with upload_status
  if (/error|invalid|missing|mandatory|failed/i.test(msg) && !/Checks Passed/i.test(msg)) throw new Error(`The portal did not accept ${file}: ${msg.slice(0, 200)}`);
  return { retailer: r.code, country, file, message: msg.slice(0, 200) };
}
async function uploadStatus(s, b) {
  const page = { retailer: "/DataUpload/Upload/Retailer", product: "/DataUpload/Upload/Product" }[norm(b.kind)] || "/DataUpload/Upload/Retailer";
  const h = await s.html(page);
  const rows = [...h.body.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) => ({ head: [...m[0].matchAll(/<th[^>]*>([\s\S]*?)<\/th>/gi)].map((c) => text(c[1])), cells: [...m[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) => text(c[1])) }));
  const head = (rows.find((r) => r.head.length > 2) || { head: [] }).head, list = rows.map((r) => r.cells).filter((c) => c.length > 2);
  const row = list.find((c) => c.some((x) => x === b.file)) || list.find((c) => c.some((x) => b.file && x.includes(b.file)));
  // the status by its heading, or the cell that reads like one (the portals' tables differ a little)
  const iS = head.findIndex((x) => /status/i.test(x)), like = (c) => c.find((x) => /^(Prelim|Insertion|Validat|Upload|Fail|Error|Complet|Process|Queue|Pending)/i.test(x));
  const status = row ? (iS >= 0 && row[iS]) || like(row) || row[2] : "not in the log yet";
  return { file: b.file, status, at: row ? row[4] : null, ...(b.file ? {} : { head, rows: list.slice(0, 6).map((c) => c.map((x) => String(x).slice(0, 60))) }) };
}

async function findRetailer(s, q) {
  q = String(q || "").trim(); if (!q) return null;
  const d = await s.json(`/Manage/Retailer/GetRetailersData?pageNumber=1&pageSize=20&searchTerm=${encodeURIComponent(q)}`);
  const list = d?.Retailers || [];
  const ms = (x) => +(String(x.CreatedAt || "").match(/-?\d+/) || [0])[0];
  const r = list.find((x) => String(x.RetailerCode).toLowerCase() === q.toLowerCase())
    || list.filter((x) => norm(x.RetailerName) === norm(q)).sort((a, b) => ms(b) - ms(a))[0]
    // a single partial match only for a name search: a retailer CODE must match exactly (QA has PR1001, not 1001)
    || (list.length === 1 && !/^[\w-]*\d[\w-]*$/.test(q) ? list[0] : null);
  return r && { code: String(r.RetailerCode), name: r.RetailerName, type: TYPE_NAME[r.RetailerType] || String(r.RetailerType),
    type_id: r.RetailerType, password: r.Password, email: r.Email, asm: r.ASMEmailId, region: r.Region };
}

// ---- Open Portal (the ASM page: Manage Retailers > ASM e-mail > Retailer Status) ----
const STATUS = { 1: "Confirmed by Retailer at Venue", 2: "Open for Post Venue Booking", 3: "Confirmed by Retailer Post Venue" };
async function orderStatus(s, b) {
  const q = String(b.retailer || "").trim();
  if (!q) throw new Error("Which retailer?");
  const d = await s.json(`/Manage/Retailer/GetRetailersData?pageNumber=1&pageSize=20&searchTerm=${encodeURIComponent(q)}`);
  const r = (d?.Retailers || []).find((x) => String(x.RetailerCode).toLowerCase() === q.toLowerCase());
  if (!r) throw new Error(`Retailer ${q} not found in Manage Retailers`);
  const asmId = (d.MapperASM || {})[r.ASMEmailId];
  if (!asmId) throw new Error(`Retailer ${q} has no ASM page (ASM e-mail ${r.ASMEmailId || "empty"})`);
  const p = new URLSearchParams({ asmId, status: "", pageNumber: "1", pageSize: "15", retailerCode: String(r.RetailerCode) });
  const st = await s.json(`/Reports/BookingPortalSummary/GetRetailerData?${p}`);
  const row = (st?.RetailerStatus || []).find((x) => String(x.RetailerCode).toLowerCase() === q.toLowerCase());
  return { retailer: String(r.RetailerCode), asm: r.ASMEmailId, asm_id: asmId,
    order_id: row?.OrderId || null, status: row ? row.Status : null, status_name: row ? (STATUS[row.Status] || `status ${row.Status}`) : "no confirmed order",
    venue_qty: row?.VenueBookedQuantity ?? null, current_qty: row?.CurrentQuantity ?? null };
}
// OPEN PORTAL on the ASM page (after "I hereby confirm ... AGREE"): the portal calls OpenOrder_3
async function openPortal(s, b) {
  const before = await orderStatus(s, b);
  if (!before.order_id) throw new Error(`${before.retailer} has no confirmed order yet, so there is nothing to open (book and Submit in the app first)`);
  if (before.status === 2) return { ...before, message: "Already open for post venue booking" };
  if (before.status !== 1) throw new Error(`${before.retailer}'s order is "${before.status_name}"; OPEN PORTAL is only shown for orders confirmed at the venue`);
  const p = new URLSearchParams({ coid: String(before.order_id), asmId: before.asm_id, retailerCode: before.retailer });
  const res = await s.html(`/Reports/BookingPortalSummary/OpenOrder_3?${p}`, { headers: { "X-Requested-With": "XMLHttpRequest" } });
  const msg = text(res.body).replace(/^"|"$/g, "").slice(0, 160);
  const after = await orderStatus(s, b);
  if (after.status !== 2) throw new Error(`The portal answered "${msg || res.status}" but the order is still "${after.status_name}"`);
  return { ...after, message: msg || "Changed status to: OpenForPostVenueBooking" };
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
  const name = String(b.name || "").replace(/[^\w .-]/g, "").trim().slice(0, 40) || `Claude Test Retailer ${tag}`;
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "").slice(0, 30) || "test";
  const res = await s.post("/Manage/Retailer/Create_New", [
    ["__RequestVerificationToken", token], ["RetailerCode", ""], ["RetailerType", type.value], ["RetailerName", name],
    ["CSACode", pick("CSACode", "1234")], ["Channel", pick("Channel", "Test")], ["ASMEmailId", pick("ASMEmailId", "asm@test.com")],
    ["MSF", ""], ["Address", ""], ["AreaCode", ""], ["Location", ""], ["State", ""], ["Region", pick("Region", b.region || "North")],
    ["Email", `${slug}.${tag}@test.com`], ["PhoneNumber", ""], ["Distributer", pick("Distributer", "")],
  ]);
  if (res.status !== 302) throw new Error("The portal did not create the retailer: " + pageMessage(res.body).slice(0, 200));
  // names repeat from run to run, the e-mail doesn't: only the retailer with the e-mail just used is the new one. The
  // portal can need a few seconds before its search finds it. Never settle for one with the same name - it may hold an old order.
  const mail = `${slug}.${tag}@test.com`; let r = null;
  for (let i = 0; i < 12 && !r; i++) {
    if (i) await new Promise((ok) => setTimeout(ok, 1500));
    for (const term of [mail, name]) {
      const d = await s.json(`/Manage/Retailer/GetRetailersData?pageNumber=1&pageSize=${term === mail ? 50 : 200}&searchTerm=${encodeURIComponent(term)}`).catch(() => null);
      const hit = (d?.Retailers || []).find((x) => String(x.Email || "").toLowerCase() === mail);
      if (hit) { r = await findRetailer(s, String(hit.RetailerCode)); break; }
    }
  }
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

// ---- a minimal .xlsx reader (first sheet; shared and inline strings) -> array of row objects keyed by the header ----
function readXlsx(buf) {
  const files = {};
  let eo = buf.length - 22; while (eo >= 0 && buf.readUInt32LE(eo) !== 0x06054b50) eo--;
  if (eo < 0) throw new Error("not an Excel file");
  const n = buf.readUInt16LE(eo + 10); let p = buf.readUInt32LE(eo + 16);
  for (let i = 0; i < n; i++) {
    const m = buf.readUInt16LE(p + 10), cs = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    files[buf.slice(p + 46, p + 46 + nl).toString("utf8")] = { m, cs, lo }; p += 46 + nl + el + cl;
  }
  const get = (name) => {
    const f = files[name]; if (!f) return "";
    const lnl = buf.readUInt16LE(f.lo + 26), lel = buf.readUInt16LE(f.lo + 28);
    const data = buf.slice(f.lo + 30 + lnl + lel, f.lo + 30 + lnl + lel + f.cs);
    return (f.m === 0 ? data : zlib.inflateRawSync(data)).toString("utf8");
  };
  const unx = (t) => decode(String(t).replace(/<[^>]+>/g, ""));
  const strs = [...get("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unx(m[1]));
  const sheet = Object.keys(files).filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort()[0];
  const rows = {};
  for (const m of get(sheet).matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const a = m[1], inner = m[2] || "", r = a.match(/r="([A-Z]+)(\d+)"/); if (!r) continue;
    const t = (a.match(/t="(\w+)"/) || [])[1]; let v = (inner.match(/<v>([^<]*)<\/v>/) || [])[1];
    if (t === "s") v = strs[+v]; else if (t === "inlineStr") v = unx(inner); else if (v != null) v = decode(v);
    (rows[+r[2]] ||= {})[r[1]] = v;
  }
  const nums = Object.keys(rows).map(Number).sort((a, b) => a - b);
  if (!nums.length) return [];
  const head = rows[nums[0]], cols = Object.keys(head);
  return nums.slice(1).map((k) => Object.fromEntries(cols.map((c) => [String(head[c]).trim(), rows[k][c] ?? ""])));
}
const pick = (row, ...names) => { for (const n of names) { const k = Object.keys(row).find((x) => norm(x) === norm(n)); if (k && row[k] !== "") return row[k]; } return ""; };

async function ratingExcel(s, b) {
  const r = await findRetailer(s, b.retailer);
  if (!r) throw new Error(`Retailer ${b.retailer} not found in Manage Retailers`);
  const res = await s.go(`/Reports/DumpReports/OptionWiseRatingsForMSF?retailerCode=${encodeURIComponent(r.code)}`);
  const type = res.headers.get("content-type") || "";
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok || /text\/html/i.test(type)) throw new Error(`The portal gave no rating Excel for ${r.code}: ${pageMessage(buf.toString("utf8")).slice(0, 160)}`);
  const rows = readXlsx(buf);
  const head = rows.length ? Object.keys(rows[0]) : [];
  const lines = rows.map((x) => ({ option: String(pick(x, "Option", "Option Name", "Article")).trim(), rating: String(pick(x, "Rating", "Grade", "Ratings")).trim(),
    retailer: String(pick(x, "Retailer Code", "RetailerCode")).trim(), brand: pick(x, "Brand"), category: pick(x, "Category") }))
    .filter((x) => x.option && (!x.retailer || x.retailer === r.code));
  return { retailer: r.code, type: TYPE_NAME[r.type_id] || "", columns: head, rows: lines, count: lines.length };
}

// Dashboard > Dump Downloads > Download (NSM level): on "Request" the portal writes one Excel per NSM, once an hour. Asks for a
// new one when it may, reads every NSM's file and hands `read` this retailer's rows
const DUMPS = {
  rtb: { type: "NSMWiseRTB", log: "NSMWiseRTBDumpDataLog", name: "NSM wise RTB Dump", say: "RTB dump" },
  size: { type: "Size", log: "SizeDumpDataLog", name: "Download Size Wise", say: "size wise dump", days: 10 },
};
async function nsmDump(s, b, kind, read) {
  const K = DUMPS[kind], r = await findRetailer(s, b.retailer);
  if (!r) throw new Error(`Retailer ${b.retailer} not found in Manage Retailers`);
  const P = "/Reports/DumpNSM/";
  const when = (d) => { const m = String(d || "").match(/\/Date\((\d+)\)\//); return m ? +m[1] : Date.parse(d) || 0; };
  const latest = async () => {
    const list = await s.json(P + "GetDump");
    return (list || []).map((x) => x && x[K.log]).filter((x) => x && x.FileName && x.FileName !== "null")
      .map((x) => ({ nsm: x.Name, file: x.FileName, at: when(x.UpdateDateValue) || Date.parse(x.UpdateDate) || 0, label: x.UpdateDate }));
  };
  const details = await s.json(P + "RequestDetails");
  const log = details && details[K.log];
  const lastReq = log ? (when(log.UpdateDateValue) || Date.parse(log.UpdateDate) || 0) : 0;
  const since = +b.since || 0;
  let requested = false, nextAt = lastReq ? lastReq + 60 * 60 * 1000 : 0, note = "";
  if (!lastReq || Date.now() >= nextAt) {
    const day = (n) => new Date(Date.now() + 19800000 - n * 86400000).toISOString().slice(0, 10).split("-").reverse().join("/");   // India's date, as the page sends it
    const range = K.days ? `&fromDate=${encodeURIComponent(day(K.days))}&tillDate=${encodeURIComponent(day(0))}` : "";
    await s.go(P + "RequestDump?DumpType=" + K.type + range, { headers: { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" } });
    requested = true; const t0 = Date.now(), nsms = ((await s.json(P + "GetDump")) || []).length; nextAt = t0 + 60 * 60 * 1000;
    for (let i = 0, had = -1, still = 0; i < 45; i++) {   // the files are written in some seconds, one NSM after the other
      const n = (await latest()).filter((x) => x.at >= t0 - 5000).length; still = n === had ? still + 1 : 0; had = n;
      if ((nsms && n >= nsms) || (n && still >= 8)) break;
      await new Promise((ok) => setTimeout(ok, 2000));
    }
  } else note = `the portal allows one ${K.say} request an hour - the last one was ${new Date(lastReq).toISOString()}, next at ${new Date(nextAt).toISOString()}`;
  const files = await latest();
  if (!files.length) throw new Error(`No ${K.name} file on the portal yet`);
  const rows = [], used = [];
  for (const f of files) {
    await s.go(P + "Download?filename=" + encodeURIComponent(f.file), { headers: { "X-Requested-With": "XMLHttpRequest" } });
    const res = await s.go(P + "GetFile?filename=" + encodeURIComponent(f.file));
    const buf = Buffer.from(await res.arrayBuffer());
    let data = []; try { data = readXlsx(buf); } catch { continue; }
    const mine = data.filter((x) => String(pick(x, "Retailer Code", "RetailerCode")).trim() === r.code);
    used.push({ nsm: f.nsm, at: new Date(f.at).toISOString(), rows: data.length, retailer_rows: mine.length, ...(b.columns ? { columns: Object.keys(data[0] || {}) } : {}) });
    for (const x of mine) rows.push(read(x));
  }
  // how old the numbers are: the file this retailer stands in counts, the other NSMs' files do not
  const own = kind === "rtb" ? [] : used.filter((u) => u.retailer_rows).map((u) => Date.parse(u.at)), dumpAt = Math.max(...(own.length ? own : files.map((f) => f.at)));
  return { retailer: r.code, requested, dump_at: new Date(dumpAt).toISOString(), fresh: !since || dumpAt >= since, next_request_at: new Date(nextAt).toISOString(),
    note, files: used, rows, count: rows.length };
}
const rtbDump = (s, b) => nsmDump(s, b, "rtb", (x) => ({ option: String(pick(x, "Option")).trim(), size: String(pick(x, "Size")).trim(), ratio: +pick(x, "Size Ratio") || 0,
  rating: String(pick(x, "Rating")).trim(), sets: +pick(x, "Sets") || 0, quantity: +pick(x, "Quantity") || 0, delivery: String(pick(x, "Delivery")).trim(),
  category: pick(x, "Category"), brand: pick(x, "Brand"), last_sync: pick(x, "Last Sync Time") }));
const sizeDump = (s, b) => nsmDump(s, b, "size", (x) => ({ option: String(pick(x, "Option", "Option Name", "Article")).trim(), size: String(pick(x, "Size")).trim(), delivery: String(pick(x, "Delivery", "Offer Month", "OfferMonth")).trim(),
  quantity: +pick(x, "Current Quantity", "Quantity", "Qty", "Booked Quantity") || 0 }));


// ---- product master between portals (Data Upload > Product: "Download Data" = the portal's current product master) ----
const PM_GREEN = ["Season", "Brand", "Category", "SubCategory", "MRP", "OfferMonth", "Style Name", "Color", "Option", "Size", "QR Code"];
async function downloadProducts(s) {
  const base = "/DataUpload/Upload/";
  const tryGet = async () => {
    let r = await s.go(base + "DownloadProductData");
    // the portal answers with a redirect to the file in its storage: follow it (a signed link - no portal cookie)
    for (let k = 0; k < 3 && r.status >= 300 && r.status < 400 && r.headers.get("location"); k++) {
      const loc = r.headers.get("location");
      r = /^https?:/i.test(loc) ? await fetch(loc) : await s.go(loc.startsWith("/") ? loc : base + loc);
    }
    const t = r.headers.get("content-type") || ""; const buf = Buffer.from(await r.arrayBuffer());
    return { status: r.status, type: t, buf, xlsx: buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50 }; };
  let d = await tryGet();
  if (!d.xlsx) {   // no file ready: ask the portal to make one, then fetch it
    await s.go(base + "RequestProductData");
    for (let i = 0; i < 12 && !d.xlsx; i++) { await new Promise((r) => setTimeout(r, 2500)); d = await tryGet(); }
  }
  if (!d.xlsx) throw new Error(`The portal gave no product file (${d.status} ${d.type}): ${pageMessage(d.buf.toString("utf8")).slice(0, 160)}`);
  return d.buf;
}
function brandCounts(rows) {
  const c = {}; for (const r of rows) { const k = pick(r, "Brand") || "(none)"; const o = pick(r, "Option"); (c[k] ||= { rows: 0, options: new Set() }).rows++; c[k].options.add(o); }
  return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, { rows: v.rows, options: v.options.size }]));
}
// read-only: what a portal's product master holds, by brand
async function productData(s, b, portal) {
  const buf = await downloadProducts(s);
  const f = await filterProductSheet(buf, []);
  return { portal, bytes: buf.length, rows: f.total, brands: f.all };
}
// copy the chosen brands' product rows from one portal's product master to another's (Data Upload > Product upload).
// Lean: the sheet is filtered as XML (no row objects - the full master is too big for memory that way); every other
// part of the workbook (shared strings, styles) is kept as the portal made it.
function unzipAll(buf) {
  let eo = buf.length - 22; while (eo >= 0 && buf.readUInt32LE(eo) !== 0x06054b50) eo--;
  if (eo < 0) throw new Error("not an Excel file");
  const n = buf.readUInt16LE(eo + 10); let p = buf.readUInt32LE(eo + 16); const out = [];
  for (let i = 0; i < n; i++) {
    const m = buf.readUInt16LE(p + 10), cs = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString("utf8"); p += 46 + nl + el + cl;
    const lnl = buf.readUInt16LE(lo + 26), lel = buf.readUInt16LE(lo + 28);
    const data = buf.slice(lo + 30 + lnl + lel, lo + 30 + lnl + lel + cs);
    out.push([name, (m === 0 ? data : zlib.inflateRawSync(data))]);
  }
  return out;
}
// stream the product sheet row by row (the export's sheet is ~0.5 GB unpacked): count brands, and when `out` is
// asked for, deflate the kept rows (renumbered) into a new sheet as they pass - nothing big is held in memory
async function filterProductSheet(buf, brands, out = false) {
  const { StringDecoder } = require("string_decoder");
  let eo = buf.length - 22; while (eo >= 0 && buf.readUInt32LE(eo) !== 0x06054b50) eo--;
  if (eo < 0) throw new Error("not an Excel file");
  const n = buf.readUInt16LE(eo + 10); let p = buf.readUInt32LE(eo + 16); const entries = [];
  for (let i = 0; i < n; i++) {
    const m = buf.readUInt16LE(p + 10), cs = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString("utf8"); p += 46 + nl + el + cl;
    const lnl = buf.readUInt16LE(lo + 26), lel = buf.readUInt16LE(lo + 28);
    entries.push({ name, m, data: buf.subarray(lo + 30 + lnl + lel, lo + 30 + lnl + lel + cs) });
  }
  const small = (e) => (e.m === 0 ? e.data : zlib.inflateRawSync(e.data)).toString("utf8");
  const ssE = entries.find((e) => e.name === "xl/sharedStrings.xml");
  const ss = ssE ? [...small(ssE).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decode(m[1].replace(/<[^>]+>/g, ""))) : [];
  const sheetE = entries.find((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name));
  const val = (cell) => { if (!cell) return ""; const t = (cell.match(/\bt="(\w+)"/) || [])[1]; const v = (cell.match(/<v>([^<]*)<\/v>/) || [])[1];
    if (t === "s") return ss[+v] ?? ""; if (t === "inlineStr") return decode(cell.replace(/<[^>]+>/g, "")); return v != null ? decode(v) : ""; };
  const cellAt = (row, col) => { if (!col) return null; const m = row.match(new RegExp(`<c r="${col}\\d+"[^>]*?(?:\\/>|>[\\s\\S]*?<\\/c>)`)); return m ? m[0] : null; };
  const renum = (row, k) => row.replace(/(<row\b[^>]*?\br=")\d+"/, `$1${k}"`).replace(/(<c r="[A-Z]+)\d+"/g, `$1${k}"`);

  // output: a deflate stream for the new sheet, with its crc and size kept as it goes
  let def = null, comp = [], crc = 0, size = 0;
  const write = (str) => { if (!def) return; const b = Buffer.from(str, "utf8"); crc = zlib.crc32(b, crc); size += b.length; def.write(b); };
  if (out) { def = zlib.createDeflateRaw({ level: 6 }); def.on("data", (c) => comp.push(c)); }

  const counts = {}; let total = 0, kept = 0, brandCol = null, optCol = null, header = null, head = null, rest = "";
  const dec = new StringDecoder("utf8");
  const handle = (row) => {
    if (!header) {
      header = row;
      for (const c of row.matchAll(/<c r="([A-Z]+)\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)) { const h = norm(val(c[0])); if (h === "brand") brandCol = c[1]; if (h === "option") optCol = c[1]; }
      if (!brandCol) throw new Error("product sheet has no Brand column");
      write(renum(row, 1)); return;
    }
    total++;
    const brand = String(val(cellAt(row, brandCol))).trim();
    const k = counts[brand] ||= { rows: 0, options: new Set() }; k.rows++; k.options.add(val(cellAt(row, optCol)));
    if (brands.includes(norm(brand))) { kept++; write(renum(row, kept + 1)); }
  };
  const feed = (text) => {
    rest += text;
    if (head == null) {
      const a = rest.indexOf("<sheetData>"); if (a < 0) return;
      head = rest.slice(0, a).replace(/<dimension [^>]*\/>/, ""); write(head + "<sheetData>"); rest = rest.slice(a + 11);
    }
    let from = 0;
    for (;;) {
      const s0 = rest.indexOf("<row", from); if (s0 < 0) break;
      const gt = rest.indexOf(">", s0); if (gt < 0) break;
      if (rest[gt - 1] === "/") { from = gt + 1; continue; }   // an empty row
      const e = rest.indexOf("</row>", gt); if (e < 0) { from = s0; break; }
      handle(rest.slice(s0, e + 6)); from = e + 6;
    }
    rest = rest.slice(from);
  };
  const inf = zlib.createInflateRaw();
  await new Promise((resolve, reject) => {
    inf.on("data", (c) => { try { feed(dec.write(c)); } catch (e) { inf.destroy(); reject(e); } });
    inf.on("end", resolve); inf.on("error", reject);
    const D = sheetE.data, step = 1 << 20;
    (async () => { for (let o = 0; o < D.length; o += step) { if (!inf.write(D.subarray(o, o + step))) await new Promise((r) => inf.once("drain", r)); } inf.end(); })().catch(reject);
  });
  feed(dec.end());
  const tailAt = rest.indexOf("</sheetData>");
  write(tailAt >= 0 ? rest.slice(tailAt) : "</sheetData></worksheet>");
  const all = Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, { rows: v.rows, options: v.options.size }]));
  const keptCounts = Object.fromEntries(Object.entries(all).filter(([k]) => brands.includes(norm(k))));
  let file = null;
  if (def) {
    await new Promise((r) => { def.on("end", r); def.end(); });
    const files = entries.map((e) => [e.name, e === sheetE ? { comp: Buffer.concat(comp), crc: crc >>> 0, size } : small(e)]);
    file = zip(files);
  }
  return { total, all, kept: keptCounts, rows: kept, file };
}
async function copyProducts(sTo, b, portalTo) {
  const from = String(b.from || "debug").toLowerCase();
  if (!PORTALS[from] || from === portalTo) throw new Error(`copy from "${from}" to "${portalTo}"?`);
  const brands = (b.brands || []).map((x) => norm(x));
  if (!brands.length) throw new Error("which brands?");
  const sFrom = session(PORTALS[from]); await sFrom.login();
  const buf = await downloadProducts(sFrom);
  const f = await filterProductSheet(buf, brands, !b.dry);
  if (!f.rows) throw new Error(`no ${b.brands.join(" / ")} rows in ${from}'s product master (brands there: ${Object.keys(f.all).join(", ")})`);
  if (b.dry) return { from, to: portalTo, source_bytes: buf.length, source_rows: f.total, source_brands: f.all, would_upload: f.kept, rows: f.rows };
  const file = `product_${b.brands.map((x) => String(x).replace(/\W+/g, "")).join("_")}_from_${from}.xlsx`;
  const msg = await uploadFile(sTo, "/DataUpload/Upload/UploadProduct", file, f.file);
  return { from, to: portalTo, file, uploaded: f.kept, rows: f.rows, message: msg };
}

// ---- Order Module (QA portal: ASM page > Retailer Status > Order Module) ----
// Download the retailer's order as Excel, type quantities into it and upload it again, as a person does. The sheet is
// protected and only its quantity cells are open for typing, so only those are written. Row wise = one row per option,
// delivery and size with a Quantity column (AK). Column wise = one row per option and delivery with a column per size.
// The same file serves Booking and Rating retailers (the grade stands in "Partner Rating").
// The portal refuses files above about 15 MB and a row wise file is 18-24 MB. So the whole row wise file is never uploaded:
// the rows that are needed (the order's and the typed ones) go into a small Excel under the same headings, as a person does
// by copying them into a new one. Rows that are not in the file keep their quantity. Column wise (6 MB) is uploaded whole.
const OM = { row: ["DownloadRowWise", "UploadOrderRowWise2"], column: ["DownloadColumnWiseAsync", "UploadOrderColumnWise2"] };
function zipEntries(buf) {
  let eo = buf.length - 22; while (eo >= 0 && buf.readUInt32LE(eo) !== 0x06054b50) eo--;
  if (eo < 0) throw new Error("not an Excel file");
  const n = buf.readUInt16LE(eo + 10); let p = buf.readUInt32LE(eo + 16); const out = [];
  for (let i = 0; i < n; i++) {
    const m = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), cs = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString("utf8"); p += 46 + nl + el + cl;
    const at = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
    out.push({ name, m, crc, size, data: buf.subarray(at, at + cs) });
  }
  return out;
}
const entryText = (e) => (e.m === 0 ? e.data : zlib.inflateRawSync(e.data)).toString("utf8");
// stream a sheet row by row (it is over 200 MB unpacked) into a new deflated copy; onRow gets each row's XML and gives back
// what to write ("" = keep it for later), onRow(null) at the end gives back what is still kept
// small = the few rows that are kept come back as text, not deflated
async function rewriteSheet(entry, onRow, small) {
  const { StringDecoder } = require("string_decoder"), { once } = require("events");
  const dec = new StringDecoder("utf8"), def = zlib.createDeflateRaw({ level: 6 }), comp = [], kept = [];
  let crc = 0, size = 0, full = false, rest = "", open = false;
  def.on("data", (c) => comp.push(c));
  const write = (str) => { if (!str) return; if (small) return void kept.push(str); const b = Buffer.from(str, "utf8"); crc = zlib.crc32(b, crc); size += b.length; if (!def.write(b)) full = true; };
  const feed = (t) => {
    rest += t;
    if (!open) { const a = rest.indexOf("<sheetData>"); if (a < 0) return; write(rest.slice(0, a + 11)); rest = rest.slice(a + 11); open = true; }
    let from = 0;
    for (;;) {
      const a = rest.indexOf("<row", from); if (a < 0) break;
      const gt = rest.indexOf(">", a); if (gt < 0) break;
      const e = rest[gt - 1] === "/" ? gt + 1 : rest.indexOf("</row>", gt) + 6; if (e < 6) break;
      write(onRow(rest.slice(a, e))); from = e;
    }
    rest = rest.slice(from);
  };
  const inf = entry.m === 0 ? [entry.data] : zlib.createInflateRaw({ chunkSize: 1 << 18 }); if (entry.m !== 0) inf.end(entry.data);
  for await (const c of inf) { feed(dec.write(c)); if (full) { full = false; await once(def, "drain"); } }
  feed(dec.end()); write(onRow(null)); write(rest);
  if (small) return kept.join("");
  const ended = once(def, "end"); def.end(); await ended;
  return { comp: Buffer.concat(comp), crc: crc >>> 0, size };
}
// a row under another number (its cells and plain formulas follow)
function renumber(x, to) {
  const no = x.match(/^<row[^>]*? r="(\d+)"/)[1]; if (+no === to) return x;
  return x.replace(new RegExp(`( r="[A-Z]*)${no}"`, "g"), `$1${to}"`)
    .replace(/<f>([^<"]*)<\/f>/g, (m, f) => `<f>${f.replace(new RegExp(`\\b([A-Z]{1,3})${no}\\b`, "g"), `$1${to}`)}</f>`);
}
// a sheet with few rows of a big workbook: only the shared texts it uses, its ranges ending at its last row
function ownTexts(sheet, ssText, last) {
  const si = [...ssText.matchAll(/<si>[\s\S]*?<\/si>|<si\/>/g)].map((m) => m[0]), at = new Map();
  const out = sheet.replace(/(<c [^>]*?t="s"[^>]*><v>)(\d+)(<\/v>)/g, (_, a, k, z) => { if (!at.has(k)) at.set(k, at.size); return a + at.get(k) + z; })
    .replace(/(<dimension ref="[A-Z]+\d+:[A-Z]+)\d+"/, `$1${last}"`).replace(/( sqref="[A-Z]+\d+:[A-Z]+)\d+"/g, `$1${last}"`);
  return [out, `<?xml version="1.0" encoding="utf-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${at.size}" uniqueCount="${at.size}">${[...at.keys()].map((k) => si[+k]).join("")}</sst>`];
}
// plan: { change, zero, add, sizes, qty } - the first `change` options of the order get `qty` (in the sizes they hold; a graded
// option without pieces in its first sizes), the next `zero` are typed to 0, and `add` options that are not in the order yet
// get `qty` in their first sizes. only = the new file holds just the headings, the order's rows and the typed ones, numbered
// again from row 4. Returns the new file and what was typed.
async function typeQuantities(buf, format, plan) {
  const entries = zipEntries(buf), find = (re) => entries.find((e) => re.test(e.name));
  const ssE = find(/^xl\/sharedStrings\.xml$/), sheetE = find(/^xl\/worksheets\/sheet\d+\.xml$/);
  if (!sheetE) throw new Error("the Order Module file has no sheet");
  const ssText = ssE ? entryText(ssE) : "", ss = [...ssText.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decode(m[1].replace(/<[^>]+>/g, "")));
  const row = format === "row", left = { change: +plan.change || 0, zero: +plan.zero || 0, add: +plan.add || 0 };
  const sizes = Math.max(1, +plan.sizes || 1), qty = Math.min(999, Math.max(0, Math.round(+plan.qty || 0)));
  const cell = (x, ref) => {
    const a = x.indexOf(`<c r="${ref}"`); if (a < 0) return null;
    const gt = x.indexOf(">", a); if (x[gt - 1] === "/") return { a, e: gt + 1, v: "" };
    const e = x.indexOf("</c>", gt) + 4, v = (x.slice(gt + 1, e - 4).match(/<v>([^<]*)<\/v>/) || [])[1];
    return { a, e, v: v == null ? "" : / t="s"/.test(x.slice(a, gt)) ? ss[+v] ?? "" : decode(v) };
  };
  const put = (x, ref, n) => {
    const c = cell(x, ref), st = (x.slice(c.a, x.indexOf(">", c.a)).match(/ s="\d+"/) || [""])[0];
    return x.slice(0, c.a) + `<c r="${ref}"${st}><v>${n}</v></c>` + x.slice(c.e);
  };
  let next = 4;                                                       // only: the next row number (1-3 are the headings)
  let col = null, sizeCols = [], group = null, rows = 0, before = 0, after = 0; const edits = [], order = {}, was = {}, ratings = {}, seen = { options: 0, booked: 0, rated: 0 };
  const flush = () => {
    if (!group) return "";
    const g = group; group = null; seen.options++;
    const booked = g.cells.filter((c) => c.q > 0), old = booked.reduce((a, c) => a + c.q, 0); before += old;
    if (g.rating) { seen.rated++; ratings[g.option] = g.rating; }
    if (old) { seen.booked++; was[g.option] = old; }
    const first = () => { const d = g.cells[0]?.delivery; return g.cells.filter((c) => c.delivery === d).slice(0, sizes); };
    let todo = null, how = "";
    if (old || g.rating) {
      if (left.change > 0) { left.change--; how = "changed"; todo = (old ? booked : first()).map((c) => [c, c.q === qty ? Math.min(999, qty + 1) : qty]); }
      else if (left.zero > 0 && old) { left.zero--; how = "to 0"; todo = booked.map((c) => [c, 0]); }
    } else if (left.add > 0 && g.cells.length) { left.add--; how = "new"; todo = first().map((c) => [c, qty]); }
    for (const [c, n] of todo || []) { g.rows[c.i] = put(g.rows[c.i], c.ref, n); edits.push({ option: g.option, delivery: c.delivery, size: c.size, from: c.q, to: n, how, ...(g.rating ? { rating: g.rating } : {}) }); c.q = n; }
    const now = g.cells.reduce((a, c) => a + c.q, 0); after += now; if (now) order[g.option] = now;
    if (!plan.only) return g.rows.join("");
    const keep = new Set([...g.cells.filter((c) => c.q > 0), ...(todo || []).map(([c]) => c)].map((c) => c.i));   // the lines of the order and what was typed
    return g.rows.filter((_, i) => keep.has(i)).map((x) => renumber(x, next++)).join("");
  };
  const sheet = await rewriteSheet(sheetE, (x) => {
    if (x === null) return flush();
    const no = (x.match(/^<row[^>]*? r="(\d+)"/) || [])[1];
    if (!col) {                                                       // the headings are in row 3
      const h = {}; for (const m of x.matchAll(/<c r="([A-Z]+)\d+"/g)) { const v = String(cell(x, m[1] + no)?.v || "").trim(); if (v && !(v in h)) h[v] = m[1]; if (v) sizeCols.push([m[1], v]); }
      if (h.Option && h.Delivery && (row ? h.Quantity && h.Size : h["Actual Depth"])) {
        col = h; const k = sizeCols.findIndex(([, v]) => v === "Actual Depth"); sizeCols = row ? [] : sizeCols.slice(k + 1);
      } else sizeCols = [];
      return x;
    }
    const option = String(cell(x, col.Option + no)?.v || "").trim(); if (!option) return flush() + (plan.only ? "" : x);
    let out = ""; if (!group || group.option !== option) { out = flush(); group = { option, rating: "", rows: [], cells: [] }; }
    rows++; const i = group.rows.push(x) - 1, delivery = String(cell(x, col.Delivery + no)?.v || "").trim();
    group.rating ||= String((col["Partner Rating"] && cell(x, col["Partner Rating"] + no)?.v) || "").trim();
    if (row) { const c = cell(x, col.Quantity + no); if (c) group.cells.push({ i, ref: col.Quantity + no, delivery, size: String(cell(x, col.Size + no)?.v || "").trim(), q: +c.v || 0 }); }
    else for (const [L, size] of sizeCols) { const c = cell(x, L + no); if (c && c.v !== "") group.cells.push({ i, ref: L + no, delivery, size, q: +c.v || 0 }); }
    return out;
  }, plan.only);
  if (!col) throw new Error("the Order Module file has no Option / Delivery / Quantity headings");
  let sheetOut = sheet, texts = null;
  if (plan.only) [sheetOut, texts] = ownTexts(sheet, ssText, Math.max(4, next - 1));   // and only the texts these rows use
  const file = zip(entries.map((e) => [e.name, e === sheetE ? sheetOut : e === ssE && texts ? texts
    : e.m === 8 ? { comp: e.data, crc: e.crc, size: e.size } : entryText(e)]));
  return { file, rows, kept: plan.only ? next - 4 : rows, before, after, edits, order, was, ratings, seen };
}
async function orderModule(s, b, portal, say = () => {}) {
  if (portal !== "qa") throw new Error("the Order Module is only on the QA portal - switch the dashboard to QA");
  const format = /col/i.test(String(b.format || "")) ? "column" : "row", [get, put] = OM[format], P = "/Reports/BookingPortalSummary/";
  const r = await orderStatus(s, b);
  if (![2, 3].includes(r.status)) throw new Error(`${r.retailer}'s order is "${r.status_name}" - the Order Module button is only there once the retailer is Open Portal`);
  const t0 = Date.now(), secs = (t) => Math.round((Date.now() - t) / 100) / 10;
  say(`downloading ${r.retailer}'s Order Module (${format} wise) - the portal needs 30 to 60 seconds`);
  const res = await s.go(`${P}${get}?retailerCode=${encodeURIComponent(r.retailer)}`), buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error(`the portal gave no Order Module file (${res.status}): ${pageMessage(buf.toString("utf8")).slice(0, 160)}`);
  const name = ((res.headers.get("content-disposition") || "").match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i) || [])[1] || `(${r.retailer})_Order_All_${format === "row" ? "RowWise" : "ColumnWise"}.xlsx`;
  const got = { retailer: r.retailer, order_id: r.order_id, format, file: name, mb: Math.round(buf.length / 104857.6) / 10, download_s: secs(t0), venue_qty: r.venue_qty, qty_before: r.current_qty };
  say(`downloaded ${got.mb} MB in ${got.download_s}s - ${format === "row" ? "taking out the rows that are needed and " : ""}typing the quantities`);
  const t1 = Date.now(), f = await typeQuantities(buf, format, { ...b, only: format === "row" });
  const typed = {};                                                   // what was typed, by kind: options, quantities, two examples
  for (const e of f.edits) { const k = (typed[e.how] ||= { options: new Set(), cells: 0, first: [] }); k.options.add(e.option); k.cells++; if (k.first.length < 2) k.first.push(e); }
  for (const k of Object.values(typed)) k.options = k.options.size;
  Object.assign(got, { rows: f.rows, rows_uploaded: f.kept, excel_before: f.before, excel_after: f.after, typed, typed_cells: f.edits.length, order: f.order, was: f.was, ratings: f.ratings, seen: f.seen, edit_s: secs(t1), uploaded_kb: Math.round(f.file.length / 1024) });
  if (b.dry) return got;
  if (!f.edits.length) throw new Error(`nothing to type: the file has ${f.seen.booked} booked and ${f.seen.rated} rated option(s)`);
  const t2 = Date.now(), size = got.uploaded_kb < 1000 ? `${got.uploaded_kb} KB` : `${Math.round(got.uploaded_kb / 102.4) / 10} MB`;
  say(`typed ${f.edits.length} quantities - uploading ${format === "row" ? `only their ${f.kept} rows` : "the file"} (${size})`);
  const fd = new FormData();
  fd.append("file", new Blob([f.file], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), name);
  fd.append("asmId", r.asm_id); fd.append("retailerCode", r.retailer);
  const up = await s.go(P + put, { method: "POST", body: fd }); got.answer = text(await up.text()).replace(/^"|"$/g, "").slice(0, 300);
  if (!up.ok) throw new Error(`the portal refused the uploaded Order Module (${up.status}): ${got.answer.slice(0, 200)}`);
  got.upload_s = secs(t2);
  if (!/success/i.test(got.answer)) throw new Error(`the portal did not take the uploaded Order Module (${size}): "${got.answer.slice(0, 200)}"`);
  say(`uploaded in ${got.upload_s}s - waiting for the new quantity on Retailer Status`);
  return got;
}

// ---- deactivate options or sizes (Data Upload > Product: "Product IsDeactivated", "Size IsDeactivated") ----
// Only the chosen options' rows are uploaded, with the values the portal has: they are read from the newest product upload in
// the portal's upload log that holds the option (else from its product export). Only the two flag columns are changed.
// options: [{ option, product: true|false, sizes: ["M", ...] }] - a product or size that is not named becomes active.
async function portalFile(s, href) {                                  // a download that redirects to the portal's storage
  let r = await s.go(href.startsWith("/") ? href : "/DataUpload/Upload/" + href);
  for (let k = 0; k < 3 && r.status >= 300 && r.status < 400 && r.headers.get("location"); k++) {
    const loc = r.headers.get("location"); r = /^https?:/i.test(loc) ? await fetch(loc) : await s.go(loc.startsWith("/") ? loc : "/DataUpload/Upload/" + loc);
  }
  const buf = Buffer.from(await r.arrayBuffer()); return buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50 ? buf : null;
}
// the rows of some options in a product workbook, as values: { header, rows: { option: [[...]] }, flags }
async function productRows(buf, want) {
  const entries = zipEntries(buf), sheetE = entries.find((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.name)), ssE = entries.find((e) => e.name === "xl/sharedStrings.xml");
  if (!sheetE) return null;
  const ss = ssE ? [...entryText(ssE).matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map((m) => decode((m[1] || "").replace(/<[^>]+>/g, ""))) : [];
  const values = (x) => {
    const o = {};
    for (const m of x.matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const b = m[3] || "", v = (b.match(/<v>([^<]*)<\/v>/) || [])[1], t = (m[2].match(/ t="(\w+)"/) || [])[1];
      o[m[1]] = t === "s" ? ss[+v] ?? "" : t === "inlineStr" ? decode(b.replace(/<[^>]+>/g, "")) : t === "b" ? (v === "1" ? "TRUE" : "FALSE") : v == null ? "" : t === "str" || isNaN(+v) ? decode(v) : +v;
    }
    return o;
  };
  let cols = null, header = null, optL = null, flagL = []; const rows = {}, flags = {};
  await rewriteSheet(sheetE, (x) => {
    if (x === null) return "";
    if (!cols) { const h = values(x); cols = Object.keys(h).filter((L) => String(h[L]).trim()); header = cols.map((L) => String(h[L]).trim()); optL = cols[header.indexOf("Option")]; flagL = ["Product IsDeactivated", "Size IsDeactivated"].map((n) => cols[header.indexOf(n)]); return ""; }
    if (!optL) return "";
    const v = values(x), f = flagL.map((L) => (v[L] === "" || v[L] == null ? "empty" : v[L])).join(" / "), k = String(v[optL] ?? "").trim(); flags[f] = (flags[f] || 0) + 1;
    if (want.has(k)) (rows[k] ||= []).push(cols.map((L) => v[L] ?? ""));
    return "";
  }, true);
  return { header: header || [], rows, flags };
}
async function deactivate(s, b, portal, say = () => {}) {
  const want = new Map((b.options || []).map((x) => (typeof x === "string" ? { option: x } : x)).filter((x) => x && x.option)
    .map((x) => [String(x.option).trim(), { product: x.product === true, sizes: new Set((x.sizes || []).map((z) => String(z).trim())), look: x.product == null && x.sizes == null }]));
  if (!want.size || want.size > 40) throw new Error("name 1 to 40 options to deactivate");
  const P = "Product IsDeactivated", Z = "Size IsDeactivated", left = new Set(want.keys()), found = {}, sources = []; let header = null;
  const log = [...(await s.html("/DataUpload/Upload/Product")).body.matchAll(/<a[^>]*href="([^"]*DownloadItem[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => [text(m[2]), decode(m[1])]).filter(([n]) => /\.xlsx$/i.test(n));
  const take = async (name, buf) => {
    const f = buf && await productRows(buf, left); if (!f) return;
    const need = ["Option", "Size", P, Z]; if (need.some((n) => !f.header.includes(n))) return;
    const got = Object.keys(f.rows); if (!got.length) return;
    header ||= f.header; sources.push({ file: name, options: got.length, flags: f.flags });
    for (const k of got) { found[k] = f.rows[k].map((r) => header.map((h) => { const c = f.header.indexOf(h); return c < 0 ? "" : r[c]; })); left.delete(k); }
  };
  for (const [name, href] of log) { if (!left.size) break; say(`reading ${name} from the upload log`); await take(name, await portalFile(s, href).catch(() => null)); }
  if (left.size) { say("reading the portal's product export"); await take("product export", await downloadProducts(s).catch(() => null)); }
  if (left.size) throw new Error(`not in the product uploads or the export: ${[...left].join(", ")}`);
  const iZ = header.indexOf("Size"), iP = header.indexOf(P), iD = header.indexOf(Z), iM = header.indexOf("OfferMonth");
  const was = Object.fromEntries(Object.entries(found).map(([k, l]) => [k, { rows: l.length, product: l[0][iP], sizes: Object.fromEntries(l.map((r) => [String(r[iZ]).trim(), r[iD]])), months: [...new Set(l.map((r) => (iM < 0 ? "" : r[iM])))] }]));
  const wrong = [...want].flatMap(([k, w]) => [...w.sizes].filter((z) => !(z in was[k].sizes)).map((z) => `${z} of ${k} (it has ${Object.keys(was[k].sizes).join(", ")})`));
  if (wrong.length) throw new Error(`no such size: ${wrong.join("; ")}`);
  const res = { portal, sources, was, columns: header.length };
  const rows = [...want].filter(([, w]) => !w.look).flatMap(([k, w]) => found[k].map((r) => r.map((v, c) => (c === iP ? (w.product ? "TRUE" : "FALSE") : c === iD ? (w.sizes.has(String(r[iZ]).trim()) ? "TRUE" : "FALSE") : v))));
  if (b.dry || !rows.length) return res;
  const file = `product_deactivate_${Date.now().toString(36)}.xlsx`, small = xlsx(header, rows, []);
  say(`uploading ${rows.length} rows of ${want.size} option(s) (${Math.round(small.length / 1024)} KB)`);
  const msg = await uploadFile(s, "/DataUpload/Upload/UploadProduct", file, small);
  let st = null;
  for (let i = 0; i < 45; i++) {
    st = await uploadStatus(s, { kind: "product", file });
    if (/InsertionComplete/i.test(st.status)) break;
    if (/fail|error/i.test(st.status)) throw new Error(`the product upload ${file} ended "${st.status}" on the portal`);
    say(`the portal's upload log says "${st.status}"`); await new Promise((r) => setTimeout(r, 4000));
  }
  return { ...res, file, uploaded_rows: rows.length, kb: Math.round(small.length / 1024), status: st?.status, message: msg.slice(0, 160) };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  let b = {};
  try { b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {}; } catch { /* empty */ }
  const portal = portalOf(req, b);
  const s = session(PORTALS[portal]);
  try {
    await s.login();
    let out;
    if (b.action === "order_module" || b.action === "deactivate") {
      // takes a minute or two: what it is doing is sent line by line while it works, the result as the last line
      res.status(200).setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      const line = (o) => res.write(JSON.stringify(o) + "\n"), beat = setInterval(() => line({}), 5000), run = b.action === "deactivate" ? deactivate : orderModule;
      try { line({ out: await run(s, b, portal, (t) => line({ say: t })) }); }
      catch (e) { line({ error: String(e?.message || e) }); }
      clearInterval(beat); s.logout(); return res.end();
    }
    if (b.action === "create_retailer") out = await createRetailer(s, b);
    else if (b.action === "find_retailer") {
      out = await findRetailer(s, b.query);
      if (!out) throw new Error(`No retailer "${b.query}" in Manage Retailers`);
    } else if (b.action === "report") out = await report(s, b);
    else if (b.action === "copy") out = await copy(s, b);
    else if (b.action === "set_targets") out = await setTargets(s, b);
    else if (b.action === "set_country") out = await setCountry(s, b);
    else if (b.action === "upload_status") out = await uploadStatus(s, b);
    else if (b.action === "order_status") out = await orderStatus(s, b);
    else if (b.action === "open_portal") out = await openPortal(s, b);
    else if (b.action === "rating_excel") out = await ratingExcel(s, b);
    else if (b.action === "rtb_dump") out = await rtbDump(s, b);
    else if (b.action === "size_dump") out = await sizeDump(s, b);
    else if (b.action === "dump_state") {   // read-only: what the Dump Downloads page knows (names, files, times)
      const P = "/Reports/DumpNSM/", a = await s.json(P + "GetDump").catch((e) => String(e.message || e)), d = await s.json(P + "RequestDetails").catch((e) => String(e.message || e));
      const pg = await s.html(P).catch(() => ({ status: 0, body: "" }));
      out = { status: pg.status, title: (pg.body.match(/<title>([^<]*)/i) || [])[1] || "", list: JSON.stringify(a).slice(0, 1500), details: JSON.stringify(d).slice(0, 1500) };
    }
    else if (b.action === "product_data") out = await productData(s, b, portal);
    else if (b.action === "product_probe") {   // size only: the export's bytes and its parts' sizes, nothing inflated
      const buf = await downloadProducts(s);
      let eo = buf.length - 22; while (eo >= 0 && buf.readUInt32LE(eo) !== 0x06054b50) eo--;
      const n = buf.readUInt16LE(eo + 10); let p = buf.readUInt32LE(eo + 16); const parts = [];
      for (let i = 0; i < n; i++) { const cs = buf.readUInt32LE(p + 20), us = buf.readUInt32LE(p + 24), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
        parts.push(`${buf.slice(p + 46, p + 46 + nl).toString("utf8")} ${Math.round(cs / 1024)}KB->${Math.round(us / 1024)}KB`); p += 46 + nl + el + cl; }
      out = { portal, bytes: buf.length, parts, mem_mb: Math.round(process.memoryUsage().rss / 1048576) };
    }
    else if (b.action === "copy_products") out = await copyProducts(s, b, portal);
    else if (b.action === "page_links") {
      // read-only: the links, buttons and forms of an admin page (to find its download / export), no page data
      const path = String(b.path || "/DataUpload/Upload/Product");
      if (!/^\/[\w\/?=&.-]*$/.test(path)) throw new Error("bad path");
      const pg = await s.html(path);
      const items = [];
      for (const m of pg.body.matchAll(/<(a|form|button|input)\b([^>]*)>([\s\S]{0,120}?)(?=<|$)/gi)) {
        const href = attr(m[2], "href") || attr(m[2], "action") || attr(m[2], "onclick") || attr(m[2], "data-url") || "";
        const t = (text(m[3]) || attr(m[2], "value") || attr(m[2], "title") || "").slice(0, 60);
        if (href || t) items.push(`${m[1]} ${t} -> ${href.slice(0, 160)}`);
      }
      const scripts = [...pg.body.matchAll(/["'](\/[A-Za-z]+\/[A-Za-z]+\/[A-Za-z]*(?:Download|Export|Dump|Sample|Product)[A-Za-z]*[^"']{0,80})["']/g)].map((x) => x[1]);
      out = { status: pg.status, items: items.filter((x) => /download|export|dump|sample|product|excel/i.test(x)).slice(0, 60), urls: [...new Set(scripts)].slice(0, 40) };
    }
    else throw new Error("Unknown action");
    s.logout();
    if (out && "type_id" in out) delete out.type_id;
    return res.status(200).json(out);
  } catch (e) {
    s.logout();
    return res.status(502).json({ error: String(e?.message || e) });
  }
};
