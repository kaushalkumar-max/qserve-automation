#!/usr/bin/env python3
"""Prepare a checkout of the QServe app (NewQVenue) for "QServe Test", the app for the test tablet.

Usage: patch_tablet.py <app-dir> <repo-dir>
Works on the temporary checkout inside the build job only (Azure DevOps is read-only). Prints counts and file names, never source.
"""
import glob
import json
import os
import re
import sys

app, repo = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
here = os.path.join(repo, "tabletport")
APP_ID = "com.qart.qserve.test"
report, bad = [], []


def pkg(root):
    return re.search(r"^name:\s*(\S+)", open(os.path.join(root, "pubspec.yaml")).read(), re.M).group(1)


MAIN = pkg(app)
shims = os.path.join(repo, "webport", "shims")
ROOTS = [app]
for _m in re.finditer(r"^\s+path:\s*['\"]?([^'\"\n]+)", open(os.path.join(app, "pubspec.yaml")).read(), re.M):
    _r = os.path.normpath(os.path.join(app, _m.group(1).strip()))
    if os.path.isfile(os.path.join(_r, "pubspec.yaml")) and os.path.isdir(os.path.join(_r, "lib")):
        ROOTS.append(_r)


def files():
    out = []
    for r in ROOTS:
        out += glob.glob(os.path.join(r, "lib", "**", "*.dart"), recursive=True)
    return sorted(f for f in out if os.path.isfile(f) and not f.endswith(("qtest_bridge.dart", "qtest_log.dart")))


def rel(f):
    return os.path.relpath(f, app)


def read(f):
    return open(f, errors="ignore").read()


def is_part(s):
    return re.search(r"(?m)^\s*part of\s", s) is not None


def with_import(s, line):
    """the import goes in front of the first one"""
    if line in s:
        return s
    m = re.search(r"(?m)^import\s", s)
    if m:
        return s[: m.start()] + line + "\n" + s[m.start():]
    m = re.search(r"(?m)^library\b[^\n]*;\n", s)
    at = m.end() if m else 0
    return s[:at] + line + "\n" + s[at:]


BRIDGE = f"import 'package:{MAIN}/qtest_bridge.dart' as qtest;"


def close(t, i):
    """index of the bracket that closes the one at t[i] (strings and comments skipped)"""
    d, j, q = 0, i, None
    while j < len(t):
        c = t[j]
        if q:
            if c == "\\":
                j += 2
                continue
            if t.startswith(q, j):
                j += len(q)
                q = None
                continue
        elif t.startswith("//", j):
            j = t.find("\n", j)
            j = len(t) if j < 0 else j
            continue
        elif t.startswith("/*", j):
            j = t.find("*/", j) + 2
            continue
        elif t.startswith('"""', j) or t.startswith("'''", j):
            q = t[j: j + 3]
            j += 3
            continue
        elif c in "\"'":
            q = c
        elif c == "(":
            d += 1
        elif c == ")":
            d -= 1
            if d == 0:
                return j
        j += 1
    return -1


# 1. pubspec: no cart backup into the real Firebase from a test tablet (the stand-in of the web build); Crashlytics stays real
p = os.path.join(app, "pubspec.yaml")
y = read(p)
block = f"  cloud_firestore:\n    path: {os.path.join(shims, 'cloud_firestore')}\n"
if re.search(r"^dependency_overrides:\s*$", y, re.M):
    y = re.sub(r"^dependency_overrides:\s*$", "dependency_overrides:\n" + block.rstrip("\n"), y, count=1, flags=re.M)
else:
    y = y.rstrip("\n") + "\n\ndependency_overrides:\n" + block
# the version the app shows and sends; the build number tells the test app from the store app in Crashlytics
shown = os.environ.get("APP_VERSION_SHOWN", "").strip()
src_v = (re.search(r"^version:\s*(\S+)", y, re.M) or [None, "?"])[1]
if shown:
    y = re.sub(r"^version:.*$", f"version: {shown}", y, count=1, flags=re.M)
open(p, "w").write(y)
report.append(f"pubspec: cart backup kept out of Firebase, version {shown or src_v} (source {src_v}), {len(ROOTS)} source folders")

