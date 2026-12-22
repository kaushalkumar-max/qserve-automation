// The simulator page for one portal. The simulator itself lives on the debug server (/debug-app) and calls /api/...;
// for QA it is served from here with a small script at the top of <head> that sends every /api/ call to /qa/api/
// (vercel.json sends /qa/api to qa.qartsolutions.com) - from the page's very first request, and only in that frame,
// so two dashboard tabs on different portals never mix. Debug is served the same way, without the routing.
const SRC = "https://debug.qartsolutions.com/debug-app";

const wrapper = (prefix) => `<script>(function(){var P=${JSON.stringify(prefix)};window.__qPortalPage=P?"qa":"debug";
function fx(u){try{if(typeof u!=="string")return u;if(u.indexOf("/api/")===0)return P+u;var o=location.origin+"/api/";if(u.indexOf(o)===0)return location.origin+P+u.slice(location.origin.length);}catch(e){}return u;}
var f=window.fetch;if(f)window.fetch=function(i,o){if(typeof i==="string")i=fx(i);else if(i&&i.url){var n=fx(i.url);if(n!==i.url)i=new Request(n,i);}return f.call(this,i,o);};
var op=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){arguments[1]=fx(String(u));return op.apply(this,arguments);};
var sb=navigator.sendBeacon&&navigator.sendBeacon.bind(navigator);if(sb)navigator.sendBeacon=function(u,d){return sb(fx(u),d);};})();</script>`;

// each dashboard tab is its own phone: the simulator's saved carts and settings stay in that tab
const ownStore = `<script>try{Object.defineProperty(window,"localStorage",{configurable:true,get:function(){return window.sessionStorage;}});}catch(e){}</script>`;

// The app screens rebuilt from the app source (Reports, booking page, cart, Home, Open Portal, grids, rating) come with the
// page itself, in this order, right after its own script. __qhook tells sim-hook.js that they are here; __qready is set
// when the last one has run, and a test starts only then.
const FILES = ["/sim-reports.js", "/sim-booking.js", "/sim-home.js", "/sim-openportal.js", "/sim-grid.js", "/sim-rating.js"];
const VER = (process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now())).slice(0, 10);
const screens = FILES.map((f) => `<script src="${f}?v=${VER}" onerror="window.__qmissing='${f}'"></script>`).join("") + "<script>window.__qready=1</script>";

module.exports = async (req, res) => {
  const portal = String(req.query?.portal || "debug").toLowerCase() === "qa" ? "qa" : "debug";
  try {
    const r = await fetch(SRC, { headers: { "Cache-Control": "no-cache" } });
    let html = await r.text();
    // first in <head>: timers that keep running in a background tab, then (QA) the call routing
    html = html.replace(/<head([^>]*)>/i, (m) => m + ownStore + "<script>window.__qhook=true</script>" + "<style>*{scrollbar-width:none!important}*::-webkit-scrollbar{display:none!important}</style>" + '<script src="/bg_timers.js"></script>' + (portal === "qa" ? wrapper("/qa") : ""));
    const at = html.toLowerCase().lastIndexOf("</body>");
    html = at >= 0 ? html.slice(0, at) + screens + html.slice(at) : html + screens;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.status(r.status).send(html);
  } catch (e) {
    res.status(502).send("Simulator page unavailable: " + String(e.message || e));
  }
};
