// Reads an Excel file in the browser: [{ name, rows: [[cell, ...], ...] }] - every cell as text or number, no library.
const td = new TextDecoder();
async function unzip(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength); let e = buf.length - 22;
  while (e > 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e <= 0) throw new Error("this is not an Excel file");
  let p = dv.getUint32(e + 16, true); const n = dv.getUint16(e + 10, true), out = {};
  for (let i = 0; i < n; i++) {
    const m = dv.getUint16(p + 10, true), cs = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = td.decode(buf.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
    const s = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true), d = buf.subarray(s, s + cs);
    out[name] = () => (m === 0 ? Promise.resolve(td.decode(d)) : new Response(new Blob([d]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text());
  }
  return out;
}
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const dec = (t) => String(t).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, w) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : ENT[w] ?? m));
const colNo = (L) => [...L].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1;
export async function readXlsx(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), z = await unzip(buf);
  const ssn = Object.keys(z).find((k) => /sharedStrings\.xml$/.test(k)), text = (x) => dec([...String(x || "").matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(""));
  const ss = ssn ? [...(await z[ssn]()).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>|<(?:\w+:)?si\/>/g)].map((m) => text(m[1])) : [];
  const wb = await z["xl/workbook.xml"](), relsX = z["xl/_rels/workbook.xml.rels"] ? await z["xl/_rels/workbook.xml.rels"]() : "";
  const rel = Object.fromEntries([...relsX.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [(m[0].match(/\bId="([^"]+)"/) || [])[1], (m[0].match(/\bTarget="([^"]+)"/) || [])[1]]));
  const out = [];
  for (const m of wb.matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)) {
    const name = dec((m[0].match(/\bname="([^"]*)"/) || [])[1] || ""), t = rel[(m[0].match(/\br:id="([^"]+)"/) || [])[1]] || "", path = t.startsWith("/") ? t.slice(1) : "xl/" + t.replace(/^\.\//, "");
    if (!z[path]) continue;
    const x = await z[path](), rows = [];
    for (const r of x.matchAll(/<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      const row = []; let next = 0;
      for (const c of (r[1] || "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = (c[1].match(/\br="([A-Z]+)\d+"/) || [])[1], i = ref ? colNo(ref) : next, ty = (c[1].match(/\bt="(\w+)"/) || [])[1] || "", b = c[2] || "", v = (b.match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/) || [])[1];
        next = i + 1;
        row[i] = ty === "s" ? ss[+v] ?? "" : ty === "inlineStr" ? text(b) : ty === "b" ? v === "1" : v == null ? "" : ty === "str" ? dec(v) : isNaN(+v) ? dec(v) : +v;
      }
      rows.push(Array.from(row, (q) => q ?? ""));
    }
    out.push({ name, rows });
  }
  return out;
}
// the rows of a sheet as objects, by the headings of the first row that has every name in `must`
export function table(rows, must = []) {
  const low = (x) => String(x ?? "").trim().toLowerCase(), h = rows.findIndex((r) => must.every((m) => r.some((c) => low(c) === low(m))));
  if (h < 0) return null;
  const head = rows[h].map((c) => String(c ?? "").trim());
  return { head, rows: rows.slice(h + 1).filter((r) => r.some((c) => c !== "")).map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ""]))) };
}