# 2. the test part: the scan of the web build (same IDs) + the tablet's own part
core = read(os.path.join(repo, "webport", "qtest_bridge.dart"))
cut = core.index("void qtestInstall() {")
core = core[:cut]
core = re.sub(r"(?m)^import 'dart:js_interop[^\n]*\n", "", core)
core = re.sub(r"(?m)^import 'package:flutter/foundation\.dart';\n", "", core)
core = core.replace("import 'dart:convert';\n", "import 'dart:async';\nimport 'dart:convert';\nimport 'dart:io';\nimport 'dart:math';\nimport 'dart:typed_data';\nimport 'dart:ui' as ui;\n\n"
    "import 'package:barcode_scan2/barcode_scan2.dart';\nimport 'package:firebase_crashlytics/firebase_crashlytics.dart';\nimport 'package:flutter/foundation.dart';\nimport 'package:flutter/gestures.dart';\n", 1)
core = core.replace("import 'package:flutter/services.dart';\n", "import 'package:flutter/services.dart';\nimport 'package:shared_preferences/shared_preferences.dart';\n", 1)
n0 = core.count("if (w is Offstage && w.offstage) return;")
core = core.replace("if (w is Offstage && w.offstage) return;", "if (w is Offstage && w.offstage) return;\n    if (w is _QBadge) return; // the number of the tablet is not part of the app", 1)
core = "// ignore_for_file: type=lint, unused_element, unused_import\n" + core
open(os.path.join(app, "lib", "qtest_bridge.dart"), "w").write(core + read(os.path.join(here, "qtest_tablet.dart")))
report.append(f"test part added (scan of the web build: {'yes' if n0 == 1 else 'NOT FOUND'})")
if n0 != 1:
    bad.append("scan")

# 3. it starts first, inside the app's own guarded zone
md = os.path.join(app, "lib", "main.dart")
s = read(md)
s1, n = re.subn(r"(?m)^(\s*)WidgetsFlutterBinding\.ensureInitialized\(\);", r"\1await qtest.qtestStart(); // QServe Test\n\1WidgetsFlutterBinding.ensureInitialized();", s, count=1)
if n:
    open(md, "w").write(with_import(s1, BRIDGE))
report.append(f"test part starts with the app: {'yes' if n else 'NOT FOUND'}")
if not n:
    bad.append("start")

# 4. no Slack messages about crashes of a test tablet
sig = re.compile(r"((?:static\s+)?(?:Future<void>|void|Future)\s+\w+\s*\((?:[^()]|\([^()]*\))*\)\s*(?:async\s*)?\{)")
n_sl = n_ho = 0
for f in files():
    s = read(f)
    s1 = s
    if re.search(r"class\s+SlackLogger\b", s):
        s1, k = sig.subn(lambda m: m.group(1) + "\n    if (!qtest.qtestStore) return; // QServe Test: no Slack posts\n", s1)
        s1 = with_import(s1, BRIDGE)
        n_sl += k
    s1, k = re.subn(r"https://hooks\.slack\.com/[A-Za-z0-9/_\-]+", "", s1)
    n_ho += k
    if s1 != s:
        open(f, "w").write(s1)
report.append(f"Slack: {n_sl} methods silent, {n_ho} addresses taken out")

# 5. no QR code at the start: the login with ID and password on the portal the dashboard has chosen (debug or QA). A retailer
#    who is still logged in, or an order just submitted, goes on by the app's own rules
CHECK = re.compile(r"(\w+)\(\)\.retailerCode\.isNotEmpty\s*&&\s*\1\(\)\.(?:retailerPassword|password)\.isNotEmpty")
BASE = 'ApiList.setBaseURL = "https://debug.qartsolutions.com";'
FORCE = f"(() {{ {BASE} return true; }})() /* QServe Test: no QR screen */"
KEEP = f"(() {{ {BASE} return !(RetailerDatabase().getCurrentRetailer() != null || (QVenueHelper.prefs.getBool(Const.afterConfirmation) ?? false)); }})() /* QServe Test: no QR screen */"


def api_import(s):
    if re.search(r"import [^;]*api_list\.dart", s):
        return s
    for g in files():
        if re.search(r"class\s+ApiList\b", read(g)) and g.startswith(app + os.sep):
            return with_import(s, "import 'package:%s/%s';" % (MAIN, os.path.relpath(g, os.path.join(app, "lib")).replace(os.sep, "/")))
    return s


n_qr = 0
for f in files():
    s = read(f)
    if "class DeepLinkHandler" in s or not CHECK.search(s):
        continue
    own = all(x in s for x in ("RetailerDatabase()", "QVenueHelper.prefs", "Const.afterConfirmation"))
    s1 = CHECK.sub(KEEP if own else FORCE, s, count=1)
    open(f, "w").write(api_import(s1))
    n_qr += 1
    report.append(f"{rel(f)}: starts with the login page{', or where the app was' if own else ''}")
