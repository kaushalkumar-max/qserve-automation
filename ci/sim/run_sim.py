#!/usr/bin/env python3
"""
QServe test cases on the web App Simulator (debug.qartsolutions.com/debug-app).

No phone or emulator: a headless Chrome clicks through the simulator, which
calls the same QArt APIs as the Android app. Proof for every run:
  - screenshot after every step              artifacts/<case>/NN_step.png
  - the simulator's own API console log      artifacts/<case>/api_log.txt
  - server responses (status codes, order id) in artifacts/result.json
  - browser video (only if RECORD_VIDEO=1)   artifacts/<case>/video.webm

Usage: python ci/sim/run_sim.py --case login_logout   (or --case all)
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from datetime import datetime, timezone

from playwright.sync_api import Page, sync_playwright

SIM_URL = os.environ.get("SIM_URL", "https://debug.qartsolutions.com/debug-app")
APP_VERSION = os.environ.get("APP_VERSION", "")  # optional: log in as this app build version
ART = "artifacts"
CASES = ["login_logout", "catalogue_order", "size_edit", "product_deletion",
         "search_functionality", "filter_functionality"]
API_LINE = re.compile(r"(GET|POST)\s+(/api/[^\s?]+)\S*\s+([A-Z-]+)\s+(\d{3})")


class StepFailed(Exception):
    pass


class Run:
    """Runs named steps, screenshots after each, stops at the first failure."""

    def __init__(self, page: Page, case: str):
        self.page, self.case = page, case
        self.dir = f"{ART}/{case}"
        os.makedirs(self.dir, exist_ok=True)
        self.steps: list[dict] = []
        self.notes: list[str] = []
        self.facts: dict = {}
        self.on_begin = None   # optional hook(index, name) - used by the live runner
        self.on_end = None     # optional hook(record) - called after the screenshot is taken
        self.save_shots = True # the live runner uploads its own screenshots instead

    def step(self, name: str, fn):
        t0 = time.time()
        rec = {"index": len(self.steps), "name": name}
        if self.on_begin:
            try:
                self.on_begin(rec["index"], name)
            except Exception as e:  # noqa: BLE001
                print(f"  [hook] on_begin failed: {e}")
        try:
            out = fn()
            rec.update(status="pass", passed=True)
            if out is not None:
                rec["detail"] = out
        except Exception as e:  # noqa: BLE001
            rec.update(status="fail", passed=False,
                       error=f"{type(e).__name__}: {str(e).splitlines()[0][:300]}")
        rec["seconds"] = round(time.time() - t0, 1)
        shot = f"{len(self.steps) + 1:02d}_{re.sub(r'[^a-z0-9]+', '_', name.lower()).strip('_')}.png"
        if self.save_shots:
            try:
                self.page.screenshot(path=f"{self.dir}/{shot}")
                rec["screenshot"] = f"{self.case}/{shot}"
            except Exception:  # noqa: BLE001
                pass
        self.steps.append(rec)
        if self.on_end:
            try:
                self.on_end(rec)
            except Exception as e:  # noqa: BLE001
                print(f"  [hook] on_end failed: {e}")
        print(f"  [{rec['status'].upper():4}] {name}" + (f" - {rec.get('error')}" if not rec["passed"] else ""), flush=True)
        if not rec["passed"]:
            raise StepFailed(name)
        return rec.get("detail")


# ---------- simulator helpers (all real clicks on the simulator's buttons) ----------

def click(page: Page, selector: str, timeout: int = 15000):
    page.locator(selector).first.click(timeout=timeout)


def screen_text(page: Page) -> str:
    return page.locator("#screen").inner_text()


def api_log(page: Page) -> list[str]:
    return [t.strip() for t in page.locator("#logList > div").all_inner_texts()]


def wait_log(page: Page, needle: str, timeout_s: int = 45) -> str:
    end = time.time() + timeout_s
    while time.time() < end:
        for line in api_log(page):
            if needle in line:
                return line
        page.wait_for_timeout(500)
    raise StepFailed(f"'{needle}' did not appear in the API log within {timeout_s}s")


def login(page: Page, code: str, password: str) -> str:
    if not page.locator("#inCode").count():
        page.goto(SIM_URL, wait_until="domcontentloaded")
    page.wait_for_selector("#inCode", timeout=30000)
    # The simulator fetches the app version first and redraws the form when it
    # arrives; typing before that loses the input and the login goes out incomplete.
    end = time.time() + 30
    while time.time() < end:  # newest log entry must be the version check (also after a logout)
        log = api_log(page)
        if log and "App version resolved" in log[0]:
            break
        page.wait_for_timeout(300)
    else:
        raise StepFailed("simulator never finished loading the app version")
    page.wait_for_timeout(500)
    if APP_VERSION:
        page.fill("#appVer", APP_VERSION)
    page.fill("#inCode", code)
    page.fill("#inPass", password)
    if page.input_value("#inCode") != code:
        raise StepFailed("retailer code did not stay in the login form")
    catalog_before = sum("Catalog ready" in l for l in api_log(page))
    click(page, "button:has-text('Login')")
    try:
        page.wait_for_selector("text=Session #", timeout=45000)
    except Exception:  # noqa: BLE001
        last = next((l for l in api_log(page) if "/api/Login/Login" in " ".join(l.split())), "")
        raise StepFailed(f"login did not complete; server said: {' '.join(last.split())[:160]}")
    # Opening screens before the catalogue has loaded bounces the app back to Home.
    end = time.time() + 60
    while time.time() < end and sum("Catalog ready" in l for l in api_log(page)) <= catalog_before:
        page.wait_for_timeout(500)
    return screen_text(page).split("\n")[0]


def empty_cart_if_needed(page: Page) -> str:
    """Start every test from an empty cart. Setup only (not under test): uses the
    app's own Remove action for each line, then checks the cart really shows 0."""
    if cart_totals(page)["qty"] == 0:
        return "cart already empty"
    removed = page.evaluate("""() => {
        const out = [];
        for (const it of (typeof activeCart === 'function' ? activeCart() : [])) {
            if (it.Deleted || it.deleted) continue;
            const code = it.Option ?? it.option ?? it.code ?? it.OptionCode;
            if (code) { removeFromCart(code); out.push(code); }
        }
        return out;
    }""")
    page.wait_for_timeout(800)
    for _ in range(20):  # fallback: Remove buttons, opening folded brand groups as needed
        if cart_totals(page)["qty"] == 0:
            break
        expand_cart_groups(page)
        rm = page.locator("[onclick^='removeFromCart(']")
        if not rm.count():
            break
        rm.first.click()
        page.wait_for_timeout(600)
        removed.append("ui")
    left = cart_totals(page)["qty"]
    if left:
        raise StepFailed(f"could not empty the cart, {left} pcs still in it")
    if removed:
        sync_and_wait(page)
    return f"removed {len(removed)} leftover line(s)"


