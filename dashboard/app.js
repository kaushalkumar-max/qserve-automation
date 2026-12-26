import { wsleep, startRun, stopRun, tidyRun, Stopped } from "./wtimer.js";
// QServe Test Manager - static dashboard (no build step).
// Tests run right here: the real QArt App Simulator loads in the phone frame on
// the right (served from this site, see vercel.json) and sim.js taps through it.
// Runs, steps and results are saved to Supabase so everyone sees them.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import jsQR from "https://esm.sh/jsqr@1.4.0";
import { driver, snapshot, TESTS, StepFailed, BLOCKS, BRANDS, normalizeSteps, stepNames, runCustom } from "./sim.js";
import { realDriver, runReal, REAL_STEPS } from "./realapp.js";
import { idDriver } from "./realid.js";
import { isTs } from "./tradeshow-steps.js";
import { isBug, BUGS, BUG_TOPICS } from "./bug-steps.js";
import { isPlay, onTablet, showOf } from "./show-steps.js";
import { handNet } from "./phone-env.js";
import { tabletLink } from "./tablet.js";
import { slatePanel } from "./slate.js";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, BUCKET } from "./config.js";

// Nobody signs in here, so the database client needs no session. By default it asks the browser for a lock that all tabs of
// this site share before EVERY call; with several dashboard tabs open (or one put to sleep by Chrome) that lock can stay taken
// and every tab then waits forever ("Loading dashboard…", a test that stands still). So: no session, no shared lock.
const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
  storageKey: "qserve-" + Math.random().toString(36).slice(2), lock: (_name, _wait, fn) => fn() } });
const $ = (sel, root = document) => root.querySelector(sel);
const app = $("#app");

