/* Open Portal (post-venue booking) for the simulator - loaded last, after sim-reports / sim-booking / sim-home.
 *
 * Nothing changes for a normal retailer. This file only acts when the normal login is refused with
 * "Your order has been locked" - the same message the real app (auth_bloc.dart) catches to switch to the
 * Open Portal app (new_post_qvenue_lib). From then on, for that session only, the server calls are swapped:
 *
 *   normal app                         Open Portal
 *   POST /api/Login/Login        ->    POST /api/Login/Login_2                         (tag OP-LOGIN)
 *   POST /api/Order/Save         ->    POST /api/Order/UpdateWithRemarks               (tag OP-SYNC / OP-FINAL-SAVE)
 *   POST /api/Order/ConfirmOrder ->    GET  /api/Order/PostVenueSendMail?retailerCode=       (tag OP-SUBMIT, as the real 8.10 app)
 *   Logout                             unchanged
 *
 * The screens stay the simulator's (booking page, cart, sign, submitted): the Open Portal app's own screens are not in
 * the APK source we have. The booking sheet is the real 8.10 post-venue sheet (sim-booking.js vSheetOP).
 */
(function () {
  if (window.__qop) return;
  window.__qop = true;

  // sync race (simulator only): syncCart drops every deleted line once the server answers - also lines deleted WHILE the
  // request was in flight, which were never sent. The server then keeps them. Put those back as dirty so the next sync
  // sends them (the real app only removes lines it has actually sent).
  if (typeof window.syncCart === "function" && !window.syncCart.__keepLate) {
    var prevSync = window.syncCart;
    window.syncCart = async function (tag) {
      // in the dashboard's phone: no background saves - the order goes to the server only through the on-screen
      // SAVE -> sign -> Submit, so what the test sees is the server's answer to that save
      try { if (/^AUTO-SYNC/.test(String(tag || "")) && window.parent && window.parent !== window && window.parent.__qPortal) { if (!window.__qNoBg) { window.__qNoBg = true; logInfo("no background saving in the dashboard: the order is saved by SAVE / Submit on screen"); } return true; } } catch (e) { }
      var before = S.cart.slice(), delAtStart = new Set(before.filter(function (c) { return c.deleted && c.dirty; }));
      var r = await prevSync.apply(this, arguments);
      var lost = before.filter(function (c) { return c.deleted && !delAtStart.has(c) && S.cart.indexOf(c) < 0; });
      if (lost.length) {
        lost.forEach(function (c) { c.dirty = true; S.cart.push(c); });
        try { saveCartLocal(); } catch (e) { }
        logInfo(lost.length + " line(s) deleted during that sync kept for the next sync (not sent yet)");
      }
      return r;
    };
    window.syncCart.__keepLate = true;
  }

  var LOCKED = /order has been locked/i;
  var KEY = "sim.op";
  S.op = null;

  function errText(x) {
    if (!x) return "";
    var p = x.payload;
    return (typeof p === "string" ? p : p ? JSON.stringify(p) : "") + " " + (x.message || "");
  }
  // exact pieces per offer month and size, per option (Login_2 rows, then whatever the sheet saves)
  var QKEY = "sim.opq";
  try { S.opq = JSON.parse(localStorage.getItem(QKEY) || "{}") || {}; } catch (e) { S.opq = {}; }
  function rememberQ() { try { localStorage.setItem(QKEY, JSON.stringify(S.opq || {})); } catch (e) { } }
  window.opQ = function (opt) { return S.op && S.opq ? S.opq[opt] || null : null; };
  window.opSetQ = function (opt, q) { S.opq = S.opq || {}; if (q) S.opq[opt] = q; else delete S.opq[opt]; rememberQ(); };
  // a size edited from the Size Wise report (Size at Category / Size at Fit): the same pcs in every month of that option
  window.opEditSize = function (opt, size, n) {
    var q = S.op && S.opq && S.opq[opt]; if (!q) return;
    for (var m in q) q[m][size] = +n || 0;
    // edited down to 0 pcs everywhere: the months and sizes stay known (all 0), so the save can clear them on the server
    rememberQ();
  };
  function exactQty(opt) { var q = S.opq && S.opq[opt]; if (!q) return null; var t = 0; for (var m in q) for (var k in q[m]) t += +q[m][k] || 0; return t; }
  // cart totals of an Open Portal line = its exact pieces (a line can hold different pieces per month)
  var prevItemQty = window.itemQty;
  if (typeof prevItemQty === "function") window.itemQty = function (c) {
    if (S.op && c && !c.deleted) { var x = exactQty(c.option || c.Option); if (x != null) return x; }
    return prevItemQty.apply(this, arguments);
  };
  function remember() { try { if (S.op) localStorage.setItem(KEY, JSON.stringify(S.op)); else localStorage.removeItem(KEY); } catch (e) { } }
  // a reload with a saved session keeps the Open Portal mode of that retailer
  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || "null");
    if (saved && S.session && S.session.RetailerCode === saved.code) S.op = saved; else localStorage.removeItem(KEY);
  } catch (e) { }

  // Open Portal calls carry the BearerToken that Login_2 returns (the Open Portal app sends it on every call)
  var prevFetch = window.fetch;
  window.fetch = function (url, opts) {
    if (S.op && S.op.token && typeof url === "string" && url.indexOf("/api/") >= 0 && url.indexOf("Login_2") < 0) {
      opts = Object.assign({}, opts || {});
      opts.headers = Object.assign({}, opts.headers || {}, { Authorization: "Bearer " + S.op.token });
    }
    return prevFetch.call(this, url, opts);
  };

  // main-app order lines (toOrderItem) -> UpdateWithRemarks body: exact quantity per size and offer month + the same lines
  function opBody(lines) {
    var products = [];
    // a kept line with no sizes would be saved as 0 pcs (wiping a venue line) - never send one
    // - except a graded one (Rating retailer): the app sends its grade with every size and month 0
    lines = lines.filter(function (o) { return o.Deleted || o.Rating || (S.opq && S.opq[o.Option]) || (o.SizeWiseRatios || []).some(function (r) { return +r.Ratio > 0; }); });
    lines.forEach(function (o) {
      var ex = S.opq && S.opq[o.Option];
      if (ex) {
        var sizesAll = {}; (o.SizeWiseRatios || []).forEach(function (r) { sizesAll[r.Size] = 1; });
        for (var mm in ex) for (var kk in ex[mm]) sizesAll[kk] = 1;
        Object.keys(ex).forEach(function (m) {
          var q = {}, plants = {};
          Object.keys(sizesAll).forEach(function (k) { q[k] = o.Deleted ? 0 : +ex[m][k] || 0; plants[k] = ""; });
          products.push({ OfferMonth: m, Option: o.Option, SizeWiseQuantities: q, SizeWisePlants: plants });
        });
        return;
      }
      var ratios = o.SizeWiseRatios || [], months = (o.OfferMonthWiseSets || []).filter(function (m) { return +m.Sets > 0; });
      if (!months.length && o.Rating) months = (o.OfferMonthWiseSets || []).slice();
      if (!months.length) months = [{ OfferMonth: "", Sets: 1 }];
      months.forEach(function (m) {
        var q = {}, plants = {};
        ratios.forEach(function (r) { q[r.Size] = o.Deleted ? 0 : (+r.Ratio || 0) * (+m.Sets || 0); plants[r.Size] = ""; });
        products.push({ OfferMonth: m.OfferMonth, Option: o.Option, SizeWiseQuantities: q, SizeWisePlants: plants });
      });
    });
    return { products: products, orders: lines.map(function (o) { return Object.assign({}, o, { Deleted: o.Deleted ? 1 : 0 }); }) };
  }

  // Login_2 gives the confirmed order as exact pieces per size and offer month:
  //   { Option, OfferMonth, SizeWiseQuantities: { L: 6, M: 4 } }   (one row per option × offer month)
  // The app's cart (and doLogin) reads the venue format: SizeWiseRatios × OfferMonthWiseSets. Convert, keeping the pieces:
  // one month -> ratios = pieces, 1 set; several months with the same pieces -> ratios = pieces, 1 set each month;
  // otherwise -> ratios = pieces summed over the months, 1 set in the first month (same total per size).
  function opPastToVenue(rows) {
    var by = {}, order = [];
    (rows || []).forEach(function (r) {
      if (!r || !r.Option) return;
      if (!by[r.Option]) { by[r.Option] = []; order.push(r.Option); }
      by[r.Option].push(r);
    });
    var mixed = 0;
    var out = order.map(function (opt) {
      var list = by[opt], first = list[0];
      var key = function (r) { return JSON.stringify(Object.keys(r.SizeWiseQuantities || {}).sort().map(function (k) { return [k, +r.SizeWiseQuantities[k] || 0]; })); };
      var same = list.every(function (r) { return key(r) === key(first); });
      var q = {};
      if (same) q = first.SizeWiseQuantities || {};
      else { mixed++; list.forEach(function (r) { for (var k in (r.SizeWiseQuantities || {})) q[k] = (q[k] || 0) + (+r.SizeWiseQuantities[k] || 0); }); }
      var ratios = []; for (var k in q) if (+q[k] > 0) ratios.push({ Size: k, Ratio: +q[k] });
      var months = (same ? list : [first]).map(function (r) { return { OfferMonth: r.OfferMonth || "", Sets: 1 }; });
      return { Guid: first.Guid || (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()),
        RetailerCode: first.RetailerCode, Option: opt, SizeWiseRatios: ratios, OfferMonthWiseSets: months,
        ClusterWiseRatings: [], Rating: first.Rating || "", Remark: first.Remark || "", Deleted: false };
    }).filter(function (o) { return o.SizeWiseRatios.length || o.Rating; });   // a Rating retailer's options carry a grade, often no pieces
    return { lines: out, mixed: mixed };
  }

  var prevApi = window.api;
  window.api = async function (method, path, body, tag) {
    // 1. the app's own login: an Open Portal retailer is refused with "order locked" -> log in the Open Portal way
    if (tag === "LOGIN" && /\/api\/Login\/Login$/.test(path)) {
      S.op = null; remember();
      try { return await prevApi.apply(this, arguments); }
      catch (x) {
        if (!LOCKED.test(errText(x))) throw x;
        logInfo("Order is locked (confirmed at the venue and opened for post-venue booking) - Open Portal retailer: logging in with Login_2");
        var res = await prevApi.call(this, "POST", "/api/Login/Login_2", body, "OP-LOGIN");
        var conv = opPastToVenue(res.PastOrders);
        S.opq = {};
        (res.PastOrders || []).forEach(function (r) {
          if (!r || !r.Option) return;
          var row = {}, t = 0; for (var k in (r.SizeWiseQuantities || {})) { row[k] = +r.SizeWiseQuantities[k] || 0; t += row[k]; }
          if (t) ((S.opq[r.Option] = S.opq[r.Option] || {})[r.OfferMonth || ""] = row);
        });
        rememberQ();
        var pcs = (res.PastOrders || []).reduce(function (a, r) { var q = r.SizeWiseQuantities || {}; for (var k in q) a += +q[k] || 0; return a; }, 0);
        res.PastOrders = conv.lines;          // the confirmed order goes into the cart with its real pieces
        logInfo("OP order loaded: " + conv.lines.length + " option(s), " + pcs + " pcs from the confirmed order" + (conv.mixed ? " (" + conv.mixed + " option(s) with different pieces per offer month merged into one month)" : ""));
        S.op = { code: res.RetailerCode || body.RetailerCode, token: res.BearerToken || "", since: Date.now() };
        remember();
        logInfo("OPEN PORTAL session " + res.SessionId + " for " + S.op.code + " - saves go to UpdateWithRemarks, Submit to PostVenueSendMail");
        return res;
      }
    }
    if (S.op) {
      // 2. saving: the app's auto-sync and the final save before Submit
      if (path === "/api/Order/Save") {
        var b = opBody(body || []);
        var r = await prevApi.call(this, "POST", "/api/Order/UpdateWithRemarks", b, "OP-" + (tag || "SYNC"));
        logInfo("OP save: " + b.orders.length + " line(s), " + b.products.length + " size row(s) - saved " + (r && r.SavedCount != null ? r.SavedCount : "?"));
        return r;
      }
      // 3. the venue-order read-back has no meaning after the venue: Open Portal has no draft to compare with
      if (/\/api\/Login\/GetPastOrders/.test(path) && tag === "VERIFY") return { PastOrders: [] };
    }
    return prevApi.apply(this, arguments);
  };

  // Submit: final save of the whole cart, then PostVenueSendMail (as the real 8.10 app)
  var prevConfirm = window.doConfirm;
  window.doConfirm = async function () {
    if (!S.op) return prevConfirm.apply(this, arguments);
    if (!S.online) { toast("No Internet Connection", true); return; }
    setBusy(true);
    var t0 = performance.now();
    try {
      // an option edited down to 0 pcs is sent as deleted, as the app does: the server keeps the old pieces of a line of zeros
      S.cart.forEach(function (c) { c.dirty = true; if (!c.deleted && exactQty(c.option) === 0) c.deleted = true; });
      if (!(await syncCart("FINAL-SAVE"))) { toast("Final save failed - order not submitted", true); logInfo("OP SUBMIT FAILED - final save did not go through"); return; }
      var code = S.session.RetailerCode;
      var booked = {}; activeCart().forEach(function (c) { booked[c.option] = itemQty(c); });
      // the real 8.10 app submits like this: the final UpdateWithRemarks (above), then PostVenueSendMail.
      // It does NOT call ConfirmConfirmation (that marks the order "Confirmed by Retailer Post Venue"); the order stays
      // "Open for Post Venue Booking".
      var res = await api("GET", "/api/Order/PostVenueSendMail?retailerCode=" + encodeURIComponent(code), null, "OP-SUBMIT");
      var n = activeCart().length;
      var pcs = Object.keys(booked).reduce(function (a, k) { return a + (+booked[k] || 0); }, 0);
      var inc = null;
      window.__opSubmit = { code: code, at: Date.now(), booked: booked, rows: [] };   // read by the test's op_check step
      S.cart = []; saveCartLocal();
      S.confirmedMsg = "Post-venue order submitted";
      logInfo("ORDER CONFIRMED (Open Portal) - submitted with PostVenueSendMail · " + n + " line(s), " + pcs + " pcs · " + Math.round(performance.now() - t0) + " ms");
      S.screen = "done"; render();
    } catch (x) {
      logInfo("OP SUBMIT FAILED - " + errMsg(x));
      toast(errMsg(x) || "Submit failed", true);
    } finally { setBusy(false); }
  };

  var prevLogout = window.doLogout;
  window.doLogout = function () { S.op = null; remember(); S.opq = {}; rememberQ(); return prevLogout.apply(this, arguments); };

  // Add Retailers is part of the venue app (multi-retailer booking), not of the Open Portal app
  if (window.qhome && qhome.addOpen) {
    var prevAdd = qhome.addOpen;
    qhome.addOpen = function () {
      if (S.op) { qapp._dialog("", "Add Retailers is not available for an Open Portal (post-venue) order.", [["OK", null]]); return; }
      return prevAdd.apply(this, arguments);
    };
  }

  // (no badge: the real 8.10 app shows no Open Portal marker - CONFIRM ORDER in the cart is the only sign)
  if (S.op) render();
})();
