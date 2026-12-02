#!/usr/bin/env python3
"""
Runs ONE dashboard test case on the local emulator.

The test steps themselves come unchanged from the dashboard's runner.py
(downloaded by the workflow as ci/qserve_runner.py). This file only swaps out
the BrowserStack parts:
  - the phone        -> local emulator via Appium on 127.0.0.1:4723
  - the QR upload    -> a login QR generated here and pushed to the gallery
  - the dashboard DB -> results written to artifacts/result.json
and adds the QArt API checks before and after the test.
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timezone

# runner.py reads these at import time; they are not used on the emulator.
os.environ.setdefault("BROWSERSTACK_USERNAME", "local")
os.environ.setdefault("BROWSERSTACK_ACCESS_KEY", "local")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import cv2  # noqa: E402
import numpy as np  # noqa: E402
from appium import webdriver  # noqa: E402
from appium.options.android import UiAutomator2Options  # noqa: E402

import qserve_api as api  # noqa: E402
import qserve_runner as R  # noqa: E402

ART = "artifacts"
LOGIN_URL = "[pawan][pawan]https://debug.qartsolutions.com"
QR_ON_DEVICE = "/sdcard/Pictures/qserve_login_qr.png"

STATE: dict = {}          # everything runner.py would have written to the dashboard DB


# ---------- helpers ----------

def adb(*args: str, check: bool = False) -> subprocess.CompletedProcess:
    return subprocess.run(["adb", *args], capture_output=True, text=True, check=check)


def step_label(fn) -> str:
    return fn.__name__.removeprefix("step_").replace("_", " ").strip().capitalize()


def save_small_png(png: bytes, path: str, width: int = 360) -> None:
    img = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        return
    h = int(img.shape[0] * width / img.shape[1])
    cv2.imwrite(path, cv2.resize(img, (width, h), interpolation=cv2.INTER_AREA))


# ---------- QR login ----------

def make_qr(code: str, password: str, path: str) -> None:
    text = json.dumps({"LU": LOGIN_URL, "RC": code, "PS": password,
                       "RE": 0, "REG": 0, "LWPH": False}, separators=(",", ":"))
    q = cv2.QRCodeEncoder.create().encode(text)
    q = cv2.resize(q, None, fx=12, fy=12, interpolation=cv2.INTER_NEAREST)
    q = cv2.copyMakeBorder(q, 48, 48, 48, 48, cv2.BORDER_CONSTANT, value=255)
    cv2.imwrite(path, q)
    if cv2.QRCodeDetector().detectAndDecode(cv2.imread(path))[0] != text:
        raise RuntimeError("generated QR did not decode back correctly")


def put_qr_in_gallery(path: str) -> None:
    adb("shell", "rm -f /sdcard/Pictures/*.png /sdcard/DCIM/*.png")
    adb("push", path, QR_ON_DEVICE, check=True)
    adb("shell", "am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE",
        "-d", f"file://{QR_ON_DEVICE}")
    adb("shell", "content", "call", "--uri", "content://media",
        "--method", "scan_volume", "--arg", "external_primary")
    time.sleep(3)


# ---------- runner.py patches ----------

def local_db_update(run_id: str, patch: dict) -> None:
    STATE.update(patch)
    if patch.get("message"):
        print(f"  [{datetime.now():%H:%M:%S}] {patch['message']}", flush=True)


def local_driver(run: dict) -> webdriver.Remote:
    o = UiAutomator2Options()
    o.platform_name = "Android"
    o.automation_name = "UiAutomator2"
    o.app_package = R.APP_PACKAGE
    o.app_activity = R.APP_ACTIVITY
    o.no_reset = True                     # installed + cleared by on_device.sh
    o.auto_grant_permissions = True
    o.set_capability("appium:newCommandTimeout", 300)
    o.set_capability("appium:appWaitActivity", "*")
    o.set_capability("appium:forceAppLaunch", True)
    o.set_capability("appium:uiautomator2ServerInstallTimeout", 120000)
    o.set_capability("appium:adbExecTimeout", 120000)
    return webdriver.Remote("http://127.0.0.1:4723", options=o)


def with_screenshot(idx: int, fn):
    """Run a step, then keep a small screenshot of how the screen looked after it."""
    def inner(driver):
        try:
            fn(driver)
        finally:
            try:
                save_small_png(driver.get_screenshot_as_png(),
                               f"{ART}/steps/{idx + 1:02d}_{fn.__name__.removeprefix('step_')}.png")
            except Exception:
                pass
    inner.__name__ = fn.__name__
    return inner


# ---------- main ----------

def load_request() -> dict:
    try:
        return json.load(open(os.path.join(os.path.dirname(__file__), "run-request.json")))
    except Exception:
        return {}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--case", required=True)
    case = ap.parse_args().case
    os.makedirs(f"{ART}/steps", exist_ok=True)
    req = load_request()

    code = os.environ.get("QSERVE_RETAILER_CODE") or str(req.get("retailer_code", ""))
    password = os.environ.get("QSERVE_RETAILER_PASSWORD") or str(req.get("retailer_password", ""))
    result: dict = {"test_case": case, "retailer": code,
                    "started_at": datetime.now(timezone.utc).isoformat(), "api_notes": []}

    fns = R.TEST_CASES.get(case)
    if not fns:
        result.update(status="error", message=f"Unknown test case '{case}'. "
                      f"Available: {', '.join(R.TEST_CASES)}")
        json.dump(result, open(f"{ART}/result.json", "w"), indent=2)
        return 2
    if not code or not password:
        result.update(status="error", message="No test retailer code/password given.")
        json.dump(result, open(f"{ART}/result.json", "w"), indent=2)
        return 2

    # 1. Known starting state through the API
    try:
        removed = api.clear(code, password)
        result["api_notes"].append(f"Cleared {removed} line(s) from the cart before the test")
        if case == "product_deletion":
            api.seed(code, password)
            result["api_notes"].append("Booked 1 item through the API so there is something to delete")
        result["orders_before"] = api.snapshot(code, password)
    except Exception as e:
        result["api_notes"].append(f"API setup problem (test continues): {type(e).__name__}: {e}")

    # 2. Login QR into the gallery
    make_qr(code, password, "/tmp/login_qr.png")
    put_qr_in_gallery("/tmp/login_qr.png")

    # 3. Run the dashboard's test steps on the emulator
    R.db_update = local_db_update
    R.bs_session_info = lambda _sid: {}
    R.make_driver = local_driver
    R.TEST_CASES[case] = [with_screenshot(i, f) for i, f in enumerate(fns)]
    run = {"run_id": f"ci-{os.environ.get('GITHUB_RUN_NUMBER', 'local')}",
           "test_case_key": case, "step_names": [step_label(f) for f in fns]}
    t0 = time.time()
    R.execute(run)

    # 4. What actually reached the server
    try:
        result["orders_after"] = api.snapshot(code, password)
    except Exception as e:
        result["api_notes"].append(f"Could not read orders after the test: {type(e).__name__}: {e}")

    # 5. Write the result (failure screenshot saved as a file, not inline data)
    steps = []
    for s in STATE.get("steps", []):
        s = dict(s)
        shot = s.pop("screenshot", None)
        if shot and shot.startswith("data:image/png;base64,"):
            path = f"{ART}/failure.png"
            with open(path, "wb") as fh:
                fh.write(base64.b64decode(shot.split(",", 1)[1]))
            s["screenshot"] = "failure.png"
        steps.append(s)
    passed = STATE.get("status") == "passed"
    result.update(status="passed" if passed else "failed",
                  message=STATE.get("message", ""),
                  duration_seconds=int(time.time() - t0),
                  steps_total=len(fns), steps=steps,
                  step_screenshots=sorted(os.listdir(f"{ART}/steps")))
    json.dump(result, open(f"{ART}/result.json", "w"), indent=2)
    print(f"\nRESULT: {result['status'].upper()} - {result['message']}")
    return 0 if passed else 1


if __name__ == "__main__":
    sys.exit(main())
