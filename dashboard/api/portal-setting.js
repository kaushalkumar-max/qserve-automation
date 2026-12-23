// One client setting on or off, for a tradeshow test: Config > Client Config on the debug / QA portal, as the admin.
// Only the settings named below can be changed. The page is saved as a whole form, so every other field is sent back exactly
// as it was, and the page is read again afterwards: the answer says what the setting was, what it is now, and that nothing else moved.
//   GET  ?portal=debug                         -> { settings: { otp: false, pack: false, p20: false } }
//   POST { setting: "otp", on: true, portal }  -> { setting, was, now, changed: [] }
const PORTALS = { debug: "https://debug.qartsolutions.com", qa: "https://qa.qartsolutions.com" };
const PAGE = "/Manage/Config/ClientConfigOptions";
const SETTINGS = {
  otp: { field: "NotificationConfig.ShouldConfirmOrderWithOTP", name: "Should Confirm Order with OTP" },
  pack: { field: "AppSummaryOptions.Pack_Based_Buying", name: "Pack_Based_Buying" },
  p20: { field: "AppSummaryOptions.UseP20", name: "Use P20 for RaymondHome (Pack Buying)" },
};
const decode = (s) => String(s).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&");
const attrs = (tag) => { const o = {}; for (const m of tag.matchAll(/([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g)) { const k = m[1].toLowerCase(); if (!(k in o)) o[k] = decode(m[2] ?? m[3] ?? m[4] ?? ""); } return o; };

// the page's form as a browser would send it: [name, value] in page order
function formFields(html) {
  const f = String(html).replace(/<!--[\s\S]*?-->/g, "").match(/<form\b[^>]*action="[^"]*ClientConfigOptions[^"]*"[^>]*>([\s\S]*?)<\/form>/i) || [];
  if (!f[1]) throw new Error("the Client Config page has no form (not logged in, or the page changed)");
  const body = f[1].replace(/<script\b[\s\S]*?<\/script>/gi, ""), out = [];
  for (const m of body.matchAll(/<input\b([^>]*)>|<select\b([^>]*)>([\s\S]*?)<\/select>|<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/gi)) {
    if (m[1] != null) {
      const a = attrs(m[1]), t = (a.type || "text").toLowerCase();
      if (!a.name || "disabled" in a || /^(submit|button|image|reset)$/.test(t)) continue;
      if (t === "file") { out.push([a.name, null]); continue; }        // the logo pickers: sent empty, as a browser does when no file is chosen
      if (/^(checkbox|radio)$/.test(t)) { if ("checked" in a) out.push([a.name, "value" in a ? a.value : "on"]); } else out.push([a.name, a.value ?? ""]);
    } else if (m[2] != null) {
      const a = attrs(m[2]); if (!a.name || "disabled" in a) continue;
      const opts = [...m[3].matchAll(/<option\b([^>]*)>([\s\S]*?)(?=<\/option>|<option\b|$)/gi)].map((o) => { const x = attrs(o[1]); return { v: "value" in x ? x.value : decode(o[2].replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim()), on: "selected" in x, off: "disabled" in x }; });
      const pick = opts.filter((o) => o.on);
      if ("multiple" in a) pick.forEach((o) => out.push([a.name, o.v])); else { const o = pick[pick.length - 1] || opts.find((x) => !x.off); if (o) out.push([a.name, o.v]); }
    } else { const a = attrs(m[4]); if (a.name && !("disabled" in a)) out.push([a.name, decode(m[5]).replace(/^\r?\n/, "").replace(/\r?\n/g, "\r\n")]); }
  }
  return out;
}
const isOn = (fields, name) => fields.some(([k, v]) => k === name && /^true$/i.test(v || ""));
const rest = (fields, name) => fields.filter(([k]) => k !== name && !/^__RequestVerificationToken$/i.test(k)).map(([k, v]) => k + "\u0000" + v);

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  let b = {}; try { b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {}; } catch { /* empty */ }
  const portal = PORTALS[String(b.portal || req.query?.portal || "debug").toLowerCase()] ? String(b.portal || req.query?.portal || "debug").toLowerCase() : "debug", BASE = PORTALS[portal];
  const user = process.env.PORTAL_USER, pass = process.env.PORTAL_PASSWORD; if (!user || !pass) return res.status(500).json({ error: "Portal login is not set up" });
  const jar = new Map(), cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  const go = async (path, o = {}) => { const r = await fetch(BASE + path, { redirect: "manual", ...o, headers: { Cookie: cookie(), ...(o.headers || {}) } });
    for (const c of r.headers.getSetCookie?.() || []) { const p = c.split(";")[0], i = p.indexOf("="); if (i > 0) jar.set(p.slice(0, i).trim(), p.slice(i + 1).trim()); } return r; };
  try {
    await go("/Account/Login");
    const l = await go("/Account/EmailLogin", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ Email: user, Password: pass }) });
    if (!(await l.json().catch(() => null))?.success) throw new Error("Portal admin login failed");
    const read = async () => {
      const r = await go(PAGE), html = await r.text();
      if (r.status !== 200 || !/ClientConfigOptions/i.test(html)) throw new Error(`the portal does not show the Client Config page to the dashboard's admin login (answer ${r.status}${r.headers.get("location") ? " to " + r.headers.get("location").split("?")[0] : ""}, page "${(html.match(/<title>([\s\S]*?)<\/title>/i) || ["", ""])[1].trim().slice(0, 60)}")`);
      return formFields(html);
    };
    let was = await read();
    const all = (f) => Object.fromEntries(Object.entries(SETTINGS).map(([k, s]) => [k, isOn(f, s.field)]));
    if (req.method !== "POST") { go("/Account/Logout").catch(() => {}); return res.status(200).json({ portal, settings: all(was), fields: was.length }); }
    const S = SETTINGS[b.setting]; if (!S) return res.status(400).json({ error: `unknown setting (known: ${Object.keys(SETTINGS).join(", ")})` });
    const on = b.on === true, before = isOn(was, S.field); let now = was;
    if (before !== on) {
      // a ticked box sends "true" and then its hidden "false"; an empty one only "false"
      const at = was.findIndex(([k]) => k === S.field); if (at < 0) throw new Error(`"${S.name}" is not on the Client Config page`);
      const send = was.filter(([k]) => k !== S.field); send.splice(at, 0, ...(on ? [[S.field, "true"], [S.field, "false"]] : [[S.field, "false"]]));
      const form = new FormData(); for (const [k, v] of send) { if (v === null) form.append(k, new Blob([], { type: "application/octet-stream" }), ""); else form.append(k, v); }
      const r = await go(PAGE, { method: "POST", body: form });
      if (r.status >= 400) throw new Error(`the portal answered ${r.status} to the save`);
      for (let i = 0; i < 4; i++) { now = await read(); if (isOn(now, S.field) === on) break; await new Promise((ok) => setTimeout(ok, 1500)); }
      if (isOn(now, S.field) !== on) throw new Error(`"${S.name}" did not change on the portal`);
    }
    const A = rest(was, S.field), B = rest(now, S.field), changed = [...A.filter((x) => !B.includes(x)), ...B.filter((x) => !A.includes(x))].map((x) => x.split("\u0000")[0]);
    go("/Account/Logout").catch(() => {});
    return res.status(200).json({ portal, setting: b.setting, name: S.name, was: before, now: isOn(now, S.field), changed: [...new Set(changed)].slice(0, 10), fields: now.length });
  } catch (e) { return res.status(502).json({ error: e.message || String(e) }); }
};
module.exports.formFields = formFields;
