/* QServe app Home tab, search, "More Details" summary pages and multi-retailer (Add Retailers), rebuilt
 * inside the App Simulator from the app source (qart_qvenue 8.09.029):
 *   lib/view/home/home_components/home_app_bar.dart, search_bar.dart, search_page.dart, home_tab.dart,
 *   home_core_tile.dart, config_buttons.dart; lib/view/home/summaries/*; lib/view/multi_retailer/add_retailer.dart
 * Needs sim-booking.js (bottom bar, drawer, dialogs). Booking and RTB retailers; Rating keeps the old home.
 */
(function () {
  if (window.__qhome) return;
  if (typeof S === "undefined" || typeof render !== "function" || !window.qapp) return;
  window.__qhome = true;

  var A = "/app-assets/";
  var PRIMARY = "#435972", SUB = "#E6E6FD", SUBW = "#F5F5FE", LINK = "#154CFF";
  var COLORS = ["#2A4671", "#1abc9c", "#f39c12", "#9b59b6", "#e74c3c"];
  var H = { page: 0, search: "", summary: null, others: [], current: null, login: false, busy: "" };

  function cfg() { return (S.session && S.session.Config) || {}; }
  function so() { return cfg().AppSummaryOptions || {}; }
  function hd(k, d) { var h = cfg().CustomHeaders || {}; return h[k] != null && h[k] !== "" ? String(h[k]) : d; }
  function rt() { return S.session ? +S.session.RetailerType : 0; }
  function ours() { return rt() === 1 || rt() === 6; }
  function e(v) { return esc(v == null ? "" : String(v)); }
  function q(v) { return e(v).replace(/'/g, "\\'"); }

  /* ---------------- summaries (summary_manager.dart): key = Brand or Category per Home_Page_QTY_and_Value_Summary ---------------- */
  function keyOf(p) { var k = so().Home_Page_QTY_and_Value_Summary || cfg().Home_Page_QTY_and_Value_Summary || "Category"; return k === "Category" ? p.Category : p.Brand; }
  function summaries() {
    var m = {};
    activeCart().forEach(function (c) {
      var p = S.prodByOption[c.option]; if (!p) return;
      var k = keyOf(p) || "";
      var x = m[k] || (m[k] = { key: k, qty: 0, value: 0, wsp: 0, options: 0, all: 0 });
      var qy = itemQty(c); x.qty += qy; x.value += qy * (+p.MRP || 0); x.wsp += qy * (+p.WSP || 0); if (qy > 0) x.options++;
    });
    S.products.forEach(function (p) { var k = keyOf(p) || ""; if (m[k]) m[k].all++; });
    return Object.keys(m).map(function (k) { return m[k]; });
  }
  function ring(entries, total, label) {
    var cx = 70, cy = 70, r = 56, w = 16, a0 = -Math.PI / 2, inner;
    if (!total) return "";
    if (entries.length === 1) inner = '<circle cx="70" cy="70" r="56" fill="none" stroke="' + COLORS[0] + '" stroke-width="' + w + '"/>';
    else inner = entries.map(function (en, i) {
      var a1 = a0 + en.v / total * 2 * Math.PI, large = a1 - a0 > Math.PI ? 1 : 0;
      var d = "M " + (cx + r * Math.cos(a0)).toFixed(2) + " " + (cy + r * Math.sin(a0)).toFixed(2) + " A " + r + " " + r + " 0 " + large + " 1 " + (cx + r * Math.cos(a1)).toFixed(2) + " " + (cy + r * Math.sin(a1)).toFixed(2);
      a0 = a1; return '<path d="' + d + '" fill="none" stroke="' + COLORS[i % COLORS.length] + '" stroke-width="' + w + '"/>';
    }).join("");
    return '<svg viewBox="0 0 140 140" class="qh-ring">' + inner + '<text x="70" y="66" text-anchor="middle" class="t1">' + e(label[0]) + '</text><text x="70" y="84" text-anchor="middle" class="t1">' + e(label[1]) + '</text></svg>';
  }
  function card(type) {
    var data = summaries(), f = type === "quantity" ? "qty" : type === "value" ? "value" : "options";
    data = data.filter(function (x) { return x[f] > 0; }).sort(function (a, b) { return b[f] - a[f]; });
    var top = data.slice(0, 5), total = data.reduce(function (a, x) { return a + x[f]; }, 0);
    var title = type === "quantity" ? "Quantity Summary" : type === "value" ? "Value Summary" : "Width Summary";
    var label = type === "quantity" ? ["Total Quantity", String(total)] : type === "value" ? ["Total Value", (total / 100000).toFixed(1) + " L"] : ["Booked Option", String(total)];
    var body = !data.length ? '<div class="qh-nosum"><img src="' + A + 'no_summary.svg" alt=""></div>'
      : '<div class="qh-sum">' + ring(top.map(function (x) { return { v: x[f] }; }), top.reduce(function (a, x) { return a + x[f]; }, 0), label) +
        '<div class="qh-leg">' + top.map(function (x, i) {
          return '<div class="qh-lrow"><span class="dot" style="background:' + COLORS[i % 5] + '"></span><span class="k">' + e(x.key) + '</span><span class="v">' + Math.round(x[f]) + '</span></div>';
        }).join("") + '</div></div>';
    var foot = "";
    if (type === "width") foot = '<div class="qh-foot"><span>Total Options: </span><b>' + S.products.length + '</b></div>';
    if (type === "value") foot = '<div class="qh-foot"><span>Total WSP: </span><b>' + Math.round(summaries().reduce(function (a, x) { return a + x.wsp; }, 0)) + '</b></div>';
    return '<div class="qh-card" data-summary="' + type + '"><div class="qh-ctitle">' + title + '</div>' + body + foot +
      '<button class="qh-more" onclick="qhome.more(\'' + type + '\')">More Details</button></div>';
  }

  function vHome() {
    var hideMRP = cfg().HideMRPInApp === true;
    var cards = hideMRP ? ["quantity", "width"] : ["quantity", "value", "width"];
    var multi = cfg().Enable_Multiple_Product_Scanning === true && H.others.length === 0;
    var core = so().Core_Product_Summary === true;
    var coreQ = 0, coreOpt = 0, coreAll = S.products.filter(function (p) { return p.IsCore === true; }).length;
    activeCart().forEach(function (c) { var p = S.prodByOption[c.option]; if (p && p.IsCore === true) { coreQ += itemQty(c); coreOpt++; } });
    return '<div class="qa-page">' +
      '<div class="qh-bar"><button class="qa-iconbtn" onclick="qapp.drawer(true)" aria-label="Menu">' + qapp._tint("drawer_menu.svg", "#fff", 26) + '</button>' +
      '<div class="qh-name"><div>' + e(S.session.RetailerName || S.session.RetailerCode) + '</div><small>' + e(S.session.RetailerCode) + '</small></div><span style="width:50px"></span></div>' +
      '<div class="qa-body qh-body" id="qhBody">' +
      '<div class="qh-search" onclick="qhome.openSearch()"><img src="' + A + 'Search.svg" alt=""><span>Search by product code</span></div>' +
      '<div class="qh-pager" id="qhPager" onscroll="qhome.paged(this)">' + cards.map(card).join("") + '</div>' +
      '<div class="qh-dots">' + cards.map(function (c, i) { return '<span class="' + (i === H.page ? "on" : "") + '"></span>'; }).join("") + '</div>' +
      (multi ? '<button class="qh-multi" onclick="qhome.multiScan()"><img src="' + A + 'multi_scan.svg" alt=""><span>Scan Multiple QR Code</span></button>' : "") +
      (core ? '<div class="qh-core"><div class="qh-corehead"><span class="c">C</span><span>Core Products</span></div><div class="qh-coreline"></div>' +
        '<div class="qh-corerow"><span>Total Quantity : <b>' + coreQ + '</b></span><span>Options : <b>' + coreOpt + ' / ' + coreAll + '</b></span></div></div>' : "") +
      '<div style="height:20px"></div></div>' + qapp._nav("home") + qapp._drawer() + qapp._overlays() + '</div>';
  }

  /* ---------------- search (SearchDelegate: grouped by name, product code/category/brand/collection/fit/MRP) ---------------- */
  function vSearch() {
    var qv = H.search.trim().toLowerCase(), groups = [];
    if (qv) {
      var idx = {};
      S.products.forEach(function (p) {
        var hit = [p.Option, p.Category, p.Name, p.Brand, p.Collection, p.Fit, String(p.MRP)].some(function (v) { return String(v || "").toLowerCase().indexOf(qv) >= 0; });
        if (!hit) return;
        var k = p.Name || p.Option;
        if (!idx[k]) { idx[k] = { key: k, list: [] }; groups.push(idx[k]); }
        if (idx[k].list.length < 20) idx[k].list.push(p);
      });
    }
    var list = groups.slice(0, 30).map(function (g) {
      var n = Math.min(H.search.length, g.key.length);
      return '<div class="qh-sgroup"><div class="qh-skey"><b>' + e(g.key.slice(0, n)) + '</b><span>' + e(g.key.slice(n)) + '</span></div>' +
        g.list.map(function (p) {
          return '<div class="qh-sitem" onclick="openDetail(\'' + q(p.Option) + '\')"><img src="' + e(p.ImageThumbNail || "") + '" onerror="this.src=\'' + A + 'no_image.png\'" alt="">' +
            '<div class="m"><div>' + e(p.Color) + '</div><small>OP:' + e(p.Option) + ',<br>' + e(hd("MRP", "MRP")) + ' ' + Math.trunc(+p.MRP || 0) + '</small></div>' +
            '<div class="s">' + e((p.AvailableSizes || []).join(", ")) + '</div></div>';
        }).join("") + '</div>';
    }).join("");
    return '<div class="qa-page"><div class="qh-sbar"><button class="qa-iconbtn" onclick="go(\'home\')">' +
      '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="#000" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg></button>' +
      '<input id="qhSearchIn" placeholder="Search" value="' + e(H.search) + '" oninput="qhome.typed(this.value)">' +
      (H.search ? '<button class="qa-iconbtn" onclick="qhome.typed(\'\');document.getElementById(\'qhSearchIn\').focus()">✕</button>' : "") + '</div>' +
      '<div class="qa-body" id="qhResults">' + (qv && !groups.length ? '<div class="qh-none">No products found</div>' : list) + '</div></div>';
  }

  /* ---------------- "More Details" (detailed_summary.dart) ---------------- */
  function vMore() {
    var type = H.summary, data = summaries();
    var title = type === "quantity" ? "Quantity Summary" : type === "value" ? "Value Summary" : "Width Summary";
    var key = (so().Home_Page_QTY_and_Value_Summary || "Category") === "Category" ? hd("Category", "Category") : hd("Brand", "Brand");
    var cols = type === "width" ? [key, hd("Option", "Option"), "Booked " + hd("Option", "Option") + "s"] : [key, type === "value" ? "Value" : "Quantity"];
    var rows = data.map(function (x) {
      var c = type === "width" ? [x.key, x.all, x.options] : [x.key, type === "value" ? Math.round(x.value) : x.qty];
      return '<tr>' + c.map(function (v, i) { return '<td' + (i ? "" : ' class="k"') + '>' + e(v) + '</td>'; }).join("") + '</tr>';
    }).join("");
    return '<div class="qa-page"><div class="qa-bar"><button class="qa-iconbtn" onclick="go(\'home\')">' +
      '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="#fff" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg></button><div class="qa-title l">' + title + '</div></div>' +
      '<div class="qa-body">' + (data.length ? '<div class="qa-scroll"><table class="qa-tbl qh-mtbl"><thead><tr>' + cols.map(function (c) { return '<th>' + e(c) + '</th>'; }).join("") +
        '</tr></thead><tbody>' + rows + '</tbody></table></div>' : '<div class="qr-nodata"><img src="' + A + 'no_data.png" alt=""></div>') + '</div></div>';
  }

  /* ---------------- Add Retailers (add_retailer.dart) ---------------- */
  // every retailer keeps its own session + cart + catalogue; the one in S is the current one
  function snap() { return { session: S.session, cart: S.cart, products: S.products, brands: S.brands, prodByOption: S.prodByOption }; }
  function apply(x) { S.session = x.session; S.cart = x.cart; S.products = x.products; S.brands = x.brands; S.prodByOption = x.prodByOption; }
  function list() { var cur = snap(); return [cur].concat(H.others); }
  function qtyOf(x) { return (x.cart || []).filter(function (c) { return !c.deleted; }).reduce(function (a, c) { return a + itemQty(c); }, 0); }
  function vRetailers() {
    var cards = list().map(function (x, i) {
      var cur = i === 0, code = x.session.RetailerCode, name = x.session.RetailerName || code;
      return '<div class="qh-rcard' + (cur ? " cur" : "") + '" data-retailer="' + e(code) + '" onclick="qhome.switchTo(\'' + q(code) + '\')">' +
        '<div class="qh-rtop"><span class="av">' + e(String(name).charAt(0)) + '</span><div><div class="n">' + e(name) + '</div><div class="c">' + e(code) + '</div>' +
        '<div class="t">Total Quantity: ' + qtyOf(x) + '</div></div></div>' +
        (cur ? "" : '<div class="qh-rbot"><button onclick="event.stopPropagation();qhome.saveExit(\'' + q(code) + '\')"><img src="' + A + 'saveNExit.svg" alt=""><span>Save and Exit</span></button></div>') + '</div>';
    }).join("");
    return '<div class="qa-page"><div class="qa-bar qh-rbar"><button class="qa-iconbtn" onclick="go(\'home\')">' +
      '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="#fff" d="M17.51 3.87 15.73 2.1 5.84 12l9.9 9.9 1.77-1.77L9.38 12z"/></svg></button>' +
      '<div class="qh-rtitle"><div>' + e(S.session.RetailerName || S.session.RetailerCode) + '</div><small>' + e(S.session.RetailerCode) + '</small></div></div>' +
      '<div class="qa-body qh-rlist">' + cards + '</div>' +
      '<div class="qh-addwrap"><button class="qh-add" id="qhAddRetailer" onclick="qhome.addOpen()">+ Add Retailer</button></div>' +
      (H.login ? vLogin() : "") + (H.busy ? '<div class="qa-scrim" style="z-index:30"></div><div class="qa-loading"><span class="qa-spin"></span>' + e(H.busy) + '</div>' : "") +
      qapp._overlays() + '</div>';
  }
  function vLogin() {
    return '<div class="qa-scrim" onclick="qhome.addClose()"></div><div class="qa-sheet qh-login"><div class="qa-handle"></div><div class="qa-sheet-in">' +
      '<div class="qh-ltitle">Add Retailer</div><label class="qh-lf"><span>Retailer Code</span><input id="qhCode" autocomplete="off"></label>' +
      '<label class="qh-lf"><span>Password</span><input id="qhPass" type="password" autocomplete="off"></label>' +
      '<button class="qa-add" id="qhLogin" onclick="qhome.addLogin()"><span>Login</span></button></div></div>';
  }
  function pastToCart(past) {
    var cart = [];
    (past || []).forEach(function (o) {
      if (o.Deleted) return;
      var ratios = {}, months = {};
      (o.SizeWiseRatios || []).forEach(function (r) { if (r.Ratio > 0) ratios[r.Size] = r.Ratio; });
      (o.OfferMonthWiseSets || []).forEach(function (m) { if (m.Sets > 0) months[m.OfferMonth] = m.Sets; });
      cart.push({ guid: o.Guid, option: o.Option, ratios: ratios, months: months, rating: o.Rating || "", remark: o.Remark || "", deleted: false, dirty: false });
    });
    return cart;
  }

  var qhome = window.qhome = {
    paged: function (el) { var i = Math.round(el.scrollLeft / el.clientWidth); if (i !== H.page) { H.page = i; var d = document.querySelectorAll(".qh-dots span"); d.forEach(function (x, k) { x.className = k === i ? "on" : ""; }); } },
    openSearch: function () { S.screen = "search"; render(); var i = document.getElementById("qhSearchIn"); if (i) i.focus(); },
    typed: function (v) {
      H.search = v; clearTimeout(H.st);
      H.st = setTimeout(function () { var r = document.getElementById("qhResults"); if (r) { var tmp = document.createElement("div"); tmp.innerHTML = vSearch(); r.innerHTML = tmp.querySelector("#qhResults").innerHTML; } }, 200);
    },
    more: function (t) { H.summary = t; S.screen = "summary"; render(); },
    multiScan: function () { qapp._dialog("", "Scan Multiple QR Code needs the phone camera. Use the scan button and type a code instead.", [["OK", null]]); },
    addOpen: function () { H.login = true; render(); var c = document.getElementById("qhCode"); if (c) c.focus(); },
    addClose: function () { H.login = false; render(); },
    // LoginPage(addNewRetailer: true): log the second retailer in and keep both
    addLogin: async function () {
      var code = (document.getElementById("qhCode").value || "").trim(), pw = document.getElementById("qhPass").value || "";
      if (!code || !pw) { qapp._dialog("", "Enter retailer code and password", [["OK", null]]); return; }
      if (list().some(function (x) { return x.session.RetailerCode === code; })) { qapp._dialog("", "Retailer already added", [["OK", null]]); return; }
      H.login = false; H.busy = "Logging in..."; render();
      try {
        var res = await api("POST", "/api/Login/Login", { RetailerCode: code, Password: pw, DeviceTime: Date.now(), DeviceId: S.deviceId, AppVersion: S.appVersion }, "ADD-RETAILER");
        if (!res.RetailerCode) res.RetailerCode = code;
        if (+res.RetailerType !== +S.session.RetailerType) throw { payload: "Only " + (rt() === 1 ? "Booking" : "the same type of") + " retailers can be added together" };
        var cat = await api("GET", "/api/Product/GetProductsWithSizes?retailerCode=" + encodeURIComponent(code), null, "ADD-RETAILER-CATALOG");
        var byOpt = {}; (cat.Products || []).forEach(function (p) { byOpt[p.Option] = p; });
        H.others.push({ session: res, cart: pastToCart(res.PastOrders), products: cat.Products || [], brands: (cat.Brands || []).map(function (b) { return b.Name; }).filter(Boolean), prodByOption: byOpt });
        logInfo("Add Retailer: " + code + " logged in (" + (res.PastOrders || []).length + " past line(s)) - tap its card to book for it");
      } catch (err) { H.busy = ""; render(); qapp._dialog("", errMsg(err) || "Login failed", [["OK", null]]); return; }
      H.busy = ""; render();
    },
    // tap a card: it becomes the current retailer (booking, cart and Save go to it)
    switchTo: function (code) {
      if (S.session.RetailerCode === code) return;
      var i = H.others.findIndex(function (x) { return x.session.RetailerCode === code; }); if (i < 0) return;
      var next = H.others.splice(i, 1)[0];
      H.others.unshift(snap()); apply(next);
      document.getElementById("pillSession").innerHTML = "Session: <b>#" + S.session.SessionId + " · " + esc(code) + "</b>";
      logInfo("Current retailer: " + code);
      render();
    },
    // Save and Exit: send that retailer's lines, confirm its order (no signature), drop it from the list
    saveExit: async function (code) {
      var i = H.others.findIndex(function (x) { return x.session.RetailerCode === code; }); if (i < 0) return;
      if (!S.online) { qapp._dialog("No Internet Connection", "Please check your connection and try again.", [["OK", null]]); return; }
      var cur = snap(), tgt = H.others[i];
      H.busy = "Saving..."; render();
      try {
        apply(tgt);
        tgt.cart.forEach(function (c) { c.dirty = true; });
        var ok = await syncCart("SAVE-EXIT");
        if (!ok) throw { payload: "Could not save " + code + "'s lines" };
        await api("POST", "/api/Order/ConfirmOrder", { RetailerCode: code, SessionId: tgt.session.SessionId, DeviceTime: Date.now(), Name: tgt.session.RetailerName || code, Signature: "", MustBuySkipReason: "" }, "SAVE-EXIT");
        apply(cur); H.others.splice(i, 1); H.busy = ""; render(); qapp.toast("Order Saved Successfully");
      } catch (err) { apply(cur); H.busy = ""; render(); qapp._dialog("", errMsg(err) || "Failed", [["OK", null]]); }
    },
    retailers: function () { return list().map(function (x) { return { code: x.session.RetailerCode, qty: qtyOf(x) }; }); }
  };

  /* ---------------- login (login_page.dart, Retailer Code + Password only) ---------------- */
  // keeps the simulator's ids (inCode, inPass, appVer) so doLogin() and the tests work unchanged
  function vLoginPage() {
    return '<div class="qh-login-page"><img class="qh-lbg" src="' + A + 'splash_bg.png" alt="">' +
      '<div class="qh-lwrap"><img class="qh-logo" src="' + A + 'logo.png" alt="QArt">' +
      '<div class="qh-lcard"><div class="qh-welcome">Welcome Back!</div>' +
      '<div class="qh-llabel">Retailer Code</div><input id="inCode" class="qh-pill" placeholder="Retailer Code" autocomplete="off" onkeydown="if(event.key===\'Enter\')doLogin()">' +
      '<div class="qh-llabel">Password</div><input id="inPass" class="qh-pill" type="password" placeholder="Password" autocomplete="off" onkeydown="if(event.key===\'Enter\')doLogin()">' +
      '<input type="hidden" id="appVer" value="' + e(S.appVersion || "") + '">' +
      '<button class="qh-lbtn" onclick="doLogin()"' + (S.busy ? " disabled" : "") + '>' + (S.busy ? '<span class="qa-spin w"></span>' : "Login") + '</button>' +
      '</div></div></div>';
  }

  var prevRender = render;
  window.render = function () {
    if (S.screen === "login") {
      var keep = { c: (document.getElementById("inCode") || {}).value || "", p: (document.getElementById("inPass") || {}).value || "" };
      document.getElementById("screen").innerHTML = vLoginPage() + '<div id="toast"></div>';
      document.getElementById("inCode").value = keep.c; document.getElementById("inPass").value = keep.p;
      return;
    }
    if (!S.session || !ours()) return prevRender.apply(this, arguments);
    var html = null;
    if (S.screen === "home") html = vHome();
    else if (S.screen === "search") html = vSearch();
    else if (S.screen === "summary") html = vMore();
    else if (S.screen === "retailers") html = vRetailers();
    if (html == null) return prevRender.apply(this, arguments);
    document.getElementById("screen").innerHTML = html + '<div id="toast"></div>';
    var pg = document.getElementById("qhPager"); if (pg && H.page) pg.scrollLeft = H.page * pg.clientWidth;
  };
  var prevLogout = doLogout;
  window.doLogout = function () { H.others = []; return prevLogout.apply(this, arguments); };

  var css = document.createElement("style");
  css.textContent =
    ".qh-login-page{position:relative;height:100%;overflow:hidden;background:" + SUBW + ";font-family:'Nunito Sans',sans-serif}" +
    ".qh-lbg{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}" +
    ".qh-lwrap{position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;align-items:center}" +
    ".qh-logo{padding:10px;margin-bottom:35px;backdrop-filter:blur(10px);max-width:150px}" +
    ".qh-lcard{width:100%;box-sizing:border-box;background:rgba(255,255,255,.92);border-radius:30px 30px 0 0;padding:28px 28px 60px;backdrop-filter:blur(6px)}" +
    ".qh-welcome{text-align:center;color:" + PRIMARY + ";font:600 26px 'Nunito Sans';margin-bottom:26px}" +
    ".qh-llabel{color:#444;font:400 15px 'Nunito Sans';margin:6px 0 8px}" +
    ".qh-pill{width:100%;box-sizing:border-box;height:52px;border:1px solid #c7c7c7;border-radius:26px;padding:0 22px;font:15px 'Nunito Sans';margin-bottom:12px;background:#fff;box-shadow:0 2px 3px rgba(0,0,0,.12);outline:none}" +
    ".qh-pill:focus{border-color:" + PRIMARY + "}" +
    ".qh-lbtn{display:flex;align-items:center;justify-content:center;margin:28px auto 0;width:200px;height:50px;border:0;border-radius:8px;background:" + PRIMARY + ";color:#fff;font:600 19px 'Nunito Sans';box-shadow:0 2px 4px rgba(0,0,0,.3);cursor:pointer}" +
    ".qh-bar{background:" + PRIMARY + ";display:flex;align-items:flex-start;justify-content:space-between;padding:34px 10px 16px;flex-shrink:0}" +
    ".qh-name{text-align:center;color:#fff;font:600 20px 'Nunito Sans',sans-serif}.qh-name small{display:block;font-weight:400;font-size:16px}" +
    ".qh-body{padding:16px;background:#fff}.qh-search{height:50px;border:1px solid #EBEBED;border-radius:25px;display:flex;align-items:center;box-shadow:0 1px 3px rgba(0,0,0,.2);cursor:text;margin:4px}" +
    ".qh-search img{width:20px;height:20px;padding:12px}.qh-search span{color:#bdbdbd;font:14px Roboto,sans-serif}" +
    ".qh-pager{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;margin-top:20px;scrollbar-width:none}.qh-pager::-webkit-scrollbar{display:none}" +
    ".qh-card{flex:0 0 calc(100% - 8px);scroll-snap-align:center;margin:4px;box-sizing:border-box;background:" + SUBW + ";border-radius:8px;box-shadow:0 2px 6px rgba(0,0,0,.25);padding:15px;display:flex;flex-direction:column;min-height:300px}" +
    ".qh-ctitle{text-align:center;color:" + PRIMARY + ";font:600 22px 'Nunito Sans'}.qh-sum{display:flex;align-items:flex-start;gap:10px;margin-top:20px;flex:1}" +
    ".qh-ring{width:50%;flex-shrink:0}.qh-ring .t1{font:9.5px 'Nunito Sans';fill:" + PRIMARY + "}.qh-leg{flex:1;display:flex;flex-direction:column;gap:10px;min-width:0}" +
    ".qh-lrow{display:flex;align-items:center;gap:6px;color:" + PRIMARY + ";font:14px 'Nunito Sans'}.qh-lrow .dot{width:12px;height:12px;border-radius:50%;flex-shrink:0}" +
    ".qh-lrow .k{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.qh-nosum{flex:1;display:flex;justify-content:center;align-items:center;margin-top:20px}.qh-nosum img{max-height:160px;max-width:100%}" +
    ".qh-foot{padding:4px 0 0 30px;font:14px Roboto}.qh-foot b{font-weight:400;color:" + PRIMARY + "}" +
    ".qh-more{margin:8px auto 0;border:0;background:none;color:" + PRIMARY + ";text-decoration:underline;font:14px 'Nunito Sans';height:34px;cursor:pointer}" +
    ".qh-dots{display:flex;justify-content:center;gap:5px;margin:15px 0 20px}.qh-dots span{width:10px;height:10px;border-radius:50%;background:#9e9e9e}.qh-dots span.on{background:" + PRIMARY + "}" +
    ".qh-multi{width:100%;height:56px;border:0;border-radius:8px;background:" + SUB + ";display:flex;align-items:center;justify-content:center;gap:16px;color:" + PRIMARY + ";font:600 15px 'Nunito Sans';box-shadow:0 2px 4px rgba(0,0,0,.2);cursor:pointer}.qh-multi img{height:28px}" +
    ".qh-core{margin-top:20px;border:1px solid grey;border-radius:15px;padding:15px}.qh-corehead{display:flex;align-items:center;gap:20px;color:" + PRIMARY + ";font:16px Roboto}" +
    ".qh-corehead .c{width:25px;height:25px;border-radius:50%;border:1px solid grey;background:rgba(67,89,114,.2);display:flex;align-items:center;justify-content:center;font-size:12px;color:#000}" +
    ".qh-coreline{height:1px;background:#ddd;margin:10px 0}.qh-corerow{display:flex;justify-content:space-between;font:14px 'Nunito Sans'}.qh-corerow b{font-weight:400;color:" + PRIMARY + "}" +
    ".qh-sbar{display:flex;align-items:center;padding:34px 4px 8px;border-bottom:1px solid #ddd;background:#fff}.qh-sbar input{flex:1;border:0;outline:none;font:18px Roboto;padding:8px}" +
    ".qh-sgroup{border-bottom:1px solid #eee}.qh-skey{padding:14px 16px;font:15px Roboto}.qh-skey span{color:grey}" +
    ".qh-sitem{display:flex;align-items:center;gap:12px;padding:6px 16px 10px;cursor:pointer}.qh-sitem img{width:56px;height:56px;border-radius:50%;object-fit:contain;background:#fafafa}" +
    ".qh-sitem .m{flex:1;font:14px Roboto}.qh-sitem small{color:#666}.qh-sitem .s{width:22%;font:12px Roboto;text-align:center}.qh-none{padding:40px;text-align:center;color:#777}" +
    ".qh-mtbl .k{color:" + PRIMARY + "}" +
    ".qh-rbar{padding-bottom:10px}.qh-rtitle{color:#fff;font:600 20px 'Nunito Sans'}.qh-rtitle small{display:block;font-size:14px;margin-top:5px}" +
    ".qh-rlist{padding:10px;background:#FAFAFA;display:flex;flex-direction:column;gap:10px}" +
    ".qh-rcard{background:#fff;border:1px solid grey;border-radius:15px;box-shadow:0 1px 3px rgba(0,0,0,.2);cursor:pointer}.qh-rcard.cur{border-color:" + LINK + "}" +
    ".qh-rtop{display:flex;align-items:center;gap:20px;padding:0 15px;height:110px}.qh-rtop .av{width:40px;height:40px;border-radius:50%;background:" + SUB + ";color:" + PRIMARY + ";font-size:20px;display:flex;align-items:center;justify-content:center;flex-shrink:0}" +
    ".qh-rtop .n{font:600 18px 'Nunito Sans';color:#000}.qh-rtop .c{font:600 15px 'Nunito Sans';color:rgba(0,0,0,.54);margin-top:5px}.qh-rtop .t{font:400 18px 'Nunito Sans';color:" + LINK + ";margin-top:5px}" +
    ".qh-rbot{display:flex;justify-content:flex-end;padding:0 20px 14px}.qh-rbot button{width:200px;height:40px;border:1px solid " + PRIMARY + ";background:" + SUBW + ";border-radius:6px;display:flex;align-items:center;gap:10px;padding-left:20px;color:" + PRIMARY + ";font:600 18px 'Nunito Sans';cursor:pointer}.qh-rbot img{width:20px;height:20px}" +
    ".qh-addwrap{padding:20px;display:flex;justify-content:center;background:#FAFAFA}.qh-add{width:250px;height:50px;border:0;border-radius:8px;background:" + PRIMARY + ";color:#fff;font:600 18px 'Nunito Sans';box-shadow:0 2px 4px rgba(0,0,0,.3);cursor:pointer}" +
    ".qh-login{height:auto!important}.qh-ltitle{font:700 20px 'Nunito Sans';color:" + PRIMARY + ";margin-bottom:16px}.qh-lf{display:block;margin-bottom:14px}.qh-lf span{display:block;font:13px Roboto;color:#555;margin-bottom:6px}" +
    ".qh-lf input{width:100%;box-sizing:border-box;height:48px;border:1px solid #757575;border-radius:4px;padding:0 12px;font-size:16px}.qh-login .qa-add{width:100%;margin:6px 0 24px}";
  document.head.appendChild(css);

  if (["login", "home", "search", "summary", "retailers"].indexOf(S.screen) >= 0) render();
})();
