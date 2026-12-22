/* QServe app booking page, cart, signature and "submitted" screens, rebuilt inside the App Simulator.
 *
 * Copied from the app source (qart_qvenue 8.09.029), Booking retailers:
 *   lib/view/booking/booking_page.dart, booking_components/*        - the product page
 *   lib/view/booking/size_model_sheets/booking_size_modal.dart      - the size sheet (generic app type)
 *   lib/view/cart/cart_tab.dart, cart_components/cart_tile_booking.dart, cart_tab_app_bar.dart
 *   lib/view/cart/detailed_cart/detailed_cart_page.dart
 *   lib/view/logout/signature_page.dart, after_confirmation_page.dart
 * Rules kept from the app: sets start at 0 (no auto set), quantity = sum(size ratios) x sum(sets),
 * "No order booked" / "Minimum order not validated" pop-ups, size ratios pre-filled from the last booking of the
 * same brand + category + size, Double/Triple Digit boxes, Remark "Ok" saves straight away, the cart's SAVE goes
 * to Digital Signature, Submit checks the signature and must-buys, and the app does NOT log out by itself after
 * confirming - the user taps Logout.
 * Server calls stay the simulator's own (api/Order/Save, ConfirmOrder ...).
 * Rating / RTB retailers (8.10): the same screens, with the grade sheets, rating cart and the RTB "Rating to Qty
 * Conversion" page added by sim-rating.js.
 */
