#!/usr/bin/env python3
"""
QServe live test runner (runs on Render).

Polls Supabase for queued test runs, runs each on the web App Simulator in
headless Chrome, and reports back live:
  - phone screen ~1 frame/second   -> storage runs/<run_id>/live.jpg + test_runs.frame_seq
  - step progress + step shots      -> test_runs.steps, storage runs/<run_id>/steps/NN.jpg
  - server proof                    -> order id, API status codes, latest server order before/after
  - real portal before/after        -> storage runs/<run_id>/portal_before.png / portal_after.png
                                       (only when PORTAL_* settings are configured)

Environment:
  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY   required
  RUNNER_ID                                  optional name shown in the dashboard
  PORTAL_LOGIN_URL, PORTAL_USER, PORTAL_PASSWORD, PORTAL_REPORT_URL   optional
      (PORTAL_REPORT_URL may contain {retailer})
  PORT                                       health check port (Render web service)
"""
from __future__ import annotations

import json
import os
import socket
import sys
import threading
import time
import traceback
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer

import requests
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "ci", "sim"))
sys.path.insert(0, os.path.join(HERE, "..", "ci"))
import qserve_api  # noqa: E402
import run_sim as S  # noqa: E402

SB = os.environ.get("SUPABASE_URL", "").rstrip("/")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
RUNNER_ID = os.environ.get("RUNNER_ID") or f"render-{socket.gethostname()[:12]}"
BUCKET = "qserve"
CDP_PORT = 9333
H = {"apikey": KEY, "Authorization": f"Bearer {KEY}"}
STATE = {"current_run": None, "last_poll": None, "runs_done": 0}


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


# ---------------- Supabase helpers ----------------

def db_get(table: str, params: dict) -> list:
    r = requests.get(f"{SB}/rest/v1/{table}", headers=H, params=params, timeout=20)
    r.raise_for_status()
    return r.json()


def db_patch(table: str, match: dict, patch: dict) -> list:
    params = {k: f"eq.{v}" for k, v in match.items()}
    r = requests.patch(f"{SB}/rest/v1/{table}", params=params, json=patch, timeout=20,
                       headers={**H, "Content-Type": "application/json", "Prefer": "return=representation"})
    if not r.ok:
        print(f"[db_patch] {r.status_code} {r.text[:200]}", flush=True)
        return []
    return r.json()


def db_upsert(table: str, row: dict) -> None:
    requests.post(f"{SB}/rest/v1/{table}", json=row, timeout=20,
                  headers={**H, "Content-Type": "application/json", "Prefer": "resolution=merge-duplicates"})


def put_file(path: str, data: bytes, ctype: str) -> bool:
    r = requests.post(f"{SB}/storage/v1/object/{BUCKET}/{path}", data=data, timeout=30,
                      headers={**H, "Content-Type": ctype, "x-upsert": "true", "cache-control": "no-cache"})
    if not r.ok:
        print(f"[storage] {path}: {r.status_code} {r.text[:150]}", flush=True)
    return r.ok


# ---------------- background: heartbeat + health ----------------

def heartbeat_loop():
    while True:
        try:
            db_upsert("runner_status", {"runner_id": RUNNER_ID, "last_seen": now(),
                                        "current_run": STATE["current_run"],
                                        "info": {"platform": "App Simulator (headless Chrome)",
                                                 "runs_done": STATE["runs_done"]}})
        except Exception as e:  # noqa: BLE001
            print(f"[heartbeat] {e}", flush=True)
        time.sleep(5)


class Health(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        body = json.dumps({"ok": True, "runner": RUNNER_ID, **STATE}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):  # silence
        pass


def start_health_server():
    port = int(os.environ.get("PORT", "10000"))
    threading.Thread(target=HTTPServer(("0.0.0.0", port), Health).serve_forever, daemon=True).start()


# ---------------- live phone frames ----------------

class FrameStreamer:
    """Second Playwright connection (own thread) that screenshots the phone ~1/s."""

    def __init__(self, run_id: str):
        self.run_id, self.seq, self._stop = run_id, 0, threading.Event()
        self.thread = threading.Thread(target=self._loop, daemon=True)

    def start(self):
        self.thread.start()

    def stop(self):
        self._stop.set()
        self.thread.join(timeout=10)

    def _loop(self):
        try:
            with sync_playwright() as p2:
                browser = p2.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP_PORT}")
                page = None
                while not self._stop.is_set():
                    if page is None or page.is_closed():
                        page = next((pg for c in browser.contexts for pg in c.pages
                                     if "debug-app" in pg.url or "/debug" in pg.url), None)
                        if page is None:
                            time.sleep(0.5)
                            continue
                    t0 = time.time()
                    try:
                        shot = page.locator("#phone").screenshot(type="jpeg", quality=60, timeout=3000)
                        if put_file(f"runs/{self.run_id}/live.jpg", shot, "image/jpeg"):
                            self.seq += 1
                            db_patch("test_runs", {"run_id": self.run_id}, {"frame_seq": self.seq,
                                     "live_frame_path": f"runs/{self.run_id}/live.jpg"})
                    except Exception:  # noqa: BLE001
                        page = None
                    time.sleep(max(0.0, 1.0 - (time.time() - t0)))
        except Exception as e:  # noqa: BLE001
            print(f"[frames] stopped: {e}", flush=True)