n_qr2 = 0
for f in files():
    s = read(f)
    m = re.search(r"class\s+ScanQRBottomSheet\b", s)
    if not m or "LoginPage.route" not in s or "ApiList" not in s:
        continue
    b = re.compile(r"Widget\s+build\(BuildContext\s+context\)\s*\{").search(s, m.end())
    if not b:
        continue
    inj = ("\n    if (DateTime.now().millisecondsSinceEpoch - _qtestQrAt > 3000) { // QServe Test: the login with ID and password\n"
           "      _qtestQrAt = DateTime.now().millisecondsSinceEpoch;\n"
           "      WidgetsBinding.instance.addPostFrameCallback((_) {\n"
           f"        {BASE}\n"
           "        Navigator.of(context).pushNamed(LoginPage.route);\n"
           "      });\n"
           "    }\n")
    open(f, "w").write(s[: b.end()] + inj + s[b.end():] + "\nint _qtestQrAt = 0; // QServe Test\n")
    n_qr2 += 1
report.append(f"QR code at the start: {n_qr} check(s), {n_qr2} panel(s)")
if not n_qr + n_qr2:
    bad.append("QR screen")

# 6. the app's own step log goes to the test part (it can be read from the dashboard)
LOG = (f"import 'package:{MAIN}/qtest_bridge.dart' as qtest;\n\n// QServe Test: the app's log lines, kept on the tablet for the test dashboard\n"
       "void log(String message, {DateTime? time, int? sequenceNumber, int level = 0, String name = '', Object? zone, Object? error, StackTrace? stackTrace}) {\n"
       "  qtest.qtestLog(message + (error != null ? ' | error: $error' : ''));\n}\n")
for r in ROOTS:
    open(os.path.join(r, "lib", "qtest_log.dart"), "w").write(LOG)
n_log = 0
for f in files():
    s = read(f)
    if is_part(s):
        continue
    own = pkg(max((r for r in ROOTS if f.startswith(r + os.sep)), key=len))
    s1 = re.sub(r"(?m)^import\s+'dart:developer'\s*;", f"import 'dart:developer' hide log;\nimport 'package:{own}/qtest_log.dart';", s)
    s1 = re.sub(r"(?m)^import\s+'dart:developer'\s+show\s+log\s*;", f"import 'package:{own}/qtest_log.dart';", s1)
    if s1 != s:
        open(f, "w").write(s1)
        n_log += 1
report.append(f"step log kept for the dashboard: {n_log} files")

# 7. the dashboard's internet switch: the app's own online check (a DNS lookup) says "offline" then
HDR = re.compile(r"Future<bool>\s+\w+\s*\([^)]*\)\s*async\s*\{")
n_net = n_left = 0
for f in files():
    s = read(f)
    if "InternetAddress.lookup" not in s:
        continue
    ins = set()
    for m in re.finditer(r"InternetAddress\.lookup", s):
        hs = list(HDR.finditer(s, 0, m.start()))
        if hs:
            ins.add(hs[-1].end())
        else:
            n_left += 1
    for pos in sorted(ins, reverse=True):
        s = s[:pos] + "\n    if (qtest.qtestOffline()) return false; // QServe Test: the dashboard's internet switch\n" + s[pos:]
    if ins:
        open(f, "w").write(with_import(s, BRIDGE))
        n_net += len(ins)
report.append(f"online checks follow the internet switch: {n_net} (not covered: {n_left})")

# 8. nothing is saved in the background during a normal test (every repeating timer of a minute or more, every one that syncs)
n_tm, n_sy, other = 0, 0, 0
for f in files():
    s = read(f)
    if is_part(s):
        continue
    out, pos, hit = "", 0, 0
    for m in re.finditer(r"(?m)^(?P<pre>[^\n]*?)\bTimer\.periodic\(", s):
        if "//" in m.group("pre") or m.start() < pos:
            continue
        a = m.end() - 1
        b = close(s, a)
        if b < 0:
            continue
        args = s[a + 1: b]
        d, at = 0, -1
        for k, ch in enumerate(args):
            if ch in "([{":
                d += 1
            elif ch in ")]}":
                d -= 1
            elif ch == "," and d == 0:
                at = k
                break
        if at < 0:
            continue
        dur, cb = args[:at], args[at + 1:].strip()
        if cb.endswith(","):
            cb = cb[:-1].rstrip()
        secs = re.search(r"seconds:\s*(\d+)", dur)
        if not (re.search(r"minutes|hours", dur) or (secs and int(secs.group(1)) >= 60) or re.search(r"sync", re.sub(r"\basync\b|\bawait\b", "", dur + cb), re.I)):
            other += 1
            continue
        out += s[pos: a + 1] + dur + ", (qTimer) { if (qtest.qtestHold()) { return; } (" + cb + ")(qTimer); }"
        pos = b
        hit += 1
    s1 = out + s[pos:]
    s1, k = re.subn(r"(\n\s*(?:static\s+)?Future<void>\s+_syncAllRetailers\(\)\s*async\s*\{\s*\n)", r"\1    if (qtest.qtestHold()) { return; } // QServe Test: a test saves on screen only\n", s1)
    if hit + k:
        open(f, "w").write(with_import(s1, BRIDGE))
        n_tm += hit
        n_sy += k
