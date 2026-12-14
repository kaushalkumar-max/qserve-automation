/* QServe app "Reports" tab, rebuilt inside the App Simulator.
 *
 * Copied screen by screen from the app source (qart_qvenue 8.09.029):
 *   lib/view/reports/report_tab.dart          - the list of reports
 *   lib/view/reports/single_report_page.dart  - one report (cards + tables)
 *   lib/view/reports/detailed_report.dart     - option-level page (tap a row)
 *   lib/view/reports/detailed_size_report.dart
 *   lib/bloc/reports/report_categories.dart   - every number
 *   lib/features/qps/*                        - QPS report
 * Every report is worked out from the cart + product list, as on the phone.
 * Only QPS asks the server (/api/product/getqps), as the app does.
 *
 * This file runs INSIDE the simulator page (same origin). The dashboard adds it
 * with a <script> tag; it patches the simulator's render()/vShell() to add the
 * Reports tab. Tests use window.qrep.* (open, data, list, text).
 */
(function () {
  if (window.__qrep) return;
  if (typeof S === "undefined" || typeof render !== "function") return;
  window.__qrep = true;

  var A = "/app-assets/";
  var PRIMARY = "#435972", SUB = "#E6E6FD", LINK = "#154CFF", GREY = "#6F6B6B";
  var R = { view: "list", type: null, det: null, page: 0, collapsed: {}, qps: null, qpsErr: null, qpsBusy: false, sel: {}, sheet: null };

  /* ---------- config, same reads as QVenueHelper.configData ---------- */
  function cfg() { return (S.session && S.session.Config) || {}; }
  function so() { return cfg().AppSummaryOptions || {}; }
  function hd(k, d) { var h = cfg().CustomHeaders || {}; return h[k] != null && h[k] !== "" ? String(h[k]) : d; }
  function rtype() { var t = S.session && +S.session.RetailerType; return t === 2 ? "rating" : t === 6 ? "RTB" : "booking"; }
  function booking() { return rtype() === "booking"; }
  function qtyCols() { return rtype() === "booking" || rtype() === "RTB"; }
  function pack() { return so().Pack_Based_Buying === true; }
  function ratingsCfg() { return cfg().ConfigRatings || []; }
  function str(v) { return v == null ? "" : String(v); }
  function e(v) { return esc(str(v)); }
  // Dart prints doubles as 20.0, 1234.5
  function dnum(x) { x = +x || 0; return Number.isInteger(x) ? x + ".0" : String(x); }
  function opt(v) { return v == null ? "-" : dnum(v); }
  function growth(amount, ly) { return !ly ? "-" : ((amount - ly) / ly * 100).toFixed(2); }
  function totalText(t) { t = Math.trunc(t); return t === 0 ? "" : String(t); }

  var F = { brand: "Brand", category: "Category", subCategory: "SubCategory", collection: "Collection",
    gender: "Gender", fit: "Fit", color: "Color", mood: "Mood", fabric: "Fabric" };
  function pv(p, f) {
    if (f === "mrp") return p.MRP == null ? "" : String(p.MRP);
    if (f === "wsp") return p.WSP == null ? "" : String(p.WSP);
    return str(p[F[f]]);
  }

  /* ---------- orders = active cart lines (OrderBloc.getAllOrders) ---------- */
  function orders() {
    return activeCart().map(function (c) {
      var sr = 0, ss = 0, k;
      for (k in c.ratios) sr += (+c.ratios[k] || 0);
      for (k in c.months) ss += (+c.months[k] || 0);
      var q = itemQty(c);
      return { option: c.option, p: S.prodByOption[c.option] || null, qty: q, net: q,
        ratios: c.ratios || {}, months: c.months || {}, sizesRatio: sr, sets: ss, rating: c.rating || null };
    });
  }
  function orderMap() { var m = {}; orders().forEach(function (o) { m[o.option] = o; }); return m; }

  /* group like the IReports classes: key -> rows matched on fields */
  function group(skip, keyOf, fields, add) {
    var out = [], idx = {}, rt = rtype();
    orders().forEach(function (o) {
      var p = o.p;
      if (!p || skip(p)) return;
      var key = keyOf(p);
      var rep = idx[key];
      if (!rep) { rep = idx[key] = { key: key, rows: [], ri: {} }; out.push(rep); }
      var rk = fields.map(function (f) { return pv(p, f); }).join("\u0001");
      var row = rep.ri[rk];
      if (!row) {
        row = rep.ri[rk] = { option: 0, qty: 0, net: 0, amount: 0, ratings: {}, brand: str(p.Brand), category: str(p.Category) };
        fields.forEach(function (f) { row[f] = pv(p, f); });
        rep.rows.push(row);
      }
      row.option++;
      row.qty += add ? add(o, row) : o.qty;
      row.net += o.net;
      if (rt === "rating" && o.rating) row.ratings[o.rating] = (row.ratings[o.rating] || 0) + 1;
    });
    return out;
  }
  var notCore = function (p) { return p.IsCore === true; };

  function offerMonthReport() {
    var out = [], idx = {};
    orders().forEach(function (o) {
      var p = o.p;
      if (!p || p.IsCore === true) return;
      Object.keys(o.months).forEach(function (m) {
        var sets = +o.months[m] || 0;
        if (sets <= 0) return;
        var rep = idx[m];
        if (!rep) { rep = idx[m] = { key: m, rows: [], ri: {} }; out.push(rep); }
        var rk = str(p.Brand) + "\u0001" + str(p.Category);
        var row = rep.ri[rk];
        if (!row) { row = rep.ri[rk] = { option: 0, qty: 0, net: 0, amount: 0, ratings: {}, brand: str(p.Brand), category: str(p.Category) }; rep.rows.push(row); }
        row.option++;
        row.qty += Math.trunc(o.sizesRatio * sets);
        row.net += o.net;
      });
    });
    return out;
  }

  function sizeReport(withFit) {
    var out = [], idx = {};
    orders().forEach(function (o) {
      var p = o.p;
      if (!p || o.sets === 0) return;
      var key = str(p.Brand) + "|" + str(p.Category) + (withFit ? "|" + str(p.Fit) : "");
      var rep = idx[key];
      if (!rep) { rep = idx[key] = { key: key, rows: [], ri: {}, brand: str(p.Brand), category: str(p.Category), fit: str(p.Fit) }; out.push(rep); }
      Object.keys(o.ratios).forEach(function (s) {
        var ratio = +o.ratios[s] || 0;
        if (ratio <= 0) return;
        var row = rep.ri[s];
        if (!row) { row = rep.ri[s] = { option: 0, qty: 0, net: 0, amount: 0, ratings: {}, size: s, brand: str(p.Brand), category: str(p.Category) }; rep.rows.push(row); }
        row.option++;
        row.qty += ratio * o.sets;
      });
    });
    return out;
  }

  function targetFor(brand, category) {
    var t = (S.session && S.session.Targets) || [];
    for (var i = 0; i < t.length; i++) {
      if (t[i].Brand === brand && (category == null || t[i].Category === category)) return t[i];
    }
    return null;
  }
  function nonZero(t) { return t && ((+t.TargetQuantity || 0) !== 0 || (+t.TargetValue || 0) !== 0); }
  function liveProducts() { return S.products.filter(function (p) { return p.Brand != null && p.IsCore !== true && p.Deactivated !== true; }); }

  // TargetVsAchievementReport (also used for Booking vs Capping)
  function targetReport() {
    var agg = {};
    orders().forEach(function (o) {
      var p = o.p;
      if (!p || p.IsCore === true) return;
      var k = str(p.Brand) + "|" + str(p.Category);
      var a = agg[k] || (agg[k] = { option: 0, qty: 0, net: 0, amount: 0 });
      a.option++; a.qty += o.qty; a.net += o.net; a.amount += (+p.MRP || 0) * o.qty;
    });
    var pairs = [], seen = {};
    liveProducts().forEach(function (p) {
      if (p.Category == null) return;
      var k = p.Brand + "|" + p.Category;
      if (!seen[k]) { seen[k] = 1; pairs.push(k); }
    });
    var out = [], idx = {};
    pairs.forEach(function (k) {
      var sp = k.split("|"), t = targetFor(sp[0], sp[1]);
      if (!nonZero(t)) return;
      var b = agg[k] || { option: 0, qty: 0, net: 0, amount: 0 };
      var rep = idx[sp[0]];
      if (!rep) { rep = idx[sp[0]] = { key: sp[0], rows: [] }; out.push(rep); }
      rep.rows.push(targetRow(b, t, sp[0], sp[1]));
    });
    return out;
  }
  function targetRow(b, t, brand, category) {
    return { option: b.option, qty: b.qty, net: Math.trunc(b.net), amount: b.amount, ratings: {},
      targetQty: t.TargetQuantity == null ? 0 : +t.TargetQuantity, targetValue: t.TargetValue == null ? 0 : +t.TargetValue,
      ly: t.LYSalesQuantity, lyv: t.LYSalesValue, ltly: t.LTLYSalesQuantity, ltlyv: t.LTLYSalesValue,
      brand: brand, category: category };
  }
  // TargetVsAchievementBrandReport
  function targetBrandReport() {
    var brands = [], seen = {}, tmap = {};
    liveProducts().forEach(function (p) { if (!seen[p.Brand]) { seen[p.Brand] = 1; brands.push(p.Brand); } });
    brands.forEach(function (b) { var t = targetFor(b); if (nonZero(t)) tmap[b] = t; });
    var agg = {};
    orders().forEach(function (o) {
      var p = o.p;
      if (!p || p.IsCore === true || !tmap[p.Brand]) return;
      var a = agg[p.Brand] || (agg[p.Brand] = { option: 0, qty: 0, net: 0, amount: 0 });
      a.option++; a.qty += o.qty; a.net += o.net; a.amount += (+p.MRP || 0) * o.qty;
    });
    return Object.keys(tmap).map(function (b) {
      return { key: b, rows: [targetRow(agg[b] || { option: 0, qty: 0, net: 0, amount: 0 }, tmap[b], b, null)] };
    });
  }

  /* ---------- the report list, in the app's order (report_tab.dart) ---------- */
  function TYPES() {
    var o = so(), bk = booking();
    var tBrand = cfg().ShowTargetReportAt === "Brand";
    var list = [
      o.Core_Product_Summary === true && { id: "core", name: "Core Products Report", icon: "core", on: true,
        build: function () { return group(function (p) { return p.IsCore !== true; }, function (p) { return str(p.Brand); }, ["category"]); },
        cols: [hd("Category", "Category")], det: ["Category"] },
      { id: "brand", name: hd("Brand", "Brand") + " Report", icon: "brand_report", on: o.Brand_Summary === true,
        build: function () { return group(notCore, function (p) { return str(p.Brand); }, ["category"]); },
        cols: [hd("Category", "Category")], det: [hd("Category", "Category")] },
      { id: tBrand ? "targetBrand" : "target", name: "Target vs Booking Report", icon: "reports", on: o.ShouldShowTargetVsAchievement === true && bk,
        build: tBrand ? targetBrandReport : targetReport, cols: ["Amount", "Target QTY", "Target Value"], det: [hd("Category", "Category")] },
      { id: "bvc", name: "Booking vs Capping Report", icon: "reports", on: o.Booking_Capping_Summary === true && bk,
        build: targetReport, cols: ["Amount", "Target QTY", "Target Value"], det: [hd("Category", "Category")] },
      { id: "subCategory", name: hd("SubCategory", "SubCategory") + " Report", icon: "sub_category", on: o.Subcategory_Summary === true,
        build: function () { return group(notCore, function (p) { return str(p.Category); }, ["brand", "subCategory"]); },
        cols: [hd("Brand", "Brand"), hd("SubCategory", "Sub Category")], det: [hd("SubCategory", "Sub Category")] },
      { id: "collection", name: hd("Collection", "Collection") + " Report", icon: "collection_report", on: o.Collection_Summary === true,
        build: function () { return group(notCore, function (p) { return str(p.Category); }, ["brand", "collection"]); },
        cols: [hd("Brand", "Brand"), hd("Collection", "Collection")], det: [hd("Collection", "Collection")] },
      bk && { id: "offerMonth", name: hd("OfferMonth", "OfferMonth") + " Report", icon: "offer_month", on: o.Offer_Month_Summary === true,
        build: offerMonthReport, cols: [hd("Brand", "Brand"), hd("Category", "Category")], det: [hd("OfferMonth", "Offer Month")] },
      { id: "gender", name: hd("Gender", "Gender") + " Report", icon: "gender_report", on: o.Gender_Summary === true,
        build: function () { return group(notCore, function (p) { return str(p.Gender); }, ["brand", "category"]); },
        cols: [hd("Brand", "Brand"), hd("Category", "Category")], det: [hd("Gender", "Gender")] },
      { id: "fit", name: hd("Fit", "Fit") + " Report", icon: "fit_report", on: o.Fit_Summary === true,
        build: function () { return group(notCore, function (p) { return str(p.Category); }, ["brand", "fit"]); },
        cols: [hd("Brand", "Brand"), hd("Fit", "Fit")], det: [hd("Fit", "Fit")] },
      { id: "color", name: hd("Color", "Color") + " Report", icon: "reports", on: o.Color_Summary === true,
        build: function () { return group(notCore, function (p) { return str(p.Category); }, ["brand", "color"]); },
        cols: [hd("Brand", "Brand"), hd("Color", "Color")], det: [hd("Color", "Color")] },
      { id: "mrp", name: hd("MRP", "MRP") + " Report", icon: "reports", on: o.MRP_Wise_Summary === true,
        build: function () { return group(notCore, function (p) { return str(p.Brand); }, ["mrp", "category"]); },
        cols: [hd("Category", "Category")] },
      o.WSP_Wise_Summary === true && { id: "wsp", name: "WSP Wise Report", icon: "reports", on: true,
        build: function () { return group(notCore, function (p) { return str(p.Brand); }, ["category", "mrp"], function (oo, row) { if (row.wsp == null) row.wsp = pv(oo.p, "wsp"); return oo.qty; }); },
        cols: [hd("Category", "Category")] },
      bk && { id: "sizeCat", name: "Size Wise Report At Category", icon: "reports", on: o.Size_Wise_Summary_At_Category === true,
        build: function () { return sizeReport(false); }, cols: ["Size"], det: ["Size"] },
      o.Size_Wise_Summary_At_Fit === true && bk && { id: "sizeFit", name: "Size Wise Report At Fit", icon: "reports", on: true,
        build: function () { return sizeReport(true); }, cols: ["Size"], det: ["Size"] },
      { id: "mood", name: hd("Mood", "Mood"), icon: "reports", on: o.Mood === true,
        build: function () { return group(notCore, function (p) { return str(p.Category); }, ["brand", "mood"]); },
        cols: [hd("Brand", "Brand"), hd("Mood", "Mood")], det: [hd("Mood", "Mood")] },
      { id: "mustBuy", name: "Must Buys", icon: "reports", on: o.Must_Buys === true && bk, direct: true },
      { id: "fabric", name: hd("Fabric", "Fabric"), icon: "reports", on: o.Fabric === true,
        build: function () { return group(notCore, function (p) { return str(p.Category); }, ["brand", "fabric"]); },
        cols: [hd("Brand", "Brand"), hd("Fabric", "Fabric")], det: [hd("Fabric", "Fabric")] },
      { id: "adShoot", name: hd("AdShoot", "AdShoot"), icon: "reports", on: o.Adshoot === true, direct: true },
      { id: "recommended", name: "Recommended", icon: "reports", on: o.Recommended === true && bk, direct: true },
      { id: "qps", name: "QPS Report", icon: "reports", on: o.QPS_Summary === true }
    ];
    return list.filter(function (t) { return t && t.on; });
  }
  function typeById(id) { return TYPES().filter(function (t) { return t.id === id; })[0] || null; }

  /* ---------- option-level lists (Detailed* classes) ---------- */
  function detailRows(d) {
    var om = orderMap(), out = [];
    var id = d.type.id;
    if (id === "mustBuy" || id === "recommended" || id === "adShoot") {
      S.products.forEach(function (p) {
        var pick = id === "mustBuy" ? (+p.MinQuantity || 0) > 0 : id === "recommended" ? p.Promoted === true : p.AdShoot === true;
        if (!pick) return;
        var o = om[p.Option];
        if (id === "adShoot" && !o) return;
        out.push(drow(p, o ? o.qty : 0, o));
      });
      return out;
    }
    if (id === "sizeCat" || id === "sizeFit") {
      orders().forEach(function (o) {
        var p = o.p;
        if (!p || o.sets === 0 || p.Brand !== d.brand || p.Category !== d.category) return;
        if (id === "sizeFit" && str(p.Fit).trim().toLowerCase() !== str(d.fit).trim().toLowerCase()) return;
        Object.keys(o.ratios).forEach(function (s) {
          if (s.trim().toLowerCase() === str(d.size).trim().toLowerCase() && (+o.ratios[s] || 0) > 0) {
            var r = drow(p, (+o.ratios[s]) * o.sets, o); r.size = d.size; out.push(r);
          }
        });
      });
      return out;
    }
    if (id === "offerMonth") {
      orders().forEach(function (o) {
        var p = o.p;
        if (!p || p.Brand !== d.brand || p.Category !== d.category) return;
        var sets = +o.months[d.key] || 0;
        if (sets > 0) { var r = drow(p, Math.trunc(o.sizesRatio * sets), o); r.offerMonth = d.key; out.push(r); }
      });
      return out;
    }
    S.products.forEach(function (p) {
      var o = om[p.Option];
      if (!o || p.Brand !== d.brand) return;
      var ok;
      switch (id) {
        case "brand": case "target": case "bvc": ok = p.Category === d.category; break;
        case "core": ok = p.Category === d.category && p.IsCore === true; break;
        case "targetBrand": ok = true; break;
        case "gender": ok = p.Category === d.category && str(p.Gender) === d.key; break;
        default: ok = p.Category === d.category && pv(p, id) === d.value;
      }
      if (ok) out.push(drow(p, o.qty, o));
    });
    return out;
  }
  function drow(p, qty, o) {
    return { option: p.Option, qty: qty, net: o ? o.net : 0, rating: o && o.rating, p: p,
      category: str(p.Category), subCategory: str(p.SubCategory), fit: str(p.Fit), collection: str(p.Collection),
      style: str(p.Name), color: str(p.Color), mood: str(p.Mood), fabric: str(p.Fabric), gender: str(p.Gender),
      mrp: p.MRP };
  }

  /* ---------- screens ---------- */
  function appbar(title) {
    return '<div class="qr-bar"><button class="qr-back" onclick="qrep.back()" aria-label="Back">' +
      '<svg viewBox="0 0 24 24" width="24" height="24"><path fill="#fff" d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg></button>' +
      '<div class="qr-title">' + e(title) + '</div><span style="width:40px"></span></div>';
  }
  function noData() { return '<div class="qr-nodata"><img src="' + A + 'no_data.png" alt="No data"></div>'; }

  function vList() {
    var items = TYPES().map(function (t) {
      return '<div class="qr-item" data-report="' + e(t.id) + '" onclick="qrep.open(\'' + t.id + '\')">' +
        '<img class="qr-ic" src="' + A + t.icon + '.svg" alt=""><span class="qr-name">' + e(t.name) + '</span>' +
        '<img class="qr-arrow" src="' + A + 'right_arrow.svg" alt=""></div>';
    }).join("");
    return '<div class="qr-list">' + (items || noData()) + '</div>';
  }

  function th(text, extra) { return '<th' + (extra || "") + '>' + e(text) + '</th>'; }
  function td(text, cls, click) {
    return '<td' + (cls ? ' class="' + cls + '"' : "") + (click ? ' onclick="' + click + '"' : "") + '>' + e(text) + '</td>';
  }

  function bookingTable(t, rep, ri) {
    var id = t.id, cols = t.cols, rows = rep.rows;
    var tgt = id === "target" || id === "targetBrand", bvc = id === "bvc";
    var hasLy = rows.some(function (r) { return (+r.ly || 0) !== 0; }), hasLyv = rows.some(function (r) { return (+r.lyv || 0) !== 0; });
    var hasLt = rows.some(function (r) { return (+r.ltly || 0) !== 0; }), hasLtv = rows.some(function (r) { return (+r.ltlyv || 0) !== 0; });
    var h = [];
    if (!bvc && !tgt) cols.forEach(function (c) { h.push(th(c)); });
    if (bvc || id === "target") h.push(th(hd("Category", "Category")));
    if (id === "targetBrand") h.push(th(hd("Brand", "Brand")));
    if (id !== "mrp" && id !== "wsp") h.push(th(hd("Option", "Option")));
    if (id === "mrp" || id === "wsp") h.push(th(hd("MRP", "MRP")));
    if (qtyCols()) {
      if (id === "wsp") h.push(th("WSP"));
      h.push(th("Qty"));
      if (pack()) h.push(th("Net Qty"));
      if (tgt) {
        cols.forEach(function (c) { h.push(th(c, ' class="rb"')); });
        if (hasLy) h.push(th("LY QTY", ' class="rb"'));
        if (hasLyv) h.push(th("LY Value", ' class="rb"'));
        if (hasLt) h.push(th("LTLY QTY", ' class="rb"'));
        if (hasLtv) h.push(th("LTLY Value", ' class="rb"'));
        if (hasLyv) h.push(th("Growth %", ' class="rb"'));
      }
      if (bvc) { h.push(th("Amount")); h.push(th("Capping Qty")); h.push(th("Capping Amt")); }
    }
    var body = rows.map(function (r, i) {
      var tap = id === "mrp" || id === "wsp" ? null : "qrep.row(" + ri + "," + i + ")";
      var c = [];
      if (["subCategory", "collection", "offerMonth", "gender", "targetBrand", "mbq", "fit", "color", "mood", "fabric"].indexOf(id) >= 0) c.push(r.brand);
      if (["brand", "core", "offerMonth", "target", "bvc", "wsp", "gender", "mbq", "mrp"].indexOf(id) >= 0) c.push(r.category);
      if (id === "sizeCat" || id === "sizeFit") c.push(r.size);
      if (id === "fit") c.push(r.fit);
      if (id === "color") c.push(r.color);
      if (id === "subCategory") c.push(r.subCategory);
      if (id === "collection") c.push(r.collection);
      if (id === "mood") c.push(r.mood);
      if (id === "fabric") c.push(r.fabric);
      if (id !== "mrp" && id !== "wsp") c.push(String(r.option));
      if (id === "mrp" || id === "wsp") c.push(r.mrp === "" || isNaN(parseFloat(r.mrp)) ? "null" : String(Math.trunc(parseFloat(r.mrp))));
      if (id === "wsp") c.push(r.wsp);
      if (qtyCols()) {
        c.push(String(r.qty));
        if (pack()) c.push(String(r.net));
        if (tgt || bvc) c.push(dnum(r.amount));
        if (tgt) {
          c.push(opt(r.targetQty)); c.push(opt(r.targetValue));
          if (hasLy) c.push(opt(r.ly));
          if (hasLyv) c.push(opt(r.lyv));
          if (hasLt) c.push(opt(r.ltly));
          if (hasLtv) c.push(opt(r.ltlyv));
          if (hasLyv) c.push(growth(r.amount, +r.lyv || 0));
        }
        if (bvc) { c.push(opt(r.targetQty)); c.push(opt(r.targetValue)); }
      }
      return '<tr>' + c.map(function (x) { return td(x, null, tap); }).join("") + '</tr>';
    }).join("");
    if (qtyCols() && id !== "sizeCat" && id !== "sizeFit") {
      var sum = function (f) { return rows.reduce(function (a, r) { return a + (+r[f] || 0); }, 0); };
      var tot = [{ v: "Total :", p: 1 }];
      if (cols.length > 1 && !bvc && !tgt) tot.push({ v: "" });
      var tMrp = rows.reduce(function (a, r) { return a + (parseFloat(r.mrp) || 0) * r.qty; }, 0);
      var tWsp = rows.reduce(function (a, r) { return a + (parseFloat(r.wsp) || 0) * r.qty; }, 0);
      tot.push({ v: id === "wsp" ? totalText(tMrp) : id === "mrp" ? "" : String(sum("option")), p: 1 });
      if (id === "wsp") tot.push({ v: totalText(tWsp), p: 1 });
      tot.push({ v: String(sum("qty")), p: 1 });
      if (pack()) tot.push({ v: String(sum("net")), p: 1 });
      if (tgt || bvc) {
        tot.push({ v: dnum(sum("amount")), p: 1 }); tot.push({ v: dnum(sum("targetQty")) }); tot.push({ v: dnum(sum("targetValue")) });
        if (tgt) {
          if (hasLy) tot.push({ v: dnum(sum("ly")) });
          if (hasLyv) tot.push({ v: dnum(sum("lyv")) });
          if (hasLt) tot.push({ v: dnum(sum("ltly")) });
          if (hasLtv) tot.push({ v: dnum(sum("ltlyv")) });
          if (hasLyv) tot.push({ v: growth(sum("amount"), sum("lyv")) });
        }
      }
      body += '<tr class="qr-total">' + tot.map(function (x) { return td(x.v, x.p ? "pc" : null); }).join("") + '</tr>';
    }
    return '<table class="qr-table"><thead><tr>' + h.join("") + '</tr></thead><tbody>' + body + '</tbody></table>';
  }

  var BRANDCOL = ["color", "gender", "fit", "mood", "fabric", "mbq", "subCategory", "collection"];
  function ratingTable(t, rep, ri) {
    var id = t.id, rows = rep.rows, rc = ratingsCfg(), h = [];
    if (BRANDCOL.indexOf(id) >= 0) h.push(th(hd("Brand", "Brand")));
    if (["core", "brand", "gender", "mbq", "mrp", "wsp"].indexOf(id) >= 0) h.push(th(hd("Category", "Category")));
    if (id === "subCategory") h.push(th(hd("SubCategory", "Sub-Category")));
    if (id === "collection") h.push(th(hd("Collection", "Collection")));
    if (id === "fit") h.push(th(hd("Fit", "Fit")));
    if (id === "mood") h.push(th(hd("Mood", "Mood")));
    if (id === "fabric") h.push(th(hd("Fabric", "Fabric")));
    if (id === "color") h.push(th(hd("Color", "Color")));
    if (id === "mrp" || id === "wsp") h.push(th(hd("MRP", "MRP")));
    if (id === "wsp") h.push(th("WSP"));
    rc.forEach(function (r) { h.push(th(str(r.RatingDescription), ' class="pc"')); });
    h.push(th(hd("Option", "Option")));
    var body = rows.map(function (r, i) {
      var tap = id === "mrp" || id === "wsp" ? null : "qrep.row(" + ri + "," + i + ")";
      var c = [];
      if (["color", "gender", "mood", "fabric", "fit", "subCategory", "collection"].indexOf(id) >= 0) c.push({ v: r.brand });
      if (id === "collection") c.push({ v: r.collection });
      if (["brand", "core", "mrp", "wsp"].indexOf(id) >= 0) c.push({ v: r.category });
      if (id === "subCategory") c.push({ v: r.subCategory });
      if (id === "fit") c.push({ v: r.fit });
      if (id === "color") c.push({ v: r.color });
      if (id === "gender") c.push({ v: r.category });
      if (id === "mood") c.push({ v: r.mood });
      if (id === "fabric") c.push({ v: r.fabric });
      if (id === "mrp" || id === "wsp") c.push({ v: r.mrp });
      if (id === "wsp") c.push({ v: r.wsp });
      rc.forEach(function (x) { c.push({ v: String(r.ratings[str(x.RatingDescription)] || 0), p: 1 }); });
      c.push({ v: String(r.option) });
      return '<tr>' + c.map(function (x) { return td(x.v, x.p ? "pc" : null, tap); }).join("") + '</tr>';
    }).join("");
    var tot = [{ v: "Total :", p: 1 }];
    if (BRANDCOL.indexOf(id) >= 0) tot.push({ v: "" });
    if (id === "mrp" || id === "wsp") tot.push({ v: id === "wsp" ? totalText(rows.reduce(function (a, r) { return a + (parseFloat(r.mrp) || 0) * r.qty; }, 0)) : "" });
    if (id === "wsp") tot.push({ v: totalText(rows.reduce(function (a, r) { return a + (parseFloat(r.wsp) || 0) * r.qty; }, 0)), p: 1 });
    rc.forEach(function (x) { var k = str(x.RatingDescription); tot.push({ v: String(rows.reduce(function (a, r) { return a + (r.ratings[k] || 0); }, 0)), p: 1 }); });
    tot.push({ v: String(rows.reduce(function (a, r) { return a + r.option; }, 0)), p: 1 });
    body += '<tr class="qr-total">' + tot.map(function (x) { return td(x.v, x.p ? "pc" : null); }).join("") + '</tr>';
    return '<table class="qr-table"><thead><tr>' + h.join("") + '</tr></thead><tbody>' + body + '</tbody></table>';
  }

  function card(t, rep, ri) {
    var rating = rtype() === "rating";
    var open = !R.collapsed[ri];
    var title = rating ? rep.key : rep.key.split("|").filter(function (v, i, a) { return a.indexOf(v) === i; }).join(" / ");
    var tq = rep.rows.reduce(function (a, r) { return a + r.qty; }, 0), to = rep.rows.reduce(function (a, r) { return a + r.option; }, 0);
    var sub = !open && !rating && t.id !== "sizeCat" && t.id !== "mbq"
      ? '<div class="qr-sub">Total Qty: ' + tq + '&nbsp;&nbsp;&nbsp;|&nbsp;&nbsp;&nbsp;Total Option: ' + to + '</div>' : "";
    return '<div class="qr-card' + (open ? " open" : "") + '" data-key="' + e(rep.key) + '">' +
      '<div class="qr-head" onclick="qrep.toggle(' + ri + ')"><div style="flex:1"><div class="qr-key">' + e(title) + '</div>' + sub + '</div>' +
      '<svg class="qr-chev" viewBox="0 0 24 24" width="24" height="24"><path fill="' + PRIMARY + '" d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg></div>' +
      (open ? '<div class="qr-div"></div><div class="qr-scroll">' + (rating ? ratingTable(t, rep, ri) : bookingTable(t, rep, ri)) + '</div>' : "") +
      '</div>';
  }

  function grandTotal(data) {
    var rows = [].concat.apply([], data.map(function (d) { return d.rows; }));
    var s = function (f) { return rows.reduce(function (a, r) { return a + (+r[f] || 0); }, 0); };
    var ly = s("ly"), lyv = s("lyv"), lt = s("ltly"), ltv = s("ltlyv");
    var h = ["Qty", "Amount", "Target QTY", "Target Value"], v = [String(s("qty")), dnum(s("amount")), dnum(s("targetQty")), dnum(s("targetValue"))];
    if (ly) { h.push("LY QTY"); v.push(dnum(ly)); }
    if (lyv) { h.push("LY Value"); v.push(dnum(lyv)); }
    if (lt) { h.push("LTLY QTY"); v.push(dnum(lt)); }
    if (ltv) { h.push("LTLY Value"); v.push(dnum(ltv)); }
    if (lyv) { h.push("Growth %"); v.push(growth(s("amount"), lyv)); }
    return '<div class="qr-card open qr-grand"><div class="qr-head"><div class="qr-key">Grand Total</div></div><div class="qr-div"></div>' +
      '<div class="qr-scroll"><table class="qr-table"><thead><tr>' + h.map(function (x) { return th(x); }).join("") + '</tr></thead><tbody><tr class="qr-total">' +
      v.map(function (x) { return td(x, "pc"); }).join("") + '</tr></tbody></table></div></div>';
  }

  function vReport() {
    var t = R.type;
    if (t.id === "qps") return vQps();
    var data = R.data = t.build();
    var body = !data.length ? noData()
      : '<div class="qr-cards">' + data.map(function (rep, i) { return card(t, rep, i); }).join("") + '</div>' +
        ((t.id === "target" || t.id === "targetBrand") ? grandTotal(data) : "");
    return '<div class="qr-page">' + appbar(t.name) + '<div class="qr-body">' + body + '</div></div>';
  }

  function vDetail() {
    var d = R.det, t = d.type, id = t.id;
    var rows = R.drows = detailRows(d);
    var size = id === "sizeCat" || id === "sizeFit", direct = !!t.direct;
    var title = id === "adShoot" ? hd("AdShoot", "AdShoot") : id === "recommended" ? "Recommended Report" : id === "mustBuy" ? "MustBuy Report" : "Detailed " + t.name;
    var line = size ? e(d.p1) + " | " + e(d.p2) + " | " + rows.length + " Options"
      : e(d.p1) + " | " + (id === "targetBrand" ? "" : e(d.p2)) + " | " + rows.length + " " + e(hd("Option", "Option"));
    var cols = direct ? [hd("Category", "Category"), hd("Fit", "Fit"), hd("Style", "Style")] : t.det;
    // size page: a select-all checkbox (tri-state) and one per row, as DetailedSizeReportPage
    var nSel = size ? rows.filter(function (r) { return R.sel[r.option]; }).length : 0;
    var h = [];
    if (size) h.push('<th class="qr-ck"><input type="checkbox" id="qrAll" data-state="' + (rows.length && nSel === rows.length ? "all" : nSel ? "some" : "none") + '"' +
      (rows.length && nSel === rows.length ? " checked" : "") + ' onclick="event.stopPropagation();qrep.selAll(this.checked)"></th>');
    h.push(th((size ? "Option" : hd("Option", "Option")) + " Name"));
    cols.forEach(function (c) { h.push(th(c)); });
    if (!size && (id === "target" || id === "bvc" || id === "targetBrand")) { h.push(th(hd("Collection", "Collection"))); h.push(th(hd("Style", "Style"))); }
    if (size) { if (booking()) h.push(th("Qty")); if (rtype() === "rating") h.push(th("Rating")); }
    else {
      if (qtyCols()) h.push(th("Qty"));
      if (pack()) h.push(th("Net Qty"));
      if (rtype() === "rating") h.push(th("Rating"));
      h.push(th(hd("MRP", "MRP")));
      if (!direct) h.push(th(""));
    }
    var per = 10, pages = Math.max(1, Math.ceil(rows.length / per));
    if (R.page >= pages) R.page = pages - 1;
    var slice = rows.slice(R.page * per, R.page * per + per);
    var body = slice.map(function (r) {
      var o = "qrep.book('" + e(r.option).replace(/'/g, "\\'") + "')";
      var thumb = r.p && r.p.ImageThumbNail ? '<img class="qr-thumb" src="' + e(r.p.ImageThumbNail) + '" alt="" onerror="this.style.visibility=\'hidden\'">' : '<span class="qr-thumb"></span>';
      var c = size ? ['<td class="qr-ck"><input type="checkbox" class="qr-rowck" data-option="' + e(r.option) + '"' + (R.sel[r.option] ? " checked" : "") +
        ' onclick="event.stopPropagation();qrep.sel(\'' + e(r.option).replace(/'/g, "\\'") + '\',this.checked)"></td>'] : [];
      c.push('<td onclick="' + o + '"><div class="qr-opt">' + thumb + '<span class="qr-link">' + e(r.option) + '</span></div></td>');
      var push = function (v) { c.push(td(v, "sm", o)); };
      if (size) { push(r.size); if (booking()) push(String(r.qty)); if (rtype() === "rating") push("(" + str(r.rating) + ")"); }
      else {
        if (["brand", "core", "mbq", "adShoot", "recommended", "mustBuy", "targetBrand", "bvc", "target"].indexOf(id) >= 0) push(r.category);
        if (id === "subCategory") push(r.subCategory);
        if (["fit", "adShoot", "mustBuy", "recommended"].indexOf(id) >= 0) push(r.fit);
        if (["target", "bvc", "targetBrand"].indexOf(id) >= 0) push(r.collection);
        if (["target", "bvc", "recommended", "adShoot", "mustBuy", "targetBrand"].indexOf(id) >= 0) push(r.style);
        if (id === "color") push(r.color);
        if (id === "collection") push(r.collection);
        if (id === "mood") push(r.mood);
        if (id === "fabric") push(r.fabric);
        if (id === "offerMonth") push(r.offerMonth);
        if (id === "gender") push(r.gender);
        if (qtyCols()) push(String(r.qty));
        if (pack()) push(String(r.net));
        if (rtype() === "rating") push("(" + str(r.rating) + ")");
        c.push('<td class="sm b" onclick="' + o + '">' + (r.mrp == null ? "null" : Math.trunc(+r.mrp)) + '</td>');
        if (!direct) c.push('<td class="qr-del" title="Delete" onclick="qrep.del(\'' + e(r.option).replace(/'/g, "\\'") + '\')">' +
          '<svg viewBox="0 0 24 24" width="15" height="15"><path fill="#000" d="M16 9v10H8V9h8m-1.5-6h-5l-1 1H5v2h14V4h-3.5l-1-1zM18 7H6v12c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7z"/></svg></td>');
      }
      return '<tr>' + c.join("") + '</tr>';
    }).join("");
    var from = rows.length ? R.page * per + 1 : 0, to = Math.min(rows.length, R.page * per + per);
    var pager = '<div class="qr-pager"><span>' + from + '–' + to + ' of ' + rows.length + '</span>' +
      '<button ' + (R.page <= 0 ? "disabled" : "") + ' onclick="qrep.pg(-1)">‹</button><button ' + (R.page >= pages - 1 ? "disabled" : "") + ' onclick="qrep.pg(1)">›</button></div>';
    var top = size
      ? '<div class="qr-line qr-row"><span>' + line + '</span><button class="qr-edit" id="qrEditSize"' + (nSel ? "" : " disabled") +
        ' onclick="qrep.editOpen()"><svg viewBox="0 0 24 24" width="20" height="20"><path fill="#fff" d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg>' +
        '<span>Edit Size&nbsp;&nbsp;' + e(d.size) + '</span></button></div>'
      : '<div class="qr-line">' + line + '</div>';
    return '<div class="qr-page">' + appbar(title) + '<div class="qr-body">' + top +
      '<div class="qr-card open qr-paged"><div class="qr-scroll"><table class="qr-table qr-dt"><thead><tr>' + h.join("") + '</tr></thead><tbody>' + body +
      '</tbody></table></div>' + pager + '</div></div>' + (size && R.sheet ? vSheet(d, nSel) : "") + '</div>';
  }

  // showEditSizeBottomSheet: Double Digit / Triple Digit, one box, Save Changes
  function vSheet(d, nSel) {
    var m = R.sheet.mode;
    return '<div class="qr-shade" onclick="qrep.editClose()"></div><div class="qr-sheet" id="qrSheet">' +
      '<div class="qr-sh-title">Edit Size ' + e(d.size) + '  for ' + nSel + ' options</div>' +
      '<div class="qr-sh-modes"><button class="qr-mode' + (m === 2 ? " on" : "") + '" id="qrDouble" onclick="qrep.mode(2)">Double Digit</button>' +
      '<button class="qr-mode' + (m === 3 ? " on" : "") + '" id="qrTriple" onclick="qrep.mode(3)">Triple Digit</button></div>' +
      '<label class="qr-sh-box"><span>' + e(d.size) + '</span><input id="qrSizeVal" inputmode="numeric" maxlength="' + m + '" placeholder="0" value="' + e(R.sheet.value) +
      '" oninput="qrep.val(this)"></label>' +
      '<button class="qr-save" id="qrSave" onclick="qrep.save()"><img src="' + A + 'save.svg" alt="" style="height:16px;filter:brightness(0) invert(1)"><span> Save Changes</span></button></div>';
  }

  /* ---------- QPS (QpsRepository + QpsBloc + QpsCard) ---------- */
  function qpsValidations(resp) {
    var om = orderMap();
    return (resp || []).map(function (r) {
      var qty = 0, val = 0, bq = 0, bv = 0, seen = {};
      S.products.forEach(function (p) {
        if (p.IsCore === true) return;
        if (str(p.QPSCode).indexOf(str(r.QPSCode)) < 0) return;
        var o = om[p.Option], q = o ? o.qty : 0;
        qty += q; val += q * (+p.MRP || 0);
        var b = str(p.Brand).trim(), c = str(p.Category).trim();
        if (!b || !c || seen[b + "|" + c]) return;
        seen[b + "|" + c] = 1;
        var t = targetFor(b, c) || {};
        var lyQ = +t.LYSalesQuantity || 0, lyV = +t.LYSalesValue || 0, tQ = +t.TargetQuantity || 0, tV = +t.TargetValue || 0;
        bq += lyQ > 0 ? lyQ : tQ; bv += lyV > 0 ? lyV : tV;
      });
      var slabs = (r.Slabs || []).slice().sort(function (a, b) { return (+a.ConstraintValue || 0) - (+b.ConstraintValue || 0); });
      var cur = r.Constraint === 1 ? qty : val, base = r.Constraint === 1 ? bq : bv, count = 0;
      for (var i = 0; i < slabs.length; i++) {
        var req = +slabs[i].ConstraintValue || 0, g = slabs[i].Growth != null ? parseFloat(slabs[i].Growth) : null, ok;
        if (g == null || isNaN(g)) ok = cur >= req; else if (base > 0) ok = ((cur - base) / base) * 100 >= g && cur >= req; else ok = cur >= req;
        if (ok) count++; else break;
      }
      return { r: r, slabs: slabs, qty: qty, val: val, base: base, cur: cur, count: count };
    });
  }
  function loadQps() {
    if (R.qpsBusy) return;
    R.qpsBusy = true; R.qps = null; R.qpsErr = null;
    api("GET", "/api/product/getqps", null, "QPS").then(function (res) { R.qps = (res && res.Response) || []; })
      .catch(function (err) { R.qpsErr = errMsg(err) || "Failed to fetch QPS data"; })
      .then(function () { R.qpsBusy = false; if (S.screen === "reports") render(); });
  }
  function vQps() {
    var body;
    if (R.qpsErr) body = '<div class="qr-err">' + e(R.qpsErr) + '</div>';
    else if (!R.qps) body = '<div class="qr-load"><span class="qr-spin"></span></div>';
    else if (!R.qps.length) body = noData();
    else body = qpsValidations(R.qps).map(function (v, i) {
      var n = v.slabs.length, c = v.count, unit = v.r.Constraint === 1;
      var status = c > 0 ? (c === n ? "Scheme completed" : c + " milestone" + (c > 1 ? "s" : "") + " completed, " + (n - c) + " left") : "Scheme not unlocked yet";
      var scol = c > 0 ? (c === n ? "#4caf50" : "#ff9800") : "#f44336";
      var dots = v.slabs.map(function (s, k) { return '<span class="qr-dot' + (k < c ? " ok" : "") + '"></span>'; }).join("");
      var img = str(v.r.ImageUrl);
      var open = !!R.collapsed["q" + i];
      var slabs = v.slabs.map(function (s, k) {
        var done = k < c, curr = k === c, req = +s.ConstraintValue || 0, g = s.Growth != null ? parseFloat(s.Growth) : null, need;
        if (!done && v.base !== 0 && g != null && !isNaN(g)) need = Math.max(req, v.base * (1 + g / 100)) - v.cur; else need = req - v.cur;
        need = Math.max(0, need);
        var rem = done ? "Achieved: " + str(s.Prize) : unit ? "Book " + need.toFixed(0) + " more units to unlock this reward" : "Book ₹" + need.toFixed(2) + " more to unlock this reward";
        return '<div class="qr-slab"><span class="qr-dot big' + (done ? " ok" : curr ? " cur" : "") + '"></span><div><b>' + e(s.Prize) + '</b>' +
          '<div>Target: ' + (unit ? req.toFixed(0) : req.toFixed(2)) + '</div>' + (g != null && !isNaN(g) ? '<div>Growth target: ' + g.toFixed(2) + '%</div>' : "") +
          '<div style="color:' + (done ? "#4caf50" : "#000") + '">' + e(rem) + '</div></div></div>';
      }).join("");
      return '<div class="qr-card qr-qps' + (open ? " open" : "") + '" data-qps="' + e(v.r.QPSCode) + '">' +
        (img && !/\/$/.test(img) ? '<img class="qr-qimg" src="' + e(img) + '" alt="" onerror="this.remove()">' : "") +
        '<div class="qr-head" onclick="qrep.toggle(\'q' + i + '\')"><div style="flex:1"><div class="qr-qname">' + e(v.r.Name) + '</div>' +
        '<div style="color:' + scol + ';font-size:12px">' + status + '</div><div class="qr-dots">' + dots + '</div></div>' +
        '<svg class="qr-chev" viewBox="0 0 24 24" width="24" height="24"><path fill="#666" d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg></div>' +
        (open ? '<div class="qr-qbody"><b>Current ' + (unit ? "Quantity" : "Value") + ': ' + (unit ? v.cur.toFixed(0) : v.cur.toFixed(2)) + '</b><hr>' + slabs + '</div>' : "") +
        '</div>';
    }).join("");
    return '<div class="qr-page">' + appbar("QPS Report") + '<div class="qr-body">' + body + '</div></div>';
  }

  /* ---------- actions (also used by tests) ---------- */
  var qrep = window.qrep = {
    list: function () { return TYPES().map(function (t) { return t.name; }); },
    home: function () { R.view = "list"; R.type = null; R.det = null; S.screen = "reports"; render(); },
    open: function (idOrName) {
      var ts = TYPES(), key = String(idOrName).toLowerCase();
      var t = ts.filter(function (x) { return x.id.toLowerCase() === key || x.name.toLowerCase() === key; })[0] ||
        ts.filter(function (x) { return x.name.toLowerCase().indexOf(key) >= 0; })[0];
      if (!t) return false;
      R.type = t; R.collapsed = {}; R.page = 0;
      if (t.direct) { R.view = "detail"; R.det = { type: t, p1: "", p2: "" }; }
      else { R.view = "report"; if (t.id === "qps") loadQps(); }
      S.screen = "reports"; render();
      return t.name;
    },
    row: function (ri, i) {
      var t = R.type, rep = R.data && R.data[ri], r = rep && rep.rows[i];
      if (!r || t.id === "mrp" || t.id === "wsp") return false;   // the app has no option page for these
      var id = t.id, d = { type: t, brand: r.brand, category: r.category, key: rep.key, p1: r.brand };
      if (id === "sizeCat" || id === "sizeFit") { d.size = r.size; d.fit = rep.fit; d.p2 = r.size; }
      else if (["subCategory", "collection", "fit", "color", "mood", "fabric"].indexOf(id) >= 0) { d.value = r[id]; d.p2 = r[id]; }
      else d.p2 = r.category;
      R.det = d; R.view = "detail"; R.page = 0; R.sel = {}; R.sheet = null; render();
    },
    toggle: function (i) { R.collapsed[i] = !R.collapsed[i]; render(); },
    sel: function (option, on) { R.sel[option] = !!on; render(); },
    selAll: function (on) {
      // tri-state like the app: some ticked -> the box shows "-" and a tap clears all
      var rows = detailRows(R.det), n = rows.filter(function (r) { return R.sel[r.option]; }).length;
      var v = n === rows.length ? false : n ? false : true;
      if (on === true && n === 0) v = true;
      rows.forEach(function (r) { R.sel[r.option] = v; }); render();
    },
    selected: function () { return Object.keys(R.sel).filter(function (k) { return R.sel[k]; }); },
    editOpen: function () { if (!qrep.selected().length) return false; R.sheet = { mode: 1, value: "" }; render(); var i = document.getElementById("qrSizeVal"); if (i) i.focus(); return true; },
    editClose: function () { R.sheet = null; render(); },
    mode: function (m) { if (!R.sheet) return; R.sheet.mode = R.sheet.mode === m ? 1 : m; R.sheet.value = R.sheet.value.slice(0, R.sheet.mode); render(); },
    val: function (el) { if (R.sheet) R.sheet.value = el.value.slice(0, R.sheet.mode); },
    // Save Changes: only when the box has exactly 1 / 2 / 3 characters (else the app does nothing).
    // Sets that size's ratio on every ticked option, then closes the sheet and the option page.
    save: function () {
      var sh = R.sheet, d = R.det;
      if (!sh || !d) return { saved: false, why: "no sheet" };
      var str0 = sh.value;
      if (str0.length !== sh.mode) return { saved: false, why: "needs " + sh.mode + " digit(s), box has " + str0.length };
      var n = /^\d+$/.test(str0) ? parseInt(str0, 10) : null;   // Dart int.tryParse
      var rows = detailRows(d), done = [];
      rows.forEach(function (r) {
        if (!R.sel[r.option]) return;
        var c = findCart(r.option);
        if (!c) return;
        Object.keys(c.ratios).forEach(function (k) {
          if (k === r.size) { c.ratios[k] = n == null ? 0 : n; c.dirty = true; done.push(r.option); if (window.opEditSize) opEditSize(r.option, k, n == null ? 0 : n); }
        });
      });
      saveCartLocal();
      if (typeof logInfo === "function") logInfo("Reports: size " + d.size + " ratio set to " + (n == null ? "(not a number -> empty)" : n) + " on " + done.length + " option(s) - sync will inform server");
      R.sheet = null; R.sel = {}; R.det = null; R.view = "report"; render();
      return { saved: true, value: n, options: done };
    },
    pg: function (n) { R.page += n; render(); },
    back: function () {
      if (R.view === "detail" && R.type && !R.type.direct) R.view = "report";
      else { R.view = "list"; R.type = null; }
      R.det = null; render();
    },
    book: function (option) { if (typeof openDetail === "function") openDetail(option); },
    del: function (option) { removeFromCart(option); if (S.screen !== "reports") { S.screen = "reports"; render(); } },
    // what the open report shows, for test checks: [{key, rows:[{...}]}] or detail rows
    data: function () {
      if (R.view === "report" && R.type && R.type.build) return R.type.build().map(function (r) { return { key: r.key, rows: r.rows.map(clean) }; });
      if (R.view === "detail" && R.det) return detailRows(R.det).map(function (r) { return { option: r.option, qty: r.qty }; });
      return null;
    },
    text: function () { var el = document.querySelector(".qr-page, .qr-list"); return el ? el.innerText : ""; },
    state: function () { return { view: R.view, report: R.type && R.type.name, screen: S.screen }; }
  };
  function clean(r) { var o = {}; for (var k in r) if (k !== "ri" && k !== "ratings") o[k] = r[k]; if (rtype() === "rating") o.ratings = r.ratings; return o; }

  /* ---------- hook into the simulator ---------- */
  var origRender = render;
  window.render = function () {
    if (S.screen !== "reports") return origRender.apply(this, arguments);
    var el = document.getElementById("screen");
    var html = R.view === "list" ? vShell(vList(), "reports") : R.view === "report" ? vReport() : vDetail();
    el.innerHTML = html + '<div id="toast"></div>';
    var all = document.getElementById("qrAll");
    if (all) all.indeterminate = all.getAttribute("data-state") === "some";
  };
  var RIC = '<img src="' + A + 'reports.svg" alt="" style="width:20px;height:20px">';
  var RICF = '<img src="' + A + 'reports_fill.svg" alt="" style="width:20px;height:20px">';
  window.vShell = function (body, nav) {
    var cnt = activeCart().length;
    return '<div class="appbar"><div class="row">' +
      '<div style="flex:1"><h1>' + esc(S.session ? (S.session.RetailerName || S.session.RetailerCode) : '') + '</h1>' +
      '<div class="sub">' + esc(S.session ? S.session.RetailerCode : '') + ' · Session #' + (S.session ? S.session.SessionId : '') + '</div></div>' +
      '<button class="iconbtn" onclick="doLogout()">Logout</button>' +
      '</div></div>' +
      '<div class="appbody">' + body + '</div>' +
      '<div class="navbar">' +
      navIt('home', IC.home, 'Home', nav) +
      navIt('catalogue', IC.book, 'Catalogue', nav) +
      navIt('reports', nav === 'reports' ? RICF : RIC, 'Reports', nav) +
      navIt('cart', IC.cart, 'Cart', nav, cnt) +
      '</div>';
  };
  var origGo = go;
  window.go = function (s) {
    if (s === "reports") { R.view = "list"; R.type = null; R.det = null; }
    return origGo(s);
  };

  var css = document.createElement("style");
  css.textContent =
    "@import url('https://fonts.googleapis.com/css2?family=Nunito+Sans:wght@400;600;700&family=Roboto:wght@400;500;600&display=swap');" +
    ".qr-list{padding:5px 15px;font-family:'Nunito Sans',sans-serif}" +
    ".qr-item{display:flex;align-items:center;gap:20px;padding:15px 0;border-bottom:2px solid #e0e0e0;cursor:pointer}" +
    ".qr-ic{height:25px;width:25px;flex-shrink:0}.qr-name{flex:1;color:" + PRIMARY + ";font-size:18px}.qr-arrow{height:16px}" +
    ".qr-page{display:flex;flex-direction:column;height:100%;background:#fff;font-family:'Nunito Sans',sans-serif}" +
    ".qr-bar{background:" + PRIMARY + ";display:flex;align-items:center;padding:34px 8px 10px;flex-shrink:0;box-shadow:0 2px 4px rgba(0,0,0,.2)}" +
    ".qr-back{background:none;border:0;width:40px;height:40px;cursor:pointer;display:flex;align-items:center;justify-content:center}" +
    ".qr-title{flex:1;text-align:center;color:#fff;font-weight:600;font-size:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".qr-body{flex:1;overflow-y:auto;padding:15px}.qr-cards{display:flex;flex-direction:column;gap:10px}" +
    ".qr-card{background:#fff;border-radius:10px;box-shadow:0 1px 3px rgba(0,0,0,.25),0 1px 1px rgba(0,0,0,.12);overflow:hidden}" +
    ".qr-card:not(.open){background:" + SUB + "}.qr-grand{margin-top:10px}" +
    ".qr-head{display:flex;align-items:center;padding:12px 16px;cursor:pointer;min-height:32px}" +
    ".qr-key{color:" + PRIMARY + ";font-size:18px;font-weight:600}.qr-card.open .qr-key{font-weight:700;font-style:italic}" +
    ".qr-sub{color:" + GREY + ";font-size:14px;margin-top:2px}.qr-chev{transition:transform .2s}.qr-card.open .qr-chev{transform:rotate(180deg)}" +
    ".qr-div{height:1.5px;background:#000;margin:0 16px}.qr-scroll{overflow-x:auto}" +
    ".qr-table{border-collapse:collapse;margin:0 auto;font-family:Roboto,sans-serif;font-size:13px;color:#000;white-space:nowrap}" +
    ".qr-table th{font-family:'Nunito Sans',sans-serif;font-weight:600;font-size:14px;height:56px;padding:0 14px;text-align:left}" +
    ".qr-table th.rb{font-family:Roboto,sans-serif;font-size:13px}.qr-table th.pc{color:" + PRIMARY + "}" +
    ".qr-table td{height:48px;padding:0 14px;border-top:2px solid #e0e0e0;cursor:default}.qr-table td[onclick]{cursor:pointer}" +
    ".qr-table td.pc{color:" + PRIMARY + "}.qr-total td{font-weight:600}.qr-total td.pc{color:" + PRIMARY + "}" +
    ".qr-dt td{font-family:'Nunito Sans',sans-serif;font-size:12px}.qr-dt td.b{font-weight:600}" +
    ".qr-opt{display:flex;align-items:center;gap:10px}.qr-thumb{width:30px;height:30px;border-radius:25px;object-fit:cover;background:#eee;display:inline-block}" +
    ".qr-link{color:" + LINK + ";font-size:14px}.qr-del{cursor:pointer;text-align:center}" +
    ".qr-line{font-weight:600;font-size:14px;color:#000;padding:5px 5px 15px}" +
    ".qr-pager{display:flex;justify-content:flex-end;align-items:center;gap:6px;padding:8px 12px;font-family:Roboto,sans-serif;font-size:12px;color:#555;border-top:1px solid #e0e0e0}" +
    ".qr-pager button{border:0;background:none;font-size:20px;cursor:pointer;width:32px}.qr-pager button:disabled{color:#bbb;cursor:default}" +
    ".qr-nodata{display:flex;justify-content:center;align-items:center;height:100%}.qr-nodata img{max-width:80%}" +
    ".qr-load{display:flex;justify-content:center;padding:60px}.qr-spin{width:28px;height:28px;border:3px solid #ddd;border-top-color:" + PRIMARY + ";border-radius:50%;animation:qrs 1s linear infinite}@keyframes qrs{to{transform:rotate(360deg)}}" +
    ".qr-err{text-align:center;padding:40px 10px}.qr-qps{margin:6px 4px;border-radius:12px;background:#fff!important}" +
    ".qr-qimg{width:100%;height:150px;object-fit:cover;display:block}.qr-qname{font-weight:600;font-size:16px;color:#000}" +
    ".qr-dots{display:flex;gap:4px;margin-top:4px}.qr-dot{width:14px;height:14px;border-radius:50%;border:2px solid #9e9e9e;box-sizing:border-box}" +
    ".qr-dot.ok{background:#4caf50;border-color:#4caf50}.qr-dot.big{width:22px;height:22px;flex-shrink:0}.qr-dot.cur{border-color:#ff9800}" +
    ".qr-qbody{padding:8px 12px;font-size:14px}.qr-qbody hr{border:0;border-top:1px solid #ddd;margin:12px 0}" +
    ".qr-slab{display:flex;gap:16px;padding:8px 4px;font-size:12px}.qr-slab b{font-size:14px}" +
    ".qr-row{display:flex;justify-content:space-between;align-items:center;gap:8px}" +
    ".qr-edit{display:flex;align-items:center;gap:10px;border:0;border-radius:5px;padding:5px 10px;background:" + PRIMARY + ";color:#fff;font:600 13px 'Nunito Sans',sans-serif;box-shadow:0 2px 4px rgba(0,0,0,.3);cursor:pointer;white-space:nowrap}" +
    ".qr-edit:disabled{background:#9e9e9e;cursor:default}" +
    ".qr-ck{width:40px;padding:0 4px 0 12px!important}.qr-ck input{width:18px;height:18px;accent-color:" + PRIMARY + ";cursor:pointer}" +
    ".qr-page{position:relative}.qr-shade{position:absolute;inset:0;background:rgba(0,0,0,.54);z-index:5}" +
    ".qr-sheet{position:absolute;left:0;right:0;bottom:0;height:70%;background:#fff;border-radius:20px 20px 0 0;z-index:6;padding:30px;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;font-family:'Nunito Sans',sans-serif}" +
    ".qr-sh-title{font-weight:700;font-size:14px;color:#000;text-align:center}" +
    ".qr-sh-modes{display:flex;justify-content:space-around;width:100%;margin-top:15px}" +
    ".qr-mode{border:0;border-radius:5px;padding:5px 10px;background:#FAFAFA;color:" + PRIMARY + ";font:400 16px 'Nunito Sans',sans-serif;box-shadow:0 1px 3px rgba(0,0,0,.3);cursor:pointer}.qr-mode.on{background:" + SUB + "}" +
    ".qr-sh-box{position:relative;margin-top:25px;display:block}.qr-sh-box span{position:absolute;top:-8px;left:8px;background:#fff;padding:0 4px;font-size:12px;color:" + PRIMARY + "}" +
    ".qr-sh-box input{width:60px;height:56px;box-sizing:border-box;border:1px solid #9e9e9e;border-radius:4px;text-align:center;font-size:16px;outline:none}.qr-sh-box input:focus{border:2px solid #9e9e9e}" +
    ".qr-save{margin-top:15px;width:300px;max-width:100%;height:47.56px;border:0;border-radius:10px;background:" + PRIMARY + ";color:#fff;font:600 14px 'Nunito Sans',sans-serif;display:flex;align-items:center;justify-content:center;gap:5px;box-shadow:0 2px 4px rgba(0,0,0,.3);cursor:pointer}";
  document.head.appendChild(css);

  if (S.screen === "reports") render();
})();
