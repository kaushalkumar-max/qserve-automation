// The simulator page brings the app screens itself (api/sim-page.js). This only helps a page that came without them:
// it adds them after the page has loaded.
const VER = "28";
const FILES = ["/sim-reports.js", "/sim-booking.js", "/sim-home.js", "/sim-openportal.js", "/sim-grid.js", "/sim-rating.js"];   // sim-openportal.js only acts for Open Portal retailers
setInterval(() => {
  for (const f of document.querySelectorAll("iframe")) {
    try {
      const W = f.contentWindow, d = f.contentDocument;
      if (!W || !d || !/\/debug-app/.test(W.location.pathname)) continue;
      if (W.__qhook || typeof W.render !== "function" || !d.getElementById("screen")) continue;
      W.__qhook = true;
      const next = (i) => {
        if (i >= FILES.length) { W.__qready = 1; return; }
        const s = d.createElement("script");
        s.src = FILES[i] + "?v=" + VER;
        s.onload = () => next(i + 1);
        s.onerror = () => { W.__qhook = false; };
        d.head.appendChild(s);
      };
      next(0);
    } catch { /* not ready yet */ }
  }
}, 400);
