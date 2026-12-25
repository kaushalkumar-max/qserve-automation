// The tablet beside the tests: it appears here by itself when QServe Test is opened on it. The page shows what is on its screen at
// the moment (drawn from what the app itself says, no video) and what the tablet says about itself. By hand a click on a button
// here presses it on the tablet.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ICON = { add: "+", remove: "−", back: "‹", next: "›", close: "×", check: "✓", menu: "≡", info: "i", edit: "✎", search: "⌕", home: "⌂", delete: "⌫" };
const mb = (n) => (n >= 1024 ? `${(n / 1024).toFixed(1)} GB` : `${Math.round(n)} MB`);

export function slatePanel(el, T, { busy, picture }) {
  el.innerHTML = `<div class="slate"><div class="sl-in"><div class="sl-pic"></div><div class="sl-msg"></div></div></div><div class="sl-line"></div>`;
  const inn = el.querySelector(".sl-in"), pic = el.querySelector(".sl-pic"), msg = el.querySelector(".sl-msg"), line = el.querySelector(".sl-line");
  let shown = "", said = "", told = "", due = 0, change = false;

  // a text in its place: the size that fits its box, in one or more lines
  function text(n) {
    const len = Math.max(1, n.label.length); let size = 12;
    for (let l = 1; l <= 6; l++) { size = n.h / (1.28 * l); if (len * size * 0.52 / l <= n.w * 1.12) break; }
    const one = n.h < 26, big = Math.max(one ? 10.5 : 9, Math.min(size, 28));   // small print stays readable, it may be a little wider than on the tablet
    return `<span style="left:${n.x}px;top:${one ? n.y + n.h / 2 - big * 0.64 : n.y}px;${one ? "white-space:nowrap" : `width:${Math.max(n.w + 6, 10)}px;height:${n.h}px`};font-size:${big.toFixed(1)}px">${esc(n.label)}</span>`;
  }
  function paint() {
    due = 0; const j = T.shape, on = T.state === "on" && j && !T.away && !change; pic.hidden = !on; if (!on) { shown = ""; return; }
    const k = inn.clientWidth / 412; inn.style.height = Math.round(T.H * k) + "px"; if (T.json === shown) return; shown = T.json;
    const out = []; for (const n of j.nodes) {
      if (!n.on || (n.w > 380 && n.h > T.H * 0.7 && n.kind !== "text")) continue; const at = `left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px`;
      if (n.kind === "button") out.push(`<button data-n="${n.id}" style="${at}"${n.enabled ? "" : " disabled"}${n.label ? ` title="${esc(n.label.slice(0, 60))}"` : ""}>${!n.label && n.icon ? `<b>${ICON[n.icon] || "•"}</b>` : n.checked != null ? `<b>${n.checked ? "☑" : "☐"}</b>` : ""}</button>`);
      else if (n.kind === "input") out.push(`<em style="left:${n.x - 5}px;top:${n.y - 5}px;width:${n.w + 10}px;height:${n.h + 10}px">${esc(/password/i.test(n.label) ? "•".repeat(Math.min(12, String(n.value || "").length)) : n.value || n.label)}</em>`);
      else out.push(text(n));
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
    if (T.away && Date.now() - T.cam < 180000) return `<div class="sl-card"><h4>The camera is open</h4><p>The app is scanning.</p></div>`;
    if (T.away) return `<div class="sl-card"><h4>QServe Test is in the background</h4><p>Bring it to the front on the tablet. Close anything that is open on top of it.</p></div>`;
    return "";
  }
  function draw() {
    const w = words(); if (w !== said) { said = w; msg.innerHTML = w; msg.hidden = !w; if (w) inn.style.height = ""; }
    const i = T.info, m = T.mem, on = T.state === "on";
    const l = on && i ? `<div><b>${esc(i.model || "Tablet")}</b><small>Android ${esc(i.android)}${m ? ` · app ${mb(m.used)} · ${mb(m.free)} free${m.low ? ` · <u>memory is low</u>` : ""}` : i.ram ? ` · ${mb(i.ram)} memory` : ""}</small></div><button class="linkbtn" data-sl="pic">Picture</button><button class="linkbtn" data-sl="other">Disconnect</button>${T.crash ? `<p>Last time ${esc(T.crashText())}.</p>` : ""}` : "";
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
  }, 5000);
  draw(); return { draw };
}