def sync_and_wait(page: Page, timeout_s: int = 30) -> str:
    """Press 'Sync now' and wait for a new 'saved N line(s)' entry in the API log."""
    before = sum("line(s), token" in l for l in api_log(page))
    click(page, "[onclick^='syncCart(']")
    end = time.time() + timeout_s
    while time.time() < end:
        new = [l for l in api_log(page) if "line(s), token" in l]
        if len(new) > before:
            return new[0].split("·", 1)[-1].strip()
        page.wait_for_timeout(500)
    raise StepFailed("no save confirmation in the API log after Sync now")


def expand_cart_groups(page: Page):
    """Brand groups in the cart start folded; open them until Edit/Remove buttons show."""
    groups = page.locator("[onclick^='toggleBrandGrp(']")
    for i in range(groups.count()):
        for _ in range(2):  # a tap may close a group that was already open, so try twice
            if page.locator("[onclick^='removeFromCart(']").count():
                return
            groups.nth(i).click()
            page.wait_for_timeout(300)


def open_brand(page: Page, brand: str = "Men"):
    click(page, ".nav-it[onclick=\"go('catalogue')\"]")
    click(page, f"[onclick=\"openBrand('{brand}')\"]", timeout=30000)
    page.wait_for_selector("[onclick^='openDetail(']", timeout=45000)