// ---- which QArt portal the tests use: Debug or QA (same app, same tests, same admin login - different data) ----
// The choice is a cookie on this site: /api (the app's and the simulator's server calls) is sent to that portal by
// vercel.json, and /api/portal-admin + /api/portal-live log in to that portal for the admin checks.
const PORTALS = { debug: "https://debug.qartsolutions.com", qa: "https://qa.qartsolutions.com" };
function getPortal() { try { const p = localStorage.getItem("qportal"); return PORTALS[p] ? p : "debug"; } catch { return "debug"; } }
// the portal is per tab: window.__qPortal (read by the simulator page and the web build in this tab's phone).
// The old shared cookie is cleared so another tab can never switch this one.
function setPortalCookie(p) { window.__qPortal = p; document.cookie = "qportal=; path=/; max-age=0; SameSite=Lax"; }
const portalUrl = () => PORTALS[S.portal] || PORTALS.debug;
// the retailer a test logs in as when it does not create or pick one itself - one per portal (the old login QR's
// retailer is the Debug default until another is set). Its password is looked up by code when the test starts.
function defaultRetailer(p = S.portal) {
  try { const v = localStorage.getItem("qret." + p); if (v != null) return v; } catch { /* */ }
  return p === "debug" ? (S.qr?.retailer_code || "") : "";
}
function setDefaultRetailer(v, p = S.portal) { try { localStorage.setItem("qret." + p, String(v || "").trim()); } catch { /* */ } }
const portalHost = () => portalUrl().replace(/^https?:\/\//, "");

const S = {
  cases: [], selected: new Set(["login_logout"]), build: null, qr: null, qrThumb: null,
  runs: [], runner: null, run: null, selRunId: null, follow: true, filter: "all",
  frameSeq: -1, liveUrl: null, local: { running: false, runId: null, ids: new Set() }, simReady: false, phoneMode: "sim", appVersion: "8.10.010", box: null, find: "", shotView: null, shotCache: new Map(), useBuildVersion: false,
  error: "", busy: false, timers: [], portal: getPortal(),
  bld: { open: false, editKey: null, name: "", description: "", steps: [], chat: [], busy: false, unlocked: true, err: "", keepDraft: false },
};
setPortalCookie(S.portal);

// The simulator page sends Logout as GET, which the server rejects (405). The real app and the
// API use POST, so the dashboard sends the simulator's Logout as POST (marked ✱ in API calls).
function patchLogout(win) {
  try {
    if (!win || win.__qsLogoutFix || typeof win.fetch !== "function") return;
    const orig = win.fetch.bind(win);
    win.fetch = (input, init = {}) => {
      const url = typeof input === "string" ? input : input?.url || "";
      if (/\/api\/Login\/Logout/i.test(url) && String(init.method || "GET").toUpperCase() === "GET") init = { ...init, method: "POST" };
      return orig(input, init);
    };
    win.__qsLogoutFix = true;
  } catch { /* simulator not loaded yet */ }
}

// ---------------- helpers ----------------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = (iso) => {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const dur = (s) => (s == null ? "" : s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);
const active = (r) => r && (r.status === "queued" || r.status === "running");
const inr = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
function toast(msg) {
  const t = document.createElement("div");
  t.className = "toast"; t.textContent = msg; document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}
const ICON = {
  term: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#58a6ff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8l5 4-5 4M13 17h6"/></svg>',
  apk: '<svg class="ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 14l3 3 3-3M12 10v7"/></svg>',
  qr: '<svg class="ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM20 14v7M14 20h3"/></svg>',
  list: '<svg class="ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/></svg>',
  ok: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>',
  upload: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#58a6ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg>',
  play: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg>',
  stop: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2.5"/></svg>',
  phone: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  globe: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
};

async function fileUrl(path, { cache = true } = {}) {
  if (!path) return null;
  if (cache && S.shotCache.has(path)) return S.shotCache.get(path);
  const { data, error } = await sb.storage.from(BUCKET).download(path);
  if (error || !data) return null;
  const url = URL.createObjectURL(data);
  if (cache) S.shotCache.set(path, url);
  return url;
}

// ---------------- data ----------------
async function loadCases() {
  const { data } = await sb.from("test_cases").select("*").eq("enabled", true).order("sort");
  S.cases = data || [];
  // a check of a known bug brings its name, its text and its steps itself (bug-steps.js)
  for (const c of S.cases) { const x = (c.steps || []).find((y) => y && isBug(y.type)), b = x && BUGS.find((y) => y.id === x.id); if (b) Object.assign(c, { name: `Bug ${b.no} · ${b.name}`, description: b.text, step_names: b.steps, sort: 400 + b.no }); }
  // and so does a whole situation of a tradeshow (show-steps.js)
  for (const c of S.cases) { const x = (c.steps || []).find((y) => y && isPlay(y.type)), b = x && showOf(x.id); if (b) Object.assign(c, { name: `Show ${b.no} · ${b.name}`, description: b.text, step_names: b.steps }); }
  S.cases.sort((x, y) => x.sort - y.sort);
  for (const k of [...S.selected]) if (!S.cases.some((c) => c.key === k)) S.selected.delete(k);
  fitSelection();
}
async function loadBuild() {
  const { data } = await sb.from("builds").select("*").eq("is_current", true).order("uploaded_at", { ascending: false }).limit(1);
  S.build = data?.[0] || null;
}
async function loadQr() {
  const { data } = await sb.from("login_qrs").select("id,retailer_code,password,server_url,image_path,uploaded_at")
    .eq("is_current", true).order("uploaded_at", { ascending: false }).limit(1);
  S.qr = data?.[0] || null;
  S.qrThumb = S.qr?.image_path ? await fileUrl(S.qr.image_path) : null;
}
const RUN_COLS = "run_id,batch_id,status,test_case_key,test_case_name,retailer_code,platform,device,created_at,updated_at,server_url,duration_seconds,passed,legacy,current_step_index,steps_total,message,order_id,notes";
async function loadRuns() {
  const { data } = await sb.from("test_runs")
    .select(RUN_COLS)
    .order("created_at", { ascending: false }).limit(20);
  if (S.phoneMode === "tab") { const r = await sb.from("test_runs").select(RUN_COLS).eq("platform", "tablet").order("created_at", { ascending: false }).limit(30); if (r.data) S.tabRuns = r.data.map(settled); }
  if (data) S.runs = data.map(settled);
}
// The last result of every test, one per portal. The database writes it down when a run ends (table test_results): the runs
// themselves are kept only for the last two.
async function loadResults() {
  const { data } = await sb.from("test_results").select("test_case_key,portal,device,passed,app_bug,message,seconds,run_at"); if (!data) return;
  S.results = {}; for (const r of data) (S.results[`${r.device} ${r.portal}`] ||= {})[r.test_case_key] = r;
}
// a test that runs on one portal only always shows the result from there
const lastOf = (c) => S.results?.[`${S.phoneMode === "tab" && !isPhoneCase(c) ? "tablet" : "web"} ${isDebugCase(c) ? "debug" : isQaCase(c) || S.portal === "qa" ? "qa" : "debug"}`]?.[c.key] || null;
// ok = passed, bug = the app did something wrong, bad = the test did not get through for another reason, none = no result yet
const stateOf = (c) => { const r = lastOf(c); return !r ? "none" : r.passed ? "ok" : r.app_bug ? "bug" : "bad"; };
const SIGN = { ok: "✓", bug: "✕", bad: "!", none: "" };
// "Passed. Last run on Debug, 24 Dec, 10:33 pm (1m 42s)". A result from the time before they were kept has a day only
const lastWords = (r) => {
  const day = new Date(r.run_at).toLocaleString("en-GB", { day: "numeric", month: "short", ...(r.seconds == null ? {} : { hour: "numeric", minute: "2-digit", hour12: true }) });
  return `${(r.passed ? "Passed" : r.message || (r.app_bug ? "App bug: still in the app" : "Failed")).replace(/[.\s]*$/, ".")} Last run on ${r.device === "tablet" ? "the tablet, " : ""}${r.portal === "qa" ? "QA" : "Debug"}, ${day}${r.seconds == null ? "" : ` (${dur(r.seconds)})`}`;
};
// The database is a small free one: what this page knows is not asked for. The run that plays here is kept here (S.local.row), every
// change that is saved goes into it as well. A run of another page is asked for its last change only, and read as a whole when a step has ended
async function loadRun(id) {
  if (S.local.row?.run_id === id) return settled({ ...S.local.row });
  const { data } = await sb.from("test_runs").select("*").eq("run_id", id).maybeSingle();
  return data ? settled(data) : data;
}
// a run whose tab was closed never finishes: no sign of life for 4 minutes = stopped (raw = what the database says). The database's word
// for a test that was stopped is "cancelled"
const settled = (r) => (r.status === "cancelled" ? { ...r, raw: r.status, status: "stopped" } : active(r) && !S.local.ids.has(r.run_id) && Date.now() - new Date(r.updated_at || r.created_at).getTime() > 4 * 60000
  ? { ...r, raw: r.status, status: "stopped", message: "Stopped: the tab running this test was closed" } : r);
const LIGHT = "run_id,status,updated_at,message,current_step_index,duration_seconds,passed";
async function peekRun() {
  const r = S.run; if (!r || !active(r) || document.hidden) return;
  const { data: x } = await sb.from("test_runs").select(LIGHT).eq("run_id", r.run_id).maybeSingle(); if (!x || S.run?.run_id !== r.run_id) return;
  if (x.status !== r.status || x.current_step_index !== r.current_step_index) return refreshRun();
  const y = settled({ ...r, ...x }); if (y.status !== r.status || x.updated_at !== r.updated_at) { S.run = y; renderLive(); }
}
async function peekRuns() {
  const lists = [S.runs, S.tabRuns || []], mine = S.local.row;
  const merge = (x) => { for (const l of lists) { const i = l.findIndex((r) => r.run_id === x.run_id); if (i >= 0) { const { raw, ...old } = l[i]; l[i] = settled({ ...old, ...x }); } } };
  if (S.local.running && mine) { merge(Object.fromEntries([...LIGHT.split(","), "retailer_code", "steps_total"].map((k) => [k, mine[k]]))); return renderRuns(); }
  if (document.hidden) return;
  const { data } = await sb.from("test_runs").select(LIGHT).order("created_at", { ascending: false }).limit(3); if (!data) return;
  const old = (x) => S.runs.find((r) => r.run_id === x.run_id);
  if (data.some((x) => !old(x) || (old(x).raw || old(x).status) !== x.status)) await loadRuns(); else data.forEach(merge);
  renderRuns(); followTablet();
}

// The app in the phone copies its console to the log table, up to 200,000 lines a day. Only its errors are sent on, each one once;
// the last 200 lines follow when a test has failed
const appLog = { last: [], seen: new Set() };
function quietLog(win) {
  try {
    if (!win || win.__qQuiet || typeof win.fetch !== "function") return; win.__qQuiet = true; appLog.last = []; appLog.seen.clear();
    const f0 = win.fetch;
    win.fetch = function (u, o) {
      if (typeof u !== "string" || !/\/webapp_logs$/.test(u) || !o?.body) return f0.apply(this, arguments);
      let keep = [];
      try {
        for (const l of JSON.parse(o.body)) {
          const k = String(l.msg).replace(/\d+/g, "#").slice(0, 160), bad = l.level === "error" || l.level === "warn" || /^page open/.test(l.msg);
          if (bad && !appLog.seen.has(k)) { appLog.seen.add(k); keep.push(l); } else { appLog.last.push(l); if (appLog.last.length > 200) appLog.last.shift(); }
        }
      } catch { return f0.apply(this, arguments); }
      return keep.length ? f0.call(this, u, { ...o, body: JSON.stringify(keep) }) : Promise.resolve(new win.Response(null, { status: 204 }));
    };
  } catch { /* a page of another site */ }
}
const sendAppLog = () => {
  const l = appLog.last.splice(0); if (!l.length) return;
  fetch(`${SUPABASE_URL}/rest/v1/webapp_logs`, { method: "POST", headers: { apikey: SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json", Prefer: "return=minimal" }, body: JSON.stringify(l) }).catch(() => {});
};

// ---------------- main screen ----------------
async function startMain() {
  app.innerHTML = `<div class="boot">Loading dashboard…</div>`;
  // a call that never answers must not leave the page on "Loading": it is asked again, then the reason is shown
  for (let i = 0; i < 3 && !S.cases.length; i++) {
    if (i) app.innerHTML = `<div class="boot">Still loading - trying again…</div>`;
    await Promise.race([Promise.all([loadCases(), loadQr(), loadRuns(), loadResults().catch(() => {})]).catch(() => {}), wsleep(10000)]);
  }
  if (!S.cases.length) {
    app.innerHTML = `<div class="boot">The test list could not be loaded - the database does not answer. Check the internet connection, then <button class="linkbtn" onclick="location.reload()">load again</button>.</div>`;
    return;
  }
  S.selRunId = null;  // the idle simulator shows until a run is picked
  app.innerHTML = `
  <header class="topbar">
    <img class="qlogo" src="/qart-logo.png" alt="QArt" />
    <div class="brand"><b>Test Manager</b><small>QServe app testing</small></div>
    <nav class="sites" aria-label="Tools">
      <a class="on" aria-current="page">QServe tests</a>
      <a href="https://kaushalkumar-max.github.io/LinenClubb2b-Stock/" target="_blank" rel="noopener" title="Opens in a new tab, so a running test goes on">Linenclub stock</a>
    </nav>
    <div class="spacer"></div>
    <button class="pill newer" id="newer" data-act="reload" hidden title="New tests or changes are ready">New version: reload the page</button>
    <span class="pill" id="runnerPill"></span>
  </header>
  <main class="layout">
    <section>
      <div class="head"><h1>Test runs</h1><p class="lead">Pick a test and press Run. It plays on the phone, then shows what changed in the portal.</p></div>
      <div class="tpick" id="tpick">
        <div class="tboxes" id="boxes"></div>
        <div class="tlist" id="tlist" hidden></div>
      </div>
      <div class="card tcase">
        <div class="tc-top" id="runbar"></div>
        <div class="tc-body" id="cards"></div>
      </div>
      <div class="studio" id="studio"></div>
      <div class="sect"><div><div class="eyebrow">Recent activity</div><h2>Recent runs</h2></div>
        <div class="filters" id="filters"></div></div>
      <div class="runs" id="runs"></div>
    </section>
    <aside class="live" id="live"></aside>
  </main>
  <div id="builder" class="builder"></div>
`;
  renderAll();
  await refreshRun(true);
  startTimers();
}

function renderAll() { renderRunner(); renderCards(); renderRunbar(); renderFilters(); renderRuns(); renderLive(); }

function renderRunner() {
  const el = $("#runnerPill"); if (!el) return;
  const busy = S.local.running;
  el.innerHTML = `<span class="dot ${busy || S.simReady ? "on" : "off"}"></span>${busy ? "Test running in this tab - keep it open"
    : S.phoneMode === "sim" && !S.simReady ? "Loading simulator…" : `QServe ${(S.phoneMode === "tab" && S.tab?.app) || S.appVersion}`}`;
  if (!S.run && $("#liveTop")) $("#liveTop").innerHTML = liveLine(null);
}

// ---------------- the tests, in four boxes ----------------
// A box opens the list of its own tests, sorted by topic. A test finds its box by what it does and its topic by its key.
const BOXES = [
  { id: "wop", name: "WOP", sub: "Without Open Portal", icon: '<path d="M6 8h12l1 12H5z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>', topics: [
    ["Basics", /^(?!t_)/], ["Booking", /^t_book_(relogin|sets|confirm|big)/], ["Copy order", /^t_copy_/], ["Deleting", /^t_(book_(delete|clear|brand)|wop_delete)/],
    ["Retailer types", /^t_(new|rating|rtb|multi)_/], ["Made by you", null], ["Reports", /^t_reports?_/], ["Export cart", /^t_real_export_/]] },
  { id: "op", name: "OP", sub: "Open Portal", icon: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', topics: [
    ["Booking", /^t_op_[12]_/], ["Deleting", /^t_op_.*delete/], ["Reports", /^t_op_.*report/], ["Order Module", /^t_op_.*_om_/]] },
  { id: "show", name: "Tradeshow", sub: "At the show", icon: '<path d="M4 9.5 5.6 4h12.8L20 9.5a2.7 2.7 0 0 1-5.3 0 2.7 2.7 0 0 1-5.4 0 2.7 2.7 0 0 1-5.3 0zM5.8 12.6V20h12.4v-7.4"/>', topics: [
    ["Logging in", /^t_show_login_/], ["Submitting", /^t_show_(submit|multi)_/], ["Internet and saving", /^t_show_(offline|autosave|weak|slow)/],
    ["Phones", /^t_show_(two|phone|next|clock|sync_first)/], ["Deactivated options", /^t_show_deact_/], ["OTP", /^t_show_otp/], ["Packs and P20", /^t_show_(pack|bookall|p20)/],
    ["Several retailers", /^t_show_sync_/], ["Prefill Ratio", /^t_show_prefill_/], ["Scanning", /^t_show_scan_/], ["Submitted again", /^t_show_again_/]] },
  { id: "bugs", name: "App bugs", sub: "Known bugs", icon: '<path d="M8.5 9a3.5 3.5 0 0 1 7 0M7 12a5 5 0 0 1 10 0v3.5a5 5 0 0 1-10 0zM12 10.5V20M3.5 13.5H7M17 13.5h3.5M4.5 8l2.7 2M19.5 8l-2.7 2M4.8 19.5l2.7-2M19.2 19.5l-2.7-2"/>',
    topics: BUG_TOPICS.map((t) => [t, new RegExp(`^t_bug_(${BUGS.filter((b) => b.topic === t).map((b) => b.id).join("|")})_debugonly$`)]) },
];
const boxOf = (c) => BOXES[isBugCase(c) ? 3 : isShowCase(c) ? 2 : isOpCase(c) ? 1 : 0];
// a test that was added in the last three days is "new" (everything up to 24 December, 8 pm, has been seen)
const isNew = (c) => { const at = Date.parse(c.created_at); return at > Date.parse("2026-12-24T14:30:00Z") && Date.now() - at < 3 * 86400000 && !ownCase(c); };
const topicOf = (c) => (ownCase(c) ? "Made by you" : (boxOf(c).topics.find(([, key]) => key && key.test(c.key)) || ["More"])[0]);
const picked = () => S.cases.filter((c) => S.selected.has(c.key));
// a test's name in the list: without what the box and the topic say already, its number in front
function shortName(c, full) {
  const m = c.name.match(/^(?:Show|Bug|Open Portal ·) (\d+\w?)(?: ·|\.) (.+)$/);
  let name = m ? m[2] : c.name;
  if (!full) name = name.replace(/^(?:Booking|Reports|Export cart|Copy order) · |^Order Module /, "");
  name = name.replace(/ \(QA\)$/, ""); if (name.length > 44) name = name.replace(/ \([^()]*\)$/, "");
  return { no: m ? m[1] : "", name: name[0].toUpperCase() + name.slice(1) };
}
const svg = (d, n = 18) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

// under a box's name: ✓ 39  ✕ 9 app bugs. Until its tests have a result, what the box is about
function boxLine(b) {
  const l = S.cases.filter((c) => boxOf(c) === b), n = (k) => l.filter((c) => stateOf(c) === k).length, known = b.id === "bugs";
  const parts = [["ok", known ? "fixed" : "passed"], ["bad", "failed"], ["bug", known ? "not fixed" : "app bugs"]].map(([k, word]) => [k, word, n(k)]).filter(([, , x]) => x);
  if (!parts.length) return `<small>${b.sub}</small>`;
  return `<small class="res" title="${parts.map(([, word, x]) => `${x} ${word}`).join(", ")}">${parts.map(([k, word, x], i) => `<span class="${k}">${SIGN[k]} ${x}${i === parts.length - 1 ? ` <u>${x === 1 ? word.replace(/bugs$/, "bug") : word}</u>` : ""}</span>`).join("")}</small>`;
}
function renderBoxes() {
  const el = $("#boxes"); if (!el) return;
  const on = new Set(picked().map((c) => boxOf(c).id)); el.classList.toggle("open", !!S.box);
  el.innerHTML = BOXES.map((b) => { const l = S.cases.filter((c) => boxOf(c) === b), fresh = l.filter(isNew).length;
    return `<button class="tbox${on.has(b.id) ? " on" : ""}" data-act="box" data-box="${b.id}" aria-expanded="${S.box === b.id}" aria-controls="tlist">
      <i>${svg(b.icon)}</i><span><b>${b.name}</b>${boxLine(b)}</span>
      <em>${l.length}</em>${svg('<path d="m6 9 6 6 6-6"/>', 16)}${fresh ? `<strong data-act="fresh" data-box="${b.id}" title="Show the ${fresh} new tests">${fresh} new</strong>` : ""}</button>`; }).join("");
}
// a second press on the box, a press anywhere else or Esc closes its list
function openBox(id, only = "") {
  const box = $("#tlist"); if (!box) return;
  S.box = id; S.find = ""; S.only = only; renderBoxes(); box.hidden = !id; if (!id) return;
  box.innerHTML = `<div class="tl-h"><input type="search" id="caseFind" placeholder="Find in all ${S.cases.length} tests" autocomplete="off" spellcheck="false" aria-label="Find a test" />
      <div class="tl-sum" id="caseSum"></div><button class="linkbtn" data-act="pick-all" title="To run them one after another. Tests for the other portal are left out."></button></div>
    <div class="tl-g" id="caseList"></div>`;
  box.scrollTop = 0; renderCaseList(); loadResults().then(() => { renderBoxes(); renderCaseList(); }).catch(() => {});
  const find = $("#caseFind"); find.addEventListener("input", () => { S.find = find.value; renderCaseList(); });
  if (matchMedia("(hover: hover)").matches) find.focus({ preventScroll: true });
}
// the tests of the open box, all of them, only the new ones or only those with this result
const fits = (c, only) => !only || (only === "new" ? isNew(c) : stateOf(c) === only);
const inBox = (only, list = S.cases) => list.filter((c) => boxOf(c).id === S.box && fits(c, only));
function renderCaseList() {
  const el = $("#caseList"); if (!el || !S.box) return;
  const find = S.find.trim().toLowerCase(), b = BOXES.find((x) => x.id === S.box), groups = new Map();
  // above the list: how many passed, how many show an app bug … A press shows only those, and "Select" takes only those
  const all = $('#tlist [data-act="pick-all"]'), sum = $("#caseSum"), known = b.id === "bugs"; if (S.only && !inBox(S.only).length) S.only = "";
  const can = inBox(S.only, allCases()).length, chip = (k, words) => { const n = inBox(k).length; return n ? `<button class="sum ${k}${S.only === k ? " on" : ""}" data-act="only" data-only="${k}" aria-pressed="${S.only === k}" title="${S.only === k ? "Show all tests again" : "Show only these"}">${SIGN[k] ? `<i>${SIGN[k]}</i>` : ""}${n} ${words}</button>` : ""; };
  all.hidden = !!find || !can; all.textContent = S.only ? `Select these ${can}` : `Select all ${can} ${b.name} tests`; sum.hidden = !!find;
  sum.innerHTML = chip("new", "new") + chip("bug", known ? "still in the app" : "with an app bug") + chip("bad", "failed") + chip("ok", known ? "fixed" : "passed") + (inBox("none").length < inBox().length ? chip("none", "without a saved result") : "");
  if (!find) for (const [t] of b.topics) groups.set(t, []);
  for (const c of S.cases) {
    if (find ? !`${c.name} ${c.description || ""} ${(c.step_names || []).join(" ")} ${caseTags(c).join(" ")}`.toLowerCase().includes(find) : boxOf(c) !== b) continue;
    if (!find && !fits(c, S.only)) continue;
    const g = find ? boxOf(c).name : topicOf(c); groups.has(g) ? groups.get(g).push(c) : groups.set(g, [c]);
  }
  const row = (c) => {
    // in the box App bugs every test shows a bug and runs on Debug: no need to write it into every line
    const { no, name } = shortName(c, !!find), r = lastOf(c), st = stateOf(c), own = !find && isBugCase(c), only = own ? "" : isQaCase(c) ? "QA" : isDebugCase(c) ? "Debug" : "";
    return `<div class="tl-r${S.selected.has(c.key) && S.selected.size === 1 ? " on" : ""}"><button class="tl-p" data-act="pick" data-key="${esc(c.key)}" title="${esc(`${c.description || c.name}${r ? `\n\n${lastWords(r)}` : ""}`)}"><b class="${st}"${r ? ` role="img" aria-label="${{ ok: "passed", bug: "app bug", bad: "failed" }[st]}"` : ""}>${SIGN[st]}</b>${no ? `<i>${no}</i>` : ""}<span>${esc(name)}</span>${isNew(c) && S.only !== "new" ? `<em class="fresh">New</em>` : ""}${st === "bug" && !own && S.only !== "bug" ? `<em class="there">App bug</em>` : ""}${only ? `<em title="Runs on the ${only} portal only">${only}</em>` : ""}</button>
      <button class="tl-run" data-act="run-now" data-key="${esc(c.key)}" title="Run it now" aria-label="Run it now: ${esc(name)}" ${S.local.running ? "disabled" : ""}>${ICON.play}</button></div>`;
  };
  el.innerHTML = [...groups].filter(([, l]) => l.length).map(([t, l]) => `<section><h4>${t}</h4>${l.map(row).join("")}</section>`).join("") || `<div class="muted">No test matches “${esc(S.find.trim())}”.</div>`;
}

// the chosen test: what it does, step by step
function renderCards() {
  renderBoxes(); renderCaseList(); renderStudio();
  const el = $("#cards"); if (!el) return;
  const l = picked(), c = l[0], steps = c?.step_names || [];
  const list = (x) => `<ol class="tc-steps">${x.map((n) => `<li><span>${esc(n)}</span></li>`).join("")}</ol>`;
  el.innerHTML = !c ? `<div class="muted">No test cases yet.</div>`
    : l.length > 1 ? `<div class="tc-h"><h3>They run one after another</h3></div>${list(l.map((x) => shortName(x, true).name))}`
    : `<p class="tc-d">${caseTags(c).map((t) => `<span class="tag">${t}</span>`).join("")}${esc(c.description || "")}</p>${lastOf(c) ? `<p class="tc-l ${stateOf(c)}"><b>${SIGN[stateOf(c)]}</b><span>${esc(lastWords(lastOf(c)))}</span></p>` : ""}
      <div class="tc-h"><h3>${steps.length} step${steps.length === 1 ? "" : "s"}</h3>${c.steps ? `<button class="linkbtn" data-act="edit-case">Edit</button>${ownCase(c) ? `<button class="linkbtn danger" data-act="del-case">Delete</button>` : ""}` : ""}</div>
      ${list(steps)}`;
}

// its name, the login retailer and Run: always in the same place, above the steps. Built once, so typing in the box is never interrupted
function renderRunbar() {
  const el = $("#runbar"); if (!el) return;
  if (!el.dataset.built) {
    el.dataset.built = "1";
    el.innerHTML = `<h2></h2>
      <label class="ret" title="Tests log in as this retailer unless they create a new one or use another code. Debug and QA each have their own. The password is looked up from the portal."><span></span>
        <input type="text" id="retCode" placeholder="code" autocomplete="off" spellcheck="false" /></label>
      <button class="btn" data-act="run"></button><div class="err"></div>`;
    const rc = $("#retCode");
    rc.addEventListener("change", () => { setDefaultRetailer(rc.value); renderRunbar(); toast(`Login retailer for ${S.portal.toUpperCase()}: ${rc.value.trim() || "none"}`); });
  }
  const l = picked(), n = l.length, boxes = [...new Set(l.map((c) => boxOf(c).name))], rc = $("#retCode"), run = $(".btn", el);
  $("h2", el).textContent = n > 1 ? `${n} ${boxes.length === 1 ? boxes[0] + " " : ""}tests` : l[0]?.name || "No test chosen";
  $(".ret span", el).textContent = `Login retailer on ${S.portal === "qa" ? "QA" : "Debug"}`;
  if (document.activeElement !== rc) rc.value = defaultRetailer();
  const on = S.local.running, more = on && S.local.pos?.[1] > 1;
  run.dataset.act = on ? "stop" : "run"; run.classList.toggle("stop", on); run.disabled = on ? !!S.local.halt : !(n > 0 && !S.busy);
  run.title = on ? `Stops the running test at once${more ? ", the ones after it do not start" : ""}` : "";
  run.innerHTML = on ? (S.local.halt ? `<span class="spin"></span> Stopping…` : `${ICON.stop} Stop ${more ? "tests" : "test"}`) : `${ICON.play} ${n > 1 ? `Run ${n} tests` : "Run test"}`;
  $(".err", el).textContent = S.error || "";
}

function renderFilters() {
  const el = $("#filters"); if (el) el.innerHTML = `<span class="muted mono" style="font-size:11px">last 2 runs</span>`;
}

function renderRuns() {
  const tab = S.phoneMode === "tab" && S.tabRuns?.length, keys = [...new Set(S.runs.map((r) => r.batch_id || r.run_id))].slice(0, 2);
  const list = tab ? S.tabRuns : S.runs.filter((r) => keys.includes(r.batch_id || r.run_id));
  const f = $("#filters span"); if (f) f.textContent = tab ? "every run on the tablet, kept for 60 days" : "last 2 runs";
  $("#runs").innerHTML = list.map((r) => {
    const name = r.test_case_name || S.cases.find((c) => c.key === r.test_case_key)?.name || r.test_case_key;
    const where = r.legacy ? esc(r.device || "BrowserStack") : [{ simulator: "Simulator", tablet: /Impeller off/.test(r.device || "") ? "Tablet, Impeller off" : "Tablet" }[r.platform] || "Real app", /\bqa\./.test(r.server_url || "") ? "QA" : "Debug", esc(r.retailer_code || "")].filter(Boolean).join(" · ");
    const extra = active(r) ? `step ${(r.current_step_index ?? 0) + 1}`
      : `${dur(r.duration_seconds)}${r.order_id ? ` · order #${esc(r.order_id)}` : ""}`;
    return `<div class="run ${r.run_id === S.selRunId ? "sel" : ""}" data-run="${r.run_id}">
      <div class="ic">${/^(simulator|tablet)$/.test(r.platform) ? ICON.phone : ICON.globe}</div>
      <div class="t"><b>${esc(name)}${r.legacy ? '<span class="tag">BrowserStack</span>' : ""}</b>
        <small>${where} · ${extra} · ${ago(r.created_at)}</small></div>
      ${crashesOf(r).length ? `<span class="badge b-failed">crashed ${crashesOf(r).length}×</span>` : ""}<span class="badge b-${esc(r.status)}">${esc(r.status)}</span>
    </div>`;
  }).join("") || `<div class="muted">No runs yet - press Run.</div>`;
}

function stepIcon(st, isCur) {
  if (isCur) return '<span class="spin"></span>';
  return st === "pass" ? "✓" : st === "fail" ? "✕" : "○";
}

function ensureLiveShell() {
  const el = $("#live"); if (!el) return null;
  if (!el.dataset.built) {
    el.dataset.built = "1";
    el.innerHTML = `<div class="lv-top"><div class="lv-line" id="liveTop"></div>
        <button class="stopb" id="stopLive" data-act="stop" hidden></button>
        <button class="net" id="netSwitch" role="switch" aria-checked="true"><span>Internet</span><i></i></button></div>
      <div class="modes">
        <div class="phone-mode" id="phoneMode">
          <button class="${S.phoneMode === "real" ? "" : "on"}" data-mode="sim" title="The QArt app simulator page - fast">Simulator</button>
          <button class="${S.phoneMode === "real" ? "on" : ""}" data-mode="real" title="The real QServe app, compiled for the browser from Azure DevOps">Real app</button>
          <button class="${S.phoneMode === "tab" ? "on" : ""}" data-mode="tab" title="The real app on a real tablet, over the internet">Tablet</button>
        </div>
        <div class="phone-mode" id="portalMode" title="Which QArt portal the tests use: retailers, products, orders and the admin checks all come from it">
          <button data-portal="debug" class="${S.portal === "debug" ? "on" : ""}">Debug</button>
          <button data-portal="qa" class="${S.portal === "qa" ? "on" : ""}">QA</button>
        </div>
      </div>
      <div class="crash" id="crashBox" role="status" hidden></div>
      <div class="phone" id="phoneSlot" data-act="phone">
        <i class="pbtn pb1"></i><i class="pbtn pb2"></i><i class="pbtn pb3"></i><i class="pbtn pb4"></i>
        <div class="sbar"><span class="sb-t" id="sbTime">9:41</span><span class="sb-i"><svg viewBox="0 0 18 12" width="17" height="11"><rect x="0" y="8" width="3" height="4" rx=".8"/><rect x="5" y="5.5" width="3" height="6.5" rx=".8"/><rect x="10" y="3" width="3" height="9" rx=".8"/><rect x="15" y="0" width="3" height="12" rx=".8"/></svg><svg viewBox="0 0 16 12" width="15" height="11"><path d="M8 2.2c2.3 0 4.4.9 6 2.4l1.2-1.3A10.4 10.4 0 0 0 8 .4 10.4 10.4 0 0 0 .8 3.3L2 4.6a8.6 8.6 0 0 1 6-2.4zm0 3.6c1.3 0 2.5.5 3.4 1.3l1.2-1.3A6.8 6.8 0 0 0 8 4a6.8 6.8 0 0 0-4.6 1.8l1.2 1.3A5 5 0 0 1 8 5.8zm0 3.6c.4 0 .8.2 1.1.4L8 11.1 6.9 9.8c.3-.2.7-.4 1.1-.4z"/><path class="no" d="M2 .8 14 11.2"/></svg><span class="batt"><i></i></span></span></div>
        <span class="island"></span>
        <div class="simclip" id="simClip"><iframe id="simFrame" title="QServe app" src="${(window.__qPortal === "qa" ? "/debug-app-qa" : "/debug-app-d")}?t=${Date.now()}"></iframe></div>
        <div class="simguard" id="simGuard" title="The test is driving the app"></div>
        <div class="ph-alt" id="phAlt"></div>
      </div>
      <div class="tabpanel" id="tabPanel" hidden></div>
      <div id="liveBottom"></div>`;
    const f = $("#simFrame");
    f.addEventListener("load", () => {
      giftPictures(f.contentWindow);
      // a test (sim.js load) or the switch put the simulator back: show it in simulator mode
      if (/\/debug-app/.test(f.src) && S.phoneMode === "real" && !S.local.running) markPhoneMode("sim");
      if (S.phoneMode === "real" && !S.simReady) { S.simReady = true; renderRunner(); }
      quietLog(f.contentWindow); patchLogout(f.contentWindow); fitSim(); setTimeout(fitSim, 600); setTimeout(fitSim, 2000);
      if (!S.local.running) S.hand.arm();
    });
    window.addEventListener("resize", fitSim);
    S.frame = f; S.hand = S.handSim = handNet(f);
    f.addEventListener("qnet", (e) => showNet(e.detail)); showNet("on");
    $("#netSwitch").addEventListener("click", () => {
      if (S.local.running) { toast("A test is running - it switches the internet by itself"); return; }
      S.hand.set(S.hand.off());
    });
    window.__qTop = 47;   // before the app's first frame; fitReal() measures it
    const tick = () => { const el = $("#sbTime"); if (el) { const d = new Date(); el.textContent = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")}`; } };
    tick(); setInterval(tick, 20000);
    // Simulator / real app switch (a test run always loads the simulator again: sim.js load())
    fetch("/app/qserve-build.json", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((b) => {
      const v = b && String(b.app || "").split("+")[0]; if (v) { S.appVersion = v; $('#phoneMode [data-mode="real"]').title += ` · ${b.branch} @ ${b.commit} · built ${b.built}`; renderRunner(); renderLive(); }
    }).catch(() => {});
    $("#portalMode").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-portal]"); if (!b) return;
      if (S.local.running) { toast("A test is running - switch after it ends"); return; }
      setPortal(b.dataset.portal);
    });
    $("#phoneMode").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-mode]"); if (!b) return;
      if (S.local.running) { toast("A test is running - switch after it ends"); return; }
      setPhoneMode(b.dataset.mode);
    });
  }
  return el;
}