report.append(f"background saves off during a normal test: {n_tm} timer(s), {n_sy} function(s); {other} short timer(s) left alone")
if not n_tm + n_sy:
    bad.append("background saves")

# 9. the number of the tablet over everything the app shows, whichever part of it is running
n_run, where = 0, []
for f in files():
    s = read(f)
    if "runApp(" not in s:
        continue
    out, pos, hit = "", 0, 0
    for m in re.finditer(r"(?m)^(?P<pre>[^\n]*?)\brunApp\(", s):
        if "//" in m.group("pre") or "void " in m.group("pre") or m.start() < pos:
            continue
        a = m.end() - 1
        b = close(s, a)
        if b < 0:
            continue
        inner = s[a + 1: b].rstrip()
        inner = inner[:-1] if inner.endswith(",") else inner
        out += s[pos: a + 1] + "qtest.qtestRoot(" + inner + ")"
        pos = b
        hit += 1
    if hit:
        open(f, "w").write(with_import(out + s[pos:], BRIDGE))
        n_run += hit
        where.append(rel(f))
report.append(f"tablet number shown: {n_run} runApp ({', '.join(where) or 'NOT FOUND'})")
if not n_run:
    bad.append("runApp")

# 10. export cart: the dashboard gets the same Excel
ENC = re.compile(r"(?m)^(?P<ind>[ \t]*)(?P<st>(?:(?:final|var|late)\s+)?(?:(?:List<int>|Uint8List)\s*\??\s+)?(?P<v>\w+)\s*=\s*(?:await\s+)?\w+\s*!?\.encode\(\s*\)\s*!?\s*;)")
n_ex = 0
for f in files():
    s = read(f)
    if ".encode()" not in s.replace(" ", "") or not re.search(r"package:excel|Excel\b", s) or is_part(s):
        continue
    s1, k = ENC.subn(lambda m: f"{m.group('ind')}{m.group('st')}\n{m.group('ind')}{{ final qX = {m.group('v')}; if (qX != null) {{ qtest.qtestExported('cart_all_retailers.xlsx', qX); }} }} // QServe Test", s)
    if k:
        open(f, "w").write(with_import(s1, BRIDGE))
        n_ex += k
report.append(f"export cart handed to the dashboard: {n_ex if n_ex else 'NOT FOUND'}")

# 11. the clock of the phone (a test with a wrong date)
n_dt = 0
for f in files():
    s = read(f)
    if "DateTime.now()" not in s or is_part(s) or f.endswith(".g.dart"):
        continue
    s1, k = re.subn(r"(?<![\w.])DateTime\.now\(\)", "qtest.qtestNow()", s)
    if k and re.search(r"(?m)^\s*(static\s+)?const\s[^\n]*qtest\.qtestNow", s1) is None:
        open(f, "w").write(with_import(s1, BRIDGE))
        n_dt += k
report.append(f"clock: {n_dt} places")

# 12. the camera: a scan test puts its tags in front of it, otherwise the real camera opens
n_sc = 0
for f in files():
    s = read(f)
    if "BarcodeScanner.scan(" not in s or is_part(s):
        continue
    out, pos, hit = "", 0, 0
    for m in re.finditer(r"(?m)^(?P<pre>[^\n]*?)\bBarcodeScanner\.scan\(", s):
        if "//" in m.group("pre"):
            continue
        a = m.end() - 1
        b = close(s, a)
        if b < 0:
            continue
        st = m.end() - len("BarcodeScanner.scan(")
        out += s[pos:st] + "qtest.qtestScan(() => " + s[st: b + 1] + ")"
        pos = b + 1
        hit += 1
    if hit:
        open(f, "w").write(with_import(out + s[pos:], BRIDGE))
        n_sc += hit
report.append(f"camera: {n_sc} place(s)")

