// Adds the app's Reports tab (sim-reports.js) to the simulator frame each time it loads.
const VER = "2";
setInterval(() => {
  for (const f of document.querySelectorAll("iframe")) {
    try {
      const W = f.contentWindow, d = f.contentDocument;
      if (!W || !d || !/\/debug-app/.test(W.location.pathname)) continue;
      if (W.__qrep || W.__qrepLoading || typeof W.render !== "function" || !d.getElementById("screen")) continue;
      W.__qrepLoading = true;
      const s = d.createElement("script");
      s.src = "/sim-reports.js?v=" + VER;
      s.onerror = () => { W.__qrepLoading = false; };
      d.head.appendChild(s);
    } catch { /* not ready yet */ }
  }
}, 400);