# ---------------- real portal screenshots (optional) ----------------

def portal_configured() -> bool:
    return all(os.environ.get(k) for k in ("PORTAL_LOGIN_URL", "PORTAL_USER", "PORTAL_PASSWORD", "PORTAL_REPORT_URL"))


def portal_shot(pw, run_id: str, retailer: str, label: str) -> str | None:
    """Log into the admin portal and screenshot the report page for this retailer."""
    browser = pw.chromium.launch()
    try:
        page = browser.new_context(viewport={"width": 1440, "height": 1000}).new_page()
        page.goto(os.environ["PORTAL_LOGIN_URL"], wait_until="domcontentloaded", timeout=45000)
        user = page.locator("input[type=email], input[name*=user i], input[id*=user i], "
                            "input[name*=mobile i], input[type=tel], input[type=text]").first
        user.fill(os.environ["PORTAL_USER"])
        page.locator("input[type=password]").first.fill(os.environ["PORTAL_PASSWORD"])
        page.locator("input[type=password]").first.press("Enter")
        page.wait_for_load_state("networkidle", timeout=45000)
        page.goto(os.environ["PORTAL_REPORT_URL"].replace("{retailer}", retailer),
                  wait_until="networkidle", timeout=60000)
        page.wait_for_timeout(2000)
        path = f"runs/{run_id}/portal_{label}.png"
        return path if put_file(path, page.screenshot(full_page=True), "image/png") else None
    finally:
        browser.close()


# ---------------- one run ----------------

