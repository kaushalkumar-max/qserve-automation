// Adds the app screens rebuilt from the app source to the simulator frame each time it loads:
// sim-reports.js (Reports tab) then sim-booking.js (booking page, cart, signature, submitted screen).
const VER = "26";
const FILES = ["/sim-reports.js", "/sim-booking.js", "/sim-home.js", "/sim-openportal.js", "/sim-grid.js", "/sim-rating.js"];   // sim-openportal.js only acts for Open Portal retailers
setInterval(() => {
  for (const f of document.querySelectorAll("iframe")) {
    try {
      const W = f.contentWindow, d = f.contentDocument;
      if (!W || !d || !/\/debug-app/.test(W.location.pathname)) continue;
      if (W.__qhook || typeof W.render !== "function" || !d.getElementById("screen")) continue;
      W.__qhook = true;
      const next = (i) => {
        if (i >= FILES.length) return;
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
