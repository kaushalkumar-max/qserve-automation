// The remote control: the dashboard in a browser of the build machine, connected over the internet to a real tablet that has
// QServe Test open (tabletport/). What to do comes from ci/tablet-queue.json of the branch: { id, tablet: "part of its model",
// tests: [{ key, mode: "tab", portal }], js: "...", shot }. web: true = no tablet is needed (tests of the Real app or simulator), live: true = with the files of the live page. A new id is done once, always with the newest dashboard files of the
// branch. What happens is written to the test log table (insert only); pictures go to the ci-azure branch, encrypted.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { execSync } from "node:child_process";
import { chromium } from "playwright-core";
const LIVE = "https://qserve-test-manager.vercel.app", TOP = process.cwd(), SRC = TOP + "/live-src", ROOT = SRC + "/dashboard", RUN = process.env.RUN_NO || "0", END = Date.now() + (+(process.env.MINUTES || 60) - 2) * 60000;
const SB = "https://iswxmlqbhndhhetvicfy.supabase.co", KEY = "sb_publishable_Xs3EJ48siHD78sBhGjrt6g_8kbRnCYZ", TYPE = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".svg": "image/svg+xml" };
const sh = (c, o = {}) => execSync(c, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, ...o }), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let buf = [];
const log = (m, level = "info") => { m = String(m); m = m.replace(/((?:password|"pw"|"PS"|pwd)["']?\s*[:=]\s*["']?)[^"',\s}]+/gi, "$1***"); console.log(new Date().toISOString().slice(11, 19), m.slice(0, 160)); buf.push({ session: `tabrun-${RUN}`, level, msg: m.slice(0, 3900) }); };
const flush = async () => { if (!buf.length) return; const b = buf.splice(0, 40); await fetch(`${SB}/rest/v1/webapp_logs`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(b) }).catch(() => {}); };
setInterval(flush, 1500);

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://x"), f = path.join(ROOT, u.pathname === "/" ? "index.html" : decodeURIComponent(u.pathname));
    if (!u.pathname.startsWith("/api/") && f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { "Content-Type": TYPE[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" }); return res.end(fs.readFileSync(f)); }
    const body = []; for await (const c of req) body.push(c);
    const h = {}; for (const [k, v] of Object.entries(req.headers)) if (!/^(host|connection|content-length|accept-encoding|origin|referer|sec-|upgrade)/i.test(k)) h[k] = v;
    const r = await fetch(LIVE + req.url, { method: req.method, headers: h, body: body.length ? Buffer.concat(body) : undefined, redirect: "manual" });
    const o = {}; r.headers.forEach((v, k) => { if (!/^(content-encoding|content-length|transfer-encoding|connection|strict-transport)/i.test(k)) o[k] = v; });
    res.writeHead(r.status, o); if (r.body) for await (const c of r.body) res.write(c); res.end();
  } catch (e) { try { res.writeHead(502); res.end(String(e.message || e)); } catch { /* gone */ } }
}).listen(5173);

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-background-timer-throttling"] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 940 } }), page = await ctx.newPage();
page.on("pageerror", (e) => log("page error: " + (e.stack || e.message).slice(0, 500), "error"));
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|favicon/.test(m.text())) log("console: " + m.text().slice(0, 400), "error"); });
page.on("dialog", (d) => d.accept().catch(() => {}));

