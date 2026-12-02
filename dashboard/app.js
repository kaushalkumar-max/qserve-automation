// QServe Test Manager - static dashboard (no build step).
// Talks to Supabase directly; the runner (on Render) picks up queued runs and
// streams progress back into the same tables and storage bucket.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import jsQR from "https://esm.sh/jsqr@1.4.0";
import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, BUCKET } from "./config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
const $ = (sel, root = document) => root.querySelector(sel);
const app = $("#app");

const S = {
  session: null, cases: [], selected: new Set(["login_logout"]), build: null, qr: null, qrThumb: null,
  runs: [], runner: null, run: null, selRunId: null, follow: true, filter: "all",
  frameSeq: -1, liveUrl: null, shotView: null, shotCache: new Map(), useBuildVersion: false,
  error: "", busy: false, timers: [],
};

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

// ---------------- auth ----------------
function renderAuth(message = "", ok = false) {
  stopTimers();
  app.innerHTML = `
  <div class="auth"><form id="authForm" autocomplete="on">
    <div style="display:flex;gap:10px;align-items:center"><div class="logo">${ICON.term}</div>
      <div class="brand"><b>QServe<i>/</i>Test Manager</b><small>SIGN IN</small></div></div>
    <h2 style="margin-top:8px">Welcome back</h2>
    <input id="email" type="email" placeholder="you@qartsolutions.com" required autocomplete="email" />
    <input id="pw" type="password" placeholder="Password (min 8 characters)" required minlength="8" autocomplete="current-password" />
    <button class="btn" type="submit" data-mode="in" style="justify-content:center">SIGN IN</button>
    <button class="btn ghost" type="submit" data-mode="up" style="justify-content:center">Create account</button>
    ${message ? `<div class="${ok ? "ok" : "err"}">${esc(message)}</div>` : ""}
    <div class="note">Only <b>@qartsolutions.com</b> accounts can see test data. New accounts get a confirmation email first.</div>
  </form></div>`;
  let mode = "in";
  $("#authForm").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => (mode = b.dataset.mode)));
  $("#authForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = $("#email").value.trim(), password = $("#pw").value;
    if (mode === "up") {
      const { error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } });
      return renderAuth(error ? error.message : "Account created. Check your email to confirm it, then sign in.", !error);
    }
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) renderAuth(error.message);
  });
}

// ---------------- data ----------------
async function loadCases() {
  const { data } = await sb.from("test_cases").select("*").eq("enabled", true).order("sort");
  S.cases = data || [];
  for (const k of [...S.selected]) if (!S.cases.some((c) => c.key === k)) S.selected.delete(k);
}
async function loadBuild() {
  const { data } = await sb.from("builds").select("*").eq("is_current", true).order("uploaded_at", { ascending: false }).limit(1);
  S.build = data?.[0] || null;
}
async function loadQr() {
  const { data } = await sb.from("login_qrs").select("id,retailer_code,server_url,image_path,uploaded_at")
    .eq("is_current", true).order("uploaded_at", { ascending: false }).limit(1);
  S.qr = data?.[0] || null;
  S.qrThumb = S.qr?.image_path ? await fileUrl(S.qr.image_path) : null;
}
async function loadRuns() {
  const { data } = await sb.from("test_runs")
    .select("run_id,batch_id,status,test_case_key,test_case_name,retailer_code,platform,device,created_at,duration_seconds,passed,legacy,current_step_index,steps_total,message,order_id")
    .order("created_at", { ascending: false }).limit(60);
  S.runs = data || [];
}
async function loadRunner() {
  const { data } = await sb.from("runner_status").select("*").order("last_seen", { ascending: false }).limit(1);
  S.runner = data?.[0] || null;
}
async function loadRun(id) {
  const { data } = await sb.from("test_runs").select("*").eq("run_id", id).maybeSingle();
  return data;
}