def product_count(page: Page) -> int:
    return page.locator("[onclick^='openDetail(']").count()


def open_product(page: Page, index: int = 0) -> str:
    item = page.locator("[onclick^='openDetail(']").nth(index)
    label = item.inner_text().split("\n")[0]
    item.click()
    page.wait_for_selector("[onclick='commitDraft()']", timeout=15000)
    return label


def set_quantities(page: Page, size_clicks: list[int], months: int) -> dict:
    """size_clicks[i] = how many '+' taps on the i-th size; months = '+' taps on the first offer month."""
    plus = page.locator("[onclick^='bump('][onclick$=',1)']")
    sizes = []
    for i, n in enumerate(size_clicks):
        btn = plus.nth(i)
        size = re.search(r"bump\('([^']+)'", btn.get_attribute("onclick")).group(1)
        for _ in range(n):
            btn.click()
        sizes.append({"size": size, "ratio": n})
    month_btn = page.locator("[onclick^='bumpMonth('][onclick$=',1)']").first
    for _ in range(months):
        month_btn.click()
    total = int(re.search(r"Total:\s*(\d+)\s*pcs", screen_text(page)).group(1))
    expected = sum(size_clicks) * months
    if total != expected:
        raise StepFailed(f"detail shows {total} pcs, expected {expected}")
    mrp = int(re.search(r"MRP ₹([\d,]+)", screen_text(page)).group(1).replace(",", ""))
    return {"sizes": sizes, "sets": months, "pcs": total, "mrp": mrp}


def add_to_cart(page: Page):
    click(page, "[onclick='commitDraft()']")
    page.wait_for_timeout(1200)


def cart_totals(page: Page) -> dict:
    click(page, ".nav-it[onclick=\"go('cart')\"]")
    page.wait_for_timeout(1500)
    txt = screen_text(page)
    m = re.search(r"Total Qty:\s*(\d+)\s*\|\s*Total Amt:\s*₹([\d,]+)", txt.replace("\n", " "))
    return {"qty": int(m.group(1)), "amount": int(m.group(2).replace(",", ""))} if m else {"qty": 0, "amount": 0}


def confirm_order(page: Page) -> dict:
    click(page, "button:has-text('Save & Confirm')")
    page.wait_for_selector("#confName", timeout=30000)
    page.fill("#confName", "Claude Automation")
    box = page.locator("#sig").bounding_box()
    page.mouse.move(box["x"] + 20, box["y"] + box["height"] / 2)
    page.mouse.down()
    for i in range(1, 21):
        page.mouse.move(box["x"] + 20 + i * 10, box["y"] + box["height"] / 2 + (12 if i % 2 else -12))
    page.mouse.up()
    click(page, "[onclick='doConfirm()']")
    line = wait_log(page, "ORDER CONFIRMED", 60)
    order_id = re.search(r"Order Id is\s*(\d+)", line)
    return {"order_id": order_id.group(1) if order_id else None, "server_message": line.split("·", 1)[-1].strip()}


def wait_logged_out(page: Page, timeout_ms: int = 20000) -> str:
    page.wait_for_selector("#inCode", timeout=timeout_ms)
    return "back on the login screen"


def logout(page: Page) -> str:
    click(page, "[onclick='doLogout()']")
    return wait_logged_out(page)


# ---------- test cases ----------