async function pictures(id, note) {                                   // encrypted, for whoever has the key
  try {
    fs.mkdirSync("shots", { recursive: true }); await page.screenshot({ path: "shots/page.png" }).catch(() => {});
    const p = await page.evaluate(async () => { try { return window.qTablet()?.live() ? await window.qTablet().picture(1.5) : "none is connected"; } catch (e) { return "error " + e.message; } }).catch((e) => "error " + e.message);
    if (/^data:/.test(p || "")) fs.writeFileSync("shots/tablet.png", Buffer.from(p.split(",")[1], "base64")); else log("no picture of the tablet: " + p);
    fs.writeFileSync("shots/note.txt", note || "");
    sh(`openssl rand -out k2.bin 32 && tar czf shots.tgz shots && openssl enc -aes-256-cbc -pbkdf2 -salt -in shots.tgz -out shots.enc -pass file:k2.bin && openssl pkeyutl -encrypt -pubin -inkey ci/pub.pem -pkeyopt rsa_padding_mode:oaep -in k2.bin -out shots.key.enc && rm -f k2.bin shots.tgz`);
    sh(`git fetch -q origin ci-azure && git checkout -q -B ci-azure FETCH_HEAD && mkdir -p tablet-session && cp ../shots.enc ../shots.key.enc tablet-session/ && echo "${id}" > tablet-session/shots.id && git add tablet-session && git commit -qm "Tablet pictures ${id}" && git push -q origin ci-azure`, { cwd: TOP + "/repo" });
    log(`pictures ${id} are ready`);
  } catch (e) { log("pictures: " + String(e.message || e).slice(0, 300), "error"); }
}
// the newest tablet whose model fits, opened in the last minutes; waited for as long as the session lasts
async function tabletFor(want) {
  const re = new RegExp(want || ".", "i"); let said = "";
  while (Date.now() < END) {
    const r = await fetch(`${SB}/rest/v1/tablets?select=code,model,android,app,state,seq,seen&order=seen.desc&limit=10`, { headers: { apikey: KEY } }).then((x) => x.json()).catch(() => []);
    const t = (Array.isArray(r) ? r : []).find((x) => re.test(x.model) && Date.now() - new Date(x.seen) < 12 * 3600000); if (t) return t;
    const now = `waiting for a tablet (${want || "any"})`; if (said !== now) log((said = now)); await sleep(3000);
  }
  return null;
}
async function board(live) {
  await page.goto(live ? LIVE + "/" : "http://localhost:5173/", { waitUntil: "domcontentloaded" }); await page.waitForSelector('#phoneMode [data-mode="tab"]', { timeout: 60000 });
  await page.waitForFunction(() => document.querySelectorAll(".tbox em").length > 3 && +document.querySelector(".tbox em").textContent > 0, null, { timeout: 60000 });
}
async function open(want) {
  const t = await tabletFor(want); if (!t) return false; log(`tablet: ${t.model}, Android ${t.android}, app ${t.app}, ${t.state}, seen ${t.seen}`);
  await board();
  await page.evaluate((c) => localStorage.setItem("qtablet", c), t.code); await page.click('#phoneMode [data-mode="tab"]'); await sleep(1500);
  await page.evaluate((c) => { const T = window.qTablet(); if (T.code !== c || T.state === "off") T.connect(c); }, t.code);
  for (let k = 0; k < 120; k++) { const s = await page.evaluate(() => window.qTablet?.()?.state); if (s === "on") return true; await sleep(1000); }
  log("the tablet does not answer: " + (await page.evaluate(() => document.querySelector("#tabPanel")?.innerText)).slice(0, 200), "error"); return false;
}
async function doIt(q) {
  log(`== ${q.id} ==`); if (q.web) await board(q.live); const ok = q.web || await open(q.tablet); if (!q.web) log(ok ? "tablet connected: " + (await page.evaluate(() => JSON.stringify(window.qTablet().info))) : "tablet NOT connected"); if (!ok) return;
  if (q.js) { try { const r = await page.evaluate(q.js); log("js: " + (typeof r === "string" ? r : JSON.stringify(r))); } catch (e) { log("js error: " + String(e.message || e).slice(0, 1500), "error"); } }
  if (q.tests?.length) {
    await page.evaluate((l) => { window.qSuite(l); }, q.tests); let seen = -1, now = "", mem = "";
    for (;;) {
      await sleep(4000); const s = await page.evaluate(() => { const x = window.qSuiteState || {}, T = window.qTablet?.(); return { done: x.done, total: x.total, now: x.now, results: x.results, at: document.querySelector("#liveBottom .now")?.innerText || "", mem: T?.mem ? `${T.mem.used} MB, free ${T.mem.free}, files ${T.mem.files}, threads ${T.mem.threads}` : "", st: T?.state, crash: T?.crash ? T.crashText() : "" }; });
      if (s.done !== seen) { for (const r of (s.results || []).slice(Math.max(0, seen))) log("RESULT " + r); seen = s.done; }
      if (s.at !== now) { now = s.at; if (s.mem !== mem) mem = s.mem; log(`· ${now} [${s.st}; ${mem}${s.crash ? "; " + s.crash : ""}]`); }
      if (s.now === "finished") break;
      if (Date.now() > END) { log("out of time"); break; }
    }
    const h = await page.evaluate(() => JSON.stringify((window.__qhist || []).slice(-40))).catch(() => ""); log("last steps: " + h.slice(0, 3000));
  }
  if (q.shot !== false) await pictures(q.id, JSON.stringify(q).slice(0, 2000));
  log(`== ${q.id} done ==`);
}
const SELF = fs.readFileSync("drive.mjs", "utf8"), DONE = TOP + "/last-id.txt";
let last = fs.existsSync(DONE) ? fs.readFileSync(DONE, "utf8") : ""; log("remote control is up");
while (Date.now() < END) {
  try {
    sh("git fetch -q --depth 1 origin claude/tradeshow && git checkout -q -f FETCH_HEAD", { cwd: SRC });
    const q = JSON.parse(fs.readFileSync(SRC + "/ci/tablet-queue.json", "utf8")); if (q.stop) { log("stop"); break; }
    const now = fs.readFileSync(SRC + "/ci/tablet-drive.mjs", "utf8"); if (now !== SELF) { fs.writeFileSync("drive.mjs", now); log("a newer remote control takes over"); await flush(); process.exit(75); }
    if (q.id !== last) { last = q.id; fs.writeFileSync(DONE, last); await doIt(q); }
  } catch (e) { log("remote control: " + String(e.message || e).slice(0, 600), "error"); }
  await sleep(8000);
}
log("remote control ends"); await flush(); await sleep(2500); process.exit(0);
