/* QServe 8.10 Rating and RTB retailers, rebuilt inside the App Simulator from the real app (web build 8.10.002):
 *
 * Rating retailer (RetailerType 2): the option's sheet has only grades - image, Option / MRP / WSP / Color, Remark,
 *   "Deselect", one button per grade (the session's DynamicRatings, e.g. A-F), "Grade: X" and "Add to cart".
 *   No sizes, no sets: the cart line carries the grade only (api/Order/Save Rating). The cart is a table per brand:
 *   Category x grade counts and the option count.
 * RTB retailer (RetailerType 6): the drawer has "Rating to Qty Conversion" - for every Brand | Category a table
 *   Size x grade (the ratio of each size for each grade), Double / Triple Digit, "Copy Last" and Save. The app keeps
 *   it on the phone (no server call). The option's sheet has "See Ratio", "Deselect", the grades, Double / Triple
 *   Digit, the size boxes, the offer-month sets and "Add to cart": tapping a grade fills the size boxes from the
 *   conversion table, the tester adds a set (+) and adds to cart. The line carries the grade, the sizes and the sets.
 * Needs sim-booking.js (window.qapp._int).
 */
(function () {
  if (window.qrate) return;
  if (typeof S === "undefined" || !window.qapp || !qapp._int) return;
  var I = qapp._int(), B = I.B, e = I.e, q = I.q;
  function rt() { return S.session ? +S.session.RetailerType : 0; }
  // the grades the real 8.10 app shows: a Rating retailer gets the portal's rating list (Config.ConfigRatings, e.g.
  // A-F), an RTB retailer the session's DynamicRatings (e.g. A-D, the columns of its conversion table)
  function grades() {
    var s = S.session || {}, cr = ((s.Config || {}).ConfigRatings || []).filter(function (r) { return r && r.Rating; })
      .sort(function (a, b) { return (+a.RatingOrder || 0) - (+b.RatingOrder || 0); }).map(function (r) { return String(r.Rating); });
    var dyn = (s.DynamicRatings && s.DynamicRatings.length ? s.DynamicRatings : s.RatingClusters) || [];
    dyn = dyn.map(function (x) { return typeof x === "string" ? x : (x && (x.Rating || x.Name || x.Value)) || ""; }).filter(Boolean);
    return rt() === 2 ? (cr.length ? cr : dyn) : (dyn.length ? dyn : cr.slice(0, 4));
  }
  // ---- RTB conversion tables, kept on the phone per retailer: { "Brand|Category": { grade: { size: n } } } ----
  function confKey() { return "qapp.rtb." + (S.session ? S.session.RetailerCode : ""); }
  function confAll() { try { return JSON.parse(I.ls(confKey()) || "{}") || {}; } catch (x) { return {}; } }
  function confSave(all) { I.ls(confKey(), JSON.stringify(all)); }
  function catKey(p) { return String(p.Brand).trim() + "|" + String(p.Category).trim(); }
  function catList() {
    var seen = {}, out = [];
    (S.products || []).forEach(function (p) {
      if (!p.Brand || !p.Category) return;
      var k = catKey(p); if (!seen[k]) { seen[k] = { brand: String(p.Brand).trim(), category: String(p.Category).trim(), key: k, sizes: [] }; out.push(seen[k]); }
      I.sizesOf(p).forEach(function (s) { if (seen[k].sizes.indexOf(s.size) < 0) seen[k].sizes.push(s.size); });
    });
    return out;
  }
  var C = { open: {}, edit: {}, last: null };
  // the drawer's two-arrow icon (Icons.swap_horiz)
  var SWAP = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#fff" d="M6.99 11 3 15l3.99 4v-3H14v-2H6.99v-3zM21 9l-3.99-4v3H10v2h7.01v3L21 9z"/></svg>');   // config page state: open accordions, values being typed

  var qrate = window.qrate = {
    on: function () { return rt() === 2 || rt() === 6; },
    rating: function () { return rt() === 2; },
    rtb: function () { return rt() === 6; },
    grades: grades,
    conf: confAll,
    // sheet state: the grade from the cart line (RTB keeps sizes/sets from sim-booking's loadSheet)
    load: function (p) {
      if (!p) return;
      var c = findCart(p.Option);
      B.grade = c && !c.deleted ? (c.rating || "") : "";
      if (rt() === 2) { B.vals = {}; B.months = {}; }
    },
    sheet: function (p) { return rt() === 2 ? vRating(p) : rt() === 6 ? vRtb(p) : null; },
    // Add to cart. Rating: the grade is the whole booking. RTB: sim-booking's add (sizes x sets) with the grade.
    add: function (p) {
      if (rt() === 2) {
        var c = findCart(p.Option), g = B.grade || "";
        if (!g) {
          if (c && !c.deleted) { removeFromCart(p.Option); B.sheet = false; go("products"); return true; }
          I.dialog("", "Please select a grade.", [["OK", null]]); return true;
        }
        if (c) { c.rating = g; c.ratios = {}; c.months = {}; c.deleted = false; c.dirty = true; c.remark = B.remark; }
        else S.cart.push({ guid: uuid(), option: p.Option, ratios: {}, months: {}, rating: g, remark: B.remark, deleted: false, dirty: true });
        saveCartLocal(); logInfo("Cart: " + p.Option + " rated " + g + " - syncs on the next cycle");
        B.sheet = false; go("products");
        return true;
      }
      return false;
    },
    pick: function (g) {
      B.grade = B.grade === g && rt() === 2 ? B.grade : g;
      if (rt() === 6) {
        var p = I.prod(), t = p && (confAll()[catKey(p)] || {})[g];
        if (!t) { I.dialog("", "Please fill the Rating to Qty Conversion for " + e(p ? p.Brand + " | " + p.Category : "this category") + " first.", [["OK", null]]); return; }
        I.sizesOf(p).forEach(function (s) { if (!s.dis && p.Deactivated !== true) B.vals[s.size] = +t[s.size] ? String(+t[s.size]) : ""; });
      }
      render();
    },
    deselect: function () {
      B.grade = "";
      if (rt() === 6) Object.keys(B.vals).forEach(function (k) { B.vals[k] = ""; });
      render();
    },
    seeRatio: function () {
      var p = I.prod(); if (!p) return;
      var t = confAll()[catKey(p)], gs = grades(), sizes = I.sizesOf(p).map(function (s) { return s.size; });
      if (!t) { I.dialog("Ratio", "No ratio saved for " + e(p.Brand + " | " + p.Category) + " in Rating to Qty Conversion.", [["OK", null]]); return; }
      I.dialog(e(p.Brand + " | " + p.Category), '<table class="qr-tbl"><tr><th>Size</th>' + gs.map(function (g) { return "<th>" + e(g) + "</th>"; }).join("") + "</tr>" +
        sizes.map(function (s) { return "<tr><td>" + e(s) + "</td>" + gs.map(function (g) { return "<td>" + (+((t[g] || {})[s]) || 0) + "</td>"; }).join("") + "</tr>"; }).join("") + "</table>", [["OK", null]]);
    },
    // ---- drawer + config page ----
    drawerItems: function () {
      return rt() === 6 ? [[SWAP, "Rating to Qty Conversion", "qapp.drawer(false);qrate.openConf()"]] : [];
    },
    openConf: function () { C.open = {}; C.edit = {}; go("rtbconf"); },
    toggle: function (k) {
      if (C.open[k]) delete C.open[k];
      else { C.open[k] = true; if (!C.edit[k]) C.edit[k] = JSON.parse(JSON.stringify(confAll()[k] || {})); }
      render();
    },
    cell: function (el) {
      var v = el.value.replace(/\D/g, "").slice(0, I.mode()); if (v !== el.value) el.value = v;
      var k = el.getAttribute("data-key"), g = el.getAttribute("data-grade"), s = el.getAttribute("data-size");
      ((C.edit[k] = C.edit[k] || {})[g] = C.edit[k][g] || {})[s] = v === "" ? 0 : +v;
    },
    copyLast: function (k) {
      var all = confAll(), src = C.last && all[C.last] ? all[C.last] : null;
      if (!src) { var ks = Object.keys(all).filter(function (x) { return x !== k; }); src = ks.length ? all[ks[ks.length - 1]] : null; }
      if (!src) { I.dialog("", "Nothing saved yet to copy.", [["OK", null]]); return; }
      var cat = catList().filter(function (c) { return c.key === k; })[0], out = {};
      grades().forEach(function (g) {
        out[g] = {}; var row = src[g] || {}, vals = Object.keys(row).map(function (s) { return +row[s] || 0; });
        (cat ? cat.sizes : []).forEach(function (s, i) { out[g][s] = row[s] != null ? +row[s] || 0 : (vals.length ? vals[Math.min(i, vals.length - 1)] : 0); });
      });
      C.edit[k] = out; render();
    },
    saveConf: function (k) {
      var all = confAll(), t = C.edit[k] || {}, n = 0;
      Object.keys(t).forEach(function (g) { Object.keys(t[g]).forEach(function (s) { n += +t[g][s] || 0; }); });
      if (!n) { I.dialog("", "Please fill the size ratio for at least one grade.", [["OK", null]]); return; }
      all[k] = t; confSave(all); C.last = k;
      logInfo("RTB conversion saved: " + k);
      qapp.toast("Saved Successfully");
    },
    vConf: function () { return vConf(); },
    // ---- cart tab (Rating: Category x grade counts) ----
    cartTab: function () { return rt() === 2 ? vRatingCart() : null; },
    // test hooks
    state: function () { return { grade: B.grade, vals: B.vals, months: B.months, conf: confAll(), open: Object.keys(C.open) }; }
  };

  /* ---------------- sheets ---------------- */
  function top(p) {
    var wsp = true;
    return '<button class="qa-remark" id="qaRemark" onclick="qapp.remarkOpen()" title="Remark"><img src="' + I.A + 'add_remark.svg" alt=""></button>' +
      '<div class="qa-top"><div class="qa-simg"><img src="' + e(p.ImageThumbNail || "") + '" onerror="this.src=\'' + I.A + 'no_image.png\'" alt="">' +
      (B.grade ? '<div class="qa-badge qrt-gb" id="qaSheetBadge">' + I.ICON.check + '<b>' + e(B.grade) + '</b></div>' : "") + '</div>' +
      '<div class="qa-info"><div class="qa-irow"><span class="g">' + e(I.hd("Option", "Option")) + '</span><span> ' + e(p.Option) + '</span></div>' +
      '<div class="qa-irow"><span class="g">' + e(I.hd("MRP", "MRP")) + '</span><span class="pm">₹ ' + Math.trunc(+p.MRP || 0) + '</span></div>' +
      (wsp ? '<div class="qa-irow"><span class="g">WSP</span><span class="pm">₹ ' + Math.trunc(+p.WSP || 0) + '</span></div>' : "") +
      '<div class="qa-irow"><span class="g">' + e(I.hd("Color", "Color")) + '</span><span> ' + e(p.Color) + '</span></div></div></div>';
  }
  function gradeGrid(list) {
    return '<div class="qrt-grades">' + list.map(function (g) {
      return '<button class="qrt-g' + (B.grade === g ? " on" : "") + '" data-grade="' + e(g) + '" onclick="qrate.pick(\'' + q(g) + '\')">' + e(g) + '</button>';
    }).join("") + '</div>';
  }
  function vRating(p) {
    return '<div class="qa-scrim" id="qaSheetScrim" onclick="qapp.closeSheet()"></div>' +
      '<div class="qa-sheet qrt-sheet" id="qaSheet"><div class="qa-handle"></div><div class="qa-sheet-in">' + top(p) +
      '<div class="qrt-acts"><span style="flex:1"></span><button class="qrt-btn" id="qrtDeselect" onclick="qrate.deselect()">⊘ Deselect</button></div>' +
      gradeGrid(grades()) +
      '<div class="qa-line"></div>' +
      '<div class="qa-addrow"><div class="qa-tot"><span>Grade:</span><b id="qrtGrade">' + e(B.grade || "") + '</b></div>' +
      '<button class="qa-add" id="qaAdd" onclick="qapp.add()"><img src="' + I.A + 'add_to_cart.svg" alt=""><span>Add to cart</span></button></div>' +
      '<div style="height:20px"></div></div></div>';
  }
  function vRtb(p) {
    var lq = I.liveQty();
    var sizes = I.sizesOf(p).map(function (s, i) {
      var dis = p.Deactivated === true || s.dis;
      return '<label class="qa-size' + (dis ? " dis" : "") + '"><input data-size="' + e(s.size) + '" data-i="' + i + '" inputmode="numeric" maxlength="' + I.mode() + '" placeholder=" "' +
        ' value="' + e(B.vals[s.size] || "") + '"' + (dis ? " disabled" : "") + ' onfocus="this.select()" oninput="qapp.typed(this)"><span>' + e(s.size) + '</span></label>';
    }).join("");
    var months = I.monthsOf(p).map(function (m) {
      return '<div class="qa-mrow"><span class="qa-mname">' + e(m) + '</span>' +
        '<div class="qa-pill"><button class="qa-mminus" data-month="' + e(m) + '" onclick="qapp.month(\'' + q(m) + '\',-1)">' + I.ICON.minus + '</button>' +
        '<b class="qa-sets" data-month="' + e(m) + '">' + (B.months[m] || 0) + '</b>' +
        '<button class="qa-mplus" data-month="' + e(m) + '"' + (p.Deactivated === true ? " disabled" : "") + ' onclick="qapp.month(\'' + q(m) + '\',1)">' + I.ICON.plus + '</button></div></div>';
    }).join("");
    return '<div class="qa-scrim" id="qaSheetScrim" onclick="qapp.closeSheet()"></div>' +
      '<div class="qa-sheet qrt-sheet" id="qaSheet"><div class="qa-handle"></div><div class="qa-sheet-in">' + top(p) +
      '<div class="qrt-acts"><span style="flex:1"></span><button class="qrt-btn" id="qrtSeeRatio" onclick="qrate.seeRatio()">See Ratio ⓘ</button>' +
      '<button class="qrt-btn" id="qrtDeselect" onclick="qrate.deselect()">⊘ Deselect</button></div>' +
      gradeGrid(grades()) +
      '<div class="qa-digits"><button id="qaDouble" class="' + (B.dbl ? "on" : "") + '" onclick="qapp.digit(2)">Double Digit</button>' +
      '<button id="qaTriple" class="' + (B.tri ? "on" : "") + '" onclick="qapp.digit(3)">Triple Digit</button></div>' +
      '<div class="qa-sizes">' + sizes + '</div>' +
      '<div class="qa-months">' + months + '</div>' +
      '<div class="qa-line"></div>' +
      '<div class="qa-addrow"><div class="qa-tot"><span>Total:</span><b id="qaTotal">' + lq + '</b></div>' +
      '<button class="qa-add" id="qaAdd" onclick="qapp.add()"><img src="' + I.A + 'add_to_cart.svg" alt=""><span>Add to cart</span></button></div>' +
      '<div style="height:20px"></div></div></div>';
  }

  /* ---------------- Rating to Qty Conversion Config ---------------- */
  function vConf() {
    var gs = grades(), all = confAll(), saved = Object.keys(all).length;
    var list = catList().map(function (c) {
      var open = !!C.open[c.key], t = C.edit[c.key] || all[c.key] || {};
      var body = "";
      if (open) {
        var rows = c.sizes.map(function (s) {
          return '<tr><td class="sz">' + e(s) + '</td>' + gs.map(function (g) {
            var v = (t[g] || {})[s];
            return '<td><input class="qrt-cell" data-key="' + e(c.key) + '" data-grade="' + e(g) + '" data-size="' + e(s) + '" inputmode="numeric" maxlength="' + I.mode() + '" placeholder="0"' +
              ' value="' + (+v ? +v : "") + '" onfocus="this.select()" oninput="qrate.cell(this)"></td>';
          }).join("") + '</tr>';
        }).join("");
        body = '<div class="qrt-cbody">' +
          (saved && !(all[c.key] && Object.keys(all).length === 1) ? '<button class="qrt-copy" onclick="qrate.copyLast(\'' + q(c.key) + '\')">⧉ Copy Last</button>' : "") +
          '<div class="qa-digits"><button class="' + (B.dbl ? "on" : "") + '" onclick="qapp.digit(2)">Double Digit</button>' +
          '<button class="' + (B.tri ? "on" : "") + '" onclick="qapp.digit(3)">Triple Digit</button></div>' +
          '<div class="qrt-tw"><table class="qrt-ct"><thead><tr><th>Size</th>' + gs.map(function (g) { return '<th>' + e(g) + '</th>'; }).join("") + '</tr></thead><tbody>' + rows + '</tbody></table></div>' +
          '<button class="qrt-save" onclick="qrate.saveConf(\'' + q(c.key) + '\')">Save</button></div>';
      }
      return '<div class="qrt-acc' + (open ? " open" : "") + '" data-key="' + e(c.key) + '"><div class="qrt-ah" onclick="qrate.toggle(\'' + q(c.key) + '\')">' +
        '<span>Brand: ' + e(c.brand) + ' | Category: ' + e(c.category) + '</span>' + I.ICON.chev + '</div>' + body + '</div>';
    }).join("");
    return '<div class="qa-page"><div class="qa-bar"><button class="qa-iconbtn" id="qaBack" onclick="go(\'home\')" aria-label="Back">' + I.ICON.back + '</button>' +
      '<div class="qa-title l qrt-title">Rating to Qty Conversion Config</div></div>' +
      '<div class="qa-body qrt-conf"><div class="qrt-hint">* Fill the size ratio respective to grade in below category.</div>' + list + '<div style="height:30px"></div></div>' + I.overlays() + '</div>';
  }

  /* ---------------- Rating cart: per brand, Category x grade ---------------- */
  function vRatingCart() {
    var gs = grades(), groups = {}, order = [];
    activeCart().forEach(function (c) {
      // opened after the venue, the real app also lists options that only got pieces (Order Module Excel): counted, no grade
      var p = S.prodByOption[c.option]; if (!p || (!c.rating && !S.op)) return;
      var b = p.Brand || "", cat = p.Category || "";
      if (!groups[b]) { groups[b] = { brand: b, rows: {}, ro: [] }; order.push(b); }
      var g = groups[b]; if (!g.rows[cat]) { g.rows[cat] = { n: 0 }; g.ro.push(cat); }
      if (c.rating) g.rows[cat][c.rating] = (g.rows[cat][c.rating] || 0) + 1;
      g.rows[cat].n++;
    });
    if (!order.length) return I.cartShell(I.syncStrip() + '<div class="qa-empty"><img src="' + I.A + 'empty_cart.svg" alt="Cart is empty"></div>');
    var tiles = order.map(function (b) {
      var g = groups[b], key = "R|" + b, open = !B.collapsed[key], tot = { n: 0 };
      var rows = g.ro.map(function (cat) {
        var r = g.rows[cat]; tot.n += r.n; gs.forEach(function (x) { tot[x] = (tot[x] || 0) + (r[x] || 0); });
        return '<tr><td class="lk">' + e(cat) + '</td>' + gs.map(function (x) { return '<td>' + (r[x] || 0) + '</td>'; }).join("") + '<td>' + r.n + '</td></tr>';
      }).join("");
      return '<div class="qa-ctile' + (open ? " open" : "") + '" data-brand="' + e(b) + '"><div class="qa-chead" onclick="qapp.collapse(\'' + q(key) + '\')"><div style="flex:1"><div class="qa-ctitle">' + e(b) + '</div></div>' + I.ICON.chev + '</div>' +
        (open ? '<div class="qa-div"></div><div class="qa-scroll"><table class="qa-tbl qrt-ctbl"><thead><tr><th>' + e(I.hd("Category", "Category")) + '</th>' + gs.map(function (x) { return '<th>' + e(x) + '</th>'; }).join("") +
          '<th>' + e(I.hd("Option", "Option")) + '</th></tr></thead><tbody>' + rows +
          '<tr class="tot"><td>Total :</td>' + gs.map(function (x) { return '<td>' + (tot[x] || 0) + '</td>'; }).join("") + '<td>' + tot.n + '</td></tr></tbody></table></div>' : "") + '</div>';
    }).join("");
    return I.cartShell(I.syncStrip() + '<div class="qa-ctiles">' + tiles + '</div>');
  }

  // what the real app sends for a rated option (Rating retailer): every size with ratio 0 and every offer month with
  // 0 sets, next to the grade (seen on the server: SizeWiseRatios = 0, OfferMonthWiseSets = 0). The simulator's own
  // toOrderItem leaves out zero rows, so a Rating retailer's lines are written the app's way here.
  if (typeof window.toOrderItem === "function" && !window.toOrderItem.__rt) {
    var prevItem = window.toOrderItem;
    window.toOrderItem = function (c) {
      var o = prevItem.apply(this, arguments);
      if (rt() === 2 && c && c.rating) {
        var p = S.prodByOption[c.option];
        if (p) {
          o.SizeWiseRatios = I.sizesOf(p).map(function (sz) { return { Size: sz.size, Ratio: 0 }; });
          o.OfferMonthWiseSets = I.monthsOf(p).map(function (m) { return { OfferMonth: m, Sets: 0 }; });
        }
      }
      return o;
    };
    window.toOrderItem.__rt = true;
  }

  var css = document.createElement("style");
  css.textContent =
    ".qrt-acts{display:flex;gap:8px;padding:14px 20px 4px}.qrt-btn{border:1px solid #ccc;background:#fff;border-radius:6px;padding:8px 12px;font:500 13px 'Nunito Sans',sans-serif;color:#333;cursor:pointer;box-shadow:0 1px 2px rgba(0,0,0,.15)}" +
    ".qrt-grades{display:grid;grid-template-columns:repeat(3,68px);justify-content:center;gap:20px 30px;padding:16px 0 20px}" +
    ".qrt-g{width:68px;height:68px;border-radius:6px;border:1px solid #ddd;background:#fff;box-shadow:0 2px 4px rgba(0,0,0,.2);font:500 16px 'Nunito Sans',sans-serif;color:#333;cursor:pointer}" +
    ".qrt-g:nth-child(4):last-child{grid-column:2}.qrt-g.on{background:" + I.SUB + ";border-color:" + I.SUB + ";color:" + I.PRIMARY + ";font-weight:700}" +
    ".qrt-gb b{font-size:16px}.qrt-title{font-style:italic;flex:1}" +
    ".qrt-conf{background:#fff;padding:0 12px}.qrt-hint{font-size:12px;color:#333;padding:10px 0 8px}" +
    ".qrt-acc{border-radius:4px;box-shadow:0 1px 3px rgba(0,0,0,.25);margin:0 0 6px;background:#fff}.qrt-ah{display:flex;align-items:center;justify-content:space-between;padding:16px 12px;font-size:14px;color:#333;cursor:pointer;min-height:26px}" +
    ".qrt-acc.open .qrt-ah{color:#2196F3}.qrt-acc.open .qa-chev{transform:rotate(180deg)}.qrt-acc.open .qa-chev path{fill:#2196F3}" +
    ".qrt-cbody{padding:0 0 10px}.qrt-copy{display:block;width:calc(100% - 16px);margin:0 8px 10px;background:#FF9800;color:#fff;border:0;border-radius:10px;height:34px;font:600 14px 'Nunito Sans',sans-serif;cursor:pointer}" +
    ".qrt-tw{overflow-x:auto}.qrt-ct{border-collapse:collapse;width:100%;font-size:13px}.qrt-ct th,.qrt-ct td{border:1px solid #ddd;text-align:center;height:46px;min-width:60px}" +
    ".qrt-ct th{font-weight:600}.qrt-ct td.sz{font-size:12px}.qrt-cell{width:52px;border:0;text-align:center;font-size:14px;background:transparent;outline:none}.qrt-cell::placeholder{color:#bbb}" +
    ".qrt-save{display:block;width:calc(100% - 16px);margin:10px 8px 0;height:42px;border:0;border-radius:12px;background:" + I.PRIMARY + ";color:#fff;font:700 17px 'Nunito Sans',sans-serif;cursor:pointer}" +
    ".qrt-ctbl th,.qrt-ctbl td{text-align:center}";
  document.head.appendChild(css);
  if (typeof render === "function" && S.session && qrate.on()) render();
})();