def tc_login_logout(r: Run, code: str, pw: str):
    p = r.page
    r.step("Log in", lambda: login(p, code, pw))
    r.step("Start from an empty cart", lambda: empty_cart_if_needed(p))
    r.step("Open catalogue - Men", lambda: open_brand(p, "Men"))
    r.step("Open first product", lambda: open_product(p, 0))
    q = r.step("Set sizes and sets", lambda: set_quantities(p, [2, 2], 3))
    r.step("Add to cart", lambda: add_to_cart(p))
    def check_cart():
        t = cart_totals(p)
        if t["qty"] != q["pcs"] or t["amount"] != q["pcs"] * q["mrp"]:
            raise StepFailed(f"cart shows {t}, expected qty {q['pcs']} and amount {q['pcs'] * q['mrp']}")
        return t
    r.step("Cart totals are correct", check_cart)
    r.facts.update(r.step("Save, sign and confirm the order", lambda: confirm_order(p)))
    r.step("App logs out after confirming", lambda: wait_logged_out(p))


def tc_catalogue_order(r: Run, code: str, pw: str):
    p = r.page
    r.step("Log in", lambda: login(p, code, pw))
    r.step("Start from an empty cart", lambda: empty_cart_if_needed(p))
    r.step("Open catalogue - Men", lambda: open_brand(p, "Men"))
    r.step("Open product 1", lambda: open_product(p, 0))
    a = r.step("Book product 1", lambda: set_quantities(p, [1, 1], 2))
    r.step("Add product 1 to cart", lambda: add_to_cart(p))
    r.step("Open catalogue - Women", lambda: open_brand(p, "Women"))
    r.step("Open product 2", lambda: open_product(p, 0))
    b = r.step("Book product 2", lambda: set_quantities(p, [2], 2))
    r.step("Add product 2 to cart", lambda: add_to_cart(p))
    def check_cart():
        t = cart_totals(p)
        exp_qty = a["pcs"] + b["pcs"]
        exp_amt = a["pcs"] * a["mrp"] + b["pcs"] * b["mrp"]
        if t["qty"] != exp_qty or t["amount"] != exp_amt:
            raise StepFailed(f"cart shows {t}, expected qty {exp_qty} and amount {exp_amt}")
        return t
    r.step("Cart totals add up across both products", check_cart)
    r.facts.update(r.step("Save, sign and confirm the order", lambda: confirm_order(p)))
    r.step("App logs out after confirming", lambda: wait_logged_out(p))


def tc_size_edit(r: Run, code: str, pw: str):
    p = r.page
    r.step("Log in", lambda: login(p, code, pw))
    r.step("Start from an empty cart", lambda: empty_cart_if_needed(p))
    r.step("Open catalogue - Men", lambda: open_brand(p, "Men"))
    r.step("Open first product", lambda: open_product(p, 0))
    r.step("Book 2 of the first size", lambda: set_quantities(p, [2], 1))
    r.step("Add to cart", lambda: add_to_cart(p))
    before = r.step("Cart shows 2 pcs", lambda: cart_totals(p))
    def edit():
        expand_cart_groups(p)
        click(p, "#screen [onclick^='openDetail(']")  # the line's Edit button
        p.wait_for_selector("[onclick='commitDraft()']", timeout=15000)
        p.locator("[onclick^='bump('][onclick$=',1)']").nth(1).click()  # +1 on the second size
        p.locator("[onclick^='bump('][onclick$=',1)']").nth(1).click()  # +1 again
        add_to_cart(p)
    r.step("Edit sizes in the cart (+2 on another size)", edit)
    def check():
        t = cart_totals(p)
        if t["qty"] != before["qty"] + 2:
            raise StepFailed(f"cart shows {t['qty']} pcs after edit, expected {before['qty'] + 2}")
        return t
    r.step("Cart shows the edited quantity", check)
    r.facts.update(r.step("Save, sign and confirm the order", lambda: confirm_order(p)))
    r.step("App logs out after confirming", lambda: wait_logged_out(p))