// The phone's internet, beside the phone: switched by hand to try the app without it. During a tradeshow test it shows what the
// test does with the internet.
function showNet(how) {
  const off = how === "off" || how === "silent", b = $("#netSwitch"); S.net = how;
  b.setAttribute("aria-checked", String(!off)); $("span", b).textContent = off ? "No internet" : "Internet"; $("#phoneSlot").classList.toggle("nonet", how === "off");
  b.title = off ? "The phone has no internet. Press to switch it on again." : "The phone's internet. Switch it off to try the app without it.";
  if (!S.run) renderLive();
}

// The web build of the app asks for pictures in a way the picture storage refuses to a browser (no CORS), so the QPS report
// showed "No Data Found" in place of the gifts. Its gift pictures come through this site instead (vercel.json: /pics/qpsimages).
// The app on a phone has no such limit.
function giftPictures(w) {
  try {
    const P = w.HTMLImageElement.prototype, d = Object.getOwnPropertyDescriptor(P, "src"); if (P.__giftPictures) return;
    Object.defineProperty(P, "src", { ...d, set(u) { d.set.call(this, String(u).replace(/^https?:\/\/qartsv3\.blob\.core\.windows\.net\/qpsimages\//i, "/pics/qpsimages/")); } });
    P.__giftPictures = true;
  } catch { /* the phone shows a page of another site */ }
}

// One list of test cases for both phones: the phone that is open runs the test. Only a test with a step the simulator has no
// screen for (Export cart, different sizes and months per option) needs the Real app - it switches to it by itself.
const REAL_ONLY = new Set(["book_mix", "multi_mix", "scan_book", "export_cart", "export_check"]);
const isRealCase = (c) => (c.steps || []).some((x) => x && (REAL_ONLY.has(x.type) || isTs(x.type) || isBug(x.type) || (x.type === "rtb_book" && /different/i.test(x.months || ""))));
const isOpCase = (c) => /^t_(real_)?op_/.test(c.key) || (c.steps || []).some((x) => x && /^(op_check|open_portal)$/.test(x.type))
  || /open portal/i.test(`${c.name} ${c.description || ""} ${(c.step_names || []).join(" ")}`);
// what goes wrong at a tradeshow (internet, a closed app, two phones ...)
const isScanCase = (c) => (c.steps || []).some((x) => x && x.type === "scan_book");
const isShowCase = (c) => isScanCase(c) || (c.steps || []).some((x) => x && isTs(x.type));
// one known bug of the app each: red as long as the bug is in the app
const isBugCase = (c) => (c.steps || []).some((x) => x && isBug(x.type));
// the app on the tablet is not changed for a test: what needs a phone the test can bend (no internet, faked settings, another
// clock, a second phone, the Excel handed over) runs in the Real app
const isPhoneCase = (c) => !c.steps || c.steps.some((x) => x && ((isPlay(x.type) ? !onTablet(x.id) : isTs(x.type)) || isBug(x.type) || /^export_/.test(x.type)));
// The Order Module is only on the QA portal: a test that uses it always runs on QA, and choosing one switches there
const isQaCase = (c) => (c.steps || []).some((x) => x && x.type === "order_module");
// and the export tests with several retailers, a Rating or an RTB retailer are for debug only (marked in their key)
const isDebugCase = (c) => /_debugonly$/.test(c.key);
const allCases = () => S.cases.filter((c) => (S.portal === "qa" ? !isDebugCase(c) : !isQaCase(c)));
// made by the user in the builder: only these can be deleted (every test can be edited)
const ownCase = (c) => /^custom_/.test(c.key);
// what a test needs, in a few words (shown beside it)
const caseTags = (c) => [isRealCase(c) && (isPhoneCase(c) ? "Real app only" : "Real app or tablet"), isQaCase(c) && "QA portal only", isDebugCase(c) && "Debug portal only"].filter(Boolean);
function fitPortal() {
  const sel = S.cases.filter((c) => S.selected.has(c.key)); if (S.local.running || sel.length !== 1) return false;
  const want = isQaCase(sel[0]) ? "qa" : isDebugCase(sel[0]) ? "debug" : S.portal; if (want === S.portal) return false;
  setPortal(want); toast(`This test is for the ${want === "qa" ? "QA" : "debug"} portal - switched to ${want === "qa" ? "QA" : "Debug"}`); return true;
}
function fitSelection() {
  if (![...S.selected].every((k) => S.cases.some((c) => c.key === k)) || !S.selected.size) S.selected = new Set(S.cases[0] ? [S.cases[0].key] : []);
}
function markPhoneMode(mode) {
  S.phoneMode = mode;
  document.querySelectorAll("#phoneMode button").forEach((x) => x.classList.toggle("on", x.dataset.mode === mode)); setTimeout(() => loadRuns().then(() => { renderRuns(); followTablet(); }), 0);
  $("#simClip")?.classList.toggle("real", mode === "real");
  if (S.cases && S.cases.length) { fitSelection(); try { renderCards(); renderRunbar(); } catch { /* first paint */ } }
}

// switch portal: remember it, point /api at it, forget what the app saved from the other portal (its login and
// settings are kept in this site's browser storage under "flutter."), and reload the phone
function setPortal(p) {
  if (!PORTALS[p] || p === S.portal) return;
  S.portal = p;
  for (const c of S.cases) if (S.selected.has(c.key) && (p === "qa" ? isDebugCase(c) : isQaCase(c))) S.selected.delete(c.key);
  fitSelection();
  try { localStorage.setItem("qportal", p); } catch { /* */ }
  setPortalCookie(p);
  try { sessionStorage.clear(); } catch { /* */ }   // the phone's own storage (per tab)
  document.querySelectorAll("#portalMode button").forEach((x) => x.classList.toggle("on", x.dataset.portal === p));
  const f = S.frame;
  if (S.phoneMode === "tab" && S.tab?.live()) { S.tab.frame.__loadedAt = 0; S.tab.restart({ wipe: true }).catch((e) => toast(e.message)); }
  if (f && S.phoneMode !== "tab") f.src = S.phoneMode === "real" ? "/app/?p=" + p + "&t=" + Date.now() : (window.__qPortal === "qa" ? "/debug-app-qa" : "/debug-app-d") + "?t=" + Date.now();
  toast(`Tests now use the ${p.toUpperCase()} portal (${portalHost()})`);
  renderRunner(); renderCards(); renderRunbar(); renderLive();
}

// The tablet: the real app on a real device (tablet.js). Its number is remembered in this browser
function tablet() {
  if (S.tab) return S.tab;
  const T = (S.tab = tabletLink(() => { S.slate?.draw(); if (S.phoneMode === "tab") { renderRunner(); if (!S.run) renderLive(); } }));
  try { T.last = localStorage.getItem("qtablet") || ""; } catch { T.last = ""; }
  S.slate = slatePanel($("#tabPanel"), T, { busy: () => { if (S.local.running) toast("A test is running on the tablet"); return S.local.running; }, picture: (src) => openLightbox(src, "The tablet's screen") });
  S.handTab = { arm() {}, off: () => false, set: () => toast("The app on the tablet is not changed for a test: switch the Wi-Fi off on the tablet itself") };
  return T;
}
const phoneFrame = () => (S.phoneMode === "tab" ? S.tab.frame : S.frame);
function setPhoneMode(mode) {
  const f = S.frame; if (!f) return; const was = S.phoneMode;
  markPhoneMode(mode); $("#phoneSlot").hidden = mode === "tab"; $("#tabPanel").hidden = mode !== "tab";
  $("#netSwitch").hidden = mode === "tab" || S.local.running;
  if (mode === "tab") {
    const T = tablet(); S.hand = S.handTab; showNet("on");
    // the tablet of last time, else the only one that was opened today
    if (T.state === "off") T.find().then((l) => { if (T.state !== "off" || S.phoneMode !== "tab") return; const day = l.filter((x) => Date.now() - new Date(x.seen) < 86400000), hit = l.find((x) => x.code === T.last) || (day.length === 1 ? day[0] : null); if (hit) T.connect(hit.code); else S.slate.draw(); });
  }
  else {
    if (was === "tab") { S.tab?.stop(); S.hand = S.handSim; showNet(S.hand.off() ? "off" : "on"); }
    if (mode === "real") { fitReal(); f.src = "/app/"; }
    else if (!/\/debug-app/.test(f.src)) f.src = (window.__qPortal === "qa" ? "/debug-app-qa" : "/debug-app-d") + "?t=" + Date.now();
    else fitSim();
  }
  renderRunner(); renderLive();                                    // the header and the line above the phone name the phone that is open
}
function fitReal() {
  const f = S.frame, clip = $("#simClip"); if (!f || !clip || !clip.clientWidth) return;
  const W = 412, scale = clip.clientWidth / W, H = Math.round(clip.clientHeight / scale);
  const sb = $(".phone .sbar"); window.__qTop = sb ? Math.round(sb.offsetHeight / scale) : 0;
  f.style.width = W + "px"; f.style.height = H + "px";
  f.style.transform = `scale(${scale})`; f.style.left = "0px"; f.style.top = "0px";
}

// Show only the simulator's phone inside our phone frame (the page also has a log and settings).
function fitSim() {
  const f = S.frame, clip = $("#simClip"); if (!f || !clip) return;
  if (S.phoneMode === "real") { fitReal(); return; }
  let doc; try { doc = f.contentDocument; } catch { return; }
  const ph = doc?.querySelector("#phone"), scr = doc?.querySelector("#screen"); if (!ph || !scr) return;
  if (!S.simReady) { S.simReady = true; renderRunner(); }
  // the simulator page draws its own phone: drop its frame and notch, and give its screen the exact shape of ours,
  // so the app is laid out for this screen and shown whole - nothing cut, no bars
  const W = 390, H = Math.round(W * clip.clientHeight / clip.clientWidth);
  let st = doc.getElementById("qfit");
  if (!st) { st = doc.createElement("style"); st.id = "qfit"; doc.head.appendChild(st); }
  const css = `#phone{padding:0!important;border-radius:0!important;box-shadow:none!important;background:transparent!important;width:auto!important;height:auto!important;border:0!important}
    #notch,.notch{display:none!important} .appbar,.qa-bar,.qa-cartbar,.qh-bar,.qh-sbar{padding-top:${Math.round(($(".phone .sbar")?.offsetHeight || 33) / (clip.clientWidth / W)) + 4}px!important} #screen{width:${W}px!important;height:${H}px!important;border-radius:0!important}`;
  if (st.textContent !== css) st.textContent = css;
  f.style.width = ""; f.style.height = "";
  f.style.transform = "none"; f.style.left = "0px"; f.style.top = "0px";
  const r = scr.getBoundingClientRect(); if (!r.width) return;
  const scale = clip.clientWidth / r.width;
  f.style.transform = `scale(${scale})`;
  f.style.left = `${-r.left * scale}px`;
  f.style.top = `${-r.top * scale}px`;
}

// "Stop test" above the phone, in the place of the internet switch (a test switches the internet by itself). Not drawn again every
// second like the rest: a press must find the same button when it is let go
function renderStop(r) {
  const b = $("#stopLive"), on = active(r) || S.local.running, halt = S.local.running ? !!S.local.halt : S.halting === r?.run_id; if (!b) return;
  if (b.hidden === on) b.hidden = !on; const net = $("#netSwitch"), away = !!on || S.phoneMode === "tab"; if (net && net.hidden !== away) net.hidden = away;
  if (b.disabled !== halt) b.disabled = halt; const t = halt ? "Stopping…" : `${ICON.stop} Stop test`; if (b.dataset.t !== t) { b.dataset.t = t; b.innerHTML = t; }
}
// The test ends where it is: nothing is pressed any more, what it had changed on the portal is put back, tests after it do not start.
// One that plays in another browser is marked as stopped in the database, its page sees that within ten seconds.
async function stopTest(id, why = "Stopped by hand") {
  if (S.local.running) {
    if (S.local.halt || (id && !S.local.ids.has(id))) return; S.local.halt = why;
    if (window.qSuiteState) { window.qSuiteState.stop = true; window.qSuiteState.hand = true; }
    stopRun(); renderRunbar(); renderLive(); return;
  }
  const r = S.run; if (!r || !active(r) || S.halting) return; S.halting = r.run_id; renderLive();
  const { data, error } = await sb.from("test_runs").update({ status: "cancelled", passed: false, message: why, finished_at: new Date().toISOString() }).eq("run_id", r.run_id).select("run_id");
  S.halting = null; toast(error ? "The test could not be stopped. Try it again" : data?.length ? "Stopped. The other browser ends the test within 10 seconds" : "The test has ended already");
  await loadRuns(); renderRuns(); await refreshRun(true);
}

// The line above the phone: what is going on, in one line, so the phone never moves.
const STATE = { running: "Running", queued: "Waiting", passed: "Passed", failed: "Failed", error: "Failed", stopped: "Stopped", cancelled: "Stopped" };
const runName = (r) => r.test_case_name || S.cases.find((c) => c.key === r.test_case_key)?.name || r.test_case_key;
function liveLine(r) {
  if (!r && S.phoneMode === "tab") { const s = S.tab?.state; return s === "on" ? `<i class="ok"></i><b>Tablet connected</b>` : s === "looking" ? `<span class="spin"></span><b>Looking for the tablet</b>` : `<i class="${s === "lost" || s === "busy" ? "bad" : "off"}"></i><b>${s === "lost" ? "The tablet does not answer" : s === "busy" ? "In use by another dashboard" : "No tablet connected"}</b>`; }
  if (!r) return S.phoneMode !== "real" && !S.simReady ? `<span class="spin"></span><b>Loading…</b>` : `<i class="ok"></i><b>Ready</b>`;
  const at = active(r) && S.local.running && S.local.pos?.[1] > 1 ? ` ${S.local.pos.join(" of ")}` : "";
  if (active(r) && (S.local.halt || S.halting === r.run_id)) return `<span class="spin"></span><b>Stopping</b><span class="nm1" title="${esc(runName(r))}">${esc(runName(r))}</span>`;
  return `${active(r) ? `<span class="spin"></span>` : `<i class="${r.passed ? "ok" : "bad"}"></i>`}<b>${STATE[r.status] || esc(r.status)}${at}${active(r) && /\d+ of \d+ options/.test(r.message || "") ? ` · ${r.message.match(/\d+ of \d+ options/)[0]}` : ""}</b><span class="nm1" title="${esc(runName(r))}">${esc(runName(r))}</span>`;
}

// Every time the app on the tablet has closed by itself during the test: after how many options, and why. Also in the title of the
// browser tab, for whoever looks at another page meanwhile.
const TITLE = document.title, crashesOf = (r) => (r?.notes || []).filter((n) => /^App crashed after /.test(n));
function renderCrash(r) {
  const el = $("#crashBox"); if (!el) return; const l = crashesOf(r), first = (x) => x[0].toUpperCase() + x.slice(1);
  const html = l.length ? `<b>The app crashed ${l.length === 1 ? "once" : `${l.length} times`}</b><ol>${l.map((x) => { const m = x.match(/^App crashed after (.+?) at (\d\d:\d\d): (.+?)\.(.*)$/); return m ? `<li><b>After ${esc(m[1])}</b>: ${esc(m[3])}<small>${m[2]} ·${esc(m[4])}</small></li>` : `<li>${esc(first(x))}</li>`; }).join("")}</ol>` : "";
  if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; el.hidden = !l.length; }
  document.title = l.length && active(r) ? `⚠ Crashed ${l.length}× · ${TITLE}` : TITLE;
  if (r && S.crashSeen?.id === r.run_id && l.length > S.crashSeen.n) toast(l[l.length - 1].replace(/^(App crashed after .+?) at \d\d:\d\d: (.+?)\..*$/, "$1: $2"));
  S.crashSeen = { id: r?.run_id || "", n: l.length };
}

function renderLive() {
  const el = ensureLiveShell(); if (!el) return;
  const r = S.run; renderCrash(r);
  const mine = r && S.local.ids.has(r.run_id);
  const showSim = !r || mine || (S.phoneMode !== "sim" && !S.local.running);
  $("#simClip").style.visibility = showSim ? "visible" : "hidden";
  $("#simGuard").style.display = S.local.running && showSim ? "block" : "none";
  const alt = $("#phAlt");
  alt.style.display = showSim ? "none" : "flex";
  if (!showSim) {
    alt.innerHTML = active(r)
      ? `<span class="spin"></span><b>Running in another browser</b><div>Steps update here as it goes.</div>`
      : `${ICON.phone}<b>${r.passed ? "Passed" : esc(r.status)}</b><div>This run happened in another browser, so its screen isn't shown here. Steps and results are below.</div><button class="linkbtn" data-act="idle">Back to the phone</button>`;
  }
  $("#liveTop").innerHTML = liveLine(r); renderStop(r);
  if (!r) {
    $("#liveBottom").innerHTML = `<div class="now idle">${S.net === "off" ? "The phone has no internet. Try the app by hand, then switch it on again." : S.phoneMode === "tab" ? (S.tab?.state === "on" ? "Pick a test and press Run: it plays on the tablet. Leave the tablet alone while it runs." : "") : "Use the phone by hand, or pick a test and press Run."}</div>`;
    return;
  }
  const names = r.step_names?.length ? r.step_names : (r.steps || []).map((s) => s.name);
  const done = r.steps || [];
  const total = Math.max(names.length, done.length, r.steps_total || 0);
  const running = active(r);
  const curIdx = r.status === "running" ? (r.current_step_index ?? done.length) : -1;
  const pct = total ? Math.round(((running ? done.length : total) / total) * 100) : 0;
  const batch = r.batch_id ? S.runs.filter((x) => x.batch_id === r.batch_id).slice().reverse() : [];
  $("#liveBottom").innerHTML = `
    <div class="lv-name"><b>${esc(runName(r))}</b>${!running && !S.local.running ? `<button class="linkbtn" data-act="idle">Close</button>` : ""}</div>
    ${batch.length > 1 ? `<div class="batch">${batch.map((x, i) => `<button class="b-${esc(x.status)}${x.run_id === r.run_id ? " sel" : ""}" data-run="${x.run_id}" title="${esc(runName(x))} · ${esc(x.status)}">${i + 1}</button>`).join("")}</div>` : ""}
    <div class="now">${running ? `<b>${esc(r.message || "")}</b>` : esc(r.message || "")}</div>
    <div class="bar ${!running ? (r.passed ? "done" : "bad") : ""}"><i style="width:${running ? pct : 100}%"></i></div>
    <ul class="steps">${names.map((n, i) => {
      const s = done[i]; const cur = i === curIdx && !s;
      const cls = s ? s.status : cur ? "cur" : "todo";
      const det = s?.detail && typeof s.detail === "object" ? s.detail : null;
      const note = det?.note ? `<div class="snote${det.warning ? " w" : ""}">${esc(det.note)}</div>` : "";
      const file = det?.file ? `<a class="sfile" href="#" data-file="${esc(det.file)}" data-name="${esc(det.filename || "report")}">⬇ ${esc(det.filename || "Download")}</a>` : "";
      return `<li class="${cls}"><span class="s">${stepIcon(s?.status, cur)}</span><span>${esc(n)}${note}${file}${s?.error ? `<div class="err">${esc(s.error)}</div>` : ""}</span>
        <span class="sec">${s?.seconds != null ? s.seconds + "s" : ""}</span></li>`;
    }).join("")}</ul>
    ${!running ? renderResult(r) : ""}`;
}

function renderResult(r) {
  const b = r.qty_before, a = r.qty_after;
  const warn = (r.notes || []).filter((n) => !/^App crashed after /.test(n)).map((n) => `<div class="warn">⚠ <span>${esc(n)}</span></div>`).join("");
  const calls = (r.api_calls || []).map((c) => `<span class="call ${c.pending ? "wait" : c.error || c.status >= 400 ? "bad" : "ok"}" ${c.pending ? 'title="Still waiting for the server when the test ended"' : ""} ${c.fixed ? 'title="Sent as POST by the dashboard - the simulator page itself sends GET"' : ""}>${esc(c.method)} ${esc(c.path.replace("/api/", ""))} ${c.pending ? "no answer" : c.error ? "ERR" : c.status}${c.ms != null ? ` · ${c.ms >= 1000 ? (c.ms / 1000).toFixed(1) + "s" : c.ms + "ms"}` : ""}${/-\d+$/.test(c.result || "") ? ` · ${esc(c.result.match(/(\d+)$/)[1])}` : ""}${c.fixed ? " ✱" : ""}</span>`).join("");
  return `<div class="result">
    <div class="res-h"><span class="msg">${dur(r.duration_seconds)} · ${new Date(r.created_at).toLocaleString()} · retailer ${esc(r.retailer_code || "")}</span></div>
    ${renderPortal(r)}
    ${r.order_id ? `<div class="box"><h4>Order on the server</h4><div class="order">Order <b>#${esc(r.order_id)}</b> confirmed by ${esc((r.server_url || "").replace(/^https?:\/\//, ""))}</div></div>` : ""}
    ${b || a ? `<div class="box"><h4>Latest order on the server (API)</h4>
      <div class="ba"><div><div class="n">${b ? b.units : "–"}</div><div class="l">pcs before${b ? ` · ${b.items} line${b.items === 1 ? "" : "s"}` : ""}</div></div>
        <div class="arrow">→</div>
        <div><div class="n" style="color:${a && b && a.units !== b.units ? "var(--blue)" : "inherit"}">${a ? a.units : "–"}</div><div class="l">pcs after${a ? ` · ${a.items} line${a.items === 1 ? "" : "s"}` : ""}</div></div></div>
      ${a?.lines?.length ? `<div class="lines">${a.lines.map((l) => `${esc(l.option)} · ${l.units} pcs`).join("<br/>")}</div>` : ""}</div>` : ""}
    ${warn}
    ${calls ? `<div class="box"><h4>API calls (proof)</h4><div class="calls">${calls}</div></div>` : ""}
  </div>`;
}

function renderPortal(r) {
  const b = r.portal_before, a = r.portal_after;
  if (!b && !a) return "";
  const qty = (x) => (x ? (x.listed ? x.quantity : 0) : null);
  const diff = a && b ? qty(a) - qty(b) : null;
  const tag = diff == null ? "" : diff > 0 ? `<span class="pd up">+${diff} pcs</span>` : diff < 0 ? `<span class="pd down">${diff} pcs</span>` : `<span class="pd same">qty unchanged</span>`;
  const headline = a && !b?.listed && a.listed ? `Retailer appeared in Live Orders after the test with <b>${a.quantity} pcs</b>.`
    : a && b?.listed && !a.listed ? `Retailer is no longer in Live Orders after the test (0 pcs).`
    : a && !a.listed ? `Retailer is not in Live Orders after the test (0 pcs).`
    : a ? `Live Orders shows <b>${a.quantity} pcs</b> for this retailer after the test.` : "";
  const T = (a || b).total || {};
  const big = (x, when) => !x ? `<div class="n">–</div><div class="l">${when}: not checked</div>`
    : x.listed ? `<div class="n">${x.quantity}</div><div class="l">pcs ${when}</div>`
    : `<div class="n muted">0</div><div class="l">${when}: not in Live Orders</div>`;
  const cells = (x) => !x ? `<td colspan="3" class="muted">not checked</td>`
    : x.listed ? `<td><b>${x.quantity}</b></td><td>${x.row?.amount_lakhs ?? "–"}</td><td>${esc(x.row?.confirmed || "")}</td>`
    : `<td colspan="3" class="muted">Not in Live Orders (0 pcs - nothing booked)</td>`;
  const tr = (x, label) => `<tr><td class="lbl">${label}</td><td>${esc(r.retailer_code || "")}</td>${cells(x)}</tr>`;
  return `<div class="box portal"><h4>Real portal · Live Orders in Application ${tag}</h4>
    <div class="ba"><div>${big(b, "before")}</div><div class="arrow">→</div><div style="color:${diff ? "var(--blue)" : "inherit"}">${big(a, "after")}</div></div>
    ${headline ? `<div class="phead">${headline}</div>` : ""}
    <table class="ptab"><thead><tr><th></th><th>Retailer Code</th>
      <th>Quantity<small>${T.quantity ?? ""}</small></th>
      <th>Amount (In Lakhs)<small>${T.amount_lakhs ?? ""}</small></th>
      <th>Confirmed status<small>${T.yes != null ? `Yes:${T.yes}, No:${T.no}, Relogged:${T.relogged}` : ""}</small></th></tr></thead>
      <tbody>${tr(b, "Before")}${tr(a, "After")}</tbody></table>
    <div class="pfoot">Header totals are the whole report${a ? " after the test" : ""} (${T.retailers ?? "?"} retailers) · read as admin from ${esc(((r && r.server_url) || portalUrl()).replace(/^https?:\/\//, ""))}
      · <a href="${esc((r && r.server_url) || portalUrl())}/Reports/RealTimeStatus/Index" target="_blank" rel="noopener">open in portal</a></div></div>`;
}

// ---------------- actions ----------------
function wireInputs() {
  $("#apkInput").addEventListener("change", (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) addBuild(f); });
  $("#qrInput").addEventListener("change", (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) addQr(f); });
}

async function addBuild(file) {
  if (!/\.apk$/i.test(file.name)) return toast("That isn't an .apk file");
  const guess = (file.name.match(/(\d{6})/) || [])[1] || null;
  const { data, error } = await sb.from("builds").insert({
    file_name: file.name, file_path: "(kept on your computer - simulator tests don't install it)",
    size_bytes: file.size, app_version: guess, is_current: true,
  }).select().single();
  if (error) return toast("Couldn't save the build: " + error.message);
  await sb.from("builds").update({ is_current: false }).eq("is_current", true).neq("id", data.id);
  S.build = data; renderCards(); renderRunbar(); toast(`Build ${file.name} added`);
}

async function decodeQr(file) {
  const bmp = await createImageBitmap(file);
  for (const scale of [1, 0.5, 2]) {
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    const ctx = c.getContext("2d"); ctx.drawImage(bmp, 0, 0, c.width, c.height);
    const img = ctx.getImageData(0, 0, c.width, c.height);
    const res = jsQR(img.data, c.width, c.height, { inversionAttempts: "attemptBoth" });
    if (res?.data) return res.data;
  }
  return null;
}

async function addQr(file) {
  let text;
  try { text = await decodeQr(file); } catch { text = null; }
  if (!text) return toast("Couldn't read a QR code in that image");
  let info;
  try { info = JSON.parse(text); } catch { return toast("This QR isn't a QServe login QR"); }
  if (!info.RC || !info.PS) return toast("QR has no retailer code / password");
  const server = (String(info.LU || "").replace(/^(\[[^\]]*\])+/, "").trim() || "https://debug.qartsolutions.com").replace(/\/+$/, "");
  const path = `qr/${Date.now()}_${file.name.replace(/[^\w.-]+/g, "_")}`;
  const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type || "image/png" });
  const { data, error } = await sb.from("login_qrs").insert({
    image_path: up.error ? null : path, retailer_code: String(info.RC), password: String(info.PS),
    server_url: server, raw: info, is_current: true,
  }).select("id,retailer_code,password,server_url,image_path,uploaded_at").single();
  if (error) return toast("Couldn't save the QR: " + error.message);
  await sb.from("login_qrs").update({ is_current: false }).eq("is_current", true).neq("id", data.id);
  S.qr = data; S.qrThumb = data.image_path ? await fileUrl(data.image_path) : null;
  renderCards(); renderRunbar(); toast(`Login QR read: retailer ${data.retailer_code}`);
}

// Real QArt portal: "Live Orders in Application" (read on the server by /api/portal-live as the debug admin)
async function portalLive(code) {
  const r = await fetch("/api/portal-live?retailer=" + encodeURIComponent(code) + "&portal=" + S.portal);
  let j = null; try { j = await r.json(); } catch { /* not JSON */ }
  if (!r.ok || !j || j.error) throw new Error(j?.error || `portal check failed (${r.status})`);
  return j;
}

// the login retailer with its password (looked up by code, never typed or shown). None set, or a code this portal does not
// have, is no reason to stop: a new Booking retailer is created for it (kept as this portal's login retailer when none was set)
async function loginRetailer(code, cases) {
  const none = { id: null, retailer_code: "", password: "", server_url: portalUrl(), note: "" };
  const ask = async (action, body) => {
    for (let i = 0; ; i++) {
      const r = await fetch("/api/portal-admin", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...body, portal: S.portal }) }).then((x) => x.json()).catch((e) => ({ error: "the portal did not answer: " + (e.message || e) }));
      if (!r.error) return r;
      if (i >= 2 || /no retailer|not found/i.test(r.error)) throw new Error(r.error);
      await wsleep(2500);
    }
  };
  if (code) {
    try { const r = await ask("find_retailer", { query: code }); return { ...none, retailer_code: r.code, password: r.password }; }
    catch (e) { if (!/no retailer|not found/i.test(e.message || "")) throw e; }
  }
  // tests made of steps create their own when they need one; the built-in ones need it before they start
  if (cases.every((c) => c.steps)) return { ...none, note: code ? `The login retailer ${code} does not exist on the ${S.portal.toUpperCase()} portal` : "" };
  const r = await ask("create_retailer", { type: "Booking", name: "Claude Login Test" });
  if (!code) setDefaultRetailer(r.code);
  return { ...none, retailer_code: r.code, password: r.password, note: code ? `The login retailer ${code} does not exist on the ${S.portal.toUpperCase()} portal - created ${r.code} for this run` : `No login retailer was set for the ${S.portal.toUpperCase()} portal - created ${r.code} and set it` };
}

// Windows gives a tab in the background a low priority, which makes a running test several times slower, and Chrome may
// freeze it to save energy. While a test runs the tab holds a lock and plays a tone far below hearing (-80 dB): it then
// keeps its normal speed when you look at another tab.
let hum = null, unlock = null;
function keepPace(on) {
  try {
    if (on && !hum) {
      const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain();
      g.gain.value = 0.0001; o.frequency.value = 40; o.connect(g).connect(a.destination); o.start(); a.resume?.().catch(() => {}); hum = a;
    } else if (!on && hum) { hum.close().catch(() => {}); hum = null; }
  } catch { hum = null; }
  try {
    if (on && !unlock && navigator.locks) navigator.locks.request("qserve-test-" + Math.random(), () => new Promise((r) => { unlock = r; })).catch(() => {});
    else if (!on && unlock) { unlock(); unlock = null; }
  } catch { /* older browsers */ }
}

// "Export cart" pressed by hand in the Real app: the Excel is downloaded, as a phone would save it. A running test reads it itself.
window.__qOnExport = (x) => {
  if (S.local.running) return;
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([x.bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  a.download = `cart_all_retailers_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.xlsx`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};

async function runTests(override, opts = {}) {
  if (S.local.running) return;
  setPortalCookie(S.portal);
  const cases = override || S.cases.filter((c) => S.selected.has(c.key));
  if (!cases.length) return;
  if (S.hand && S.hand.off()) { S.hand.set(true); toast("The phone's internet is on again for the test"); }
  if (S.portal === "qa" && cases.some(isDebugCase)) { setPortal("debug"); toast("This test is for the debug portal - switched to Debug"); await wsleep(1500); }
  if (S.portal !== "qa" && cases.some(isQaCase)) { setPortal("qa"); toast("This test is for the QA portal - switched to QA"); await wsleep(1500); }
  let q;
  S.busy = true; S.error = ""; renderRunbar(); keepPace(true);
  try { q = await loginRetailer(opts.retailer != null ? opts.retailer : defaultRetailer(), cases); }
  catch (e) { S.busy = false; keepPace(false); S.error = `Login retailer on ${S.portal.toUpperCase()}: ${e.message || e}`; return renderRunbar(); }
  S.busy = false;
  S.error = ""; S.local.running = true; S.local.halt = ""; S.local.pos = [1, cases.length]; window.__qTesting = true; renderRunbar(); renderRunner();
  const batch = crypto.randomUUID();
  const appVersion = "810010";   // 8.10.010 - the version the app reports at login (both portals accept it)
  window.onbeforeunload = () => "A test is still running in this tab.";
  try {
    let lent = false; const home = S.phoneMode;                      // the Real app was opened only for a test that needs it
    if (home === "tab") await S.tab.take();
    for (const c of cases) {
      if (S.local.halt) break;                                        // "Stop test"
      S.local.pos = [cases.indexOf(c) + 1, cases.length];
      const fits = home === "tab" ? !isPhoneCase(c) : home === "real" || !isRealCase(c);
      if (!fits && S.phoneMode !== "real") { lent = true; toast(home === "tab" ? "This test changes the phone around the app - it runs on the Real app" : "This test needs the Real app - switched to it"); setPhoneMode("real"); await wsleep(2500); }
      else if (lent && fits) { lent = false; setPhoneMode(home); await wsleep(2500); if (home === "tab") await S.tab.take(); }
      if (S.local.halt) break;
      await runOne(c, batch, q, appVersion);
    }
    if (lent && home === "tab") setPhoneMode("tab");
  } catch (e) {
    S.error = "Run stopped: " + (e?.message || e);
  } finally {
    S.local.running = false; S.local.halt = ""; window.__qTesting = false; window.onbeforeunload = null; keepPace(false); S.hand.arm();
    await loadRuns(); renderRuns(); renderRunbar(); renderRunner(); await refreshRun(true);
  }
}

async function runOne(c, batch, q, appVersion) {
  const t0 = Date.now(), halt = startRun();                           // halt.on = "Stop test" was pressed
  const { data: row, error } = await sb.from("test_runs").insert({
    batch_id: batch, test_case_key: c.key, test_case_name: c.name, step_names: c.step_names || [],
    steps_total: (c.step_names || []).length, retailer_code: q.retailer_code, server_url: portalUrl(),
    qr_id: null, build_id: null, build_name: null,
    platform: { real: "real app", tab: "tablet" }[S.phoneMode] || "simulator", status: "running", started_at: new Date().toISOString(),
    runner_id: "browser", device: S.phoneMode === "tab" ? `${S.tab.info?.model || "tablet"}, Android ${S.tab.info?.android || "?"}${S.tab.info?.engine ? `, ${S.tab.info.engine}` : ""}` : /Mobile/.test(navigator.userAgent) ? "phone browser" : "desktop browser",
    message: "Checking the server and portal before the test…",
  }).select("*").single();
  if (error) throw new Error("couldn't start the run: " + error.message);
  const id = row.run_id;
  S.local.ids.add(id); S.local.runId = id; S.local.row = row; S.selRunId = id; S.follow = true;
  await loadRuns(); renderRuns(); await refreshRun(true);
  let savedAt = Date.now();
  const save = async (patch) => { savedAt = Date.now(); if (S.local.row?.run_id === id) S.local.row = { ...S.local.row, ...JSON.parse(JSON.stringify(patch)), updated_at: new Date().toISOString() }; const r = await sb.from("test_runs").update(patch).eq("run_id", id).select("run_id"); if (!over && !r.error && !r.data?.length) await askedToStop(); return r; };
  // "Stop test" pressed on another page: the database says so and takes no change any more
  let over = false;
  const askedToStop = async () => { const { data } = await sb.from("test_runs").select("status,message").eq("run_id", id).maybeSingle(); if (data?.status === "cancelled" && !over) stopTest(id, data.message || "Stopped by hand"); };
  // that is looked for every ten seconds. And a sign of life when nothing else was saved for a minute: a run without one is shown as
  // stopped (its tab was closed)
  (async () => { while (!over && S.local.running) { await wsleep(10000); if (over || !S.local.running) break; const quiet = Date.now() - savedAt; if (quiet > 60000) save({ runner_id: "browser" }).then(() => {}, () => {}); else if (quiet > 9000) askedToStop().catch(() => {}); } })();

  const notes = q.note ? [q.note] : [];
  // portal first: the API check logs in as the retailer, which the portal then shows as "relogged"
  if (q.retailer_code) {
    try { await save({ portal_before: await portalLive(q.retailer_code) }); } catch (e) { notes.push("Real portal (before): " + e.message); }
    try { await save({ qty_before: await snapshot(q.retailer_code, q.password) }); } catch (e) { notes.push("Couldn't read the server before the test: " + e.message); }
  }

  // a step only the simulator can do (QPS, growth, several retailers ...): the whole test runs there, and says so
  const simOnly = S.phoneMode !== "sim" && c.steps ? [...new Set(normalizeSteps(c.steps).filter((x) => !REAL_STEPS.has(x.type)).map((x) => (BLOCKS[x.type] || {}).label || x.type))] : [];
  if (simOnly.length) {
    notes.push(`The Real app can't do every step of this test yet (${simOnly.join("; ")}) - it ran on the simulator instead`);
    setPhoneMode("sim"); await wsleep(2500); await save({ platform: "simulator" });
  }
  const real = S.phoneMode !== "sim", tab = S.phoneMode === "tab" ? S.tab : null, F = phoneFrame();
  const d = real ? idDriver(F, tab ? tab.driver(realDriver(F)) : realDriver(F)) : driver(S.frame, { appVersion });
  window.__drv = d;
  // "42 of 100 options booked" under the running step (on screen at once, for other viewers every 10 seconds)
  let said = 0, stepNow = "";
  const progress = (t) => {
    const msg = `${stepNow}… ${t}`;
    if (S.local.row?.run_id === id) S.local.row.message = msg;
    if (S.run && S.run.run_id === id) { S.run.message = msg; const el = $("#liveBottom .now b"); if (el) el.textContent = msg; }
    if (Date.now() - said > 10000) { said = Date.now(); save({ message: msg }).then(() => {}, () => {}); }
  };
  const steps = []; const facts = {};
  const step = async (name, fn) => {
    if (halt.on) throw new Stopped();
    const idx = steps.length, s0 = Date.now(); stepNow = name;
    if (!real) patchLogout(S.frame.contentWindow);
    await save({ current_step_index: idx, current_step_name: name, message: name + "…" });
    refreshRun();
    const rec = { index: idx, name };
    try { const out = await fn(); rec.status = "pass"; rec.passed = true; if (out != null && typeof out !== "function") rec.detail = out; }
    catch (e) { if (e?.nothere) { rec.status = "pass"; rec.passed = true; rec.detail = { warning: true, note: e.message }; } else { rec.status = "fail"; rec.passed = false; rec.error = String(e?.message || e).split("\n")[0].slice(0, 700); if (e?.details) rec.detail = e.details; if (real && window.__qhist?.length) rec.history = window.__qhist.slice(-30).map((x) => x.join(" ")); } }
    if (halt.on) throw new Stopped();
    rec.seconds = Math.round((Date.now() - s0) / 100) / 10;
    steps.push(rec);
    await save({ steps, ...(facts.retailer_code ? { retailer_code: facts.retailer_code } : {}) });   // the list shows the retailer the test made, not the login one
    refreshRun();
    if (!rec.passed) throw new StepFailed(name);
    return rec.detail;
  };

  // a file a step made or downloaded (a portal report, the exported cart): kept with the run, for the link beside the step
  const upload = async (name, b64, type) => {
    const path = `reports/${id}/${Date.now()}_${String(name).replace(/[^\w.-]+/g, "_")}`;
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const { error: upErr } = await sb.storage.from(BUCKET).upload(path, new Blob([bytes], { type }), { contentType: type });
    if (upErr) throw new Error("couldn't keep the report file: " + upErr.message);
    return path;
  };

  let passed = true, message = "All steps passed";
  try {
    if (halt.on) throw new Stopped();
    if (!(real && d.ready())) await d.load();   // the last run left the app on a fresh login page: no need to start it again
    fitSim();
    if (real) {
      if (!c.steps) throw new StepFailed("this built-in test runs on the simulator only - build it with steps to run it on the real app");
      await runReal(step, d, q.retailer_code, q.password, facts, c.steps, { portalLive, caseName: c.name, progress, upload, frame: F,
        crashed: async (lines) => { facts.crashLines = lines; if (S.run?.run_id === id) { S.run.notes = [...lines, ...notes]; renderCrash(S.run); } await save({ notes: [...lines, ...notes] }); } });
    } else if (c.steps) await runCustom(step, d, q.retailer_code, q.password, facts, c.steps, {
      portalLive, caseName: c.name, progress,
      upload,
    });
    else await TESTS[c.key](step, d, q.retailer_code, q.password, facts, progress);
  } catch (e) {
    passed = false;
    message = halt.on ? `${S.local.halt || "Stopped by hand"}${stepNow ? ` at: ${stepNow}` : ""}` : e instanceof StepFailed ? `Failed at: ${e.message}` : `Stopped: ${e.message || e}`;
    // in a series of tests (window.qSuite): what the tablet shows at this moment
    if (real && !tab && !halt.on) sendAppLog();
    if (!halt.on && tab?.live() && window.qSuiteState) try { const p = await tab.picture(1.33); if (p) (window.__pics = window.__pics || []).push([`${c.key || "test"} failed`, p]); } catch { /* only a picture */ }
  }
  // stopped by hand: shown at once, nothing is compared any more. The app goes back to its login page for the next test
  if (halt.on) {
    over = true; tidyRun(halt); const s = Math.round((Date.now() - t0) / 1000);
    await save({ status: "cancelled", passed: false, message, finished_at: new Date().toISOString(), duration_seconds: s, notes, steps }).catch(() => {});
    S.local.last = { status: "stopped", message, duration_seconds: s, steps }; await refreshRun(true).catch(() => {});
    try { await d.load(); fitSim(); } catch { /* the next run loads it anyway */ }
    return;
  }
  // the app on the tablet is gone: when it is opened again, Android says why it was closed
  if (tab) {
    if (!passed && (tab.fell || !tab.live())) { progress("The app on the tablet has closed or lost its internet. Waiting for it to open again"); for (let k = 0; k < 150 && !tab.live(); k++) await wsleep(1000); await wsleep(1500); }
    if (tab.crashNew) { tab.crashNew = false; const m = `The app closed by itself: ${tab.crashText()}`; notes.push(m); if (!passed) { message += ` - ${m}`; const b = steps.find((x) => x.status === "fail"); if (b) b.error = `App bug: ${m}. ${b.error || ""}`.slice(0, 400); } }
    notes.push(`Tablet: ${tab.info?.model || "?"}, Android ${tab.info?.android || "?"}${tab.info?.engine ? `, ${tab.info.engine} (drawn with ${tab.info.drawn || "Skia"})` : ""}${tab.top ? `, the app used up to ${tab.top} MB` : ""}`);
  }
  // a test that created or switched retailer shows the proof for that retailer
  const who = facts.retailer_code ? { code: facts.retailer_code, pw: facts.retailer_password } : { code: q.retailer_code, pw: q.password };
  if (facts.retailer_code && facts.retailer_code !== q.retailer_code) {
    await save({ retailer_code: who.code, portal_before: facts.portal_before ?? null, qty_before: facts.qty_before ?? null });
  }
  let after = null, portalAfter = null;
  if (who.code) {
    try { portalAfter = await portalLive(who.code); } catch (e) { notes.push("Real portal (after): " + e.message); }
    try { after = await snapshot(who.code, who.pw); } catch (e) { notes.push("Couldn't read the server after the test: " + e.message); }
  }
  over = true;
  const calls = d.apiCalls().map((x) => (/\/Logout/i.test(x.path) ? { ...x, method: "POST", fixed: true } : x));
  await save({
    status: passed ? "passed" : "failed", passed, message, finished_at: new Date().toISOString(),
    duration_seconds: Math.round((Date.now() - t0) / 1000), order_id: facts.order_id || null, retailer_code: who.code,
    qty_after: after, portal_after: portalAfter, api_calls: calls, notes: [...(facts.crashLines || []), ...notes], steps, steps_total: steps.length > (c.step_names || []).length ? steps.length : (c.step_names || []).length,
  });
  S.local.last = { status: passed ? "passed" : "failed", message, duration_seconds: Math.round((Date.now() - t0) / 1000), steps };
  // pass or fail, leave the app on the login screen for the next run (a failed run would leave it on the cart)
  try { await d.load(); fitSim(); } catch { /* the next run loads it anyway */ }
  await loadRuns(); renderRuns(); await refreshRun(true); await loadResults().catch(() => {}); renderCards();
}

// The app in the phone takes the keyboard when it starts and whenever a test types in it. The box you are typing in gets
// it back at once - unless the mouse is on the phone, then you clicked there yourself.
let typing = null;
document.addEventListener("focusin", (e) => { const t = e.target; if (t !== S.frame) typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable ? t : null; });
window.addEventListener("blur", () => setTimeout(() => {
  if (!S.frame || document.activeElement !== S.frame || !typing || !typing.isConnected) return;
  if (S.frame.matches(":hover")) { typing = null; return; }
  const t = typing, a = t.selectionStart, b = t.selectionEnd;
  t.focus({ preventScroll: true }); try { if (a != null) t.setSelectionRange(a, b); } catch { /* number boxes have no cursor position */ }
}, 0));
window.addEventListener("pagehide", () => {
  if (!S.local.running || !S.local.runId) return;
  try {
    fetch(`${SUPABASE_URL}/rest/v1/test_runs?run_id=eq.${S.local.runId}&status=eq.running`, { method: "PATCH", keepalive: true,
      headers: { apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: "Bearer " + SUPABASE_PUBLISHABLE_KEY, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ status: "cancelled", passed: false, message: "Stopped: the tab was closed or reloaded", finished_at: new Date().toISOString() }) });
  } catch { /* the 35-minute rule covers it */ }
});

document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-act],[data-run],[data-filter],[data-shot],[data-portal],[data-file]");
  if (!t) return;
  if (t.dataset.file) {
    e.preventDefault();
    const url = await fileUrl(t.dataset.file);
    if (!url) return toast("Couldn't open the file");
    const a = document.createElement("a"); a.href = url; a.download = t.dataset.name || "report"; document.body.appendChild(a); a.click(); a.remove();
    return;
  }
  if (t.dataset.run) {
    if (S.local.running) return toast("Wait for the running test to finish");
    S.selRunId = t.dataset.run; S.follow = false; renderRuns(); await refreshRun(true); return;
  }
  if (t.dataset.filter) { S.filter = t.dataset.filter; renderFilters(); renderRuns(); return; }
  if (t.dataset.portal) { const img = t.querySelector("img"); if (img?.src) openLightbox(img.src, `Real portal - ${t.dataset.portal} the test`); return; }
  const act = t.dataset.act;
  if (act === "fresh") return openBox(t.dataset.box, "new");
  if (act === "box") return openBox(S.box === t.dataset.box ? null : t.dataset.box);
  if (act === "pick" || act === "pick-all" || act === "run-now") {
    const b = S.box, one = S.cases.find((c) => c.key === t.dataset.key);
    S.selected = new Set((one ? [one] : inBox(S.only, allCases())).map((c) => c.key));
    openBox(null);
    if (act === "run-now" || !fitPortal()) { renderCards(); renderRunbar(); }
    $(`[data-box="${b}"]`)?.focus({ preventScroll: true });
    return act === "run-now" ? runTests([one]) : undefined;
  }
  if (act === "only") { S.only = S.only === t.dataset.only ? "" : t.dataset.only; renderCaseList(); return $(`#caseSum [data-only="${t.dataset.only}"]`)?.focus({ preventScroll: true }); }
  if (act === "reload") return S.local.running ? toast("A test is running. Reload when it is done.") : location.reload();
  if (act === "run") return runTests();
  if (act === "stop") return stopTest();
  if (act === "bld-close") { S.bld.open = false; return renderBuilder(); }
  if (act === "bld-send") return sendBuilder();
  if (act === "bld-add") { S.bld.steps.push({ type: "check_cart" }); return renderBuilder(); }
  if (act === "bld-up" || act === "bld-down" || act === "bld-del") {
    const i = +t.dataset.i, s = S.bld.steps;
    if (act === "bld-del") s.splice(i, 1);
    else { const j = act === "bld-up" ? i - 1 : i + 1; if (j >= 0 && j < s.length) [s[i], s[j]] = [s[j], s[i]]; }
    return renderBuilder();
  }
  if (act === "bld-try") return tryDraft();
  if (act === "bld-save") return saveDraft();
  if (act === "edit-case") { const c = S.cases.find((x) => S.selected.has(x.key)); if (c) openBuilder(c); return; }
  if (act === "del-case") return deleteCase(t);
  if (act === "idle") { S.selRunId = null; S.run = null; renderRuns(); return renderLive(); }
  if (act === "studio-go") return studioGo($("#studioAsk")?.value);
  if (act === "studio-ex") { const box = $("#studioAsk"); box.value = EXAMPLES[+t.dataset.i]; return box.focus(); }
  if (act === "studio-hand") { S.bld.keepDraft = false; return openBuilder(null); }
  if (act === "studio-draft") return openBuilder(null);
});
document.addEventListener("pointerdown", (e) => { if (S.box && !e.target.closest?.("#tpick")) openBox(null); });
document.addEventListener("keydown", (e) => { const b = S.box; if (b && e.key === "Escape") { openBox(null); $(`[data-box="${b}"]`)?.focus(); } });

// Run several tests back to back without clicks (used to check everything after a change). Each item is a saved test
// ({ key }) or steps ({ name, steps }), with mode "sim" | "real" and portal "debug" | "qa". Every run is kept in the run
// history as usual; window.qSuiteState shows the progress.
window.qTablet = () => S.tab;
window.qSuite = async (list) => {
  const st = (window.qSuiteState = { total: list.length, done: 0, now: "", results: [], stop: false });
  for (let i = 0; i < 60 && !S.cases.length; i++) await wsleep(1000);   // the saved tests are still loading
  for (const t of list) {
    if (st.stop) break;
    while (S.local.running) await wsleep(1000);
    if (t.portal && t.portal !== S.portal) { setPortal(t.portal); await wsleep(1500); }
    const want = t.mode === "real" || t.mode === "tab" ? t.mode : "sim";
    if (S.phoneMode !== want) { setPhoneMode(want); await wsleep(2500); }
    const steps = t.key ? null : normalizeSteps(t.steps || []);
    const c = t.key ? S.cases.find((x) => x.key === t.key) : { key: "draft", name: "Suite: " + t.name, description: "", steps, step_names: stepNames(steps) };
    st.now = `${t.mode} · ${t.portal} · ${c ? c.name : t.key}`;
    if (!c) { st.results.push(`${st.now}: no such test`); st.done++; continue; }
    const before = S.local.runId;
    try { await runTests([c], t.retailer != null ? { retailer: t.retailer } : {}); } catch (e) { st.results.push(`${st.now}: ${e.message}`); }
    const data = S.local.runId !== before ? S.local.last : null;
    const list0 = (data && data.steps) || [], bad = list0.find((x) => x.status === "fail"), warn = list0.filter((x) => x.detail?.warning).length;
    st.results.push(`${t.mode} ${t.portal} ${t.key || t.name}: ${data ? `${data.status} ${data.duration_seconds}s${warn ? ` ⚠${warn}` : ""}${bad ? ` ✕ ${bad.name}: ${bad.error}` : data.status === "failed" ? ` ✕ ${data.message}` : ""}` : "did not start: " + (S.error || "")}`);
    st.done++;
  }
  st.now = "finished";
  return st.results;
};

function openLightbox(src, cap) {
  const lb = $("#lightbox"); lb.querySelector("img").src = src; lb.querySelector(".lb-cap").textContent = cap;
  lb.classList.remove("hidden"); lb.onclick = () => lb.classList.add("hidden");
}

// ---------------- AI test builder section (under the chosen test) ----------------
const EXAMPLES = [
  "Book 10 Men options in all sizes, log out, log in again and check the server kept them",
  "Add 5 Women and 5 Collection options, delete the Women ones, then save the order",
  "Search and filter every brand, then log out",
];
const SPARK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
function renderStudio() {
  const el = $("#studio"); if (!el) return;
  if (!el.dataset.built) {   // built once, so typing in the box is never interrupted by a re-render
    el.dataset.built = "1";
    el.innerHTML = `
      <div class="st-h"><span class="st-ico">${SPARK}</span><h3>AI test builder</h3><span class="muted">Describe a test in plain words and it becomes steps you can run.</span>
        <button class="linkbtn" data-act="studio-draft">Continue the draft</button><button class="linkbtn" data-act="studio-hand">Build steps by hand</button></div>
      <div class="st-ask">
        <textarea id="studioAsk" rows="2" placeholder="e.g. Book 10 options in all sizes, save the order, log in again, delete the Men options and save"></textarea>
        <button class="btn" data-act="studio-go">Create</button>
      </div>
      <div class="st-ex"><span class="muted">Try:</span>${EXAMPLES.map((x, i) => `<button class="chip" data-act="studio-ex" data-i="${i}">${esc(x)}</button>`).join("")}</div>`;
  }
  $('[data-act="studio-draft"]', el).hidden = !S.bld.keepDraft;
}
function studioGo(text) {
  text = (text || "").trim();
  if (!text) return $("#studioAsk")?.focus();
  const ask = $("#studioAsk"); if (ask) ask.value = "";
  Object.assign(S.bld, { keepDraft: false });
  openBuilder(null);
  const box = $("#bldAsk"); if (box) { box.value = text; sendBuilder(); }
}

// ---------------- test builder: custom test cases + Gemini chat ----------------
const lsGet = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
const INTRO = "Tell me what the test should do, for example: “Book 3 Women options with 2 sets each, remove one, check the cart and confirm.” I'll turn it into steps you can check and change on the right.";

function openBuilder(c) {
  const b = S.bld;
  if (c || !b.keepDraft) {
    Object.assign(b, { editKey: c?.key || null, name: c?.name || "", description: c?.description || "",
      steps: c ? normalizeSteps(c.steps) : [{ type: "login" }, { type: "empty_cart" }],
      chat: [{ role: "model", text: c ? `Editing “${c.name}”. Tell me what to change, or edit the steps directly.` : INTRO, intro: true }], err: "" });
  }
  b.open = true; renderBuilder(); renderStudio();
}

async function sendBuilder() {
  const b = S.bld, box = $("#bldAsk"), text = (box?.value || "").trim();
  if (!text || b.busy) return;
  const history = b.chat.filter((m) => !m.intro).map((m) => ({ role: m.role, text: m.text }));
  const draft = history.length || b.editKey ? { name: b.name, steps: b.steps } : null;
  b.chat.push({ role: "user", text }); b.busy = true; b.err = ""; renderBuilder();
  try {
    const r = await fetch("/api/test-builder", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text, history, draft }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `error ${r.status}`);
    const steps = normalizeSteps(j.steps);
    if (steps.length) b.steps = steps;
    if (j.name) b.name = j.name;
    if (j.description) b.description = j.description;
    b.chat.push({ role: "model", text: j.reply || "Done - check the steps on the right." });
  } catch (e) { b.err = e.message; }
  finally { b.busy = false; renderBuilder(); $("#bldAsk")?.focus(); }
}

function draftCase() {
  const steps = normalizeSteps(S.bld.steps);
  return { key: "draft", name: "Draft: " + (S.bld.name.trim() || "new test case"), description: S.bld.description, steps, step_names: stepNames(steps) };
}
function tryDraft() {
  if (S.local.running) return;
  Object.assign(S.bld, { open: false, keepDraft: true }); renderBuilder(); renderCards();
  toast("Trying the draft on the phone - press “Continue the draft” in the AI test builder to save it");
  runTests([draftCase()]);
}
async function saveDraft() {
  const b = S.bld, steps = normalizeSteps(b.steps), name = b.name.trim();
  if (!steps.length || !name) return;
  const row = { name, description: b.description.trim() || null, steps, step_names: stepNames(steps) };
  let key = b.editKey, error;
  if (key) ({ error } = await sb.from("test_cases").update(row).eq("key", key).eq("custom", true));
  else {
    key = "custom_" + (name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "test") + "_" + Date.now().toString(36);
    ({ error } = await sb.from("test_cases").insert({ key, ...row, custom: true, platform: "both", enabled: true, sort: 200 }));
  }
  if (error) { b.err = "Couldn't save: " + error.message; return renderBuilder(); }
  Object.assign(b, { open: false, keepDraft: false }); renderBuilder();
  await loadCases(); S.selected = new Set([key]); renderCards(); renderRunbar(); toast(`Saved “${name}”`);
}
// first click asks, second click deletes
async function deleteCase(btn) {
  const c = S.cases.find((x) => S.selected.has(x.key) && x.custom); if (!c) return;
  if (!btn.dataset.armed) {
    btn.dataset.armed = "1"; btn.textContent = "Click again to delete";
    setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = "Delete"; } }, 3500);
    return;
  }
  const { error } = await sb.from("test_cases").delete().eq("key", c.key).eq("custom", true);
  if (error) return toast("Couldn't delete: " + error.message);
  S.selected = new Set(); await loadCases(); renderCards(); renderRunbar(); toast(`Deleted “${c.name}”`);
}

