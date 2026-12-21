// Reads the real QArt portal report "Live Orders in Application" (Region-wise, all regions, all dates)
// as the debug admin, and returns the row for one retailer plus the report totals.
// The admin login lives in Vercel env vars (PORTAL_USER / PORTAL_PASSWORD), never in the page.

// which portal: the dashboard's Debug/QA switch (cookie qportal, or "portal" in the request) - same admin login on both
const PORTALS = { debug: "https://debug.qartsolutions.com", qa: "https://qa.qartsolutions.com" };
function portalOf(req, b) {
  const c = (String(req.headers?.cookie || "").match(/(?:^|;\s*)qportal=(\w+)/) || [])[1];
  const p = String((b && b.portal) || req.query?.portal || c || "debug").toLowerCase();
  return PORTALS[p] ? p : "debug";
}

function collect(jar, res) {
  const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
  for (const c of list) {
    const [pair] = c.split(";");
    const i = pair.indexOf("=");
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}
const cookieHeader = (jar) => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const BASE = PORTALS[portalOf(req)];
  const retailer = String(req.query.retailer || "").trim();
  const user = process.env.PORTAL_USER, pass = process.env.PORTAL_PASSWORD;
  if (!user || !pass) return res.status(500).json({ error: "Portal login is not set up" });
  const jar = new Map();
  const trace = [];
  const note = (step, r) => trace.push({ step, status: r.status, location: (r.headers.get("location") || "").slice(0, 120), cookies: [...jar.keys()] });
  try {
    const first = await fetch(BASE + "/Account/Login", { redirect: "manual" });
    collect(jar, first); note("get login", first);
    // Admin "Login using Email & Password" (the page posts JSON to /Account/EmailLogin)
    const login = await fetch(BASE + "/Account/EmailLogin", {
      method: "POST", redirect: "manual",
      headers: { "Content-Type": "application/json", Accept: "application/json", Cookie: cookieHeader(jar) },
      body: JSON.stringify({ Email: user, Password: pass }),
    });
    collect(jar, login); note("post login", login);
    let loginRes = null; try { loginRes = await login.json(); } catch { /* not JSON */ }
    if (!loginRes?.success) {
      return res.status(502).json({ error: "Portal login failed: " + (loginRes?.message || `status ${login.status}`), ...(req.query.debug ? { trace } : {}) });
    }
    const r = await fetch(BASE + "/Reports/RealTimeStatus/GetStatus?Region=&date=", {
      redirect: "manual", headers: { Cookie: cookieHeader(jar), Accept: "application/json" },
    });
    const text = await r.text();
    let rows;
    note("report", r);
    try { rows = JSON.parse(text); } catch {
      const title = (text.match(/<title>([^<]*)/i) || [])[1] || "";
      return res.status(502).json({ error: "Portal login failed (report returned a page, not data)",
        ...(req.query.debug ? { trace, title: title.trim().slice(0, 80), userLooksLikeEmail: /@/.test(user), passLen: pass.length } : {}) });
    }
    if (!Array.isArray(rows)) rows = rows?.data || [];
    fetch(BASE + "/Account/Logout", { redirect: "manual", headers: { Cookie: cookieHeader(jar) } }).catch(() => {});
    const pick = (x) => x && ({
      region: x.Region, retailer_code: String(x.RetailerCode), retailer_name: x.RetailerName,
      quantity: x.Quantity ?? 0, net_quantity: x.NetQuantity ?? null,
      amount_lakhs: x.Amount == null ? null : Math.round(x.Amount / 1000) / 100, // portal shows lakhs (45588 -> 0.46)
      confirmed: [x.ConfirmedStatus, x.ConfirmedAtString].filter(Boolean).join(" · ") || null,
      confirmed_at: x.ConfirmedAtString || x.ConfirmedAt || null,
    });
    const row = pick(rows.find((x) => String(x.RetailerCode) === retailer));
    return res.status(200).json({
      report: "Live Orders in Application · Region-wise · all regions · all dates",
      at: new Date().toISOString(),
      retailer, row: row || null, quantity: row ? row.quantity : 0, listed: !!row,
      total: {
        retailers: rows.length,
        quantity: rows.reduce((a, x) => a + (+x.Quantity || 0), 0),
        amount_lakhs: Math.round(rows.reduce((a, x) => a + (+x.Amount || 0), 0) / 1000) / 100,
        yes: rows.filter((x) => /^yes$/i.test(String(x.ConfirmedStatus || "").trim())).length,
        no: rows.filter((x) => /^no$/i.test(String(x.ConfirmedStatus || "").trim())).length,
        relogged: rows.filter((x) => /relog/i.test(String(x.ConfirmedStatus || ""))).length,
      },
    });
  } catch (e) {
    return res.status(502).json({ error: "Couldn't reach the portal: " + (e?.message || e) });
  }
};
