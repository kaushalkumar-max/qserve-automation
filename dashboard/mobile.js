// Phones and small screens: the live simulator sits below everything else, so when a test starts
// jump to it, keep the screen awake while the test runs (a locked phone pauses the page), and show a
// small "keep this open" bar. Watches the status pill that app.js updates; changes nothing else.
const narrow = () => window.matchMedia("(max-width: 1150px)").matches;
let wasRunning = false, lock = null, bar = null;

async function keepAwake(on) {
  try {
    if (on && !lock && navigator.wakeLock) { lock = await navigator.wakeLock.request("screen"); lock.addEventListener?.("release", () => { lock = null; }); }
    if (!on && lock) { await lock.release(); lock = null; }
  } catch { lock = null; /* not supported or not allowed - the bar still asks to keep the screen on */ }
}

function showBar(on) {
  if (on && !bar) {
    bar = document.createElement("div");
    bar.className = "mbar";
    bar.innerHTML = `<span class="spin"></span><span>Test running - keep this screen open</span><button type="button">Watch ↓</button>`;
    bar.querySelector("button").onclick = () => document.getElementById("live")?.scrollIntoView({ behavior: "smooth", block: "start" });
    document.body.appendChild(bar);
  }
  if (!on && bar) { bar.remove(); bar = null; }
}

function check() {
  const running = /test running/i.test(document.getElementById("runnerPill")?.textContent || "");
  if (running === wasRunning) return;
  wasRunning = running;
  keepAwake(running);
  if (!narrow()) return showBar(false);
  showBar(running);
  if (running) setTimeout(() => document.getElementById("live")?.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
}

new MutationObserver(check).observe(document.body, { subtree: true, childList: true, characterData: true });
// a phone that was locked drops the wake lock - take it again when the page is back on screen
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && wasRunning) keepAwake(true); });