// ---------------- main screen ----------------
async function startMain() {
  app.innerHTML = `<div class="boot">Loading dashboard…</div>`;
  const { data: allowed } = await sb.rpc("is_allowed");
  if (!allowed) {
    app.innerHTML = `<div class="auth"><form><h2>No access yet</h2>
      <div class="note">You're signed in as <b>${esc(S.session.user.email)}</b>, but test data is only visible to
      @qartsolutions.com accounts and approved emails. Ask an admin to add you.</div>
      <button class="btn ghost" type="button" id="so">Sign out</button></form></div>`;
    $("#so").onclick = () => sb.auth.signOut();
    return;
  }
  await Promise.all([loadCases(), loadBuild(), loadQr(), loadRuns(), loadRunner()]);
  const first = S.runs.find(active) || S.runs.find((r) => !r.legacy) || S.runs[0];
  S.selRunId = first?.run_id || null;
  app.innerHTML = `
  <header class="topbar">
    <div class="logo">${ICON.term}</div>
    <div class="brand"><b>QServe<i>/</i>Test Manager</b><small>APP SIMULATOR TESTING</small></div>
    <div class="spacer"></div>
    <span class="pill" id="runnerPill"></span>
    <span class="pill mono">${esc(S.session.user.email)}</span>
    <button class="linkbtn" data-act="signout">Sign out</button>
  </header>
  <main class="layout">
    <section>
      <div class="eyebrow">// Mission control</div>
      <h1>Test every build before retailers do.</h1>
      <p class="lead">Add the build, upload a retailer's login QR, pick test cases and press Run. The test runs on the
        QArt App Simulator against your real server - watch it live on the right, then see what changed on the server and portal.</p>
      <div class="cards" id="cards"></div>
      <div class="runbar" id="runbar"></div>
      <div class="sect"><div><div class="eyebrow">Recent activity</div><h2>Test runs</h2></div>
        <div class="filters" id="filters"></div></div>
      <div class="runs" id="runs"></div>
    </section>
    <aside class="live" id="live"></aside>
  </main>
  <input type="file" id="apkInput" accept=".apk,application/vnd.android.package-archive" hidden />
  <input type="file" id="qrInput" accept="image/*" hidden />`;
  wireInputs();
  renderAll();
  await refreshRun(true);
  startTimers();
}

function renderAll() { renderRunner(); renderCards(); renderRunbar(); renderFilters(); renderRuns(); renderLive(); }

function renderRunner() {
  const el = $("#runnerPill"); if (!el) return;
  const age = S.runner ? (Date.now() - new Date(S.runner.last_seen).getTime()) / 1000 : Infinity;
  const on = age < 25;
  el.innerHTML = `<span class="dot ${on ? "on" : "off"}"></span>${on ? `Runner online · ${S.runner.current_run ? "testing" : "idle"} · ${ago(S.runner.last_seen)}`
    : S.runner ? `Runner offline · last seen ${ago(S.runner.last_seen)}` : "Runner not connected yet"}`;
}

