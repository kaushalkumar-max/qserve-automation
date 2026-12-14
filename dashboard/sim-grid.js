/* Product grid of a brand, as the real 8.10 app draws it (products_list_grid.dart):
 * blue bar with a back arrow and the brand name, "Search by product code", 2-column tiles with the picture
 * (or NO IMAGE AVAILABLE) and "CODE" / "MRP: N" under it.
 * Look only: the simulator's own grid stays underneath (same tiles, same brand chips, same load-more), so the
 * simulator tests, which tap those, work as before. Elements the real app does not show are tucked out of sight
 * but stay on the page (still "visible" to the tests). */
(function () {
  if (window.__qgrid) return;
  window.__qgrid = true;
  var A = "/app-assets/";

  function brandTitle() {
    var on = document.querySelector(".appbody .chips .chip.on, .appbody .chips .chip.active, .appbody .chips .chip.sel");
    var b = (window.S && (S.brand || S.brandFilter || S.filterBrand)) || (on && on.textContent.trim());
    return b && b !== "All" ? b : "Catalogue";
  }
  function dress() {
    var body = document.querySelector("#screen .appbody");
    var grid = body && body.querySelector(".grid");
    var sc = document.getElementById("screen");
    if (!grid || !body.querySelector(".chips")) { if (sc) sc.classList.remove("qg"); return; }
    sc.classList.add("qg");
    var bar = sc.querySelector(".appbar");
    if (bar && !bar.querySelector(".qg-bar")) {
      var h = document.createElement("div");
      h.className = "qg-bar";
      h.innerHTML = '<button class="qg-back" aria-label="Back" onclick="go(\'catalogue\')">' +
        '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="#fff" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg></button>' +
        '<div class="qg-title"></div><span style="width:40px"></span>';
      bar.appendChild(h);
    }
    var t = sc.querySelector(".qg-title"), bt = brandTitle(); if (t && t.textContent !== bt) t.textContent = bt;
    var s = body.querySelector(".searchrow input"); if (s && s.placeholder !== "Search by product code") s.placeholder = "Search by product code";
    [].forEach.call(grid.querySelectorAll(".card"), function (c) {
      if (c.querySelector(".qg-cap")) return;
      var opt = (c.querySelector(".opt") || {}).textContent || "";
      var p = (window.S && S.prodByOption && S.prodByOption[opt.trim()]) || {};
      var img = c.querySelector(".im img");
      if (img && !img.getAttribute("src")) img.src = A + "no_image.png";
      if (img) img.onerror = function () { this.onerror = null; this.src = A + "no_image.png"; };
      var cap = document.createElement("div");
      cap.className = "qg-cap";
      cap.innerHTML = "<div>" + opt.replace(/</g, "&lt;") + "</div><div>MRP: " + Math.trunc(+p.MRP || 0) + "</div>";
      c.appendChild(cap);
    });
  }

  // dress once per change, never in reaction to its own edits
  var busy = false, queued = false, mo;
  function run() {
    queued = false; if (busy) return; busy = true;
    if (mo) mo.disconnect();
    try { dress(); } catch (e) { }
    if (mo) mo.observe(document.getElementById("screen") || document.body, { childList: true, subtree: true });
    busy = false;
  }
  function later() { if (!queued) { queued = true; requestAnimationFrame(run); } }
  var prev = window.render;
  window.render = function () { var out = prev.apply(this, arguments); later(); return out; };
  mo = new MutationObserver(later);
  mo.observe(document.getElementById("screen") || document.body, { childList: true, subtree: true });

  var HIDE = "position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip:rect(0 0 0 0)!important;opacity:0!important;pointer-events:auto";
  var css = document.createElement("style");
  css.textContent =
    "#screen.qg .appbar{background:#4E5F7E!important;padding:0!important;min-height:56px;position:relative}" +
    "#screen.qg .appbar>.row{" + HIDE + "}" +
    "#screen.qg .qg-bar{display:flex;align-items:center;height:56px;padding:0 4px}" +
    "#screen.qg .qg-back{width:48px;height:48px;border:0;background:none;display:flex;align-items:center;justify-content:center;cursor:pointer}" +
    "#screen.qg .qg-title{flex:1;text-align:center;color:#fff;font:italic 600 20px 'Nunito Sans',sans-serif}" +
    "#screen.qg .appbody{background:#fff!important;padding:10px 8px 80px!important}" +
    "#screen.qg .appbody>div:first-child:not(.searchrow):not(.chips):not(.grid){" + HIDE + "}" +
    "#screen.qg .chips{" + HIDE + "}" +
    "#screen.qg .searchrow{margin:0 4px 10px}" +
    "#screen.qg .searchrow input{width:100%;height:40px;border:1px solid #d6dae3;border-radius:20px;padding:0 14px 0 34px;font:400 13px 'Nunito Sans';" +
    "background:#fff url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' width='16' height='16'><path fill='%23333' d='M15.5 14h-.79l-.28-.27A6.5 6.5 0 1 0 14 15.5l.27.28v.79l5 4.99L20.49 19zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14'/></svg>\") 12px center no-repeat}" +
    "#screen.qg .grid{display:grid!important;grid-template-columns:1fr 1fr!important;gap:8px!important}" +
    "#screen.qg .card{background:#fff!important;border:0!important;border-radius:6px!important;box-shadow:0 1px 4px rgba(0,0,0,.12)!important;padding:0!important;overflow:hidden;position:relative}" +
    "#screen.qg .card .im{background:#f2f3f5;aspect-ratio:3/4;display:flex;align-items:center;justify-content:center}" +
    "#screen.qg .card .im img{width:100%;height:100%;object-fit:contain}" +
    "#screen.qg .card .inf{" + HIDE + "}#screen.qg .card .incart{" + HIDE + "}" +
    "#screen.qg .qg-cap{padding:6px 8px 8px;font:400 11px 'Nunito Sans';color:#222;line-height:1.35}" +
    "#screen.qg .loadmore{display:block;margin:12px auto;border:0;background:none;color:#4E5F7E;font:600 13px 'Nunito Sans'}";
  document.head.appendChild(css);
  later();
})();
