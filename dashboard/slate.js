// The tablet beside the tests: it appears here by itself when QServe Test is opened on it. The page shows what is on its screen at
// the moment (drawn from what the app itself says, no video) and what the tablet says about itself. By hand a click on a button
// here presses it on the tablet.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ICON = { add: "+", remove: "−", back: "‹", next: "›", close: "×", check: "✓", menu: "≡", info: "i", edit: "✎", search: "⌕", home: "⌂", delete: "⌫" };
const mb = (n) => (n >= 1024 ? `${(n / 1024).toFixed(1)} GB` : `${Math.round(n)} MB`);

export function slatePanel(el, T, { busy, picture }) {
  el.innerHTML = `<div class="slate"><div class="sl-in"><div class="sl-pic"></div><div class="sl-msg"></div></div></div><div class="sl-line"></div>`;
  const inn = el.querySelector(".sl-in"), pic = el.querySelector(".sl-pic"), msg = el.querySelector(".sl-msg"), line = el.querySelector(".sl-line");
  let shown = "", said = null, told = "", due = 0, change = false;

  // The screen as the app draws it: its blue header, white cards, blue buttons and the bar at the bottom. It is painted from what the
  // app says is on the screen - no picture is taken, the tablet has nothing to do with it.
  const svg = (d, w = 20) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const NAV = ['<path d="M4 11.5 12 4l8 7.5V20H4z"/><path d="M12 16v-3"/>', '<path d="M3 5.5 9 4l6 2 6-1.5V18l-6 1.5L9 17.5 3 19z"/><path d="M9 4v13.5M15 6v13.5"/>', '<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8.5 8.5h2v2h-2zM13.5 8.5h2v2h-2zM8.5 13.5h2v2h-2zM13.5 13.5h2v2h-2z"/>', '<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 3h6v3H9zM9 11h6M9 15h6"/>', '<path d="M3 4h2.2l2.3 11h10l2-8H6.3"/><circle cx="9" cy="19" r="1.3"/><circle cx="16.5" cy="19" r="1.3"/>'];
  const SHIRT = svg('<path d="M8.5 4 4 6.5 5.5 11 8 10v10h8V10l2.500 1L20 6.500 15.500 4a3.500 3.500 0 0 1-7 0z"/>', 34);
  const MAIN = /^(log ?in|save|submit|add to cart|book now|scan products|apply filters?|logout|confirm order|done|upload)$/i;
  const inside = (a, b, m = 2) => a.x >= b.x - m && a.y >= b.y - m && a.x + a.w <= b.x + b.w + m && a.y + a.h <= b.y + b.h + m;
  const box = (l) => { const x = Math.min(...l.map((n) => n.x)), y = Math.min(...l.map((n) => n.y)); return { x, y, w: Math.max(...l.map((n) => n.x + n.w)) - x, h: Math.max(...l.map((n) => n.y + n.h)) - y }; };
  function text(n, cls) {
    const len = Math.max(1, n.label.length); let size = 12;
    for (let l = 1; l <= 6; l++) { size = n.h / (1.28 * l); if (len * size * 0.52 / l <= n.w * 1.12) break; }
    const one = n.h < 26, big = Math.max(one ? (n.h < 10 ? 7.5 : 10.5) : 9, Math.min(size, 28)), wide = len * big * 0.53;   // small print stays readable, it may be a little wider than on the tablet
    return `<span class="${cls}" style="left:${one && n.x + wide > 408 && n.x > 60 ? Math.round(408 - wide) : n.x}px;top:${one ? n.y + n.h / 2 - big * 0.64 : n.y}px;${one ? "white-space:nowrap" : `width:${Math.max(n.w + 6, 10)}px;height:${n.h}px`};font-size:${big.toFixed(1)}px">${esc(n.label)}</span>`;
  }
  function paint() {
    due = 0; const j = T.shape, on = T.state === "on" && j && !T.away && !change; pic.hidden = !on; if (!on) { shown = ""; return; }
    const k = inn.clientWidth / 412; inn.style.height = Math.round(T.H * k) + "px"; if (T.json === shown) return; shown = T.json;
    const A = j.nodes.filter((n) => n.on && !(n.w > 380 && n.h > T.H * 0.7 && n.kind !== "text")), kind = j.route?.kind || "", out = [], at = (n) => `left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px`;
    const B = A.filter((n) => n.kind === "button"), I = A.filter((n) => n.kind === "input"), over = /dialog|popup|sheet/.test(kind);
    // the bar at the bottom: five buttons on one line; on the cart page the table goes on behind it
    const low5 = B.filter((n) => n.y > T.H - 90 && n.w > 18 && n.w < 120 && n.h > 18 && n.h < 90 && !/[a-z]{3}/i.test(n.label || "")), five = low5.map((n) => low5.filter((m) => Math.abs(m.y + m.h / 2 - n.y - n.h / 2) < 6 && Math.abs(m.h - n.h) < 12)).find((l) => l.length === 5 && Math.max(...l.map((m) => m.x)) - Math.min(...l.map((m) => m.x)) > 260);
    const nav = (five || []).sort((a, b) => a.x - b.x), bar5 = !over && nav.length === 5, navTop = bar5 ? Math.min(...nav.map((n) => n.y)) - 6 : 1e4, behind = (n) => bar5 && !nav.includes(n) && n.y + n.h / 2 > navTop;
    const head = A.filter((n) => n.y < 48 && n.h < 44), hasBar = !over && head.some((n) => n.kind === "text") && head.some((n) => n.kind === "button"), hh = hasBar ? Math.max(40, Math.min(62, Math.max(...head.map((n) => n.y + n.h)) + 7)) : 0;
    if (hasBar) out.push(`<i class="ap-bar" style="left:0;top:0;width:412px;height:${hh}px"></i>`);
    if (bar5) out.push(`<i class="ap-nav" style="left:0;top:${navTop}px;width:412px;height:90px"></i>`);
    if (over && A.length) { const b = box(A), s = /sheet/.test(kind) ? { x: 0, y: Math.max(0, b.y - 22), w: 412, h: T.H - Math.max(0, b.y - 22) } : { x: Math.max(0, b.x - 18), y: Math.max(0, b.y - 18), w: Math.min(412, b.w + 36), h: b.h + 34 }; out.push(`<i class="ap-dim" style="left:0;top:0;width:412px;height:${T.H}px"></i><i class="ap-box${/sheet/.test(kind) ? " up" : ""}" style="${at(s)}"></i>`); }
    const main = [], tiles = [];
    for (const n of B) {
      if (behind(n)) continue;
      const lab = (n.label || "").trim(), onBar = hasBar && n.y + n.h / 2 < hh, i5 = bar5 ? nav.indexOf(n) : -1; let cls = "ap-b", body = "";
      if (i5 >= 0) { cls = i5 === 2 ? "ap-scan" : "ap-i"; body = svg(NAV[i5], 21); }
      else if (n.checked != null) { cls = "ap-i"; body = `<b>${n.checked ? "☑" : "☐"}</b>`; }
      else if (n.w > 76 && n.h > 84 && n.w < 300 && !over) { cls = "ap-tile"; tiles.push(n); const t = A.filter((x) => x.kind === "text" && inside(x, n)), low = t.filter((x) => x.y > n.y + n.h * 0.55), y = low.length ? Math.min(...low.map((x) => x.y)) - n.y : n.h; body = y > 50 ? `<u style="height:${Math.round(y - 6)}px">${SHIRT}</u>` : ""; }
      else if (MAIN.test(lab) && n.h < 70) { cls = onBar ? "ap-light" : "ap-main"; if (!onBar) main.push(n); }
      else if (!lab && n.icon) { cls = onBar ? "ap-i w" : "ap-i"; body = `<b>${ICON[n.icon] || "•"}</b>`; }
      else if (onBar) cls = "ap-i w";
      else if (!lab) { cls = "ap-i"; body = n.w < 60 ? "<b>•</b>" : ""; }
      else if (n.w > 250) cls = "ap-row";
      else if (/dialog|popup/.test(kind) && n.h < 44) cls = "ap-i";
      out.push(`<button class="${cls}" data-n="${n.id}" style="${at(n)}"${n.enabled ? "" : " disabled"}${lab ? ` title="${esc(lab.slice(0, 60))}"` : ""}>${body}</button>`);
    }
    for (const n of I) if (!behind(n)) { const v = /password/i.test(n.label) ? "•".repeat(Math.min(12, String(n.value || "").length)) : n.value || ""; out.push(`<em${v ? "" : ' class="ph"'} style="left:${n.x - 5}px;top:${n.y - 5}px;width:${n.w + 10}px;height:${n.h + 10}px">${esc(v || n.label)}</em>`); }
    const drawn = new Set();
    for (const n of A) if (n.kind === "text" && !behind(n)) {
      const mid = { x: n.x + n.w / 2, y: n.y + n.h / 2, w: 0, h: 0 }, key = `${n.label}|${Math.round(n.x / 4)}|${Math.round(n.y / 4)}`;
      if (drawn.has(key) || I.some((x) => inside(mid, x, 6))) continue; drawn.add(key);          // what stands in a box is drawn by the box
      const onBar = hasBar && mid.y < hh, light = B.some((b) => onBar && MAIN.test((b.label || "").trim()) && inside(mid, b));
      out.push(text(n, light ? "in" : onBar || main.some((b) => inside(mid, b)) ? "w" : tiles.some((b) => inside(mid, b)) ? "t" : ""));
    }
    pic.style.transform = `scale(${k})`; pic.style.height = T.H + "px"; pic.innerHTML = out.join("");
  }
  const ago = (x) => { const m = Math.max(0, Math.round((Date.now() - new Date(x)) / 60000)); return m < 2 ? "opened just now" : m < 60 ? `opened ${m} min ago` : m < 1440 ? `opened ${Math.round(m / 60)} h ago` : `opened ${Math.round(m / 1440)} days ago`; };
  const list = () => T.list.map((x) => `<button class="sl-tab" data-code="${esc(x.code)}"><b>${esc(x.model || "Tablet")}</b><small>Android ${esc(x.android)} · ${ago(x.seen)}</small></button>`).join("");
  function words() {
    const other = `<button class="linkbtn" data-sl="other">Other tablet</button>`;
    if (T.state === "off" || change) return T.list.length ? `<div class="sl-card"><h4>Choose the tablet</h4><div class="sl-list">${list()}</div></div>`
      : `<div class="sl-card"><h4>No tablet yet</h4><ol><li>Install <b>QServe Test</b> on the tablet and open it.</li><li>It appears here by itself.</li></ol></div>`;
    if (T.state === "looking") return `<div class="sl-card"><span class="spin"></span><h4>Looking for ${esc((T.list.find((x) => x.code === T.code) || {}).model || "the tablet")}</h4><p>Open QServe Test on the tablet. It needs internet.</p>${other}</div>`;
    if (T.state === "lost") return `<div class="sl-card"><h4>The tablet does not answer</h4><p>${T.top ? `Last sign at ${new Date(T.heard).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}, the app used ${mb(T.top)}. ` : ""}If the app has crashed, it opens again by itself and the reason shows here.</p>${other}</div>`;
    if (T.state === "busy") return `<div class="sl-card"><h4>In use</h4><p>Another dashboard is testing on this tablet at the moment.</p>${other}</div>`;
    // the app's own scanner page: a few seconds for every scan
    if (T.away && (Date.now() - T.cam < 180000 || Date.now() - (T.awayAt || 0) < 90000)) return `<div class="ap-cam"><header>QServe Test<span>FLASH ON</span><span>CANCEL</span></header><i></i><p>The camera is open, the app is scanning</p></div>`;
    if (T.away) return `<div class="sl-card"><h4>QServe Test is in the background</h4><p>Bring it to the front on the tablet. Close anything that is open on top of it.</p></div>`;
    return "";
  }
  function draw() {
    const w = words(); if (w !== said) { said = w; msg.innerHTML = w; msg.hidden = !w; if (w && !T.away) inn.style.height = ""; }
    const i = T.info, m = T.mem, on = T.state === "on";
    const l = on && i ? `<div><b>${esc(i.model || "Tablet")}</b><small>Android ${esc(i.android)}${i.engine ? ` · ${esc(i.engine)}` : ""}${m ? ` · app ${mb(m.used)} · ${mb(m.free)} free${m.low ? ` · <u>memory is low</u>` : ""}` : i.ram ? ` · ${mb(i.ram)} memory` : ""}</small></div><button class="linkbtn" data-sl="pic">Picture</button><button class="linkbtn" data-sl="other">Disconnect</button>${T.crash ? `<p>Last time ${esc(T.crashText())}.</p>` : ""}` : "";
    if (l !== told) { told = l; line.innerHTML = l; }
    if (!due) due = setTimeout(paint, 180);
  }
  el.addEventListener("click", async (e) => {
    const code = e.target.closest("[data-code]")?.dataset.code; if (code) { change = false; said = ""; T.connect(code); try { localStorage.setItem("qtablet", code); } catch { /* private window */ } return draw(); }
    const a = e.target.closest("[data-sl]")?.dataset.sl;
    if (a === "other") { if (busy()) return; T.stop(); T.last = ""; try { localStorage.removeItem("qtablet"); } catch { /* */ } change = true; said = "x"; draw(); await T.find(); return draw(); }
    if (a === "pic") { const b = e.target; b.disabled = true; b.textContent = "Taking…"; const p = await T.picture(1); told = ""; draw(); if (p) picture(p); return; }
    const n = e.target.closest("[data-n]"); if (n && !busy() && T.live()) T.frame.contentWindow.qtest.press(+n.dataset.n);
  });
  window.addEventListener("resize", () => { shown = ""; draw(); });
  // a tablet that is opened now shows up without a click; a single one is taken at once
  setInterval(async () => {
    if (el.hidden || T.state === "on" || document.hidden) return; const had = T.list.length; await T.find(); const l = T.list.filter((x) => Date.now() - new Date(x.seen) < 86400000);
    if (T.state === "off" && !change && l.length === 1) T.connect(l[0].code); else if (T.list.length !== had || T.state === "off") draw();
  }, 10000);
  draw(); return { draw };
}