function renderCards() {
  const b = S.build, q = S.qr;
  $("#cards").innerHTML = `
  <div class="card">
    <div class="card-h">${ICON.apk}<h3>01 · Build</h3>${b ? `<span class="ok">${ICON.ok}</span>` : ""}</div>
    <div class="drop" data-act="pick-apk" id="apkDrop">
      ${ICON.upload}
      ${b ? `<div class="big">${esc(b.file_name)}</div>
             <div class="sub">${b.size_bytes ? (b.size_bytes / 1048576).toFixed(1) + " MB · " : ""}added ${ago(b.uploaded_at)} · click to update</div>`
          : `<div class="big">Add the APK</div><div class="sub">drop or click · version is read from the file name</div>`}
    </div>
    ${b ? `<div class="field">Version <input type="text" id="bver" value="${esc(b.app_version || "")}" placeholder="e.g. 809022" /></div>
           <label class="field"><input type="checkbox" id="usever" ${S.useBuildVersion ? "checked" : ""}/> Log in with this build's version</label>` : ""}
  </div>
  <div class="card">
    <div class="card-h">${ICON.qr}<h3>02 · Login QR</h3>${q ? `<span class="ok">${ICON.ok}</span>` : ""}</div>
    <div class="drop" data-act="pick-qr" id="qrDrop">
      ${q ? `${S.qrThumb ? `<img src="${S.qrThumb}" alt="QR" style="width:74px;height:74px;border-radius:6px;background:#fff;padding:3px" />` : ICON.upload}
             <div class="kv"><span>Retailer</span><span>${esc(q.retailer_code)}</span>
               <span>Password</span><span>••••</span>
               <span>Server</span><span>${esc(q.server_url.replace(/^https?:\/\//, ""))}</span></div>
             <div class="sub" style="margin-top:6px">read from QR · ${ago(q.uploaded_at)} · click to replace</div>`
          : `${ICON.upload}<div class="big">Upload the login QR</div><div class="sub">retailer ID and password are read from it</div>`}
    </div>
  </div>
  <div class="card">
    <div class="card-h">${ICON.list}<h3>03 · Test cases</h3><span class="muted mono" style="margin-left:auto;font-size:11px">${S.selected.size}/${S.cases.length}</span></div>
    <div class="cases">${S.cases.map((c) => `
      <label class="case ${S.selected.has(c.key) ? "on" : ""}">
        <input type="checkbox" data-case="${esc(c.key)}" ${S.selected.has(c.key) ? "checked" : ""}/>
        <span><b>${esc(c.name)}</b><small>${esc(c.description || "")}</small></span>
        <span class="steps">${(c.step_names || []).length} steps</span>
      </label>`).join("") || `<div class="muted">No test cases yet.</div>`}</div>
    <div class="case-tools"><button class="linkbtn" data-act="sel-all">Select all</button><button class="linkbtn" data-act="sel-none">Clear</button></div>
  </div>`;
  const bver = $("#bver");
  if (bver) bver.addEventListener("change", async () => {
    await sb.from("builds").update({ app_version: bver.value.trim() || null }).eq("id", S.build.id);
    S.build.app_version = bver.value.trim(); toast("Build version saved");
  });
  const usever = $("#usever");
  if (usever) usever.addEventListener("change", () => { S.useBuildVersion = usever.checked; renderRunbar(); });
  for (const id of ["apkDrop", "qrDrop"]) {
    const el = $("#" + id);
    el.addEventListener("dragover", (e) => { e.preventDefault(); el.classList.add("drag"); });
    el.addEventListener("dragleave", () => el.classList.remove("drag"));
    el.addEventListener("drop", (e) => {
      e.preventDefault(); el.classList.remove("drag");
      const f = e.dataTransfer.files?.[0]; if (!f) return;
      id === "apkDrop" ? addBuild(f) : addQr(f);
    });
  }
}

function renderRunbar() {
  const n = S.selected.size, q = S.qr, b = S.build;
  const ready = n > 0 && q && !S.busy;
  $("#runbar").innerHTML = `
    <div class="sum">
      <b>${n}</b> test case${n === 1 ? "" : "s"} · retailer <b>${esc(q?.retailer_code || "-")}</b> · ${esc(q ? q.server_url.replace(/^https?:\/\//, "") : "no server")}
      <br/>${b ? `build <b>${esc(b.file_name)}</b>${S.useBuildVersion && b.app_version ? ` (logs in as v${esc(b.app_version)})` : ""}` : "no build added"} · App Simulator, headless Chrome
      ${S.error ? `<div class="err">${esc(S.error)}</div>` : ""}
    </div>
    <button class="btn" data-act="run" ${ready ? "" : "disabled"}>${ICON.play} RUN ${n > 1 ? `${n} TESTS` : "TEST"}</button>`;
}

function renderFilters() {
  const f = [["all", "All"], ["simulator", "Simulator"], ["browserstack", "BrowserStack (old)"]];
  $("#filters").innerHTML = f.map(([k, l]) => `<button class="chip ${S.filter === k ? "on" : ""}" data-filter="${k}">${l}</button>`).join("");
}

function renderRuns() {
  const list = S.runs.filter((r) => S.filter === "all" || r.platform === S.filter);
  $("#runs").innerHTML = list.map((r) => {
    const name = r.test_case_name || S.cases.find((c) => c.key === r.test_case_key)?.name || r.test_case_key;
    const where = r.platform === "simulator" ? `Simulator · ${esc(r.retailer_code || "")}` : `${esc(r.device || "BrowserStack")}`;
    const extra = active(r) ? (r.status === "running" ? `step ${(r.current_step_index ?? 0) + 1}` : "waiting for runner")
      : `${dur(r.duration_seconds)}${r.order_id ? ` · order #${esc(r.order_id)}` : ""}`;
    return `<div class="run ${r.run_id === S.selRunId ? "sel" : ""}" data-run="${r.run_id}">
      <div class="ic">${r.platform === "simulator" ? ICON.phone : ICON.globe}</div>
      <div class="t"><b>${esc(name)}${r.legacy ? '<span class="tag">BrowserStack</span>' : ""}</b>
        <small>${where} · ${extra} · ${ago(r.created_at)}</small></div>
      <span class="badge b-${esc(r.status)}">${esc(r.status)}</span>
    </div>`;
  }).join("") || `<div class="muted">No runs yet - press Run.</div>`;
}

function stepIcon(st, isCur) {
  if (isCur) return '<span class="spin"></span>';
  return st === "pass" ? "✓" : st === "fail" ? "✕" : "○";
}

function renderLive() {
  const el = $("#live"); if (!el) return;
  const r = S.run;
  if (!r) {
    el.innerHTML = `<div class="live-h"><div class="eyebrow">Live simulator</div></div>
      <div class="phone"><div class="ph">${ICON.phone}<b>No run selected</b><div>Press Run - the simulator appears here while the test runs.</div></div></div>`;
    return;
  }
  const names = r.step_names?.length ? r.step_names : (r.steps || []).map((s) => s.name);
  const done = r.steps || [];
  const total = Math.max(names.length, done.length, r.steps_total || 0);
  const running = active(r);
  const curIdx = r.status === "running" ? (r.current_step_index ?? done.length) : -1;
  const pct = total ? Math.round(((running ? done.length : total) / total) * 100) : 0;
  const batch = r.batch_id ? S.runs.filter((x) => x.batch_id === r.batch_id).slice().reverse() : [];
  const title = r.test_case_name || S.cases.find((c) => c.key === r.test_case_key)?.name || r.test_case_key;

  let phone;
  if (S.shotView) {
    phone = `<img src="${S.shotView.url}" alt="step screen"/><span class="tag-step">STEP ${S.shotView.n} · click again for live</span>`;
  } else if (S.liveUrl && r.platform === "simulator") {
    phone = `<img src="${S.liveUrl}" alt="simulator screen"/>${running ? '<span class="tag-live">● LIVE</span>' : ""}`;
  } else if (r.legacy) {
    phone = `<div class="ph">${ICON.globe}<b>BrowserStack run</b><div>Older run from the Lovable dashboard (${esc(r.device || "")}). Screens weren't kept.</div></div>`;
  } else if (r.status === "queued") {
    phone = `<div class="ph"><span class="spin"></span><b>Waiting for the runner</b><div>The simulator starts as soon as the runner picks this up.</div></div>`;
  } else {
    phone = `<div class="ph"><span class="spin"></span><b>Starting the simulator…</b></div>`;
  }

  el.innerHTML = `
    <div class="live-h"><div class="eyebrow">${running ? "● Live simulator" : "Run result"}</div>
      <span class="badge b-${esc(r.status)}">${esc(r.status)}</span></div>
    ${batch.length > 1 ? `<div class="batch">${batch.map((x, i) => `<button class="${x.run_id === r.run_id ? "sel" : ""}" data-run="${x.run_id}">${i + 1}. ${esc(x.test_case_key)} · ${esc(x.status)}</button>`).join("")}</div>` : ""}
    <div style="font-weight:600;margin-bottom:10px">${esc(title)}</div>
    <div class="phone" data-act="phone">${phone}</div>
    <div class="now">${running ? `<b>${esc(r.message || "")}</b>` : esc(r.message || "")}</div>
    <div class="bar ${!running ? (r.passed ? "done" : "bad") : ""}"><i style="width:${running ? pct : 100}%"></i></div>
    <ul class="steps">${names.map((n, i) => {
      const s = done[i]; const cur = i === curIdx && !s;
      const cls = s ? s.status : cur ? "cur" : "todo";
      return `<li class="${cls} ${s?.shot ? "has-shot" : ""}" ${s?.shot ? `data-shot="${esc(s.shot)}" data-n="${i + 1}"` : ""}>
        <span class="s">${stepIcon(s?.status, cur)}</span><span>${esc(n)}${s?.error ? `<div class="err">${esc(s.error)}</div>` : ""}</span>
        <span class="sec">${s?.seconds != null ? s.seconds + "s" : ""}</span></li>`;
    }).join("")}</ul>
    ${r.status === "queued" ? `<div style="margin-top:12px"><button class="btn ghost" data-act="cancel">Cancel this run</button></div>` : ""}
    ${!running ? renderResult(r) : ""}`;
  if (!running && !r.legacy) hydrateResultImages(r);
}

function renderResult(r) {
  if (r.legacy) return `<div class="result"><div class="res-h"><span class="msg">${dur(r.duration_seconds)} on ${esc(r.device || "BrowserStack")} · ${new Date(r.created_at).toLocaleString()}</span></div></div>`;
  const b = r.qty_before, a = r.qty_after;
  const warn = (r.notes || []).map((n) => `<div class="warn">⚠ <span>${esc(n)}</span></div>`).join("");
  const calls = (r.api_calls || []).map((c) => `<span class="call ${c.status >= 400 ? "bad" : "ok"}">${esc(c.method)} ${esc(c.path.replace("/api/", ""))} ${c.status}</span>`).join("");
  return `<div class="result">
    <div class="res-h"><span class="msg">${dur(r.duration_seconds)} · ${new Date(r.created_at).toLocaleString()} · retailer ${esc(r.retailer_code || "")}</span></div>
    ${r.order_id ? `<div class="box"><h4>Order on the server</h4><div class="order">Order <b>#${esc(r.order_id)}</b> confirmed by ${esc((r.server_url || "").replace(/^https?:\/\//, ""))}</div></div>` : ""}
    ${b || a ? `<div class="box"><h4>Latest order on the server (API)</h4>
      <div class="ba"><div><div class="n">${b ? b.units : "–"}</div><div class="l">pcs before${b ? ` · ${b.items} line${b.items === 1 ? "" : "s"}` : ""}</div></div>
        <div class="arrow">→</div>
        <div><div class="n" style="color:${a && b && a.units !== b.units ? "var(--blue)" : "inherit"}">${a ? a.units : "–"}</div><div class="l">pcs after${a ? ` · ${a.items} line${a.items === 1 ? "" : "s"}` : ""}</div></div></div>
      ${a?.lines?.length ? `<div class="lines">${a.lines.map((l) => `${esc(l.option)} · ${l.units} pcs`).join("<br/>")}</div>` : ""}</div>` : ""}
    <div class="box"><h4>Real portal</h4>
      ${r.portal_before_path || r.portal_after_path
        ? `<div class="shots"><figure data-portal="before"><img id="pb" alt=""/><figcaption>Before test</figcaption></figure>
           <figure data-portal="after"><img id="pa" alt=""/><figcaption>After test</figcaption></figure></div>`
        : `<div class="muted" style="font-size:12px">Portal screenshots start once the portal login is added to the runner.</div>`}</div>
    ${warn}
    ${calls ? `<div class="box"><h4>API calls (proof)</h4><div class="calls">${calls}</div></div>` : ""}
  </div>`;
}

async function hydrateResultImages(r) {
  const pairs = [["pb", r.portal_before_path], ["pa", r.portal_after_path]];
  for (const [id, path] of pairs) {
    if (!path) continue;
    const url = await fileUrl(path);
    const img = document.getElementById(id);
    if (img && url) img.src = url;
  }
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
  }).select("id,retailer_code,server_url,image_path,uploaded_at").single();
  if (error) return toast("Couldn't save the QR: " + error.message);
  await sb.from("login_qrs").update({ is_current: false }).eq("is_current", true).neq("id", data.id);
  S.qr = data; S.qrThumb = data.image_path ? await fileUrl(data.image_path) : null;
  renderCards(); renderRunbar(); toast(`Login QR read: retailer ${data.retailer_code}`);
}

async function runTests() {
  S.error = ""; S.busy = true; renderRunbar();
  const batch = crypto.randomUUID();
  const rows = S.cases.filter((c) => S.selected.has(c.key)).map((c) => ({
    batch_id: batch, test_case_key: c.key, test_case_name: c.name, step_names: c.step_names || [],
    steps_total: (c.step_names || []).length, retailer_code: S.qr.retailer_code, server_url: S.qr.server_url,
    qr_id: S.qr.id, build_id: S.useBuildVersion && S.build ? S.build.id : null, build_name: S.build?.file_name || null,
    platform: "simulator", status: "queued",
  }));
  const { data, error } = await sb.from("test_runs").insert(rows).select("run_id");
  S.busy = false;
  if (error) { S.error = "Couldn't queue the run: " + error.message; return renderRunbar(); }
  await loadRuns();
  S.selRunId = data?.[0]?.run_id || S.selRunId; S.follow = true; S.shotView = null; S.frameSeq = -1; S.liveUrl = null;
  renderRunbar(); renderRuns(); await refreshRun(true);
  toast(rows.length > 1 ? `${rows.length} tests queued` : "Test queued");
}

document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-act],[data-run],[data-case],[data-filter],[data-shot],[data-portal]");
  if (!t) return;
  if (t.dataset.case !== undefined) {
    const k = t.dataset.case; t.checked ? S.selected.add(k) : S.selected.delete(k);
    t.closest(".case").classList.toggle("on", t.checked); renderRunbar();
    $(".card-h .muted") && ($("#cards .card:nth-child(3) .card-h .muted").textContent = `${S.selected.size}/${S.cases.length}`);
    return;
  }
  if (t.dataset.run) { S.selRunId = t.dataset.run; S.follow = false; S.shotView = null; S.frameSeq = -1; S.liveUrl = null; renderRuns(); await refreshRun(true); return; }
  if (t.dataset.filter) { S.filter = t.dataset.filter; renderFilters(); renderRuns(); return; }
  if (t.dataset.shot) {
    const n = Number(t.dataset.n);
    if (S.shotView?.n === n) { S.shotView = null; return renderLive(); }
    const url = await fileUrl(t.dataset.shot); if (url) { S.shotView = { n, url }; renderLive(); }
    return;
  }
  if (t.dataset.portal) { const img = t.querySelector("img"); if (img?.src) openLightbox(img.src, `Real portal - ${t.dataset.portal} the test`); return; }
  const act = t.dataset.act;
  if (act === "signout") return sb.auth.signOut();
  if (act === "pick-apk") return $("#apkInput").click();
  if (act === "pick-qr") return $("#qrInput").click();
  if (act === "sel-all") { S.cases.forEach((c) => S.selected.add(c.key)); renderCards(); renderRunbar(); return; }
  if (act === "sel-none") { S.selected.clear(); renderCards(); renderRunbar(); return; }
  if (act === "run") return runTests();
  if (act === "phone" && S.shotView) { S.shotView = null; return renderLive(); }
  if (act === "cancel" && S.run) {
    await sb.from("test_runs").update({ status: "cancelled", message: "Cancelled before it started" }).eq("run_id", S.run.run_id);
    await loadRuns(); renderRuns(); await refreshRun(true);
  }
});

function openLightbox(src, cap) {
  const lb = $("#lightbox"); lb.querySelector("img").src = src; lb.querySelector(".lb-cap").textContent = cap;
  lb.classList.remove("hidden"); lb.onclick = () => lb.classList.add("hidden");
}

// ---------------- live updates ----------------
async function refreshRun(force = false) {
  if (!S.selRunId) { S.run = null; return renderLive(); }
  const prevStatus = S.run?.run_id === S.selRunId ? S.run.status : null;
  const r = await loadRun(S.selRunId);
  if (!r) return;
  const changed = force || !S.run || S.run.run_id !== r.run_id || S.run.updated_at !== r.updated_at;
  S.run = r;
  if (r.live_frame_path && r.frame_seq !== S.frameSeq) {
    const url = await fileUrl(r.live_frame_path, { cache: false });
    if (url) { if (S.liveUrl) URL.revokeObjectURL(S.liveUrl); S.liveUrl = url; S.frameSeq = r.frame_seq; }
  } else if (!r.live_frame_path && !active(r)) {
    // finished run without a stored live frame: show the last step's screen
    const last = (r.steps || []).filter((s) => s.shot).pop();
    if (last && !S.liveUrl) S.liveUrl = await fileUrl(last.shot);
  }
  if (changed || active(r)) renderLive();
  if (prevStatus && prevStatus !== r.status) { await loadRuns(); renderRuns(); }
  // follow the batch: when this run finishes, jump to the next one that's running
  if (S.follow && !active(r) && r.batch_id) {
    const next = S.runs.find((x) => x.batch_id === r.batch_id && active(x));
    if (next && next.run_id !== r.run_id) { S.selRunId = next.run_id; S.frameSeq = -1; S.liveUrl = null; S.shotView = null; renderRuns(); }
  }
}

function startTimers() {
  stopTimers();
  S.timers.push(setInterval(async () => { await Promise.all([loadRuns(), loadRunner()]); renderRunner(); renderRuns(); }, 4000));
  S.timers.push(setInterval(() => { if (active(S.run) || (S.follow && S.runs.some(active))) refreshRun(); }, 1000));
}
function stopTimers() { S.timers.forEach(clearInterval); S.timers = []; }

// ---------------- boot ----------------
(async () => {
  const { data: { session } } = await sb.auth.getSession();
  S.session = session;
  sb.auth.onAuthStateChange((_evt, s) => {
    const had = !!S.session; S.session = s;
    if (!!s !== had) (s ? startMain() : renderAuth());
  });
  session ? startMain() : renderAuth();
})();
