// The remote control: the dashboard in a browser of the build machine, connected over the internet to a real tablet that has
// QServe Test open (tabletport/). What to do comes from ci/tablet-queue.json of the branch: { id, tablet: "part of its model",
// tests: [{ key, mode: "tab", portal }], js: "...", shot }. web: true = no tablet is needed (tests of the Real app or simulator), live: true = with the files of the live page,
// after: ["..."] = scripts for the page after the tests, device/os = open a tablet at BrowserStack first. A new id is done once, always with the newest dashboard files of the
// branch. What happens is written to the test log table (insert only); pictures go to the ci-azure branch, encrypted.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { execSync } from "node:child_process";
import { chromium } from "playwright-core";
// WEB_ONLY: a second session for the Real app and the Simulator, while the tablet has work of its own (its list is ci/web-queue.json)
const WEB = !!process.env.WEB_ONLY, LIVE = "https://qserve-test-manager.vercel.app", TOP = process.cwd(), SRC = TOP + "/live-src", ROOT = SRC + "/dashboard", RUN = process.env.RUN_NO || "0", END = Date.now() + (+(process.env.MINUTES || 60) - 2) * 60000;
const SB = "https://iswxmlqbhndhhetvicfy.supabase.co", KEY = "sb_publishable_Xs3EJ48siHD78sBhGjrt6g_8kbRnCYZ", TYPE = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json", ".svg": "image/svg+xml" };
const DIR = WEB ? "web-session" : "tablet-session";
const sh = (c, o = {}) => execSync(c, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, ...o }), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let buf = [], shot = 0;
const log = (m, level = "info") => { m = String(m); m = m.replace(/((?:password|"pw"|"PS"|pwd)["']?\s*[:=]\s*["']?)[^"',\s}]+/gi, "$1***"); console.log(new Date().toISOString().slice(11, 19), m.slice(0, 160)); buf.push({ session: `${WEB ? "webrun" : "tabrun"}-${RUN}`, level, msg: m.slice(0, 3900) }); };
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
// the same error again and again is written down three times only (the log is a table of a small free database)
const told = new Map(), once = (kind, t) => { const k = kind + String(t).replace(/\d+/g, "#").slice(0, 140), n = (told.get(k) || 0) + 1; told.set(k, n); if (n <= 3) log(`${kind}: ${t}${n === 3 ? " (seen again: not written down any more)" : ""}`, "error"); };
page.on("pageerror", (e) => once("page error", (e.stack || e.message).slice(0, 500)));
page.on("console", (m) => { if (/^LAB /.test(m.text())) return log(m.text().slice(4)); if (m.type() === "error" && !/Failed to load resource|favicon|blocked by CORS policy/.test(m.text())) once("console", m.text().slice(0, 400)); });
page.on("dialog", (d) => d.accept().catch(() => {}));
// for ci/lab.js: a picture of the Real app's screen, and a bigger window for a tablet's screen
await page.exposeFunction("qShoot", async (name) => { try { fs.mkdirSync("shots", { recursive: true }); const f = await page.$("#simFrame"); await f.screenshot({ path: `shots/web-${String(++shot).padStart(2, "0")}-${String(name).replace(/[^\w-]+/g, "_").slice(0, 60)}.png`, timeout: 15000 }); return true; } catch (e) { log("picture: " + String(e.message || e).slice(0, 200)); return false; } });
await page.exposeFunction("qBytes", async (u) => { try { if (!/^https:\/\/(debug|qa)\.qartsolutions\.com\//.test(u)) return null; const r = await fetch(u, { signal: AbortSignal.timeout(30000) }); return (await r.arrayBuffer()).byteLength; } catch { return null; } });   // how big a photo of the test portals is
await page.exposeFunction("qView", async (w, h) => { await page.setViewportSize({ width: w, height: h }); return true; });

// ---- a real tablet at BrowserStack (the user's own account): opened with the app on it for the time of the tests, then given back.
// { device: "Samsung Galaxy Tab A9 Plus", os: "14.0" }. BrowserStack only installs and opens the app, the tests go over our own line
const BS = process.env.BS_USER && process.env.BS_KEY ? "Basic " + Buffer.from(`${process.env.BS_USER}:${process.env.BS_KEY}`).toString("base64") : "", D = { id: "", beat: null, at: 0 };
async function bs(method, url, body) { const r = await fetch(url, { method, headers: { Authorization: BS, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(240000) }); const s = await r.text(); let j = null; try { j = JSON.parse(s); } catch { /* text */ } return { ok: r.ok, status: r.status, j, s }; }
const HUB = "https://hub-cloud.browserstack.com/wd/hub", hub = (m, p, b) => bs(m, HUB + p, b);
async function deviceOn(q) {
  if (!BS) throw new Error("the BrowserStack secrets are not there");
  const plan = await bs("GET", "https://api.browserstack.com/app-automate/plan.json").catch(() => null); if (plan) log("BrowserStack plan: " + plan.s.slice(0, 300));
  log(`BrowserStack: opening ${q.device}, Android ${q.os}`);
  const r = await hub("POST", "/session", { capabilities: { alwaysMatch: { platformName: "android", "appium:deviceName": q.device, "appium:platformVersion": q.os, "appium:app": q.app || "qserve-test", "appium:autoGrantPermissions": true, "appium:newCommandTimeout": 900,
    "bstack:options": { projectName: "QServe Test", buildName: q.build || "Tablet app", sessionName: q.name || "QServe Test", idleTimeout: 900, appiumVersion: "2.19.0", deviceLogs: true, video: true } }, firstMatch: [{}] } });
  D.id = r.j?.value?.sessionId || r.j?.sessionId || ""; if (!D.id) throw new Error(`BrowserStack did not start: HTTP ${r.status} ${JSON.stringify(r.j?.value?.message || r.j?.value || r.s).slice(0, 500)}`);
  D.at = Date.now(); log("BrowserStack session " + D.id); D.beat = setInterval(() => { hub("GET", `/session/${D.id}/window/rect`).catch(() => {}); }, 40000);
}
async function devicePicture(name) { if (!D.id) return; const r = await hub("GET", `/session/${D.id}/screenshot`).catch(() => null), v = r?.j?.value; fs.mkdirSync("shots", { recursive: true }); if (typeof v === "string") fs.writeFileSync(`shots/${name}.png`, Buffer.from(v, "base64")); else log("no picture from BrowserStack: " + String(r?.s).slice(0, 200)); }
async function deviceOff(good, why) {
  if (!D.id) return; const id = D.id; D.id = ""; clearInterval(D.beat);
  await bs("PUT", `https://api.browserstack.com/app-automate/sessions/${id}.json`, { status: good ? "passed" : "failed", reason: String(why || "").slice(0, 250) }).catch(() => {});
  await bs("DELETE", `${HUB}/session/${id}`).catch(() => {}); log(`BrowserStack session closed after ${Math.round((Date.now() - D.at) / 60000)} min`);
  await sleep(15000); await deviceLog(id);
}
// what BrowserStack says about a session, and the log of the device (for the encrypted pictures; lines with logins are left out)
async function deviceLog(id) {
  let a = null; for (const h of ["api-cloud", "api"]) { const s = await bs("GET", `https://${h}.browserstack.com/app-automate/sessions/${id}.json`).catch(() => null); a = s?.j?.automation_session; if (a) break; log(`BrowserStack ${h}: HTTP ${s?.status} ${String(s?.s).slice(0, 200)}`); }
  if (!a) return; log("BrowserStack says: " + JSON.stringify({ status: a.status, device: a.device, os: a.os_version, seconds: a.duration, has: Object.keys(a).filter((k) => /log|url/.test(k)) }));
  const urls = [a.device_logs_url, a.device_logs_url && a.device_logs_url.replace("api.browserstack", "api-cloud.browserstack"), a.appium_logs_url && a.appium_logs_url.replace(/appiumlogs$/, "deviceLogs")].filter(Boolean); let got = false;
  for (const u of urls) { const l = await bs("GET", u).catch((e) => ({ s: String(e) })); if (l?.ok && l.s.length > 1000) { fs.mkdirSync("shots", { recursive: true }); fs.writeFileSync("shots/device.log", l.s.split("\n").filter((x) => !/passw|"PS"|token|username=/i.test(x)).join("\n")); log(`log of the device: ${Math.round(l.s.length / 1024)} KB`); got = true; break; } log(`log of the device: HTTP ${l?.status} ${String(l?.s).slice(0, 160)}`); }
  if (!got) log("no log of the device");
}

async function pictures(id, note) {                                   // encrypted, for whoever has the key
  try {
    fs.mkdirSync("shots", { recursive: true }); fs.rmSync("shots/tablet.png", { force: true }); for (const f of fs.readdirSync("shots")) if (/^lab-/.test(f)) fs.rmSync("shots/" + f); await page.screenshot({ path: "shots/page.png" }).catch(() => {});
    const p = await page.evaluate(async () => { try { return window.qTablet()?.live() ? await window.qTablet().picture(1.5) : "none is connected"; } catch (e) { return "error " + e.message; } }).catch((e) => "error " + e.message);
    if (/^data:/.test(p || "")) fs.writeFileSync("shots/tablet.png", Buffer.from(p.split(",")[1], "base64")); else log("no picture of the tablet: " + p);
    for (let i = 0; i < 200; i++) { const x = await page.evaluate(() => (window.__pics || []).shift() || null).catch(() => null); if (!x) break; fs.writeFileSync(`shots/lab-${String(i + 1).padStart(2, "0")}-${String(x[0]).replace(/[^\w-]+/g, "_").slice(0, 60)}.png`, Buffer.from(String(x[1]).split(",")[1] || "", "base64")); }
    fs.writeFileSync("shots/note.txt", note || "");
    sh(`openssl rand -out k2.bin 32 && tar czf shots.tgz shots && openssl enc -aes-256-cbc -pbkdf2 -salt -in shots.tgz -out shots.enc -pass file:k2.bin && openssl pkeyutl -encrypt -pubin -inkey ci/pub.pem -pkeyopt rsa_padding_mode:oaep -in k2.bin -out shots.key.enc && rm -f k2.bin shots.tgz`);
    sh(`git fetch -q origin ci-azure && git checkout -q -B ci-azure FETCH_HEAD && mkdir -p ${DIR} && cp ../shots.enc ../shots.key.enc ${DIR}/ && echo "${id}" > ${DIR}/shots.id && git add ${DIR} && git commit -qm "Tablet pictures ${id}" && git push -q origin ci-azure`, { cwd: TOP + "/repo" });
    log(`pictures ${id} are ready`);
  } catch (e) { log("pictures: " + String(e.message || e).slice(0, 300), "error"); }
}
// the newest tablet whose model fits, opened in the last minutes; waited for as long as the session lasts
async function tabletFor(want) {
  const re = new RegExp(want || ".", "i"); let said = "";
  while (Date.now() < END) {
    const r = await fetch(`${SB}/rest/v1/tablets?select=code,model,android,app,state,seq,seen&order=seen.desc&limit=10`, { headers: { apikey: KEY } }).then((x) => x.json()).catch(() => []);
    const t = (Array.isArray(r) ? r : []).find((x) => re.test(`${x.model} ${x.app}`) && Date.now() - new Date(x.seen) < 12 * 3600000 && (!D.id || new Date(x.seen) > D.at - 90000)); if (t) return t;
    if (D.id && Date.now() - D.at > 180000) { log("the app did not report in from the device within 3 minutes", "error"); return null; }
    const now = `waiting for a tablet (${want || "any"})`; if (said !== now) log((said = now)); await sleep(3000);
  }
  return null;
}
async function board(live) {
  await page.goto(live ? LIVE + "/" : "http://localhost:5173/", { waitUntil: "domcontentloaded" }); await page.waitForSelector('#phoneMode button', { timeout: 60000 });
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
const pull = () => { sh("git fetch -q --depth 1 origin claude/tradeshow && git checkout -q -f FETCH_HEAD", { cwd: SRC }); return JSON.parse(fs.readFileSync(SRC + (WEB ? "/ci/web-queue.json" : "/ci/tablet-queue.json"), "utf8")); };
let HAND = "";                                                          // the list that somebody has stopped with "Stop test"
async function doIt(q) {
  // items: [...] = one after the other, as long as the branch does not ask for something else
  // items: [...] = one after the other. More of them may be added to the list while it runs (same id, only at its end or among those to come)
  if (q.items) { let l = q.items; for (let i = 0; i < l.length && Date.now() < END; i++) { if (HAND === q.id) return log(`== ${q.id}: "Stop test" was pressed in the dashboard, the rest of the list is left out ==`); await doIt({ ...l[i], id: `${q.id} · ${i + 1}` }).catch((e) => log("item: " + String(e.message || e).slice(0, 500), "error")); try { const n = pull(); if (n.id !== q.id) { log("the list is changed"); return; } if (n.items?.length) l = n.items; } catch { /* asked again later */ } } return log(`== ${q.id}: all done ==`); }
  if (q.bsLog) { log(`== ${q.id} ==`); fs.rmSync("shots", { recursive: true, force: true }); await deviceLog(q.bsLog); return pictures(q.id, ""); }
  if (!q.device) return play(q); let r = null; fs.rmSync("shots", { recursive: true, force: true });
  try { await deviceOn(q); await sleep(12000); await devicePicture("device-1"); r = await play(q); } catch (e) { log("BrowserStack: " + String(e.message || e).slice(0, 700), "error"); }
  await devicePicture("device-2").catch(() => {}); await deviceOff(!!r?.good, r?.why || "not run"); await pictures(q.id, JSON.stringify(q).slice(0, 2000));
}
async function play(q) {
  log(`== ${q.id} ==`); shot = 0; try { for (const f of fs.readdirSync("shots")) if (/^web-/.test(f)) fs.rmSync("shots/" + f); } catch { /* none yet */ } if (q.web) await board(q.live); const ok = q.web || await open(q.tablet); if (!q.web) log(ok ? "tablet connected: " + (await page.evaluate(() => JSON.stringify(window.qTablet().info))) : "tablet NOT connected"); if (!ok) return { good: false, why: "the tablet did not connect" };
  if (q.js) { try { const r = await page.evaluate(q.js); log("js: " + (typeof r === "string" ? r : JSON.stringify(r))); } catch (e) { log("js error: " + String(e.message || e).slice(0, 1500), "error"); } }
  // lab: "..." = free work on the tablet with the tools of ci/lab.js. Another id in the branch asks it to stop
  if (q.lab) {
    let over = false; const watch = (async () => { while (!over) { await sleep(15000); if (over) break; try { const n = pull(); if (n.stop || n.id !== String(q.id).replace(/ · \d+$/, "")) { log("the list is changed: the work on the tablet is asked to stop"); await page.evaluate(() => { window.__labStop = true; }); break; } } catch { /* next time */ } } })();
    try { await page.evaluate(fs.readFileSync(SRC + "/ci/lab.js", "utf8")); const r = await page.evaluate(q.lab); log("lab: " + (typeof r === "string" ? r : JSON.stringify(r))); } catch (e) { log("lab error: " + String(e.stack || e.message || e).slice(0, 1800), "error"); }
    over = true; watch.catch(() => {});
  }
  if (q.tests?.length) {
    await page.evaluate((l) => { window.qSuite(l); }, q.tests); let seen = -1, now = "", mem = "", box = "", photo = 0, photoAt = Date.now();
    for (;;) {
      if (D.id && photo < 14 && Date.now() - photoAt > 25000) { photoAt = Date.now(); await devicePicture(`run-${String(++photo).padStart(2, "0")}`).catch(() => {}); }
      await sleep(4000); const s = await page.evaluate(() => { const x = window.qSuiteState || {}, T = window.qTablet?.(); return { done: x.done, total: x.total, now: x.now, results: x.results, at: document.querySelector("#liveBottom .now")?.innerText || "", mem: T?.mem ? `${T.mem.used} MB (native ${T.mem.native}, java ${T.mem.java}, graphics ${T.mem.graphics}), free ${T.mem.free}, files ${T.mem.files}, threads ${T.mem.threads}` : "", st: T?.state, crash: T?.crash ? T.crashText() : "", box: document.querySelector("#crashBox")?.innerText || "" }; });
      if (s.done !== seen) { for (const r of (s.results || []).slice(Math.max(0, seen))) log("RESULT " + r); seen = s.done; }
      if (s.at !== now) { now = s.at; if (s.mem !== mem) mem = s.mem; log(`· ${now} [${s.st}; ${mem}${s.crash ? "; " + s.crash : ""}]`); }
      if (s.box !== box) { box = s.box; if (box) log("CRASH " + box.replace(/\n+/g, " | ")); }
      if (s.now === "finished") break;
      if (Date.now() > END) { log("out of time"); break; }
    }
    if (await page.evaluate(() => !!window.qSuiteState?.hand).catch(() => false)) { HAND = String(q.id).replace(/ · \d+$/, ""); log("stopped by hand in the dashboard"); }
    const h = await page.evaluate(() => JSON.stringify((window.__qhist || []).slice(-40))).catch(() => ""); log("last steps: " + h.slice(0, 3000));
  }
  let n = 0; for (const a of [].concat(q.after || [])) { try { const r = await page.evaluate(a); log("after: " + (typeof r === "string" ? r : JSON.stringify(r))); } catch (e) { log("after, error: " + String(e.message || e).slice(0, 1500), "error"); } await devicePicture(`after-${++n}`).catch(() => {}); }
  const l = await page.evaluate(() => window.qSuiteState?.results || []).catch(() => []);
  if (q.shot !== false && !q.device) await pictures(q.id, JSON.stringify(q).slice(0, 2000));
  log(`== ${q.id} done ==`); return { good: l.length > 0 && l.every((x) => /: passed/.test(x)), why: l.join(" | ").slice(0, 240) };
}
const SELF = fs.readFileSync("drive.mjs", "utf8"), DONE = TOP + "/last-id.txt";
let last = fs.existsSync(DONE) ? fs.readFileSync(DONE, "utf8") : ""; log("remote control is up");
while (Date.now() < END) {
  try {
    const q = pull(); if (q.stop) { log("stop"); break; }
    const now = fs.readFileSync(SRC + "/ci/tablet-drive.mjs", "utf8"); if (now !== SELF) { fs.writeFileSync("drive.mjs", now); log("a newer remote control takes over"); await flush(); process.exit(75); }
    if (q.run && +q.run > +RUN) { await sleep(4000); continue; }          // meant for the next session, which is on its way
    if (q.id !== last) { last = q.id; fs.writeFileSync(DONE, last); await doIt(q); }
  } catch (e) { log("remote control: " + String(e.message || e).slice(0, 600), "error"); }
  await sleep(4000);
}
await deviceOff(false, "the session of the remote control ended"); log("remote control ends"); await flush(); await sleep(2500); process.exit(0);
