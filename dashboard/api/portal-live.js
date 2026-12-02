// Reads the real QArt portal report "Live Orders in Application" (Region-wise, all regions, all dates)
// as the debug admin, and returns the row for one retailer plus the report totals.
// The admin login lives in Vercel env vars (PORTAL_USER / PORTAL_PASSWORD), never in the page.
const BASE = "https://debug.qartsolutions.com";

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
  const retailer = String(req.query.retailer || "").trim();
  const user = process.env.PORTAL_USER, pass = process.env.PORTAL_PASSWORD;
  if (!user || !pass) return res.status(500).json({ error: "Portal login is not set up" });
  const jar = new Map();
  try {
    collect(jar, await fetch(BASE + "/Account/Login", { redirect: "manual" }));
    const login = await fetch(BASE + "/Account/Login", {
      method: "POST", redirect: "manual",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookieHeader(jar) },
      body: new URLSearchParams({ UserName: user, Password: pass, IsRetailerLogin: "false" }).toString(),
    });
    collect(jar, login);
    const r = await fetch(BASE + "/Reports/RealTimeStatus/GetStatus?Region=&date=", {
      redirect: "manual", headers: { Cookie: cookieHeader(jar), Accept: "application/json" },
    });
    const text = await r.text();
    let rows;
    try { rows = JSON.parse(text); } catch { return res.status(502).json({ error: "Portal login failed (report returned a page, not data)" }); }
    if (!Array.isArray(rows)) rows = rows?.data || [];
    fetch(BASE + "/Account/Logout", { redirect: "manual", headers: { Cookie: cookieHeader(jar) } }).catch(() => {});
    const pick = (x) => x && ({
      region: x.Region, retailer_code: String(x.RetailerCode), retailer_name: x.RetailerName,
      quantity: x.Quantity ?? 0, net_quantity: x.NetQuantity ?? null, amount_lakhs: x.Amount ?? null,
      confirmed: x.ConfirmedStatus ?? null, confirmed_at: x.ConfirmedAtString || x.ConfirmedAt || null,
    });
    const row = pick(rows.find((x) => String(x.RetailerCode) === retailer));
    return res.status(200).json({
      report: "Live Orders in Application · Region-wise · all regions · all dates",
      at: new Date().toISOString(),
      retailer, row: row || null, quantity: row ? row.quantity : 0, listed: !!row,
      total: { retailers: rows.length, quantity: rows.reduce((a, x) => a + (+x.Quantity || 0), 0) },
    });
  } catch (e) {
    return res.status(502).json({ error: "Couldn't reach the portal: " + (e?.message || e) });
  }
};
