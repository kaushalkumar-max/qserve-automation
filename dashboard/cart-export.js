// "Export cart" (the app's menu, the icon beside the version): the Excel a retailer saves when an order is lost or the app
// cannot log out. One sheet per retailer, one row per size; OfferMonthWiseSets holds the sets of every month, Deleted says
// whether the option was taken out of the cart. Read here, and compared with the Excel the dashboard gives for the retailer.
import { readXlsx, table } from "./xlsx-read.js";
import { StepFailed, portalAdmin } from "./sim.js";

const yes = (v) => v === true || v === 1 || /^(true|1|yes)$/i.test(String(v).trim());
const num = (v) => { const n = +String(v ?? "").replace(/,/g, ""); return Number.isFinite(n) ? n : 0; };
const key = (month, size) => `${String(month).trim()} ${String(size).trim()}`;
export const toBase64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const fromBase64 = (b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// { code: { sheet, rows, active: { option: { rating, qty, lines: { "May L": pcs } } }, deleted: [option], empty: [option] } }
export async function readExport(bytes) {
  const out = {}, bad = [];
  for (const s of await readXlsx(bytes)) {
    const t = table(s.rows, ["Option", "Deleted"]);
    if (!t) { if (s.rows.some((r) => r.some((c) => c !== ""))) bad.push(s.name); continue; }
    const code = String(t.rows[0]?.RetailerCode || s.name).trim(), all = {};
    for (const r of t.rows) {
      const id = `${r.Option}|${r.Guid || ""}`, o = (all[id] ||= { option: String(r.Option).trim(), deleted: yes(r.Deleted), rating: String(r.Rating ?? "").trim(), lines: {}, qty: 0 });
      let sets = []; try { sets = JSON.parse(r.OfferMonthWiseSets || "[]"); } catch { /* no months on this row */ }
      const ratio = num(r.Ratio); if (!String(r.Size ?? "").trim() || !ratio) continue;
      for (const m of sets) if (num(m.Sets)) { const k = key(m.OfferMonth, r.Size), n = ratio * num(m.Sets); o.lines[k] = (o.lines[k] || 0) + n; o.qty += n; }
    }
    const x = (out[code] = { sheet: s.name, rows: t.rows.length, active: {}, deleted: [], empty: [] });
    for (const o of Object.values(all)) {
      if (o.deleted) x.deleted.push(o.option); else if (!o.qty && !o.rating) x.empty.push(o.option); else x.active[o.option] = o;
    }
    x.deleted = x.deleted.filter((o) => !x.active[o]);
  }
  if (bad.length) throw new StepFailed(`the exported Excel has a sheet without the order columns: ${bad.join(", ")}`);
  return out;
}
export const total = (active) => Object.values(active).reduce((a, o) => a + o.qty, 0);
export const lineCount = (active) => Object.values(active).reduce((a, o) => a + Object.keys(o.lines).length, 0);

// the dashboard's Excel of a retailer (Retailer Status > Excel): { active: { option: { qty, lines } }, bytes, filename }
export async function dashboardExcel(code) {
  const r = await portalAdmin("report", { retailer: code, format: "Excel" }), bytes = fromBase64(r.base64);
  const s = (await readXlsx(bytes))[0], t = s && table(s.rows, ["Option", "Size", "Current Quantity"]);
  if (!t) throw new StepFailed(`the dashboard's Excel for ${code} has no Option / Size / Current Quantity columns`);
  const active = {};
  for (const r2 of t.rows) {
    const n = num(r2["Current Quantity"]); if (!n) continue;
    const o = (active[String(r2.Option).trim()] ||= { qty: 0, lines: {} }), k = key(r2.Delivery, r2.Size); o.lines[k] = (o.lines[k] || 0) + n; o.qty += n;
  }
  return { active, base64: r.base64, filename: r.filename, type: r.content_type || XLSX_TYPE };
}

// what differs between two orders, line by line (option, offer month, size). a = the export, b = the other side, named `nameB`
export function compare(a, b, nameB) {
  const diff = [], months = (x) => new Set(Object.values(x).flatMap((o) => Object.keys(o.lines).map((k) => k.slice(0, k.lastIndexOf(" ")))));
  // a portal can write its offer months in its own way (display names): then the months are compared by their pieces
  const mA = months(a), mB = months(b), sameNames = [...mA].some((m) => mB.has(m)) || !mA.size || !mB.size;
  const flat = (o) => (sameNames ? o.lines : Object.entries(o.lines).reduce((x, [k, n]) => { const z = k.slice(k.lastIndexOf(" ") + 1); (x[z] ||= []).push(n); return x; }, {}));
  let same = 0;
  for (const opt of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!b[opt]) { diff.push(`${opt} (${a[opt].qty} pcs) is in the export, not in ${nameB}`); continue; }
    if (!a[opt]) { diff.push(`${opt} (${b[opt].qty} pcs) is in ${nameB}, not in the export`); continue; }
    const x = flat(a[opt]), y = flat(b[opt]), off = [];
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const p = Array.isArray(x[k] || y[k]) ? [...(x[k] || [])].sort().join("+") || "0" : x[k] || 0, q = Array.isArray(x[k] || y[k]) ? [...(y[k] || [])].sort().join("+") || "0" : y[k] || 0;
      if (p === q) same++; else off.push(`${k}: ${p} in the export, ${q} in ${nameB}`);
    }
    if (off.length) diff.push(`${opt} ${off.slice(0, 3).join(", ")}${off.length > 3 ? ` and ${off.length - 3} more` : ""}`);
  }
  return { same, diff, sameNames };
}
export function compareGrades(a, rows, nameB) {
  const got = Object.fromEntries(rows.map((x) => [x.option, x.rating])), diff = []; let same = 0;
  for (const [opt, o] of Object.entries(a)) { if (!(opt in got)) diff.push(`${opt} (${o.rating}) is in the export, not in ${nameB}`); else if (got[opt] !== o.rating) diff.push(`${opt}: ${o.rating} in the export, ${got[opt]} in ${nameB}`); else same++; }
  for (const opt of Object.keys(got)) if (!a[opt]) diff.push(`${opt} (${got[opt]}) is in ${nameB}, not in the export`);
  return { same, diff };
}
export const listDiff = (d) => d.slice(0, 5).join(" · ") + (d.length > 5 ? ` · and ${d.length - 5} more` : "");
