// The tablet beside the tests: type its number, see what is on its screen at the moment (drawn from what the app itself says, no
// video), and what the tablet says about itself. By hand a click on a button here presses it on the tablet.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ICON = { add: "+", remove: "−", back: "‹", next: "›", close: "×", check: "✓", menu: "≡", info: "i", edit: "✎", search: "⌕", home: "⌂", delete: "⌫" };
const no3 = (c) => String(c || "").replace(/^(\d{3})(\d{3})$/, "$1 $2");
const mb = (n) => (n >= 1024 ? `${(n / 1024).toFixed(1)} GB` : `${Math.round(n)} MB`);

export function slatePanel(el, T, { busy, picture }) {
  el.innerHTML = `<div class="slate"><div class="sl-in"><div class="sl-pic"></div><div class="sl-msg"></div></div></div><div class="sl-line"></div>`;
  const inn = el.querySelector(".sl-in"), pic = el.querySelector(".sl-pic"), msg = el.querySelector(".sl-msg"), line = el.querySelector(".sl-line");
  let shown = "", said = "", told = "", due = 0, typed = "", change = false;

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
  const form = (why, code) => `<div class="sl-card">${why}<form class="sl-form"><label for="slCode">Number on the tablet</label><input id="slCode" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="123 456" value="${esc(no3(code || typed))}"><button class="btn primary">Connect</button></form></div>`;
  function words() {
    const other = `<button class="linkbtn" data-sl="other">Other tablet</button>`;
    if (T.state === "off" || change) return form(`<h4>Run the tests on a real tablet</h4><ol><li>Open <b>QServe Test</b> on the tablet.</li><li>Type the number it shows at the top.</li></ol>`, change ? "" : T.last);
    if (T.state === "looking") return `<div class="sl-card"><span class="spin"></span><h4>Looking for tablet ${no3(T.code)}</h4><p>Open QServe Test on the tablet. It needs internet.</p>${other}</div>`;
    if (T.state === "lost") return `<div class="sl-card"><h4>The tablet does not answer</h4><p>${T.top ? `Last sign at ${new Date(T.heard).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}, the app used ${mb(T.top)}. ` : ""}Open QServe Test again on the tablet. If the app has crashed, the reason shows here then.</p>${other}</div>`;
    if (T.state === "busy") return `<div class="sl-card"><h4>In use</h4><p>Another dashboard is testing on this tablet at the moment.</p>${other}</div>`;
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
  el.addEventListener("input", (e) => { if (e.target.id === "slCode") { const d = e.target.value.replace(/\D/g, "").slice(0, 6); typed = d; e.target.value = d.length > 3 ? `${d.slice(0, 3)} ${d.slice(3)}` : d; } });
  el.addEventListener("submit", (e) => { e.preventDefault(); const c = el.querySelector("#slCode").value; change = false; said = ""; if (!T.connect(c)) { const f = el.querySelector("#slCode"); f.focus(); f.setCustomValidity("The number has six digits"); f.reportValidity(); setTimeout(() => f.setCustomValidity(""), 1500); return; } T.last = c.replace(/\D/g, ""); try { localStorage.setItem("qtablet", T.last); } catch { /* private window */ } draw(); });
  el.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-sl]")?.dataset.sl;
    if (a === "other") { if (busy()) return; T.stop(); T.last = ""; typed = ""; try { localStorage.removeItem("qtablet"); } catch { /* */ } change = false; said = "x"; return draw(); }
    if (a === "pic") { const b = e.target; b.disabled = true; b.textContent = "Taking…"; const p = await T.picture(1); told = ""; draw(); if (p) picture(p); return; }
    const n = e.target.closest("[data-n]"); if (n && !busy() && T.live()) T.frame.contentWindow.qtest.press(+n.dataset.n);
  });
  window.addEventListener("resize", () => { shown = ""; draw(); });
  draw(); return { draw };
}
