// Render's free plan puts the runner to sleep after ~15 idle minutes.
// While this dashboard is open, ping it so it stays (or wakes up) ready to run tests.
const RUNNER_URL = "https://qserve-live-runner.onrender.com/";
const ping = () => fetch(RUNNER_URL, { mode: "no-cors", cache: "no-store" }).catch(() => {});
ping();
setInterval(ping, 4 * 60 * 1000);
document.addEventListener("click", (e) => { if (e.target.closest('[data-act="run"]')) ping(); }, true);
