// Runs the dashboard in a browser of the build machine, connected to the tablet emulator beside it (tabletport/session.sh).
// What to do comes from ci/tablet-queue.json of the branch: { id, tests: [...], js: "..." , shot: true }. A new id is done once,
// always with the newest dashboard files of the branch. What happens is written to the test log table (insert only); pictures go
// to the ci-azure branch, encrypted.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { execSync } from "node:child_process";
import { chromium } from "playwright-core";
const LIVE = "https://qserve-test-manager.vercel.app", TOP = process.cwd(), SRC = TOP + "/live-src", ROOT = SRC + "/dashboard", RUN = process.env.RUN_NO || "0", END = Date.now() + (+(process.env.MINUTES || 60) - 2) * 60000;
const SB = "https://iswxmlqbhndhhetvicfy.supabase.co", KEY = "sb_publishable_Xs3EJ48siHD78sBhGjrt6g_8kbRnCYZ", TYPE = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".svg": "image/svg+xml" };
const sh = (c, o = {}) => execSync(c, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, ...o }), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let buf = [];
const log = (m, level = "info") => { m = String(m); m = m.replace(/((?:password|"pw"|"PS"|pwd)["']?\s*[:=]\s*["']?)[^"',\s}]+/gi, "$1***"); console.log(new Date().toISOString().slice(11, 19), m.slice(0, 160)); buf.push({ session: `tablet-${RUN}`, level, msg: m.slice(0, 3900) }); };
setInterval(() => { if (!buf.length) return; const b = buf.splice(0, 40); fetch(`${SB}/rest/v1/webapp_logs`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(b) }).catch(() => {}); }, 1500);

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

function pictures(id, page, note) {                                    // encrypted, for whoever has the key
  try {
    fs.mkdirSync("shots", { recursive: true }); try { sh("adb exec-out screencap -p > shots/tablet.png", { shell: "/bin/bash" }); } catch { /* no screen */ }
    fs.writeFileSync("shots/note.txt", note || "");
    sh(`openssl rand -out k2.bin 32 && tar czf shots.tgz shots && openssl enc -aes-256-cbc -pbkdf2 -salt -in shots.tgz -out shots.enc -pass file:k2.bin && openssl pkeyutl -encrypt -pubin -inkey pub.pem -pkeyopt rsa_padding_mode:oaep -in k2.bin -out shots.key.enc && rm -f k2.bin shots.tgz`);
    sh(`git fetch -q origin ci-azure && git checkout -q -B ci-azure FETCH_HEAD && mkdir -p tablet-session && cp ../shots.enc ../shots.key.enc tablet-session/ && echo "${id}" > tablet-session/shots.id && git add tablet-session && git commit -qm "Tablet session pictures ${id}" && git push -q origin ci-azure`, { cwd: TOP + "/repo" });
    log(`pictures ${id} are ready`);
  } catch (e) { log("pictures: " + String(e.message || e).slice(0, 300), "error"); }
}

const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-background-timer-throttling"] });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 940 } }), page = await ctx.newPage();
await ctx.addInitScript(() => { try { localStorage.setItem("qtablet", "900001"); } catch { /* */ } });
page.on("pageerror", (e) => log("page error: " + (e.stack || e.message).slice(0, 500), "error"));
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|favicon/.test(m.text())) log("console: " + m.text().slice(0, 400), "error"); });
page.on("dialog", (d) => d.accept().catch(() => {}));

async function open() {
  await page.goto("http://localhost:5173/", { waitUntil: "domcontentloaded" }); await page.waitForSelector('#phoneMode [data-mode="tab"]', { timeout: 60000 });
  await page.waitForFunction(() => document.querySelectorAll(".tbox em").length > 3 && +document.querySelector(".tbox em").textContent > 0, null, { timeout: 60000 });
  await page.click('#phoneMode [data-mode="tab"]');
  for (let k = 0; k < 60; k++) { const s = await page.evaluate(() => window.qTablet?.()?.state); if (s === "on") return true; await sleep(1000); }
  log("no tablet: " + (await page.evaluate(() => document.querySelector("#tabPanel")?.innerText)).slice(0, 200), "error"); return false;
}
async function doIt(q) {
  log(`== ${q.id} ==`); const ok = await open(); log(ok ? "tablet connected: " + (await page.evaluate(() => JSON.stringify(window.qTablet().info))) : "tablet NOT connected");
  if (q.js) { try { const r = await page.evaluate(q.js); log("js: " + (typeof r === "string" ? r : JSON.stringify(r))); } catch (e) { log("js error: " + String(e.message || e).slice(0, 1500), "error"); } }
  if (q.tests?.length && ok) {
    await page.evaluate((l) => { window.qSuite(l); }, q.tests); let seen = -1, now = "";
    for (;;) {
      await sleep(4000); const s = await page.evaluate(() => { const x = window.qSuiteState || {}; return { done: x.done, total: x.total, now: x.now, results: x.results, at: document.querySelector("#liveBottom .now")?.innerText || "" }; });
      if (s.done !== seen) { for (const r of (s.results || []).slice(Math.max(0, seen))) log("RESULT " + r); seen = s.done; }
      if (s.at !== now) { now = s.at; log("· " + now); }
      if (s.now === "finished") break;
      if (Date.now() > END) { log("out of time"); break; }
    }
  }
  if (q.shot !== false) { fs.mkdirSync("shots", { recursive: true }); await page.screenshot({ path: "shots/page.png" }).catch(() => {}); pictures(q.id, page, JSON.stringify(q).slice(0, 2000)); }
  log(`== ${q.id} done ==`);
}
let last = ""; log("driver is up");
while (Date.now() < END) {
  try {
    sh("git fetch -q --depth 1 origin claude/tradeshow && git checkout -q -f FETCH_HEAD", { cwd: SRC });
    const q = JSON.parse(fs.readFileSync(SRC + "/ci/tablet-queue.json", "utf8")); if (q.stop) { log("stop"); break; }
    if (q.id !== last) { last = q.id; await doIt(q); }
  } catch (e) { log("driver: " + String(e.message || e).slice(0, 600), "error"); }
  await sleep(12000);
}
log("driver ends"); await sleep(3000); process.exit(0);