def execute(pw, run: dict) -> None:
    run_id, case = run["run_id"], run["test_case_key"]
    STATE["current_run"] = run_id
    print(f"\n[run {run_id}] {case}", flush=True)
    server = (run.get("server_url") or "https://debug.qartsolutions.com").rstrip("/")
    S.SIM_URL = f"{server}/debug-app"
    qserve_api.BASE_URL = f"{server}/api"
    code = run.get("retailer_code") or ""
    password = ""
    if run.get("qr_id"):
        q = db_get("login_qrs", {"id": f"eq.{run['qr_id']}", "select": "password"})
        password = q[0]["password"] if q else ""
    build_version = ""
    if run.get("build_id"):
        b = db_get("builds", {"id": f"eq.{run['build_id']}", "select": "app_version"})
        build_version = (b[0].get("app_version") or "") if b else ""
    S.APP_VERSION = build_version
    notes: list[str] = []
    t0 = time.time()

    if case not in S.TESTS:
        db_patch("test_runs", {"run_id": run_id}, {"status": "error", "passed": False, "finished_at": now(),
                 "message": f"This runner doesn't know test case '{case}' yet."})
        return
    if not code or not password:
        db_patch("test_runs", {"run_id": run_id}, {"status": "error", "passed": False, "finished_at": now(),
                 "message": "No retailer login - upload a login QR first."})
        return

    def live(msg: str, **extra):
        db_patch("test_runs", {"run_id": run_id}, {"message": msg, **extra})

    # 1. Before: latest order on the server + real portal
    qty_before = None
    live("Reading the server before the test…")
    try:
        qty_before = qserve_api.snapshot(code, password)
    except Exception as e:  # noqa: BLE001
        notes.append(f"Could not read server orders before the test: {type(e).__name__}: {e}")
    portal_before = None
    if portal_configured():
        live("Capturing the real portal before the test…")
        try:
            portal_before = portal_shot(pw, run_id, code, "before")
        except Exception as e:  # noqa: BLE001
            notes.append(f"Portal screenshot (before) failed: {type(e).__name__}: {str(e)[:150]}")
    db_patch("test_runs", {"run_id": run_id}, {"qty_before": qty_before, "portal_before_path": portal_before})

    # 2. The test, with a live phone screen
    browser = pw.chromium.launch(args=[f"--remote-debugging-port={CDP_PORT}"])
    ctx = browser.new_context(viewport={"width": 1440, "height": 900})
    page = ctx.new_page()
    streamer = FrameStreamer(run_id)
    streamer.start()
    r = S.Run(page, case)
    r.save_shots = False
    step_names = run.get("step_names") or []

    def on_begin(idx: int, name: str):
        db_patch("test_runs", {"run_id": run_id}, {
            "status": "running", "current_step_index": idx, "current_step_name": name,
            "message": f"Step {idx + 1}/{max(len(step_names), idx + 1)}: {name}"})

    def on_end(rec: dict):
        shot_path = None
        try:
            img = page.locator("#phone").screenshot(type="jpeg", quality=70, timeout=5000)
            shot_path = f"runs/{run_id}/steps/{rec['index'] + 1:02d}.jpg"
            if not put_file(shot_path, img, "image/jpeg"):
                shot_path = None
        except Exception:  # noqa: BLE001
            pass
        clean = {k: v for k, v in rec.items() if k != "screenshot"}
        clean["shot"] = shot_path
        clean["at"] = now()
        r_steps.append(clean)
        db_patch("test_runs", {"run_id": run_id}, {"steps": r_steps})

    r_steps: list[dict] = []
    r.on_begin, r.on_end = on_begin, on_end
    passed, message = True, "All steps passed"
    try:
        S.TESTS[case](r, code, password)
    except S.StepFailed as e:
        passed, message = False, f"Failed at: {e}"
    except Exception as e:  # noqa: BLE001
        passed, message = False, f"Runner error: {type(e).__name__}: {str(e)[:200]}"
        traceback.print_exc()
    log = S.api_log(page) if not page.is_closed() else []
    calls = [{"method": m.group(1), "path": m.group(2), "tag": m.group(3), "status": int(m.group(4))}
             for m in (S.API_LINE.search(" ".join(line.split())) for line in reversed(log)) if m]
    bad = [c for c in calls if c["status"] >= 400]
    if bad:
        notes.append("API errors: " + ", ".join(f"{c['method']} {c['path']} -> {c['status']}" for c in bad))
    put_file(f"runs/{run_id}/api_log.txt", ("\n".join(reversed(log)) + "\n").encode(), "text/plain; charset=utf-8")
    streamer.stop()
    ctx.close()
    browser.close()

    # 3. After: server + real portal
    live("Reading the server after the test…")
    qty_after = None
    try:
        qty_after = qserve_api.snapshot(code, password)
    except Exception as e:  # noqa: BLE001
        notes.append(f"Could not read server orders after the test: {type(e).__name__}: {e}")
    portal_after = None
    if portal_configured():
        live("Capturing the real portal after the test…")
        try:
            portal_after = portal_shot(pw, run_id, code, "after")
        except Exception as e:  # noqa: BLE001
            notes.append(f"Portal screenshot (after) failed: {type(e).__name__}: {str(e)[:150]}")
    elif passed:
        notes.append("Portal screenshots are off until the portal login is configured on the runner.")

    db_patch("test_runs", {"run_id": run_id}, {
        "status": "passed" if passed else "failed", "passed": passed, "message": message,
        "duration_seconds": int(time.time() - t0), "finished_at": now(),
        "order_id": r.facts.get("order_id"), "api_calls": calls, "notes": notes + r.notes,
        "qty_after": qty_after, "portal_after_path": portal_after,
        "steps": r_steps, "steps_total": len(r_steps)})
    STATE["runs_done"] += 1
    print(f"[run {run_id}] {'passed' if passed else 'failed'} - {message}", flush=True)


def claim() -> dict | None:
    rows = db_get("test_runs", {"status": "eq.queued", "order": "created_at.asc", "limit": "1", "select": "*"})
    if not rows:
        return None
    got = db_patch("test_runs", {"run_id": rows[0]["run_id"], "status": "queued"},
                   {"status": "running", "runner_id": RUNNER_ID, "started_at": now(), "message": "Starting…"})
    return got[0] if got else None


def main():
    start_health_server()
    if not SB or not KEY:
        STATE["last_poll"] = "waiting for SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY"
        print("Runner is waiting: add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the Render "
              "environment settings (the service restarts automatically).", flush=True)
        while True:
            time.sleep(60)
    print(f"QServe live runner '{RUNNER_ID}' polling {SB}", flush=True)
    threading.Thread(target=heartbeat_loop, daemon=True).start()
    # Runs this runner left half-done (e.g. after a restart) are closed as errors.
    for stale in db_get("test_runs", {"status": "eq.running", "runner_id": f"eq.{RUNNER_ID}", "select": "run_id"}):
        db_patch("test_runs", {"run_id": stale["run_id"]}, {"status": "error", "passed": False,
                 "finished_at": now(), "message": "Runner restarted during this run."})
    with sync_playwright() as pw:
        while True:
            STATE["last_poll"] = now()
            try:
                run = claim()
                if run:
                    try:
                        execute(pw, run)
                    except Exception as e:  # noqa: BLE001
                        traceback.print_exc()
                        db_patch("test_runs", {"run_id": run["run_id"]}, {
                            "status": "error", "passed": False, "finished_at": now(),
                            "message": f"Runner error: {type(e).__name__}: {str(e)[:200]}"})
                    finally:
                        STATE["current_run"] = None
                    continue
            except Exception as e:  # noqa: BLE001
                print(f"[poll] {e}", flush=True)
            time.sleep(2)


if __name__ == "__main__":
    main()