def tc_product_deletion(r: Run, code: str, pw: str):
    p = r.page
    r.step("Log in", lambda: login(p, code, pw))
    r.step("Start from an empty cart", lambda: empty_cart_if_needed(p))
    r.step("Open catalogue - Men", lambda: open_brand(p, "Men"))
    r.step("Open first product", lambda: open_product(p, 0))
    r.step("Book 1 piece", lambda: set_quantities(p, [1], 1))
    r.step("Add to cart", lambda: add_to_cart(p))
    r.step("Sync cart to the server", lambda: (cart_totals(p), sync_and_wait(p))[1])
    def delete():
        expand_cart_groups(p)
        click(p, "[onclick^='removeFromCart(']")
        p.wait_for_timeout(800)
        t = cart_totals(p)
        if t["qty"] != 0:
            raise StepFailed(f"cart still shows {t['qty']} pcs after removing")
        return t
    r.step("Remove the product from the cart", delete)
    r.step("Sync the deletion to the server", lambda: sync_and_wait(p))
    r.step("Log out", lambda: logout(p))
    r.step("Log in again", lambda: login(p, code, pw))
    def still_empty():
        t = cart_totals(p)
        if t["qty"] != 0:
            raise StepFailed(f"server restored {t['qty']} pcs - deletion did not reach the server")
        return t
    r.step("Cart is still empty after re-login (server kept the deletion)", still_empty)
    r.step("Log out", lambda: logout(p))


def tc_search_functionality(r: Run, code: str, pw: str):
    p = r.page
    r.step("Log in", lambda: login(p, code, pw))
    r.step("Open catalogue - Men", lambda: open_brand(p, "Men"))
    total = r.step("Product list loads", lambda: product_count(p))
    term = p.locator("[onclick^='openDetail(']").nth(3).inner_text().split("\n")[0].strip()
    def search():
        p.fill("input[placeholder^='Search option']", term)
        p.wait_for_timeout(1500)
        labels = [t.split("\n")[0] for t in p.locator("[onclick^='openDetail(']").all_inner_texts()]
        if not labels:
            raise StepFailed(f"no results for '{term}'")
        wrong = [x for x in labels if term.lower() not in x.lower()]
        if wrong:
            raise StepFailed(f"{len(wrong)} result(s) don't match '{term}', e.g. {wrong[0]}")
        return {"term": term, "results": len(labels), "before": total}
    r.step("Search by option code shows only matching products", search)
    r.step("Open the found product", lambda: open_product(p, 0))
    def clear():
        click(p, "[onclick=\"go('products')\"]")
        p.fill("input[placeholder^='Search option']", "")
        p.wait_for_timeout(1500)
        n = product_count(p)
        if n < total:
            raise StepFailed(f"clearing the search shows {n} products, expected {total}")
        return n
    r.step("Clearing the search shows all products again", clear)
    r.step("Log out", lambda: logout(p))


def tc_filter_functionality(r: Run, code: str, pw: str):
    p = r.page
    r.step("Log in", lambda: login(p, code, pw))
    r.step("Open catalogue - Men", lambda: open_brand(p, "Men"))
    counts = {}
    def check_brand(brand: str):
        click(p, f"[onclick=\"setBrand('{brand}')\"]")
        p.wait_for_timeout(1500)
        counts[brand] = product_count(p)
        if counts[brand] == 0:
            raise StepFailed(f"filter '{brand}' shows no products")
        open_product(p, 0)
        shown = screen_text(p)
        click(p, "[onclick=\"go('products')\"]")
        p.wait_for_timeout(800)
        if f"\n{brand}\n" not in f"\n{shown}\n":
            raise StepFailed(f"first product under '{brand}' is not a {brand} product")
        return counts[brand]
    for brand in ("Men", "Women", "Collection"):
        r.step(f"Filter: {brand} shows only {brand} products", lambda b=brand: check_brand(b))
    r.step("Filter: All shows every brand", lambda: (click(p, "[onclick=\"setBrand('')\"]"),
                                                       p.wait_for_timeout(1500), product_count(p))[2])
    r.step("Log out", lambda: logout(p))