function paramInput(i, k, p, v) {
  if (p.type === "brandAny") return `<label class="pf">${esc(p.label)}<select data-i="${i}" data-k="${k}">${["Any", ...BRANDS].map((x) => `<option ${x === v ? "selected" : ""}>${x}</option>`).join("")}</select></label>`;
  if (p.type === "choice") return `<label class="pf">${esc(p.label)}<select data-i="${i}" data-k="${k}">${p.options.map((x) => `<option ${x === v ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>`;
  if (p.type === "text") return `<label class="pf">${esc(p.label)}<input type="text" class="ptxt" value="${esc(v || "")}" placeholder="${esc(p.hint || "")}" data-i="${i}" data-k="${k}" /></label>`;
  if (p.type === "brand") return `<label class="pf">${esc(p.label)}<select data-i="${i}" data-k="${k}">${BRANDS.map((x) => `<option ${x === v ? "selected" : ""}>${x}</option>`).join("")}</select></label>`;
  return `<label class="pf">${esc(p.label)}<input type="number" min="${p.min}" max="${p.max}" value="${v}" data-i="${i}" data-k="${k}" /></label>`;
}
function renderBuilder() {
  const el = $("#builder"); if (!el) return;
  const b = S.bld;
  el.classList.toggle("on", b.open);
  if (!b.open) { el.innerHTML = ""; return; }
  const names = stepNames(b.steps);
  el.innerHTML = `<div class="bbox" role="dialog" aria-label="Test builder">
    <div class="bhead"><div><div class="eyebrow">Test builder</div><h3>${b.editKey ? "Edit test case" : "New test case"}</h3></div>
      <button class="x" data-act="bld-close" title="Close">✕</button></div>
    <div class="bgrid">
      <section class="chat">
        <div class="chat-h">✦ Describe it to Gemini</div>
        <div class="msgs" id="msgs">${b.chat.map((m) => `<div class="msg ${m.role}">${esc(m.text)}</div>`).join("")}${b.busy ? `<div class="msg model typing">Thinking…</div>` : ""}</div>
          <div class="ask"><textarea id="bldAsk" rows="2" placeholder="e.g. Book 50 Men options with 2 sizes, remove 5 and confirm"></textarea>
            <button class="btn sm" data-act="bld-send" ${b.busy ? "disabled" : ""}>Send</button></div>
        ${b.err ? `<div class="err">${esc(b.err)}</div>` : ""}
      </section>
      <section class="steps-ed">
        <label class="nm">Name<input id="bldName" value="${esc(b.name)}" placeholder="e.g. Women order with one removal" maxlength="80" /></label>
        <label class="nm">What it checks<input id="bldDesc" value="${esc(b.description)}" placeholder="One line in plain words" maxlength="300" /></label>
        <ol class="blist">${b.steps.map((s, i) => `<li><span class="n">${i + 1}</span>
          <select class="bt" data-i="${i}" data-k="type">${Object.entries(BLOCKS).map(([k, d]) => `<option value="${k}" ${k === s.type ? "selected" : ""}>${esc(d.label)}</option>`).join("")}</select>
          <span class="pfs">${Object.entries(BLOCKS[s.type].params).map(([k, p]) => paramInput(i, k, p, s[k])).join("")}</span>
          <span class="mv"><button data-act="bld-up" data-i="${i}" title="Move up">↑</button><button data-act="bld-down" data-i="${i}" title="Move down">↓</button><button data-act="bld-del" data-i="${i}" title="Remove step">✕</button></span></li>`).join("")}</ol>
        <button class="linkbtn" data-act="bld-add">＋ Add step</button>
        <div class="preview"><b>The run will show ${names.length} step${names.length === 1 ? "" : "s"}:</b>${names.map((n) => `<span>${esc(n)}</span>`).join("")}</div>
      </section>
    </div>
    <div class="bfoot"><span class="muted">“Try it” plays the draft on the live phone without saving. The real-portal check runs before and after, like every test.</span>
      <button class="btn ghost" data-act="bld-try" ${!b.steps.length || S.local.running ? "disabled" : ""}>▶ Try it</button>
      <button class="btn" data-act="bld-save" ${!b.steps.length || !b.name.trim() ? "disabled" : ""}>Save test case</button></div>
  </div>`;
  const m = $("#msgs"); if (m) m.scrollTop = m.scrollHeight;
}
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.id === "bldName") { S.bld.name = t.value; const sv = $("[data-act=bld-save]"); if (sv) sv.disabled = !S.bld.steps.length || !t.value.trim(); }
  else if (t.id === "bldDesc") S.bld.description = t.value;
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (!t.closest?.("#builder") || t.dataset.i == null) return;
  const i = +t.dataset.i, k = t.dataset.k;
  S.bld.steps[i] = normalizeSteps([k === "type" ? { type: t.value } : { ...S.bld.steps[i], [k]: t.value }])[0];
  renderBuilder();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && e.target.id === "bldAsk") { e.preventDefault(); sendBuilder(); }
  if (e.key === "Enter" && !e.shiftKey && e.target.id === "studioAsk") { e.preventDefault(); studioGo(e.target.value); }
  if (e.key === "Escape" && S.bld.open) { S.bld.open = false; renderBuilder(); }
});

// ---------------- live updates ----------------
async function refreshRun(force = false) {
  if (!S.selRunId) { S.run = null; return renderLive(); }
  const prevStatus = S.run?.run_id === S.selRunId ? S.run.status : null;
  const r = await loadRun(S.selRunId);
  if (!r) return;
  const changed = force || !S.run || S.run.run_id !== r.run_id || S.run.updated_at !== r.updated_at;
  S.run = r;
  if (changed || active(r)) renderLive();
  if (prevStatus && prevStatus !== r.status) { await loadRuns(); renderRuns(); }
  // follow the batch: when this run finishes, jump to the next one that's running
  if (S.follow && !active(r) && r.batch_id) {
    const next = S.runs.find((x) => x.batch_id === r.batch_id && active(x));
    if (next && next.run_id !== r.run_id) { S.selRunId = next.run_id; S.frameSeq = -1; S.liveUrl = null; S.shotView = null; renderRuns(); }
  }
}

// a test that plays on the tablet, started from another computer, is shown here as well while Tablet is chosen
function followTablet() {
  if (S.phoneMode !== "tab" || S.local.running) return; const r = S.runs.find((x) => x.platform === "tablet" && active(x));
  if (r && S.tabSeen !== r.run_id) { S.tabSeen = r.run_id; S.selRunId = r.run_id; S.follow = true; renderRuns(); refreshRun(true); }
}
function startTimers() {
  stopTimers();
  S.timers.push(setInterval(() => peekRuns().catch(() => {}), 6000));
  S.timers.push(setInterval(() => { if (active(S.run) && S.local.row?.run_id === S.run.run_id) refreshRun(); }, 1000));
  S.timers.push(setInterval(() => { if (active(S.run) && S.local.row?.run_id !== S.run.run_id) peekRun().catch(() => {}); }, 4000));
}
// nothing is asked while nobody looks at this tab: back again, everything is read once
document.addEventListener("visibilitychange", async () => { if (document.hidden || !S.timers.length || S.local.running) return; try { await loadRuns(); renderRuns(); followTablet(); if (active(S.run)) await refreshRun(true); } catch { /* no internet */ } });
function stopTimers() { S.timers.forEach(clearInterval); S.timers = []; }

// The page does not change while it is open. When something new is put live, it says so: asked when you come back to the tab and
// every three minutes while you look at it.
let version = "";
async function checkVersion() {
  if (document.hidden) return;
  try {
    const r = await fetch("/api/version", { cache: "no-store" }), v = r.ok ? String((await r.json()).v || "") : ""; if (!v) return;
    if (version && v !== version && $("#newer")?.hidden) { $("#newer").hidden = false; toast("There is a new version of this page. Reload it to see the changes."); }
    version ||= v;
  } catch { /* no internet at the moment */ }
}
document.addEventListener("visibilitychange", checkVersion); setInterval(checkVersion, 180000); checkVersion();

// ---------------- boot ----------------
startMain();