(function () {
  if (window.__qapp) return;
  if (typeof S === "undefined" || typeof render !== "function") return;
  window.__qapp = true;

  var A = "/app-assets/";
  var PRIMARY = "#435972", SUB = "#E6E6FD", LINK = "#154CFF", GREY = "#6F6B6B", BG = "#FAFAFA", SUBW = "#F5F5FE";
  var B = { sheet: false, vals: {}, months: {}, remark: "", tab: 0, dlg: null, toast: null, cartDet: null, page: 0, drawer: false, collapsed: {} };
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  B.dbl = ls("qapp.doubleDigit") === "1"; B.tri = ls("qapp.tripleDigit") === "1";

  function cfg() { return (S.session && S.session.Config) || {}; }
  function so() { return cfg().AppSummaryOptions || {}; }
  function hd(k, d) { var h = cfg().CustomHeaders || {}; return h[k] != null && h[k] !== "" ? String(h[k]) : d; }
  function booking() { return S.session && +S.session.RetailerType === 1; }
  // the 8.10 screens are used for Booking, Rating (2) and RTB (6) retailers; sim-rating.js adds the grade sheets,
  // the rating cart and the RTB "Rating to Qty Conversion" page through window.qrate
  function ui() { var t = S.session && +S.session.RetailerType; return t === 1 || t === 2 || t === 6; }
  function qr() { return window.qrate && window.qrate.on() ? window.qrate : null; }
  function e(v) { return esc(v == null ? "" : String(v)); }
  function q(v) { return e(v).replace(/'/g, "\\'"); }
  function mode() { return B.tri ? 3 : B.dbl ? 2 : 1; }
  function prod() { return S.prodByOption[S.detailOption] || null; }
  function sizesOf(p) { return prodSizes(p); }
  function monthsOf(p) { return p.OfferMonths || []; }
  function sum(o) { var t = 0; for (var k in o) t += (+o[k] || 0); return t; }
  function ratioOf(v) { var n = parseInt(v, 10); return isNaN(n) ? 0 : n; }
  function liveQty() { var r = 0; for (var k in B.vals) r += ratioOf(B.vals[k]); return r * sum(B.months); }
  function savedQty(opt) { var c = findCart(opt); return c ? itemQty(c) : 0; }
  function prefKey(p, size) { return "qapp.ratio." + (S.session ? S.session.RetailerCode : "") + "." + p.Brand + "-" + p.Category + "-" + size; }
  function tint(file, color, size) {
    return '<span class="qa-ic" style="width:' + size + 'px;height:' + size + 'px;background:' + color + ';-webkit-mask:url(' + A + file + ') center/contain no-repeat;mask:url(' + A + file + ') center/contain no-repeat"></span>';
  }
  var ICON = {
    back: '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="#fff" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>',
    home: '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="#fff" d="M12 3 2 12h3v9h6v-6h2v6h6v-9h3z"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="#009688" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-2 15-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8z"/></svg>',
    info: '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="#f44336" d="M11 7h2v2h-2zm0 4h2v6h-2zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z"/></svg>',
    minus: '<svg viewBox="0 0 448 512" width="15" height="15"><path fill="' + PRIMARY + '" d="M432 256c0 17.7-14.3 32-32 32H48c-17.7 0-32-14.3-32-32s14.3-32 32-32h352c17.7 0 32 14.3 32 32z"/></svg>',
    plus: '<svg viewBox="0 0 448 512" width="15" height="15"><path fill="' + PRIMARY + '" d="M256 80c0-17.7-14.3-32-32-32s-32 14.3-32 32v144H48c-17.7 0-32 14.3-32 32s14.3 32 32 32h144v144c0 17.7 14.3 32 32 32s32-14.3 32-32V288h144c17.7 0 32-14.3 32-32s-14.3-32-32-32H256V80z"/></svg>',
    del: '<svg viewBox="0 0 24 24" width="15" height="15"><path fill="#000" d="M16 9v10H8V9h8m-1.5-6h-5l-1 1H5v2h14V4h-3.5l-1-1zM18 7H6v12c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7z"/></svg>',
    tick: '<svg viewBox="0 0 24 24" width="50" height="50"><path fill="#4caf50" d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>',
    chev: '<svg class="qa-chev" viewBox="0 0 24 24" width="24" height="24"><path fill="' + PRIMARY + '" d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>'
  };

  /* ---------------- product page + size sheet ---------------- */
  // loadState(): sizes from the cart line (or empty), sets from the line (new product: 0), prefillRatio() if nothing booked
  function loadSheet() {
    var p = prod(); if (!p) return;
    var c = findCart(p.Option);
    B.vals = {}; B.months = {}; B.grade = null;
    sizesOf(p).forEach(function (s) { var r = c ? +c.ratios[s.size] || 0 : 0; B.vals[s.size] = r ? String(r) : ""; });
    monthsOf(p).forEach(function (m) { B.months[m] = c ? +c.months[m] || 0 : 0; });
    B.remark = c ? c.remark || "" : "";
    if (S.op) {   // 8.10 post-venue sheet: a section for every offer month, each with the exact pcs per size
      B.opSecs = monthsOf(p).slice();
      var have = (window.opQ && opQ(p.Option)) || null;
      B.opv = {};
      B.opSecs.forEach(function (m) {
        B.opv[m] = {};
        sizesOf(p).forEach(function (sz) {
          var v = have ? (have[m] && +have[m][sz.size]) || 0 : (c && !c.deleted ? (+c.ratios[sz.size] || 0) * (+c.months[m] || 0) : 0);
          B.opv[m][sz.size] = v ? String(v) : "";
        });
      });
      B.opSaved = !!c && !c.deleted;
      // nothing booked yet: the app pre-fills the first month with the last ratios of this brand + category
      if (!B.opSaved && prefillOn() && p.Deactivated !== true && B.opSecs.length) {
        sizesOf(p).forEach(function (sz) { var v = ls(prefKey(p, sz.size)); if (v != null && v !== "null" && v !== "0" && !sz.dis) B.opv[B.opSecs[0]][sz.size] = v; });
      }
      opMirror();
    }
    B.prefilled = [];
    if (prefillOn() && liveQty() === 0 && p.Deactivated !== true) {
      sizesOf(p).forEach(function (s) {
        var v = ls(prefKey(p, s.size));
        if (v != null && v !== "null" && v !== "0" && !s.dis) { B.vals[s.size] = v; B.prefilled.push(s.size); }
      });
    }
  }

  function vBooking() {
    var p = prod();
    if (!p) return '<div class="empty">Product not found</div>';
    var saved = savedQty(p.Option), minQ = +p.MinimumArticleQuantity || 0;
    var badge = saved ? '<div class="qa-badge">' + (saved >= minQ ? ICON.check : ICON.info) + '<b>' + saved + '</b></div>' : "";
    var details = [
      [hd("Brand", "Brand"), p.Brand], [hd("Category", "Category"), p.Category], [hd("Gender", "Gender"), p.Gender],
      [hd("SubCategory", "Sub-Category"), p.SubCategory], [hd("Collection", "Collection"), p.Collection], [hd("Fit", "Fit"), p.Fit],
      [hd("Theme", "Theme"), p.Theme], [hd("Finish", "Finish"), p.Finish], [hd("OfferMonth", "Offer Month"), (p.OfferMonths || []).join(", ")],
      [hd("Mood", "Mood"), p.Mood], [hd("Fabric", "Fabric"), p.Fabric], [hd("Quality", "Quality"), p.Quality]
    ];
    var tabBody;
    if (B.tab === 0) {
      tabBody = '<div class="qa-card qa-det">' + details.map(function (d) {
        return '<div class="qa-drow"><span class="g">' + e(d[0]) + '</span><span class="v">' + e(d[1]) + '</span></div>';
      }).join("") + '</div>';
    } else {
      var cat = p.Category, bookedOpts = 0, allOpts = 0, qtyC = 0, amt = 0;
      S.products.forEach(function (x) { if (x.Category === cat) { allOpts++; var c = findCart(x.Option); if (c) { bookedOpts++; qtyC += itemQty(c); amt += itemQty(c) * (+x.MRP || 0); } } });
      tabBody = '<div class="qa-card qa-det" style="padding:20px">' +
        '<div class="qa-drow2"><span class="g">' + e(hd("Category", "null")) + ' Width</span><span class="v">' + bookedOpts + '/' + allOpts + '</span></div>' +
        '<div class="qa-drow2"><span class="g">' + e(hd("Category", "null")) + ' Total</span><span class="v">' + qtyC + ' - ' + amt.toFixed(2) + '</span></div></div>';
    }
    var html = '<div class="qa-page">' +
      '<div class="qa-bar"><button class="qa-iconbtn" id="qaBack" onclick="qapp.back()" aria-label="Back">' + ICON.back + '</button>' +
      '<div class="qa-title c">' + e(p.QRCode || p.Option) + '</div><span style="width:48px"></span></div>' +
      '<div class="qa-body" id="qaBody">' +
      '<div class="qa-strip"><span>1 Options (Tap to book)</span><span>Overall qty: ' + saved + '</span></div>' +
      '<div class="qa-grid"><div class="qa-tile sel" onclick="qapp.openSheet()">' +
      '<img src="' + e(p.ImageThumbNail || "") + '" onerror="this.src=\'' + A + 'no_image.png\'" alt="">' +
      (saved ? badge : "") +
      '<div class="qa-tcap"><div>' + e(p.Option) + '</div><div>' + e(p.MRP) + '</div></div></div></div>' +
      '<div class="qa-optrow"><span class="o">' + e(p.Option) + '</span>' +
      '<button class="qa-round" id="qaOpenSheet" onclick="qapp.openSheet()">' + tint("add_to_cart.svg", PRIMARY, 19) + '</button>' +
      '<span style="flex:1"></span><span class="m">₹ ' + Math.trunc(+p.MRP || 0) + '</span></div>' +
      '<div class="qa-tabs"><div class="qa-tabbar"><button class="' + (B.tab === 0 ? "on" : "") + '" onclick="qapp.tab(0)">Details</button>' +
      '<button class="' + (B.tab === 1 ? "on" : "") + '" onclick="qapp.tab(1)">Analytics</button></div>' + tabBody + '</div>' +
      (p.Description ? '<div class="qa-card qa-desc"><div class="g">Product Description</div><div class="v">' + e(p.Description) + '</div></div>' : "") +
      '<div style="height:90px"></div></div>' +
      '<button class="qa-fab" onclick="qapp.home()" aria-label="Home">' + ICON.home + '</button>' +
      (B.sheet ? ((qr() && qr().sheet(p)) || (B.mr ? vMultiSheet(p) : (S.op ? vSheetOP(p) : vSheet(p)))) : "") + overlays() + '</div>';
    return html;
  }

  function vSheet(p) {
    var minQ = +p.MinimumArticleQuantity || 0, lq = liveQty();
    var sizes = sizesOf(p).map(function (s, i) {
      var dis = p.Deactivated === true || s.dis;
      return '<label class="qa-size' + (dis ? " dis" : "") + '"><input data-size="' + e(s.size) + '" data-i="' + i + '" inputmode="numeric" maxlength="' + mode() + '" placeholder=" "' +
        ' value="' + e(B.vals[s.size] || "") + '"' + (dis ? " disabled" : "") + ' onfocus="this.select()" oninput="qapp.typed(this)"><span>' + e(s.size) + '</span></label>';
    }).join("");
    var months = monthsOf(p).map(function (m) {
      return '<div class="qa-mrow"><span class="qa-mname">' + e(m) + '</span>' +
        '<div class="qa-pill"><button class="qa-mminus" data-month="' + e(m) + '" onclick="qapp.month(\'' + q(m) + '\',-1)">' + ICON.minus + '</button>' +
        '<b class="qa-sets" data-month="' + e(m) + '">' + (B.months[m] || 0) + '</b>' +
        '<button class="qa-mplus" data-month="' + e(m) + '"' + (p.Deactivated === true ? " disabled" : "") + ' onclick="qapp.month(\'' + q(m) + '\',1)">' + ICON.plus + '</button></div></div>';
    }).join("");
    var wsp = so().WSP_Wise_Summary === true && p.WSP != null;
    var related = (p.RelatedProducts || []).length;
    return '<div class="qa-scrim" id="qaSheetScrim" onclick="qapp.closeSheet()"></div>' +
      '<div class="qa-sheet" id="qaSheet"><div class="qa-handle"></div><div class="qa-sheet-in">' +
      '<button class="qa-remark" id="qaRemark" onclick="qapp.remarkOpen()" title="Remark"><img src="' + A + 'add_remark.svg" alt=""></button>' +
      '<div class="qa-top"><div class="qa-simg"><img src="' + e(p.ImageThumbNail || "") + '" onerror="this.src=\'' + A + 'no_image.png\'" alt="">' +
      (p.IsCore ? '<span class="qa-core">C</span>' : "") +
      '<div class="qa-badge" id="qaSheetBadge"' + (lq ? "" : ' style="display:none"') + '>' + (lq >= minQ ? ICON.check : ICON.info) + '<b>' + lq + '</b></div></div>' +
      '<div class="qa-info"><div class="qa-irow"><span class="g">' + e(hd("Option", "Option")) + '</span><span> ' + e(p.Option) + '</span></div>' +
      '<div class="qa-irow"><span class="g">' + e(hd("MRP", "MRP")) + '</span><span class="pm">₹ ' + Math.trunc(+p.MRP || 0) + '</span></div>' +
      (wsp ? '<div class="qa-irow"><span class="g">WSP</span><span class="pm">₹ ' + Math.trunc(+p.WSP || 0) + '</span></div>' : "") +
      '<div class="qa-irow"><span class="g">' + e(hd("Color", "Color")) + '</span><span> ' + e(p.Color) + '</span></div>' +
      (related ? '<button class="qa-related" onclick="qapp.toast(\'' + related + ' related option(s)\')"><img src="' + A + 'relatedproducts.svg" alt=""> View Related</button>' : "") +
      '</div></div>' +
      (minQ ? '<div class="qa-min">Minimum Booking Required: ' + minQ + '</div>' : '<div style="height:20px"></div>') +
      '<div class="qa-digits"><button id="qaDouble" class="' + (B.dbl ? "on" : "") + '" onclick="qapp.digit(2)">Double Digit</button>' +
      '<button id="qaTriple" class="' + (B.tri ? "on" : "") + '" onclick="qapp.digit(3)">Triple Digit</button></div>' +
      '<div class="qa-sizes">' + sizes + '</div>' +
      '<div class="qa-months">' + months + '</div>' +
      '<div class="qa-line"></div>' +
      '<div class="qa-addrow"><div class="qa-tot"><span>Total:</span><b id="qaTotal">' + lq + '</b></div>' +
      '<button class="qa-add" id="qaAdd" onclick="qapp.add()">' + '<img src="' + A + 'add_to_cart.svg" alt="">' + '<span>Add to cart</span></button></div>' +
      '<div style="height:20px"></div></div></div>';
  }


  /* ---------------- Open Portal (post-venue) size sheet - real 8.10 layout ----------------
   * One section per offer month (header with a check when booked, collapsible), Double/Triple Digit and Delete,
   * a box per size with the size above it, then Total and "Add to cart" / "Update cart". Each box is the exact pcs
   * for that month. Saves through the same cart line (sizes + 1 set per month) and the same Open Portal calls. */
  function opTotal() { var t = 0; for (var m in (B.opv || {})) for (var k in B.opv[m]) t += ratioOf(B.opv[m][k]); return t; }
  // keep the venue-style fields (B.vals = first booked month, B.months = 1 per booked month) in step, for the tests' state()
  function opMirror() {
    B.vals = {}; B.months = {};
    var first = null;
    (B.opSecs || []).forEach(function (m) {
      var t = 0; for (var k in B.opv[m]) t += ratioOf(B.opv[m][k]);
      B.months[m] = t ? 1 : 0; if (t && !first) first = m;
    });
    var src = B.opv[first || (B.opSecs || [])[0]] || {};
    for (var k in src) B.vals[k] = src[k];
  }
  function vSheetOP(p) {
    var lq = opTotal(), secs = B.opSecs || monthsOf(p);
    var boxes = function (m, k) {
      return sizesOf(p).map(function (sz, i) {
        var dis = p.Deactivated === true || sz.dis;
        var v = (B.opv[m] || {})[sz.size] || "";
        return '<label class="qa-size qop-size' + (dis ? " dis" : "") + '"><i>' + (v ? e(sz.size) : "") + '</i>' +
          '<input data-size="' + e(sz.size) + '" data-month="' + e(m) + '" data-i="' + i + '" inputmode="numeric" maxlength="' + mode() + '" placeholder="' + e(sz.size) + '"' +
          ' value="' + e(v) + '"' + (dis ? " disabled" : "") + ' onfocus="this.select()" oninput="qapp.opTyped(this)"></label>';
      }).join("");
    };
    var sections = secs.map(function (m, k) {
      var open = !B.collapsed["op:" + m], t = 0; for (var z in (B.opv[m] || {})) t += ratioOf(B.opv[m][z]);
      return '<div class="qop-sec" data-month="' + e(m) + '"><div class="qop-head" onclick="qapp.collapse(\'op:' + q(m) + '\')"><span class="qop-m">' + e(m) + '</span>' +
        (B.opSaved && t ? '<span class="qop-ok">' + ICON.check + '</span>' : "") + '<span style="flex:1"></span>' +
        '<span class="qop-chev' + (open ? " up" : "") + '">' + ICON.chev + '</span></div>' +
        (open ? '<div class="qop-body"><div class="qop-digits">' +
          (k === 0 ? '<button id="qaDouble" class="' + (B.dbl ? "on" : "") + '" onclick="qapp.digit(2)">Double Digit</button>' +
            '<button id="qaTriple" class="' + (B.tri ? "on" : "") + '" onclick="qapp.digit(3)">Triple Digit</button>'
            : '<button class="' + (B.dbl ? "on" : "") + '" onclick="qapp.digit(2)">Double Digit</button>' +
            '<button class="' + (B.tri ? "on" : "") + '" onclick="qapp.digit(3)">Triple Digit</button>') +
          (t ? '<button class="qop-del" onclick="qapp.opDelete(\'' + q(m) + '\')">🗑 Delete</button>' : "") + '</div>' +
          '<div class="qa-sizes qop-sizes">' + boxes(m, k) + '</div></div>' : "") + '</div>';
    }).join("");
    return '<div class="qa-scrim" id="qaSheetScrim" onclick="qapp.closeSheet()"></div>' +
      '<div class="qa-sheet qop-sheet" id="qaSheet"><div class="qa-handle"></div><div class="qa-sheet-in">' +
      '<button class="qa-remark" id="qaRemark" onclick="qapp.remarkOpen()" title="Remark"><img src="' + A + 'add_remark.svg" alt=""></button>' +
      '<div class="qa-top"><div class="qa-simg"><img src="' + e(p.ImageThumbNail || "") + '" onerror="this.src=\'' + A + 'no_image.png\'" alt="">' +
      '<div class="qa-badge qop-badge2" id="qaSheetBadge"' + (lq ? "" : ' style="display:none"') + '>' + ICON.check + '<b>' + lq + '</b></div></div>' +
      '<div class="qa-info"><div class="qa-irow"><span class="g">' + e(hd("Option", "Option")) + '</span><span> ' + e(p.Option) + '</span></div>' +
      '<div class="qa-irow"><span class="g">' + e(hd("MRP", "MRP")) + '</span><span class="pm">₹ ' + Math.trunc(+p.MRP || 0) + '</span></div>' +
      '<div class="qa-irow"><span class="g">WSP</span><span class="pm">₹ ' + Math.trunc(+p.WSP || 0) + '</span></div>' +
      '<div class="qa-irow"><span class="g">' + e(hd("Color", "Color")) + '</span><span> ' + e(p.Color) + '</span></div></div></div>' +
      '<div class="qop-secs">' + sections + '</div>' +
      '<div class="qop-foot"><div class="qop-tot"><span>Total:</span><b id="qaTotal">' + lq + '</b></div>' +
      '<button class="qa-add qop-add" id="qaAdd" onclick="qapp.add()">' + tint("add_to_cart.svg", "#fff", 18) + '<span>' + (B.opSaved ? "Update cart" : "Add to cart") + '</span></button></div>' +
      '</div></div>';
  }

  /* ---------------- multi-retailer size sheet (multi_booking_size_modal.dart, multi_booking_bloc.dart) ---------------- */
  // shown when more than one retailer is logged in: one column of sizes and one set of month pills per retailer
  function multiOn() { return booking() && window.qhome && qhome.count() > 1; }
  function prefKeyFor(code, p, size) { return "qapp.ratio." + code + "." + p.Brand + "-" + p.Category + "-" + size; }
  function mQty(r) { var t = 0; for (var k in r.vals) t += ratioOf(r.vals[k]); return t * sum(r.months); }
  function loadMulti() {
    var p = prod(); if (!p) return;
    B.mr = qhome._all().map(function (x) {
      var c = (x.cart || []).filter(function (l) { return l.option === p.Option && !l.deleted; })[0];
      var r = { code: x.code, name: x.name, vals: {}, months: {}, remark: c ? c.remark || "" : "" };
      sizesOf(p).forEach(function (s) { var v = c ? +c.ratios[s.size] || 0 : 0; r.vals[s.size] = v ? String(v) : ""; });
      monthsOf(p).forEach(function (m) { r.months[m] = c ? +c.months[m] || 0 : 0; });
      return r;
    });
    // prefillRatios(): per retailer, only when that retailer has nothing booked for this option
    if (prefillOn() && p.Deactivated !== true) B.mr.forEach(function (r) {
      if (mQty(r) !== 0) return;
      sizesOf(p).forEach(function (s) { var v = ls(prefKeyFor(r.code, p, s.size)); if (v != null && v !== "null" && v !== "0" && v !== "" && !s.dis) r.vals[s.size] = v; });
    });
  }
  function vMultiSheet(p) {
    var sz = sizesOf(p), dead = p.Deactivated === true;
    var head = '<tr><th class="h">Size</th>' + B.mr.map(function (r) { return '<th><div>' + e(r.code) + '</div><small>' + e(r.name) + '</small></th>'; }).join("") + '</tr>';
    var rows = sz.map(function (s, i) {
      var dis = dead || s.dis;
      return '<tr><td class="h">' + e(s.size) + '</td>' + B.mr.map(function (r, ri) {
        return '<td' + (dis ? ' class="dis"' : "") + '><input class="qa-mi" data-r="' + ri + '" data-i="' + i + '" data-size="' + e(s.size) + '" inputmode="numeric" maxlength="' + mode() + '"' +
          ' value="' + e(r.vals[s.size] || "") + '"' + (dis ? " disabled" : "") + ' onfocus="this.select()" oninput="qapp.mTyped(this)"></td>';
      }).join("") + '</tr>';
    }).join("");
    var tot = '<tr><td class="h p">Total</td>' + B.mr.map(function (r, ri) { return '<td class="qa-mtot" data-r="' + ri + '">' + mQty(r) + '</td>'; }).join("") + '</tr>';
    var months = monthsOf(p).map(function (m) {
      return '<div class="qa-mmrow"><span class="qa-mchip">' + e(m) + '</span>' + B.mr.map(function (r, ri) {
        return '<div class="qa-mbox" data-r="' + ri + '" data-month="' + e(m) + '"><button class="qa-mplus" data-r="' + ri + '" data-month="' + e(m) + '" onclick="qapp.mMonth(' + ri + ',\'' + q(m) + '\',1)">' + ICON.plus + '</button>' +
          '<b class="qa-sets">' + (r.months[m] || 0) + '</b><button class="qa-mminus" data-r="' + ri + '" data-month="' + e(m) + '" onclick="qapp.mMonth(' + ri + ',\'' + q(m) + '\',-1)">' + ICON.minus + '</button></div>';
      }).join("") + '</div>';
    }).join("");
    return '<div class="qa-scrim" id="qaSheetScrim" onclick="qapp.closeSheet()"></div>' +
      '<div class="qa-sheet qa-msheet" id="qaSheet" data-multi="' + B.mr.length + '"><div class="qa-handle"></div><div class="qa-sheet-in">' +
      '<div class="qa-mtop"><button id="qaDouble" class="' + (B.dbl ? "on" : "") + '" onclick="qapp.digit(2)">Double Digit</button>' +
      '<button id="qaTriple" class="' + (B.tri ? "on" : "") + '" onclick="qapp.digit(3)">Triple Digit</button>' +
      (p.IsCore ? '<span class="qa-mcore">C</span>' : "") +
      '<button class="qa-mrem" id="qaRemark" onclick="qapp.mRemark()" title="Remark"><img src="' + A + 'add_remark.svg" alt=""></button></div>' +
      '<table class="qa-mt">' + head + rows + tot + '</table>' +
      '<div class="qa-mmonths">' + months + '</div><div class="qa-line"></div>' +
      '<button class="qa-madd" id="qaAdd" onclick="qapp.mAdd()"><img src="' + A + 'add_to_cart.svg" alt=""><span>Add to cart</span></button>' +
      '<div style="height:20px"></div></div></div>';
  }
  // MultiRetailerBookingBloc.saveOrder: write every retailer's column (qty 0 or forced -> line deleted), remember ratios, go Home
  function writeMulti(force) {
    var p = prod(); if (!p || !B.mr) return;
    B.mr.forEach(function (r) {
      var ratios = {}, months = {};
      Object.keys(r.vals).forEach(function (k) { ratios[k] = ratioOf(r.vals[k]); });
      Object.keys(r.months).forEach(function (k) { months[k] = r.months[k] || 0; });
      var del = force || mQty(r) === 0;
      qhome._putLine(r.code, p.Option, { ratios: ratios, months: months, remark: r.remark }, del);
      if (!del) sizesOf(p).forEach(function (s) { ls(prefKeyFor(r.code, p, s.size), String(ratioOf(r.vals[s.size]))); });
    });
    logInfo("Multi-retailer booking: " + p.Option + " -> " + B.mr.map(function (r) { return r.code + " " + (force ? 0 : mQty(r)) + " pcs"; }).join(", "));
  }

  /* ---------------- bottom nav + drawer (bottom_navigation_bar.dart, app_drawer.dart) ---------------- */
  function navBtn(id, icon, fill, active) {
    var on = id === active;
    return '<div class="nav-it qa-nb" onclick="go(\'' + id + '\')" data-tab="' + id + '">' +
      (on ? tint(fill, PRIMARY, 30) : '<img src="' + A + icon + '" alt="" style="height:30px">') + '</div>';
  }
  function appNav(active) {
    return '<div class="navbar qa-nav">' + navBtn("home", "home.svg", "home_fill.svg", active) + navBtn("catalogue", "catalog.svg", "catalogue_fill.svg", active) +
      '<div class="qa-scan" onclick="qapp.scan()" title="Scan"><img src="' + A + 'scanbarcode.svg" alt=""></div>' +
      navBtn("reports", "reports.svg", "reports_fill.svg", active) + navBtn("cart", "cart.svg", "cart_fill.svg", active) + '</div>';
  }
  function drawerHtml() {
    if (!B.drawer) return "";
    var items = [
      booking() ? ["add_retailer.svg", "Add Retailers", "qapp.drawer(false);go('retailers')"] : null,
      ["catalog_menu.png", "Catalogue", "qapp.drawer(false);go('catalogue')"],
      ["general_reports.png", "General Reports", "qapp.drawer(false);go('reports')"],
      ["save_menu.svg", "Save", "qapp.save()"],
      ["refresh.svg", "Refresh", "qapp.refresh()"]
    ].concat(qr() ? qr().drawerItems() : []).filter(Boolean);
    return '<div class="qa-scrim" style="z-index:20" onclick="qapp.drawer(false)"></div><div class="qa-drawer">' +
      '<div class="qa-dhead">' + e(S.session ? (S.session.RetailerName || S.session.RetailerCode) : "") + '<small>' + e(S.session ? S.session.RetailerCode : "") + '</small></div>' +
      '<div class="qa-dline"></div>' +
      items.map(function (it) { return '<button onclick="' + it[2] + '"><img src="' + (/^data:/.test(it[0]) ? it[0] : A + it[0]) + '" alt=""><span>' + it[1] + '</span></button>'; }).join("") +
      '<div class="qa-dline"></div>' +
      '<div class="qa-dsw"><span>Beep on Scanning</span><button class="qa-sw' + (ls("qapp.beep") !== "0" ? " on" : "") + '" onclick="qapp.sw(\'beep\')"></button></div>' +
      '<div class="qa-dsw"><span>Prefill Ratio</span><button class="qa-sw' + (prefillOn() ? " on" : "") + '" id="qaPrefillSw" onclick="qapp.sw(\'prefill\')"></button></div>' +
      '<span style="flex:1"></span>' +
      '</div>';
  }
  function prefillOn() { return ls("qapp.prefill") !== "0"; }

  /* ---------------- cart ---------------- */
  function cartShell(body) {
    return '<div class="qa-cartbar"><button class="qa-iconbtn" onclick="qapp.drawer(true)" aria-label="Menu">' + tint("drawer_menu.svg", "#fff", 24) + '</button>' +
      '<div class="qa-title">Your Cart</div><span style="flex:1"></span>' +
      '<button class="qa-save" id="qaCartSave" onclick="saveAndSign()"><img src="' + A + 'save.svg" alt=""><span>' + (S.op ? "CONFIRM ORDER" : "SAVE") + '</span></button></div>' +
      '<div class="appbody qa-cartbody">' + body + '</div>' +
      appNav("cart") + drawerHtml() + overlays();
  }
  function syncStrip() {
    var pend = dirtyItems().length;
    // simulator-only strip: the phone syncs in the background, this shows it and lets tests force a sync
    return '<div class="syncbar qa-sync"><span class="dot' + ((pend || !S.online) ? " pend" : "") + '"></span>' +
      (pend ? '<span><b>' + pend + '</b> line(s) waiting to sync' + (S.online ? ' · auto-sync in <b id="syncCount"></b>' : " · offline") + '</span>'
        : '<span>All synced' + (S.lastSyncAt ? " · last save " + fmtTime(S.lastSyncAt).slice(0, 8) : "") + ' · next check in <b id="syncCount"></b></span>') +
      '<span style="flex:1"></span><button class="linkbtn" onclick="syncCart(\'MANUAL-SYNC\')">Sync now</button></div>';
  }
  // CartBloc: brand -> category rows (options, qty, amount); core brands first, then the rest
  function cartGroups() {
    var core = [], non = [], idx = {};
    activeCart().forEach(function (c) {
      var p = S.prodByOption[c.option]; if (!p) return;
      var b = p.Brand || "", cat = p.Category || ""; if (!b || !cat) return;
      var isCore = p.IsCore === true, key = (isCore ? "C|" : "N|") + b;
      var g = idx[key]; if (!g) { g = idx[key] = { brand: b, core: isCore, rows: [], ri: {} }; (isCore ? core : non).push(g); }
      var r = g.ri[cat]; if (!r) { r = g.ri[cat] = { category: cat, options: 0, qty: 0, amount: 0 }; g.rows.push(r); }
      var qy = itemQty(c); r.options++; r.qty += qy; r.amount += qy * (+p.MRP || 0);
    });
    return core.concat(non);
  }
  function vCartTab() {
    if (qr() && qr().cartTab) { var rh = qr().cartTab(); if (rh != null) return rh; }
    var groups = cartGroups();
    if (!groups.length) return cartShell(syncStrip() + '<div class="qa-empty"><img src="' + A + 'empty_cart.svg" alt="Cart is empty"></div>');
    var tq = 0, ta = 0; groups.forEach(function (g) { g.rows.forEach(function (r) { tq += r.qty; ta += r.amount; }); });
    var hide = cfg().HideMRPInApp === true;
    var head = '<div class="qa-strip qa-totals"><span><span class="l">Total Qty: </span><span class="g">' + tq + '</span></span>' +
      (hide ? "" : '<span><span class="l">Total Amt: </span><span class="g">' + Math.trunc(ta) + '</span></span>') + '</div>';
    var tiles = groups.map(function (g, gi) {
      var key = (g.core ? "C|" : "N|") + g.brand, open = !B.collapsed[key];
      var q2 = g.rows.reduce(function (a, r) { return a + r.qty; }, 0), a2 = g.rows.reduce(function (a, r) { return a + r.amount; }, 0), o2 = g.rows.reduce(function (a, r) { return a + r.options; }, 0);
      var rows = g.rows.map(function (r) {
        var t = "qapp.cartDetail(" + gi + ",'" + q(r.category) + "')";
        return '<tr><td class="lk" onclick="' + t + '">' + e(r.category) + '</td><td onclick="' + t + '">' + r.options + '</td><td onclick="' + t + '">' + r.qty + '</td>' +
          (hide ? "" : '<td onclick="' + t + '">' + Math.trunc(r.amount) + '</td>') + '</tr>';
      }).join("");
      return '<div class="qa-ctile' + (open ? " open" : "") + '" data-brand="' + e(g.brand) + '">' +
        '<div class="qa-chead" onclick="qapp.collapse(\'' + q(key) + '\')"><div style="flex:1"><div class="qa-ctitle">' + e(g.brand) +
        (g.core ? '<span class="qa-coretag">Core</span>' : "") + '</div>' +
        (open ? "" : '<div class="qa-csub">Total Qty: ' + q2 + (hide ? "" : '   |   Total Amt: ' + Math.trunc(a2)) + '</div>') + '</div>' + ICON.chev + '</div>' +
        (open ? '<div class="qa-div"></div><div class="qa-scroll"><table class="qa-tbl"><thead><tr><th>' + e(hd("Category", "Category")) + '</th><th>' + e(hd("Option", "Option")) +
          '</th><th>Qty</th>' + (hide ? "" : '<th>Amount</th>') + '</tr></thead><tbody>' + rows +
          '<tr class="tot"><td>Total :</td><td>' + o2 + '</td><td>' + q2 + '</td>' + (hide ? "" : '<td>' + Math.trunc(a2) + '</td>') + '</tr></tbody></table></div>' : "") +
        '</div>';
    }).join("");
    return cartShell(head + syncStrip() + '<div class="qa-ctiles">' + tiles + '</div>');
  }
  function vCartDetail() {
    var d = B.cartDet;
    var list = activeCart().filter(function (c) {
      var p = S.prodByOption[c.option]; return p && p.Brand === d.brand && (p.IsCore === true) === d.core && (!d.category || p.Category === d.category);
    });
    var per = 10, pages = Math.max(1, Math.ceil(list.length / per)); if (B.page >= pages) B.page = pages - 1;
    var rows = list.slice(B.page * per, B.page * per + per).map(function (c) {
      var p = S.prodByOption[c.option] || {}, o = "openDetail('" + q(c.option) + "')";
      return '<tr><td onclick="' + o + '"><div class="qa-opt"><img class="qa-thumb" src="' + e(p.ImageThumbNail || "") + '" onerror="this.style.visibility=\'hidden\'" alt=""><span class="qa-link">' + e(c.option) + '</span></div></td>' +
        '<td class="sm" onclick="' + o + '">' + e(p.Category) + '</td><td class="sm" onclick="' + o + '">' + itemQty(c) + '</td>' +
        '<td class="sm" onclick="' + o + '">' + Math.trunc(+p.MRP || 0) + '</td>' +
        '<td class="qa-del" data-option="' + e(c.option) + '" onclick="qapp.cartDel(\'' + q(c.option) + '\')">' + ICON.del + '</td></tr>';
    }).join("");
    var shown = list.slice(B.page * per, B.page * per + per).length;
    for (var f = shown; f < per; f++) rows += '<tr class="qa-fill"><td colspan="5"></td></tr>';
    var from = list.length ? B.page * per + 1 : 0, to = Math.min(list.length, B.page * per + per);
    return '<div class="qa-page">' +
      '<div class="qa-bar"><button class="qa-iconbtn" id="qaBack" onclick="qapp.back()">' + ICON.back + '</button><div class="qa-title">Detailed ' + e(hd("Brand", "null")) + ' Report</div></div>' +
      '<div class="qa-body"><div class="qa-hline">' + e(d.brand) + ' | ' + list.length + ' ' + e(hd("Option", "Option")) + ' | ' + (d.core ? "Core" : "Non-Core") + '</div>' +
      '<div class="qa-card qa-paged"><div class="qa-scroll"><table class="qa-tbl qa-dtbl"><thead><tr><th>' + e(hd("Option", "Option")) + ' Name</th><th>' + e(hd("Category", "Category")) +
      '</th><th>Qty</th><th>' + e(hd("MRP", "MRP")) + '</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<div class="qa-pager"><span>' + from + '–' + to + ' of ' + list.length + '</span><button ' + (B.page <= 0 ? "disabled" : "") + ' onclick="qapp.pg(-1)">‹</button>' +
      '<button ' + (B.page >= pages - 1 ? "disabled" : "") + ' onclick="qapp.pg(1)">›</button></div></div></div>' + overlays() + '</div>';
  }

  /* ---------------- signature + submitted ---------------- */
  function vSignature() {
    return '<div class="qa-page">' +
      '<div class="qa-bar"><button class="qa-iconbtn" id="qaBack" onclick="go(\'cart\')">' + ICON.back + '</button><div class="qa-title l">Digital Signature</div></div>' +
      '<div class="qa-signbody"><div class="qa-card qa-pad" id="qaPad"><canvas id="sig"></canvas></div>' +
      '<input type="hidden" id="confName" value="' + e(S.session ? (S.session.RetailerName || S.session.RetailerCode) : "") + '">' +
      '<div class="qa-signrow"><button class="qa-clear" onclick="clearSig()">Clear</button><button class="qa-submit" id="qaSubmit" onclick="qapp.submit()">Submit</button></div></div>' +
      (S.busy ? '<div class="qa-scrim"></div><div class="qa-loading"><span class="qa-spin"></span>Saving...</div>' : "") + overlays() + '</div>';
  }
  function vSubmitted() {
    var fb = cfg().EnableFeedBackForm === true;
    var email = cfg().DisableSendEmail === false;
    return '<div class="qa-page qa-done">' +
      '<img class="qa-tickimg" src="' + A + 'logout_tick.svg" alt="">' +
      '<div class="qa-donetxt">Booking has been<br>submitted successfully</div>' +
      (email ? '<div class="qa-card qa-email"><div class="g">For Email Request</div><input id="qaEmail" placeholder="Email" value="' + e(S.session && S.session.RetailerEmail) + '">' +
        '<button onclick="qapp.email()">Send Email</button></div>' : "") +
      (fb ? '<button class="qa-fb" onclick="qapp.feedback()">Feedback</button>' : "") +
      '<button class="qa-logout" id="qaLogout" onclick="qapp.logout()">' + (B.loggingOut ? '<span class="qa-spin w"></span>' : "Logout") + '</button>' +
      '<div class="qa-msg">' + e(S.confirmedMsg || "") + '</div>' + overlays() + '</div>';
  }

  /* ---------------- dialogs + toast ---------------- */
  function overlays() {
    var h = "";
    if (B.dlg) {
      h += '<div class="qa-scrim" style="z-index:30"></div><div class="qa-dlg" role="dialog">' +
        (B.dlg.title ? '<div class="qa-dt">' + e(B.dlg.title) + '</div>' : "") +
        (B.dlg.body ? '<div class="qa-db">' + B.dlg.body + '</div>' : "") +
        '<div class="qa-da">' + B.dlg.actions.map(function (a, i) { return '<button data-i="' + i + '" onclick="qapp.act(' + i + ')">' + e(a[0]) + '</button>'; }).join("") + '</div></div>';
    }
    if (B.loading) h += '<div class="qa-scrim" style="z-index:30"></div><div class="qa-loading"><span class="qa-spin"></span>' + e(B.loading) + '</div>';
    if (B.toast) h += '<div class="qa-toast">' + ICON.tick + '<div>' + e(B.toast) + '</div></div>';
    return h;
  }
  function dialog(title, body, actions) { B.dlg = { title: title, body: body, actions: actions }; render(); }

  /* ---------------- actions ---------------- */
  var qapp = window.qapp = {
    openSheet: function () { if (multiOn()) loadMulti(); else { B.mr = null; loadSheet(); if (qr()) qr().load(prod()); } B.sheet = true; render(); var f = document.querySelector(".qa-size input:not([disabled])"); if (f) setTimeout(function () { f.focus(); }, 30); },
    closeSheet: function () { B.sheet = false; render(); },
    back: function () {
      if (B.cartDet) { B.cartDet = null; B.page = 0; S.screen = "cart"; render(); return; }
      B.sheet = false;
      if (B.from) { var f = B.from; B.from = null; B.cartDet = f; S.screen = "cart"; render(); return; }   // opened from the detailed cart
      go("products");
    },
    home: function () { B.sheet = false; go("home"); },
    tab: function (i) { B.tab = i; render(); },
    digit: function (n) {
      if (n === 2) { if (B.dbl) B.dbl = false; else { B.tri = false; B.dbl = true; } }
      else { if (B.tri) B.tri = false; else { B.dbl = false; B.tri = true; } }
      ls("qapp.doubleDigit", B.dbl ? "1" : "0"); ls("qapp.tripleDigit", B.tri ? "1" : "0");
      render();
    },
    // FilteringTextInputFormatter.digitsOnly + maxLength; when the box is full, jump to the next enabled size
    typed: function (el) {
      var v = el.value.replace(/\D/g, "").slice(0, mode());
      if (v !== el.value) el.value = v;
      B.vals[el.getAttribute("data-size")] = v;
      var lq = liveQty(), t = document.getElementById("qaTotal"); if (t) t.textContent = lq;
      var bd = document.getElementById("qaSheetBadge");
      if (bd) { bd.style.display = lq ? "" : "none"; bd.querySelector("b").textContent = lq; }
      if (v.length === mode()) {
        var all = [].slice.call(document.querySelectorAll(".qa-size input")), i = all.indexOf(el);
        var next = all.slice(i + 1).filter(function (x) { return !x.disabled; })[0];
        if (next) { next.focus(); next.select(); } else el.blur();
      }
    },
    // Open Portal sheet: one box = exact pcs of that size in that month
    opTyped: function (el) {
      var v = el.value.replace(/\D/g, "").slice(0, mode());
      if (v !== el.value) el.value = v;
      var m = el.getAttribute("data-month"), sz = el.getAttribute("data-size");
      (B.opv[m] = B.opv[m] || {})[sz] = v;
      opMirror();
      var i = el.parentNode.querySelector("i"); if (i) i.textContent = v ? sz : "";
      var lq = opTotal(), t = document.getElementById("qaTotal"); if (t) t.textContent = lq;
      var bd = document.getElementById("qaSheetBadge");
      if (bd) { bd.style.display = lq ? "" : "none"; bd.querySelector("b").textContent = lq; }
      if (v.length === mode()) {
        var all = [].slice.call(document.querySelectorAll(".qop-sec[data-month='" + m + "'] .qa-size input")), k = all.indexOf(el);
        var next = all.slice(k + 1).filter(function (x) { return !x.disabled; })[0];
        if (next) { next.focus(); next.select(); } else el.blur();
      }
    },
    // Delete in a month section empties that month (the whole option goes when no month is left)
    opDelete: function (m) {
      dialog("Delete", "Remove " + m + " from this option?", [["Yes", function () {
        Object.keys(B.opv[m] || {}).forEach(function (k) { B.opv[m][k] = ""; });
        opMirror(); opSave(); render();
      }], ["No", null]]);
    },
    month: function (m, d) {
      var p = prod(); if (d > 0 && p && p.Deactivated === true) return;
      B.months[m] = Math.max(0, (B.months[m] || 0) + d); render();
    },
    remarkOpen: function () {
      dialog("Remark", '<input id="qaRemarkIn" class="qa-input" placeholder="Remark" value="' + e(B.remark) + '">', [["Ok", function () {
        B.remark = (document.getElementById("qaRemarkIn") || {}).value || "";
        // the app's Remark "Ok" calls updateOrder(order) straight away - with whatever sizes/sets are typed
        saveLine(false);
        logInfo("Remark saved for " + S.detailOption + " (the app saves the typed sizes/sets with it)");
      }]]);
    },
    // saveOrder(): 0 pcs -> "No order booked." ; below minimum -> "Minimum order not validated." ; else save + toast
    add: function () {
      var p = prod(); if (!p) return;
      if (qr() && qr().add(p)) return;
      if (S.op && B.opv) {
        if (opTotal() === 0) {
          dialog("No order booked.", "Do you still want to continue?", [["Yes", function () { opSave(); B.sheet = false; go("home"); }], ["No", null]]);
          return;
        }
        opSave();
        var first = B.opSecs.filter(function (m) { return B.months[m]; })[0];
        if (first) sizesOf(p).forEach(function (s) { ls(prefKey(p, s.size), String(ratioOf(B.opv[first][s.size]))); });
        B.sheet = false;
        qapp.toast("Order Saved Successfully");
        return;
      }
      var lq = liveQty();
      if (lq === 0) {
        dialog("No order booked.", "Do you still want to continue?", [
          ["Yes", function () {
            Object.keys(B.vals).forEach(function (k) { B.vals[k] = "0"; }); Object.keys(B.months).forEach(function (k) { B.months[k] = 0; });
            saveLine(false); B.sheet = false; go("home");
          }], ["No", null]]);
        return;
      }
      var minQ = +p.MinimumArticleQuantity || 0;
      if (lq < minQ) { dialog("Minimum order not validated.", "Book more products in this color.", [["OK", null]]); return; }
      saveLine(true);
      sizesOf(p).forEach(function (s) { ls(prefKey(p, s.size), String(ratioOf(B.vals[s.size]))); });
      B.sheet = false;
      qapp.toast("Order Saved Successfully");
    },
    act: function (i) {
      var a = B.dlg && B.dlg.actions[i];
      var vals = {}; [].slice.call(document.querySelectorAll(".qa-dlg input")).forEach(function (x) { vals[x.id] = x.value; });
      B.dlg = null; render();
      Object.keys(vals).forEach(function (id) { var x = document.createElement("input"); x.id = id; x.value = vals[id]; x.style.display = "none"; document.body.appendChild(x); setTimeout(function () { x.remove(); }, 0); });
      if (a && a[1]) a[1]();
    },
    toast: function (msg) { B.toast = msg; render(); clearTimeout(B.tt); B.tt = setTimeout(function () { B.toast = null; render(); }, 900); },
    collapse: function (k) { B.collapsed[k] = !B.collapsed[k]; render(); },
    cartDetail: function (gi, cat) { var g = cartGroups()[gi]; if (!g) return; B.cartDet = { brand: g.brand, core: g.core, category: cat }; B.page = 0; render(); },
    cartDel: function (opt) { removeFromCart(opt); },
    pg: function (n) { B.page += n; render(); },
    drawer: function (on) { B.drawer = !!on; render(); },
    save: async function () {
      B.drawer = false;
      B.loading = "Saving..."; render();
      await saveAndSign(); B.loading = null; render();
    },
    sw: function (k) { var key = "qapp." + k; ls(key, ls(key) === "0" ? "1" : "0"); render(); },
    notYet: function (what) { B.drawer = false; dialog("", e(what) + " is not in the simulator yet.", [["OK", null]]); },
    // Refresh: "Saving Order..." (syncData) -> "Fetching Products..." -> Home
    refresh: async function () {
      B.drawer = false; B.loading = "Saving Order..."; render();
      var ok = await syncCart("REFRESH");
      if (!ok && dirtyItems().length) { B.loading = null; dialog("", "Something went wrong", [["OK", null]]); return; }
      B.loading = "Fetching Products..."; render();
      var back = S.screen;
      await loadProducts(true);
      B.loading = null; go("home");
    },
    // scan button: no camera here, so type or paste the code the QR holds
    scan: function () {
      dialog("Scan QR Code", '<input id="qaScanIn" class="qa-input" placeholder="Product code (QR)">', [["Cancel", null], ["Open", function () {
        var v = ((document.getElementById("qaScanIn") || {}).value || "").trim();
        var p = S.products.filter(function (x) { return x.QRCode === v || x.QRCode2 === v || x.Option === v; })[0];
        if (!p) { dialog("Not Found", "QR Code not found", [["OK", null]]); return; }
        openDetail(p.Option);
      }]]);
    },
    // signature_page.dart Submit: offline -> "No Internet"; no strokes -> "No Signature Found"; must-buys -> MustBuy dialog
    submit: function () {
      if (!S.online) { dialog("No Internet Connection", "Please check your connection and try again.", [["OK", null]]); return; }
      if (!window.sigDrawn) { dialog("No Signature Found", "Make sure to digitally sign first.", [["OK", null]]); return; }
      var cvs = document.getElementById("sig"); B.sig = cvs ? cvs.toDataURL("image/png") : null;   // what ConfirmOrder sends
      var must = S.products.filter(function (p) { return (+p.MinQuantity || 0) > 0; });
      var bookedMust = must.filter(function (p) { var c = findCart(p.Option); return c && itemQty(c) > 0; });
      // the app's _isMustBuyMissing(): true when there are no must-buys OR none of them is booked -> confirms straight away
      if (!must.length || !bookedMust.length) { doConfirm(); return; }
      dialog("MustBuy", "You have some must-buy items missing in your booking.", [
        ["Do you want to bypass?", function () { doConfirm(); }],
        ["Book Must Buys", function () { if (window.qrep) qrep.open("mustBuy"); }]]);
    },
    logout: async function () {
      if (B.loggingOut) return;
      B.loggingOut = true; render();
      var t0 = performance.now(), code = S.session.RetailerCode;
      try {
        if (window.qhome && qhome.count() > 1) await qhome._logoutAll();   // several retailers: one Logout call each
        else await api("GET", "/api/Login/Logout?retailerCode=" + encodeURIComponent(code), null, "LOGOUT");
      }
      catch (err) {   // show the server's answer and stay on this screen, so the tester sees it
        B.loggingOut = false; render();
        logInfo("Logout FAILED after " + Math.round(performance.now() - t0) + " ms: " + errMsg(err));
        dialog("Alert", e(errMsg(err) || "Logout failed"), [["OK", null]]); return;
      }
      var on = S.online; S.online = false;          // the call is done - only the local clean-up is left
      try { await doLogout(true); } finally { S.online = on; }
      logInfo("Logout finished in " + Math.round(performance.now() - t0) + " ms");
      B.loggingOut = false;
    },
    feedback: function () { var u = cfg().FeedBackFormUrl; if (u) window.open(u, "_blank", "noopener"); },
    email: function () {
      var v = (document.getElementById("qaEmail") || {}).value || "";
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) { dialog("", "Please enter a valid email!", [["OK", null]]); return; }
      api("POST", "/api/Order/RequestEmail", { RetailerCode: S.session.RetailerCode, Email: v }, "EMAIL")
        .then(function () { dialog("Success", "Email Sent!", [["OK", null]]); })
        .catch(function () { dialog("Error", "Email Request Failed!", [["OK", null]]); });
    },
    // multi-retailer sheet actions
    mTyped: function (el) {
      var v = el.value.replace(/\D/g, "").slice(0, mode()); if (v !== el.value) el.value = v;
      var ri = +el.getAttribute("data-r"), r = B.mr[ri], p = prod(); r.vals[el.getAttribute("data-size")] = v;
      if (p) ls(prefKeyFor(r.code, p, el.getAttribute("data-size")), v);   // the app saves the ratio per retailer as it is typed
      var t = document.querySelector('.qa-mtot[data-r="' + ri + '"]'); if (t) t.textContent = mQty(r);
      if (v.length === mode()) {   // full: next size in this column, after the last size the next retailer's first size
        var all = [].slice.call(document.querySelectorAll(".qa-mi")).filter(function (x) { return !x.disabled; });
        all.sort(function (a, b) { return (+a.getAttribute("data-r") - +b.getAttribute("data-r")) || (+a.getAttribute("data-i") - +b.getAttribute("data-i")); });
        var next = all[all.indexOf(el) + 1];
        if (next) { next.focus(); next.select(); } else el.blur();
      }
    },
    mMonth: function (ri, m, d) {
      var r = B.mr && B.mr[ri], p = prod(); if (!r) return;
      if (d > 0 && p && p.Deactivated === true) return;
      if (d < 0 && !(r.months[m] > 0)) return;
      r.months[m] = (r.months[m] || 0) + d; render();
    },
    // multi sheet Remark: only the current retailer's remark, and "Ok" only keeps it (saved with Add to cart)
    mRemark: function () {
      var r = B.mr.filter(function (x) { return x.code === S.session.RetailerCode; })[0] || B.mr[0];
      dialog("Remark", '<input id="qaRemarkIn" class="qa-input" placeholder="Remark" value="' + e(r.remark) + '">', [["Ok", function () {
        r.remark = (document.getElementById("qaRemarkIn") || {}).value || "";
      }]]);
    },
    mAdd: function () {
      if (B.mr.every(function (r) { return mQty(r) === 0; })) {
        dialog("No order booked. Please make sure to increase the Sets value to > 0.", "Do you still want to continue?", [
          ["Yes", function () { writeMulti(true); B.sheet = false; B.mr = null; go("home"); }], ["No", null]]);
        return;
      }
      writeMulti(false); B.sheet = false; B.mr = null; go("home");
    },
    // shared with sim-home.js
    _nav: function (a) { return appNav(a); }, _drawer: function () { return drawerHtml(); }, _overlays: function () { return overlays(); },
    _dialog: function (t, b, a) { dialog(t, b, a); }, _tint: function (f, c, z) { return tint(f, c, z); },
    _int: function () { return { B: B, e: e, q: q, tint: tint, ICON: ICON, A: A, PRIMARY: PRIMARY, SUB: SUB, GREY: GREY, prod: prod, sizesOf: sizesOf, monthsOf: monthsOf,
      mode: mode, ls: ls, ratioOf: ratioOf, sum: sum, liveQty: liveQty, saveLine: saveLine, dialog: dialog, overlays: overlays, cartShell: cartShell, syncStrip: syncStrip,
      hd: hd, cfg: cfg, so: so, prefKey: prefKey, cartGroups: cartGroups }; },
    state: function () { return { screen: S.screen, sheet: B.sheet, multi: B.mr ? B.mr.map(function (r) { return { code: r.code, vals: r.vals, months: r.months, qty: mQty(r) }; }) : null, vals: B.vals, months: B.months, prefilled: B.prefilled || [], dialog: B.dlg && B.dlg.title, mode: mode() }; }
  };

  // OrderBloc.updateOrder: write the sheet into the cart line (qty 0 -> line deleted)
  // Open Portal: keep the exact pcs per month (window.opSetQ, sim-openportal.js) + the venue-style line for the cart
  function opSave() {
    var p = prod(); if (!p) return 0;
    var exact = {}, tot = 0;
    (B.opSecs || []).forEach(function (m) {
      var row = {}, t = 0;
      Object.keys(B.opv[m] || {}).forEach(function (k) { var n = ratioOf(B.opv[m][k]); row[k] = n; t += n; });
      if (t) { exact[m] = row; tot += t; }
    });
    if (window.opSetQ) opSetQ(p.Option, tot ? exact : null);
    saveLine(!!tot);
    return tot;
  }
  function saveLine(booked) {
    var p = prod(); if (!p) return;
    var ratios = {}, months = {};
    Object.keys(B.vals).forEach(function (k) { ratios[k] = ratioOf(B.vals[k]); });
    Object.keys(B.months).forEach(function (k) { months[k] = B.months[k] || 0; });
    var c = findCart(p.Option), qty = S.op && B.opv ? opTotal() : sum(ratios) * sum(months);
    if (c) {
      c.ratios = ratios; c.months = months; c.remark = B.remark; c.dirty = true; if (B.grade != null) c.rating = B.grade;
      if (qty === 0) { c.deleted = true; logInfo("Cart: " + p.Option + " set to 0 pcs - marked Deleted, sync will inform server"); }
    } else if (qty > 0) {
      S.cart.push({ guid: uuid(), option: p.Option, ratios: ratios, months: months, rating: B.grade || "", remark: B.remark, deleted: false, dirty: true });
    }
    saveCartLocal();
    if (booked) logInfo("Cart: " + p.Option + " saved (" + qty + " pcs) - syncs on the next cycle");
  }

  /* ---------------- an emptied cart ---------------- */
  // The app lets an emptied cart be saved, signed and submitted (0 pcs) - that is how the server hears that the options
  // were deleted. The simulator page stopped there with "Cart is empty".
  var prevSaveSign = window.saveAndSign, prevDoConfirm = window.doConfirm;
  window.saveAndSign = async function () {
    if (activeCart().length) return prevSaveSign.apply(this, arguments);
    if (dirtyItems().length && !(await syncCart("SAVE"))) { toast("Save failed - fix connection, lines stay queued locally", true); return; }
    go("sign");
  };
  window.doConfirm = async function () {
    if (S.op || activeCart().length) return prevDoConfirm.apply(this, arguments);
    if (!S.online) { toast("No Internet Connection", true); return; }
    setBusy(true);
    try {
      if (dirtyItems().length && !(await syncCart("FINAL-SAVE"))) { toast("Final save failed - order not confirmed", true); return; }
      var nm = document.getElementById("confName");
      var res = await api("POST", "/api/Order/ConfirmOrder", { RetailerCode: S.session.RetailerCode, SessionId: S.session.SessionId, DeviceTime: Date.now(),
        Name: (nm && nm.value.trim()) || S.session.RetailerCode, Signature: B.sig || null, MustBuySkipReason: null }, "CONFIRM");
      S.confirmedMsg = (res && res.Response) || "Order confirmed";
      logInfo("ORDER CONFIRMED - " + S.confirmedMsg + " (empty cart, 0 pcs)");
      S.screen = "done"; render();
    } catch (x) { logInfo("CONFIRM FAILED - " + errMsg(x)); toast(errMsg(x) || "Submit failed", true); }
    finally { setBusy(false); }
  };

  /* ---------------- hook into the simulator ---------------- */
  var prevRender = render;
  window.render = function () {
    if (!ui()) return prevRender.apply(this, arguments);
    if (S.screen === "done") S.screen = "submitted";            // the app does not log out by itself
    var html = null;
    if (S.screen === "rtbconf" && qr()) html = qr().vConf();
    else if (S.screen === "detail") html = vBooking();
    else if (S.screen === "cart") html = B.cartDet ? vCartDetail() : vCartTab();
    else if (S.screen === "sign") html = vSignature();
    else if (S.screen === "submitted") html = vSubmitted();
    if (html == null) return prevRender.apply(this, arguments);
    var el = document.getElementById("screen");
    var keep = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute("data-size");
    // keep the signature when the page redraws (busy spinner, dialogs)
    var old = document.getElementById("sig"), snap = S.screen === "sign" && old && window.sigDrawn ? old.toDataURL("image/png") : null;
    var fresh = S.screen === "sign" && !old;
    el.innerHTML = html + '<div id="toast"></div>';
    if (S.screen === "sign") {
      var cv = document.getElementById("sig"), pad = document.getElementById("qaPad");
      if (cv && pad) { cv.width = pad.clientWidth; cv.height = pad.clientHeight; }
      if (fresh) { window.sigDrawn = false; B.sig = null; }
      initSig();
      if (snap) { var im = new Image(); im.onload = function () { cv.getContext("2d").drawImage(im, 0, 0); }; im.src = snap; }
    }
    if (keep) { var k = el.querySelector('.qa-size input[data-size="' + keep.replace(/"/g, '\\"') + '"]'); if (k) k.focus(); }
  };
  var prevOpen = openDetail;
  window.openDetail = function (option) {
    var from = S.screen === "cart" && B.cartDet ? B.cartDet : null;
    prevOpen(option);
    B.from = from;
    if (ui() && S.screen === "detail") { B.cartDet = null; B.tab = 0; B.dlg = null; qapp.openSheet(); }
  };
  var prevShell = vShell;
  window.vShell = function (body, nav) {
    var h = prevShell(body, nav);
    if (!ui()) return h;
    var i = h.lastIndexOf('<div class="navbar">');
    return (i >= 0 ? h.slice(0, i) : h) + appNav(nav) + drawerHtml() + overlays();
  };
  var prevToast = toast;
  window.toast = function (msg, bad) {
    if (ui() && bad && S.screen === "sign") { dialog("Alert", e(msg), [["OK", null]]); return; }
    return prevToast.apply(this, arguments);
  };
  var prevSig = sigDataUrl;
  window.sigDataUrl = function () { return ui() && B.sig ? B.sig : prevSig(); };
  var prevGo = go;
  window.go = function (s) { if (s === "cart") { B.cartDet = null; B.drawer = false; } B.dlg = null; return prevGo(s); };

  var css = document.createElement("style");
  css.textContent =
    "@import url('https://fonts.googleapis.com/css2?family=Nunito+Sans:wght@400;500;600;700&family=Roboto:wght@400;500;600;700&display=swap');" +
    ".qa-page{position:relative;display:flex;flex-direction:column;height:100%;background:#fff;font-family:'Nunito Sans',sans-serif;color:#000}" +
    ".qa-bar{background:" + PRIMARY + ";display:flex;align-items:center;padding:34px 4px 8px;flex-shrink:0;box-shadow:0 2px 4px rgba(0,0,0,.25);min-height:40px}" +
    ".qa-iconbtn{background:none;border:0;width:48px;height:40px;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0}" +
    ".qa-title{color:#fff;font-weight:600;font-size:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.qa-title.c{flex:1;text-align:center}.qa-title.l{font-weight:400;padding-left:8px}" +
    ".qa-body{flex:1;overflow-y:auto}.qa-strip{height:50px;box-sizing:border-box;background:" + BG + ";padding:8px;display:flex;align-items:center;justify-content:space-between;font-family:Roboto,sans-serif;font-size:14px}" +
    ".qa-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;padding:10px 20px 20px}" +
    ".qa-tile{position:relative;aspect-ratio:2.5/3;border-radius:8px;overflow:hidden;box-shadow:0 2px 6px rgba(0,0,0,.35);border:1px solid transparent;cursor:pointer;background:#fff}.qa-tile.sel{border-color:" + PRIMARY + "}" +
    ".qa-tile img{width:100%;height:100%;object-fit:cover;display:block}.qa-tcap{position:absolute;left:0;right:0;bottom:0;background:" + PRIMARY + ";color:#fff;font-size:10px;text-align:center;padding:5px;line-height:1.25}" +
    ".qa-badge{position:absolute;top:0;right:0;display:flex;align-items:center;gap:5px;background:#000;color:#fff;padding:5px 10px;border-radius:0 10px 0 10px;font-weight:700;font-size:18px}" +
    ".qa-optrow{display:flex;align-items:center;gap:20px;padding:0 20px}.qa-optrow .o{color:" + PRIMARY + ";font-size:17px;max-width:35%;overflow-x:auto;white-space:nowrap}.qa-optrow .m{color:" + LINK + ";font-size:18px;font-weight:600}" +
    ".qa-round{width:35px;height:35px;border-radius:20px;border:0;background:" + SUB + ";box-shadow:0 2px 4px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;cursor:pointer}" +
    ".qa-ic{display:inline-block}.qa-tabs{padding:24px 15px 0}.qa-tabbar{height:45px;display:flex;border:.5px solid " + GREY + ";border-radius:25px;margin-bottom:15px;box-sizing:border-box}" +
    ".qa-tabbar button{flex:1;border:0;background:#fff;border-radius:25px;font:600 16px 'Nunito Sans',sans-serif;color:#9E9E9E;cursor:pointer}.qa-tabbar button.on{background:" + SUB + ";color:" + PRIMARY + ";box-shadow:0 1px 3px rgba(0,0,0,.3);margin:2px}" +
    ".qa-card{background:#fff;border-radius:15px;border:.2px solid " + GREY + ";box-shadow:0 2px 5px rgba(0,0,0,.2)}.qa-det{height:338px;overflow-y:auto;padding:20px;box-sizing:border-box}" +
    ".qa-drow{display:flex;padding:0 0 20px}.qa-drow .g,.qa-drow2 .g{width:50%;color:" + GREY + "}.qa-drow .v{width:50%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.qa-drow2{display:flex;justify-content:space-between;min-height:40px}" +
    ".qa-desc{margin:20px 15px 0;padding:20px 15px}.qa-desc .g{color:" + GREY + ";margin-bottom:16px}.qa-desc .v{font-size:16px}" +
    ".qa-fab{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);width:56px;height:56px;border-radius:16px;border:0;background:" + PRIMARY + ";box-shadow:0 3px 6px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;cursor:pointer;z-index:4}" +
    ".qa-scrim{position:absolute;inset:0;background:rgba(0,0,0,.54);z-index:10}" +
    ".qa-sheet{position:absolute;left:0;right:0;bottom:0;height:70%;background:#fff;border-radius:18px 18px 0 0;z-index:11;display:flex;flex-direction:column}" +
    ".qa-handle{width:32px;height:4px;border-radius:2px;background:#79747E;opacity:.4;margin:22px auto 10px;flex-shrink:0}.qa-sheet-in{position:relative;overflow-y:auto;overflow-x:hidden;padding:0 20px;flex:1}" +
    ".qa-remark{position:absolute;right:21px;top:-5px;width:40px;height:40px;border-radius:20px;border:0;background:" + SUB + ";box-shadow:0 2px 4px rgba(0,0,0,.3);padding:10px;cursor:pointer;z-index:2}.qa-remark img{width:100%;height:100%}" +
    ".qa-top{display:flex;gap:20px}.qa-simg{position:relative;width:120px;height:150px;border-radius:8px;overflow:hidden;box-shadow:0 2px 6px rgba(0,0,0,.35);flex-shrink:0}.qa-simg img{width:100%;height:100%;object-fit:cover}" +
    ".qa-core{position:absolute;left:0;bottom:0;background:" + PRIMARY + ";color:#fff;padding:5px 10px;border-radius:0 10px 0 10px;font-weight:500}" +
    ".qa-info{padding-top:15px;display:flex;flex-direction:column;gap:8px;min-width:0;flex:1;overflow:hidden;padding-right:44px}.qa-irow{display:flex;font-size:14px;white-space:nowrap}.qa-irow .g{width:54px;color:" + GREY + ";overflow:hidden;text-overflow:ellipsis;flex-shrink:0}" +
    ".qa-irow .pm{color:" + PRIMARY + ";font-weight:600;font-size:16px}.qa-related{display:flex;align-items:center;gap:5px;border:0;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);border-radius:4px;padding:5px 10px;color:" + PRIMARY + ";cursor:pointer;font:400 14px 'Nunito Sans'}" +
    ".qa-min{text-align:center;color:red;font-weight:500;margin:10px 0}" +
    ".qa-digits{display:flex;justify-content:space-around}.qa-digits button{border:0;border-radius:5px;padding:5px 10px;background:" + BG + ";color:" + PRIMARY + ";font:400 16px 'Nunito Sans';box-shadow:0 1px 3px rgba(0,0,0,.3);cursor:pointer}.qa-digits button.on{background:" + SUB + "}" +
    ".qa-sizes{display:flex;flex-wrap:wrap;justify-content:center;gap:0 10px;margin-top:20px}" +
    ".qa-size{position:relative;width:60px;height:56px;margin:5px 5px 29px;display:block}.qa-size input{width:100%;height:56px;box-sizing:border-box;border:1px solid #757575;border-radius:4px;text-align:left;padding:0 10px;font-size:16px;outline:none;background:#fff}" +
    ".qa-size input:focus{border:2px solid " + PRIMARY + "}.qa-size span{position:absolute;left:10px;top:18px;color:" + PRIMARY + ";font-size:16px;pointer-events:none;transition:all .15s;background:#fff;padding:0 2px}" +
    ".qa-size input:focus+span,.qa-size input:not(:placeholder-shown)+span{top:-8px;left:8px;font-size:12px}.qa-size input:focus::placeholder{color:#999}.qa-size input::placeholder{color:transparent}.qa-size input:focus::placeholder{color:#9e9e9e}" +
    ".qa-size.dis input{background:#9e9e9e;border-color:#9e9e9e}.qa-size.dis span{background:transparent}" +
    ".qa-months{margin-top:20px}.qa-mrow{display:flex;justify-content:space-around;align-items:center;margin:8px 0}.qa-mname{font:400 16px Roboto;color:" + PRIMARY + ";min-width:90px;text-align:right}" +
    ".qa-pill{display:flex;align-items:center;background:" + SUB + ";border-radius:25px;box-shadow:0 1px 3px rgba(0,0,0,.25)}.qa-pill button{border:0;background:none;width:48px;height:48px;cursor:pointer;display:flex;align-items:center;justify-content:center}" +
    ".qa-pill b{font-size:18px;font-weight:600;min-width:20px;text-align:center}" +
    ".qa-line{height:.5px;background:" + GREY + ";margin-top:25px}.qa-addrow{display:flex;align-items:center;margin-top:20px}.qa-tot{flex:2;display:flex;flex-direction:column;align-items:center}" +
    ".qa-tot span{font-weight:600;font-size:16px}.qa-tot b{font-size:25px;font-weight:700}.qa-add{flex:5;height:50px;border:0;border-radius:8px;background:" + PRIMARY + ";color:#fff;display:flex;align-items:center;justify-content:center;gap:12px;font:600 20px 'Nunito Sans';box-shadow:0 2px 4px rgba(0,0,0,.3);cursor:pointer;margin:4px}" +
    ".qa-add img{height:30px}" +
    ".qa-dlg{position:absolute;left:24px;right:24px;top:50%;transform:translateY(-50%);background:#fff;border-radius:28px;padding:24px 24px 16px;z-index:31;box-shadow:0 8px 24px rgba(0,0,0,.3)}" +
    ".qa-dt{font-size:22px;font-family:Roboto,sans-serif;color:#1d1b20;margin-bottom:14px}.qa-db{font-size:14px;color:#49454f;font-family:Roboto,sans-serif;line-height:1.45}" +
    ".qa-da{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:4px;margin-top:20px}.qa-da button{border:0;background:none;color:" + PRIMARY + ";font:500 14px Roboto;padding:10px 12px;border-radius:20px;cursor:pointer}" +
    ".qa-input{width:100%;box-sizing:border-box;border:1px solid #757575;border-radius:4px;height:48px;padding:0 12px;font-size:16px}" +
    ".qa-toast{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#000;color:#fff;border-radius:10px;padding:24px;z-index:40;display:flex;flex-direction:column;align-items:center;gap:12px;font:16px Roboto}" +
    ".qa-cartbar{background:" + PRIMARY + ";display:flex;align-items:center;padding:34px 20px 12px 10px;flex-shrink:0}" +
    ".qa-save{width:100px;height:30px;border:0;border-radius:5px;background:#fff;display:flex;align-items:center;justify-content:center;gap:10px;color:" + PRIMARY + ";font:400 16px 'Nunito Sans';cursor:pointer}.qa-save img{height:20px}" +
    ".qa-cartbody{background:#fff;font-family:'Nunito Sans',sans-serif}.qa-totals{font-size:16px}.qa-totals .l{color:" + PRIMARY + "}.qa-totals .g{color:" + GREY + "}.qa-sync{margin:0}" +
    ".qa-ctiles{padding:15px;display:flex;flex-direction:column;gap:10px}.qa-ctile{border-radius:10px;box-shadow:0 1px 3px rgba(0,0,0,.25);background:" + SUB + ";overflow:hidden}.qa-ctile.open{background:#fff}" +
    ".qa-chead{display:flex;align-items:center;padding:12px 16px;cursor:pointer}.qa-ctitle{color:" + PRIMARY + ";font-weight:700;font-size:18px;display:flex;align-items:center;gap:10px}.qa-ctile.open .qa-ctitle{font-style:italic}" +
    ".qa-coretag{font-style:normal;font-weight:500;font-size:14px;width:50px;text-align:center;border:1px solid grey;border-radius:5px;padding:2px 5px;background:#fff}.qa-ctile.open .qa-coretag{background:" + SUB + "}" +
    ".qa-csub{color:" + GREY + ";font-size:14px;white-space:pre}.qa-chev{transition:transform .2s;flex-shrink:0}.qa-ctile.open .qa-chev{transform:rotate(180deg)}" +
    ".qa-div{height:1.5px;background:#000;margin:0 16px}.qa-scroll{overflow-x:auto}" +
    ".qa-tbl{border-collapse:collapse;margin:0 auto;white-space:nowrap;font:400 13px Roboto,sans-serif}.qa-tbl th{font:600 14px 'Nunito Sans',sans-serif;height:56px;padding:0 18px;text-align:left}" +
    ".qa-tbl td{height:48px;padding:0 18px;border-top:1px solid #e0e0e0;cursor:pointer}.qa-tbl td.lk{color:" + LINK + "}.qa-tbl tr.tot td{color:" + PRIMARY + ";font-weight:600;cursor:default}" +
    ".qa-empty{display:flex;justify-content:center;padding-top:20px}.qa-empty img{height:450px;max-width:100%}" +
    ".qa-hline{font-weight:600;font-size:14px;padding:20px}.qa-paged{margin:0 8px;border-radius:4px}.qa-dtbl td{font:400 12px 'Nunito Sans'}.qa-opt{display:flex;align-items:center;gap:10px}" +
    ".qa-thumb{width:30px;height:30px;border-radius:25px;object-fit:cover;background:#eee}.qa-link{color:" + LINK + ";font-size:14px}.qa-del{text-align:center}" +
    ".qa-pager{display:flex;justify-content:flex-end;align-items:center;gap:6px;padding:8px 12px;font:12px Roboto;color:#555;border-top:1px solid #e0e0e0}.qa-pager button{border:0;background:none;font-size:20px;width:32px;cursor:pointer}.qa-pager button:disabled{color:#bbb}" +
    ".qa-drawer{position:absolute;left:0;top:0;bottom:0;width:75%;background:#fff;z-index:21;box-shadow:2px 0 8px rgba(0,0,0,.3);display:flex;flex-direction:column}" +
    ".qa-dhead{background:#224682;color:#fff;padding:44px 16px 16px;font-weight:700;font-size:18px;display:flex;flex-direction:column;gap:4px}.qa-dhead small{font-weight:400;font-size:13px;opacity:.85}" +
    ".qa-drawer>button{border:0;background:none;text-align:left;padding:14px 16px;font:600 16px 'Nunito Sans';color:" + PRIMARY + ";cursor:pointer;border-bottom:1px solid #eee}" +
    ".qa-signbody{flex:1;display:flex;flex-direction:column;padding:15px 20px 20px;min-height:0}.qa-pad{flex:1;border-radius:10px;overflow:hidden;min-height:0}.qa-pad canvas{width:100%;height:100%;display:block;touch-action:none}" +
    ".qa-signrow{display:flex;gap:10px;margin-top:20px}.qa-signrow button{flex:1;height:50px;border-radius:10px;font:600 14px 'Nunito Sans';cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.25)}" +
    ".qa-clear{background:#fff;border:1px solid " + PRIMARY + ";color:" + PRIMARY + "}.qa-submit{background:" + PRIMARY + ";border:1px solid " + PRIMARY + ";color:#fff}" +
    ".qa-loading{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#fff;border-radius:10px;padding:20px 28px;z-index:31;display:flex;align-items:center;gap:14px;font:600 15px 'Nunito Sans'}" +
    ".qa-spin{width:22px;height:22px;border:3px solid #ddd;border-top-color:" + PRIMARY + ";border-radius:50%;animation:qas 1s linear infinite;display:inline-block}.qa-spin.w{border-color:rgba(255,255,255,.4);border-top-color:#fff}@keyframes qas{to{transform:rotate(360deg)}}" +
    ".qa-done{justify-content:center;align-items:center;padding:20px;box-sizing:border-box;text-align:center}.qa-tickimg{width:120px;height:120px}" +
    ".qa-donetxt{font-weight:600;font-size:26px;color:" + PRIMARY + ";margin-top:20px}.qa-fb{margin-top:30px;width:150px;padding:15px 0;border:0;border-radius:10px;background:" + PRIMARY + ";color:#fff;font:600 18px 'Nunito Sans';cursor:pointer}" +
    ".qa-logout{margin-top:40px;width:206px;height:50px;border:0;border-radius:8px;background:" + PRIMARY + ";color:#fff;font:600 18px 'Nunito Sans';box-shadow:0 2px 4px rgba(0,0,0,.3);cursor:pointer;display:flex;align-items:center;justify-content:center}" +
    ".qa-msg{margin-top:18px;font-size:11px;color:#9aa0b8}.qa-email{margin-top:30px;padding:16px;width:100%;box-sizing:border-box;display:flex;flex-direction:column;gap:10px;text-align:left}" +
    ".qa-nav{height:70px;align-items:center;justify-content:space-between;padding:0 18px 10px;border-top:0;border-radius:20px;box-shadow:0 -2px 20px rgba(0,0,0,.05)}" +
    ".qa-nb{flex:0 0 auto;padding:10px!important;display:flex}.qa-scan{width:56px;height:56px;border-radius:30px;background:" + PRIMARY + ";padding:14px;box-sizing:border-box;cursor:pointer;margin-top:-6px}.qa-scan img{width:100%;height:100%}" +
    ".qa-dline{height:1px;background:rgba(255,255,255,.2);margin:0 24px 0 0}.qa-drawer{background:linear-gradient(#224682,#031428)!important;padding:0 0 20px 24px;box-sizing:border-box;width:74%!important}" +
    ".qa-dhead{background:none!important;padding:52px 0 18px!important;font-weight:400!important;font-size:20px!important}.qa-dhead small{font-size:16px!important}" +
    ".qa-drawer>button{display:flex;align-items:center;gap:30px;color:#fff!important;font:400 16px Roboto!important;border:0!important;padding:16px 0!important;background:none}" +
    ".qa-drawer>button img{width:26px;height:26px;object-fit:contain;filter:brightness(0) invert(1)}" +
    ".qa-dsw{display:flex;align-items:center;justify-content:space-between;color:#fff;font:400 16px Roboto;padding:10px 24px 10px 0}" +
    ".qa-sw{width:42px;height:26px;border-radius:13px;border:0;background:#787880;position:relative;cursor:pointer}.qa-sw.on{background:#34C759}" +
    ".qa-sw:after{content:'';position:absolute;top:2px;left:2px;width:22px;height:22px;border-radius:50%;background:#fff;transition:left .15s}.qa-sw.on:after{left:18px}" +
    ".qa-drawer>button.qa-dlogout{font:400 11px Roboto!important;color:#9fb3d1!important;padding:6px 0!important;gap:0}.qa-dver{color:#ddd;font:13px Roboto;padding-top:6px}" +
    ".qa-fill td{height:48px;cursor:default}.qa-fab{border-radius:50%!important}" +
    ".qa-email input{height:44px;border:1px solid #757575;border-radius:4px;padding:0 10px}.qa-email button{height:44px;border:0;border-radius:8px;background:" + PRIMARY + ";color:#fff;font:600 15px 'Nunito Sans'}" +
    ".qa-msheet .qa-sheet-in{padding:0 15px}.qa-mtop{display:flex;justify-content:space-around;align-items:center;margin:4px 0 20px}" +
    ".qop-secs{margin:14px -16px 0}.qop-sec{border-top:1px solid #e3e6ee}.qop-head{display:flex;align-items:center;gap:6px;padding:12px 16px;border-bottom:1.5px solid " + PRIMARY + ";cursor:pointer}" +
    ".qop-m{font:italic 600 16px 'Nunito Sans';color:" + PRIMARY + "}.qop-ok .qa-ic,.qop-ok svg{width:16px;height:16px}.qop-ok{display:inline-flex;color:#22a05b}" +
    ".qop-chev svg{transition:transform .15s}.qop-chev.up svg{transform:rotate(180deg)}" +
    ".qop-body{padding:12px 16px 4px}.qop-digits{display:flex;gap:14px;align-items:center;margin-bottom:12px}" +
    ".qop-digits button{border:0;border-radius:5px;padding:5px 10px;background:" + BG + ";color:" + PRIMARY + ";font:400 14px 'Nunito Sans';box-shadow:0 1px 3px rgba(0,0,0,.25);cursor:pointer}" +
    ".qop-digits button.on{background:" + SUB + "}.qop-digits .qop-del{margin-left:auto;background:none;box-shadow:none;color:#e5484d;font-size:13px}" +
    ".qop-sizes{display:grid;grid-template-columns:repeat(4,1fr);gap:16px 12px}.qop-size{position:relative;display:block}" +
    ".qop-size i{position:absolute;top:-9px;left:6px;font:normal 11px 'Nunito Sans';color:#6b7280;background:#fff;padding:0 2px}" +
    ".qa-sizes.qop-sizes .qop-size input,.qa-sizes.qop-sizes .qop-size input:not(:placeholder-shown){width:100%;height:46px;border:1px solid #c9cfdb!important;border-radius:6px;text-align:center;font:400 15px 'Nunito Sans';color:#111!important;background:#fff!important;box-shadow:none!important;padding:0}" +
    ".qa-sizes.qop-sizes .qop-size input:focus{border-color:#4E5F7E!important;outline:0}" +
    ".qop-size input::placeholder{color:#6b7280}.qop-size span{display:none}" +
    ".qop-foot{position:sticky;bottom:0;background:#fff;display:flex;align-items:center;gap:14px;padding:14px 0 18px;border-top:1px solid #eef0f4;margin-top:14px}" +
    ".qop-tot{display:flex;flex-direction:column;line-height:1.1}.qop-tot span{font:400 13px 'Nunito Sans';color:#333}.qop-tot b{font:700 20px 'Nunito Sans'}" +
    ".qop-add{flex:1;justify-content:center}.qop-badge2{background:#1f1f1f}" +
    ".qa-mtop button#qaDouble,.qa-mtop button#qaTriple{border:0;border-radius:5px;padding:5px 10px;background:" + BG + ";color:" + PRIMARY + ";font:400 16px 'Nunito Sans';box-shadow:0 1px 3px rgba(0,0,0,.3);cursor:pointer}.qa-mtop button.on{background:" + SUB + "}" +
    ".qa-mcore{background:" + PRIMARY + ";color:#fff;padding:5px 10px;border-radius:0 10px 0 10px;font:500 14px 'Nunito Sans'}" +
    ".qa-mrem{width:40px;height:40px;border-radius:20px;border:0;background:" + SUB + ";box-shadow:0 2px 4px rgba(0,0,0,.3);padding:10px;cursor:pointer}.qa-mrem img{width:100%;height:100%}" +
    ".qa-mt{width:100%;border-collapse:collapse;table-layout:fixed}.qa-mt td,.qa-mt th{border:1px solid #e0e0e0;height:40px;text-align:center;padding:0}" +
    ".qa-mt th{font:400 12px 'Nunito Sans';color:#000}.qa-mt th small{display:block;font-size:8px}.qa-mt .h{background:#EBEBEB;font:700 12px 'Open Sans',sans-serif;color:#565656;width:20%}.qa-mt .h.p{color:" + PRIMARY + "}" +
    ".qa-mt td.dis{background:#9e9e9e}.qa-mi{width:100%;height:40px;border:0;background:transparent;text-align:center;font-size:16px;outline:none;padding:0}.qa-mi:focus{background:#f1f1fd}" +
    ".qa-mtot{font:600 16px 'Nunito Sans'}.qa-mmonths{margin-top:10px}.qa-mmrow{display:flex;align-items:center;gap:4px;margin-bottom:6px}" +
    ".qa-mchip{width:40px;flex:none;padding:8px 2px;box-sizing:border-box;text-align:center;border-radius:15px;background:" + SUBW + ";font:700 12px 'Open Sans',sans-serif;color:#565656;box-shadow:0 1px 3px rgba(0,0,0,.25)}" +
    ".qa-mbox{flex:1;display:flex;flex-direction:column;align-items:center;border-radius:25px;background:" + SUB + ";box-shadow:0 1px 3px rgba(0,0,0,.25);min-width:0}" +
    ".qa-mbox button{border:0;background:none;padding:8px;cursor:pointer}.qa-mbox b{font:600 18px 'Nunito Sans'}" +
    ".qa-madd{display:flex;align-items:center;justify-content:center;gap:12px;width:70%;height:50px;margin:0 auto;border:0;border-radius:8px;background:" + PRIMARY + ";color:#fff;font:600 20px 'Nunito Sans';box-shadow:0 2px 4px rgba(0,0,0,.3);cursor:pointer}.qa-madd img{height:30px}";
  document.head.appendChild(css);

  if (["detail", "cart", "sign", "done"].indexOf(S.screen) >= 0) render();
})();