TESTS = {
    "login_logout": tc_login_logout,
    "catalogue_order": tc_catalogue_order,
    "size_edit": tc_size_edit,
    "product_deletion": tc_product_deletion,
    "search_functionality": tc_search_functionality,
    "filter_functionality": tc_filter_functionality,
}


def run_case(pw_ctx, case: str, code: str, password: str) -> dict:
    os.makedirs(f"{ART}/{case}", exist_ok=True)
    browser = pw_ctx.chromium.launch()
    video = os.environ.get("RECORD_VIDEO", "").lower() in ("1", "true", "yes")
    ctx = browser.new_context(viewport={"width": 1440, "height": 900},
                              **({"record_video_dir": f"{ART}/{case}/video"} if video else {}))
    page = ctx.new_page()
    r = Run(page, case)
    t0 = time.time()
    print(f"\n=== {case} ===", flush=True)
    passed, message = True, "All steps passed"
    try:
        TESTS[case](r, code, password)
    except StepFailed as e:
        passed, message = False, f"Failed at: {e}"
    log = api_log(page)
    with open(f"{ART}/{case}/api_log.txt", "w", encoding="utf-8") as fh:
        fh.write("\n".join(reversed(log)) + "\n")
    calls = [{"method": m.group(1), "path": m.group(2), "tag": m.group(3), "status": int(m.group(4))}
             for m in (API_LINE.search(" ".join(l.split())) for l in reversed(log)) if m]
    bad = [c for c in calls if c["status"] >= 400]
    if bad:
        r.notes.append("API errors seen: " + ", ".join(f"{c['method']} {c['path']} -> {c['status']}" for c in bad))
    ctx.close()
    browser.close()
    vids = [f for f in os.listdir(f"{ART}/{case}/video") if f.endswith(".webm")] if os.path.isdir(f"{ART}/{case}/video") else []
    if vids:
        os.replace(f"{ART}/{case}/video/{vids[0]}", f"{ART}/{case}/video.webm")
    return {"test_case": case, "status": "passed" if passed else "failed", "message": message,
            "duration_seconds": int(time.time() - t0), "facts": r.facts, "notes": r.notes,
            "api_calls": calls, "steps": r.steps}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--case", default="login_logout")
    case = ap.parse_args().case
    req = {}
    try:
        req = json.load(open("ci/run-request.json"))
    except Exception:  # noqa: BLE001
        pass
    code = os.environ.get("QSERVE_RETAILER_CODE") or str(req.get("retailer_code", ""))
    password = os.environ.get("QSERVE_RETAILER_PASSWORD") or str(req.get("retailer_password", ""))
    cases = CASES if case == "all" else [case]
    os.makedirs(ART, exist_ok=True)
    results = []
    with sync_playwright() as pw_ctx:
        for c in cases:
            if c not in TESTS:
                results.append({"test_case": c, "status": "error", "message": f"Unknown test case. Options: {', '.join(CASES)}, all"})
                continue
            results.append(run_case(pw_ctx, c, code, password))
    overall = "passed" if all(x["status"] == "passed" for x in results) else "failed"
    summary = {"test_case": case, "status": overall, "platform": "Web App Simulator (headless Chrome)",
               "simulator": SIM_URL, "retailer": code,
               "run_at": datetime.now(timezone.utc).isoformat(),
               "run_url": f"{os.environ.get('GITHUB_SERVER_URL', '')}/{os.environ.get('GITHUB_REPOSITORY', '')}/actions/runs/{os.environ.get('GITHUB_RUN_ID', '')}",
               "message": "; ".join(f"{x['test_case']}: {x['status']}" for x in results),
               "cases": results}
    json.dump(summary, open(f"{ART}/result.json", "w"), indent=2, ensure_ascii=False)
    print("\n" + summary["message"])
    return 0 if overall == "passed" else 1


if __name__ == "__main__":
    sys.exit(main())