# 13. how many products, orders ... the tablet keeps
n_db = 0
for f in files():
    s = read(f)
    if not f.startswith(app + os.sep) or not re.search(r"class\s+LocalDatabase\b", s) or "Box<" not in s and ".box<" not in s:
        continue
    kinds = sorted(set(re.findall(r"\.box<(\w+)>\(\)", s)))
    m = re.search(r"(\n\s*_store = storeBox;\n)", s)
    if not kinds or not m:
        continue
    s = s.replace(m.group(1), m.group(1) + "    qtest.qtestCount = (String kind) => switch (kind) { " + ", ".join(f"'{k}' => _store.box<{k}>().count()" for k in kinds) + ", _ => -1 }; // QServe Test\n")
    open(f, "w").write(with_import(s, BRIDGE))
    n_db += 1
report.append(f"records kept on the tablet can be counted: {'yes' if n_db else 'NOT FOUND'}")

# ---------- Android ----------
a = os.path.join(app, "android")
n_id = 0
for name in ("app/build.gradle", "app/build.gradle.kts"):
    f = os.path.join(a, name)
    if not os.path.exists(f):
        continue
    s = read(f)
    s, k = re.subn(r'(applicationId\s*=?\s*)"com\.qart\.qserve"', rf'\1"{APP_ID}"', s)
    s = re.sub(r'(resValue\(?\s*"string",\s*"app_name",\s*)"QServe"', r'\1"QServe Test"', s)
    n_id += k
    open(f, "w").write(s)
n_gs = 0
for f in glob.glob(os.path.join(a, "app", "**", "google-services.json"), recursive=True):
    if os.sep + "build" + os.sep in f:
        continue
    j = json.load(open(f))
    for c in j.get("client", []):
        i = c["client_info"]["android_client_info"]
        if i["package_name"] == "com.qart.qserve":
            i["package_name"] = APP_ID
            n_gs += 1
    json.dump(j, open(f, "w"))
gp = os.path.join(a, "gradle.properties")
if os.path.exists(gp):
    s = re.sub(r"(?m)^org\.gradle\.(java\.home|jvmargs)=.*$", "", read(gp))
    open(gp, "w").write(s.rstrip("\n") + "\norg.gradle.jvmargs=-Xmx9G -XX:MaxMetaspaceSize=2G -XX:+UseParallelGC\norg.gradle.workers.max=3\n")
report.append(f"own app: {APP_ID} ({n_id} place(s) in Gradle, {n_gs} in the Firebase settings)")
if not n_id:
    bad.append("application id")
# older plugins are built against the same Android version as the app itself (their own is too old for today's libraries)
bg = os.path.join(a, "build.gradle")
if os.path.exists(bg):
    s = read(bg)
    sdk = (re.search(r"compileSdk(?:Version)?\s*=?\s*(\d+)", read(os.path.join(a, "app", "build.gradle"))) or [None, "36"])[1]
    new = ("subprojects {\n    afterEvaluate { p ->\n        if (p.name != 'app' && p.hasProperty('android')) { p.android.compileSdkVersion " + sdk + " }\n    }\n}\n\n")
    m = re.search(r"(?m)^subprojects\s*\{", s)
    open(bg, "w").write(s[: m.start()] + new + s[m.start():] if m else s + "\n" + new)
    report.append(f"plugins built for Android SDK {sdk}")
kt = glob.glob(os.path.join(a, "app", "src", "main", "**", "MainActivity.kt"), recursive=True)
if len(kt) == 1 and "FlutterActivity()" in read(kt[0]).replace(" ", ""):
    for name in ("MainActivity.kt", "RestartActivity.kt"):
        open(os.path.join(os.path.dirname(kt[0]), name), "w").write(read(os.path.join(here, name)))
    report.append("Android part: MainActivity, RestartActivity")
else:
    bad.append("MainActivity")
mf = os.path.join(a, "app", "src", "main", "AndroidManifest.xml")
s = read(mf)
act = ('\n  <!-- QServe Test: closes the app and opens it again, in a process of its own -->\n'
       '  <activity android:name=".RestartActivity" android:process=":again" android:exported="false" android:excludeFromRecents="true"\n'
       '      android:launchMode="singleInstance" android:taskAffinity="" android:theme="@android:style/Theme.Black.NoTitleBar" />\n')
s1 = s.replace("</application>", act + "  </application>", 1)
open(mf, "w").write(s1)
if s1 == s:
    bad.append("manifest")

print("\n".join(report))
if bad:
    print("MISSING: " + ", ".join(bad))
    sys.exit(1)
