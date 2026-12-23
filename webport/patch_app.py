#!/usr/bin/env python3
"""Prepare a checkout of the QServe app (NewQVenue) for `flutter build web`.

Usage: patch_app.py <app-dir> <shims-dir>
Only touches the temporary checkout inside the build job; prints counts, never source text.
"""
import glob
import os
import re
import sys

app, shims = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
report = []

# Source roots: the app, plus any local libraries it reads by path (e.g. the Open Portal / post-venue library)
def _pkg(root):
    return re.search(r"^name:\s*(\S+)", open(os.path.join(root, "pubspec.yaml")).read(), re.M).group(1)
ROOTS = [app]
for _m in re.finditer(r"^\s+path:\s*['\"]?([^'\"\n]+)", open(os.path.join(app, "pubspec.yaml")).read(), re.M):
    _r = os.path.normpath(os.path.join(app, _m.group(1).strip()))
    if os.path.isfile(os.path.join(_r, "pubspec.yaml")) and os.path.isdir(os.path.join(_r, "lib")) and not _r.startswith(shims):
        ROOTS.append(_r)
def dart_files():
    out = []
    for r in ROOTS:
        out += glob.glob(os.path.join(r, "lib", "**", "*.dart"), recursive=True)
    return [f for f in out if os.path.isfile(f)]
def root_of(f):
    return max((r for r in ROOTS if f.startswith(r + os.sep)), key=len)

# 1. pubspec: web stand-ins via dependency_overrides
SHIMS = ["objectbox", "flat_buffers", "objectbox_flutter_libs", "path_provider", "firebase_crashlytics", "cloud_firestore"]
p = os.path.join(app, "pubspec.yaml")
y = open(p).read()
lines = y.split("\n")
out, in_ov, skip = [], False, False
for ln in lines:
    if re.match(r"^dependency_overrides:\s*$", ln):
        in_ov = True
        out.append(ln)
        continue
    if in_ov and re.match(r"^\S", ln):
        in_ov = False
    if in_ov:
        m = re.match(r"^  ([a-z0-9_]+):", ln)
        if m:
            skip = m.group(1) in SHIMS
        if skip:
            continue
    out.append(ln)
y = "\n".join(out)
block = "".join(f"  {n}:\n    path: {os.path.join(shims, n)}\n" for n in SHIMS)
if re.search(r"^dependency_overrides:\s*$", y, re.M):
    y = re.sub(r"^dependency_overrides:\s*$", "dependency_overrides:\n" + block.rstrip("\n"), y, count=1, flags=re.M)
else:
    y = y.rstrip("\n") + "\n\ndependency_overrides:\n" + block
open(p, "w").write(y)
report.append(f"pubspec: {len(SHIMS)} web stand-ins in dependency_overrides")

# 2. generated objectbox.g.dart: 64-bit uids cannot be JavaScript numbers (unused by the web store)
for g in [f for f in dart_files() if f.endswith("objectbox.g.dart")]:
    s = open(g).read()
    s2, n = re.subn(r"(?<![\w.])\d{15,}(?![\w.])", "0", s)
    open(g, "w").write(s2)
    report.append(f"{os.path.relpath(g, app)}: {n} 64-bit ids set to 0")

# 3. Slack crash logger: never post from a web test build (identical(0, 0.0) is true only in JavaScript)
WEB = "if (identical(0, 0.0)) return; // web test build: no Slack posts\n"
sig = re.compile(r"((?:static\s+)?(?:Future<void>|void|Future)\s+\w+\s*\((?:[^()]|\([^()]*\))*\)\s*(?:async\s*)?\{)")
for f in dart_files():
    s = open(f).read()
    if not re.search(r"class\s+SlackLogger\b", s):
        continue
    s2, n = sig.subn(lambda m: m.group(1) + "\n    " + WEB, s)
    open(f, "w").write(s2)
    report.append(f"{os.path.relpath(f, app)}: Slack logger off on the web ({n} methods)")
# 3b. Slack webhook addresses: blank them in the web build (its JavaScript is readable by anyone)
blanked = 0
for f in dart_files():
    s = open(f, errors="ignore").read()
    s2, n = re.subn(r"https://hooks\.slack\.com/[A-Za-z0-9/_\-]+", "", s)
    if n:
        open(f, "w").write(s2)
        blanked += n
report.append(f"Slack webhook addresses blanked: {blanked}")
hooks = [os.path.relpath(f, app) for f in dart_files()
         if "hooks.slack.com" in open(f, errors="ignore").read()]
report.append(f"files mentioning hooks.slack.com: {len(hooks)} ({', '.join(hooks)})")

# 3c. No QR screen in the web build: always the debug server, straight to the ID / password login
#     (the app's own deep-link path: splash -> LoginPage). ?portalUrl=&username=&password= still prefills.
n_qr = 0
CHECK = re.compile(r"(\w+)\(\)\.retailerCode\.isNotEmpty\s*&&\s*\1\(\)\.(?:retailerPassword|password)\.isNotEmpty")
FORCE = '(() { ApiList.setBaseURL = "https://debug.qartsolutions.com"; return true; })() /* web test build: no QR screen, debug only */'
# a tradeshow test closes the app and opens it again: with a phone that keeps its data (window.qDisk) and a retailer still
# logged in, or an order just submitted, the app goes on by its own rules (home / "submitted" page), as on a phone
KEEP = '(() { ApiList.setBaseURL = "https://debug.qartsolutions.com"; return !(qtest_keep.qtestKept() && (RetailerDatabase().getCurrentRetailer() != null || (QVenueHelper.prefs.getBool(Const.afterConfirmation) ?? false))); })() /* web test build: no QR screen, debug only */'
for f in dart_files():
    s = open(f, errors="ignore").read()
    if "class DeepLinkHandler" in s or not CHECK.search(s):
        continue
    own_rules = all(x in s for x in ("RetailerDatabase()", "QVenueHelper.prefs", "Const.afterConfirmation"))
    s2, n = CHECK.subn(KEEP if own_rules else FORCE, s, count=1)
    if own_rules:
        _p = re.search(r"^name:\s*(\S+)", open(os.path.join(app, "pubspec.yaml")).read(), re.M).group(1)
        s2 = re.sub(r"(?m)^(import [^\n]*;\n)", lambda m: m.group(1) + f"import 'package:{_p}/qtest_bridge.dart' as qtest_keep;\n", s2, count=1)
    if not re.search(r"import [^;]*api_list\.dart", s2):
        defs = [g for g in dart_files()
                if re.search(r"class\s+ApiList\b", open(g, errors="ignore").read())]
        if defs:
            pkg = re.search(r"^name:\s*(\S+)", open(os.path.join(app, "pubspec.yaml")).read(), re.M).group(1)
            rel = os.path.relpath(defs[0], os.path.join(app, "lib")).replace(os.sep, "/")
            s2 = re.sub(r"^(import [^\n]*;\n)", "\\1import 'package:%s/%s';\n" % (pkg, rel), s2, count=1, flags=re.M)
    open(f, "w").write(s2)
    n_qr += 1
    report.append(f"{os.path.relpath(f, app)}: QR screen skipped, debug server, ID/password login" + (" - unless the dashboard's phone still has a login (tradeshow tests)" if own_rules else ""))
if not n_qr:
    report.append("QR screen: start-up check NOT found - QR screen still shown")
    # excerpt for the encrypted report only (PATCH_DIAG), never printed to the public log
    diag = os.environ.get("PATCH_DIAG")
    if diag:
        with open(diag, "a") as out:
            pat = re.compile(r"QR|Qr|route|Route|isNotEmpty|DeepLink|hasDeepLink|retailerCode|retailerPassword|LoginPage|showModalBottomSheet|ScanQR|setBaseURL|baseURL|initState|Navigator\.|getCurrentRetailer|afterConfirmation|class \w+")
            for f in dart_files():
                t = open(f, errors="ignore").read()
                if re.search(r"scanLoginQR|ScanQRBottomSheet|QRCodeScanner|getCurrentRetailer\(\)|retailerCode\.isNotEmpty|initialRoute|class DeepLinkHandler", t) or re.search(r"class\s+ApiList\b", t) or re.search(r"class\s+LoginPage\b", t):
                    out.write(f"\n=== {os.path.relpath(f, app)}\n")
                    for i, ln in enumerate(t.split("\n"), 1):
                        if pat.search(ln):
                            out.write(f"{i}: {ln.rstrip()[:160]}\n")


# 3c2. Some branches still open the QR panel at start-up. The browser cannot scan a QR, so when the panel
#      builds, do what a successful scan does: debug server, then the ID / password login page.
n_qr2 = 0
for f in dart_files():
    s = open(f, errors="ignore").read()
    m = re.search(r"class\s+ScanQRBottomSheet\b", s)
    if not m or "LoginPage.route" not in s or "ApiList" not in s:
        continue
    b = re.compile(r"Widget\s+build\(BuildContext\s+context\)\s*\{").search(s, m.end())
    if not b:
        continue
    inj = ('\n    // web test build: no QR scanning in a browser - go to the ID/password login on the debug server\n'
           '    if (DateTime.now().millisecondsSinceEpoch - _webQrSkipAt > 3000) {\n'
           '      _webQrSkipAt = DateTime.now().millisecondsSinceEpoch;\n'
           '      WidgetsBinding.instance.addPostFrameCallback((_) {\n'
           '        ApiList.setBaseURL = "https://debug.qartsolutions.com";\n'
           '        Navigator.of(context).pushNamed(LoginPage.route);\n'
           '      });\n'
           '    }\n')
    s = s[:b.end()] + inj + s[b.end():] + "\nint _webQrSkipAt = 0; // web test build\n"
    open(f, "w").write(s); n_qr2 += 1
    report.append(f"{os.path.relpath(f, app)}: QR panel opens the ID/password login (debug server)")


# 3l. lib/helpers/res_id.dart (8.10) wraps controls with a test-ID widget. On the Size Wise reports' "Edit Size"
#     button that wrapper leaves the button with no tap action in the browser's accessibility tree, so the web
#     test cannot press it (a real mouse click still works). Web build only: for IDs containing "edit_size", hand
#     the button through without the wrapper. Every other ID is untouched.
n_res = 0
for f in dart_files():
    if not f.replace("\\", "/").endswith("helpers/res_id.dart"):
        continue
    src = open(f, errors="ignore").read()
    wf = re.search(r"final\s+Widget\??\s+(\w+)\s*;", src)
    sf = re.search(r"final\s+String\??\s+(\w+)\s*;", src)
    if not wf or not sf:
        report.append(f"{os.path.relpath(f, app)}: res_id fields not found - Edit Size patch skipped")
        continue
    guard = f"if (kIsWeb && ({sf.group(1)} ?? '').toString().contains('edit_size')) return {wf.group(1)};"
    m = re.search(r"Widget\s+build\s*\(\s*BuildContext\s+\w+\s*\)\s*\{", src)
    if m:
        src = src[:m.end()] + "\n    " + guard + src[m.end():]
    else:
        m = re.search(r"Widget\s+build\s*\(\s*BuildContext\s+(\w+)\s*\)\s*=>\s*", src)
        if not m:
            report.append(f"{os.path.relpath(f, app)}: res_id build() not found - Edit Size patch skipped")
            continue
        end = src.index(";", m.end())
        src = src[:m.start()] + f"Widget build(BuildContext {m.group(1)}) {{\n    {guard}\n    return " + src[m.end():end] + ";\n  }" + src[end + 1:]
    if "package:flutter/foundation.dart" not in src:
        src = "import 'package:flutter/foundation.dart' show kIsWeb;\n" + src
    open(f, "w").write(src); n_res += 1
    report.append(f"{os.path.relpath(f, app)}: Edit Size buttons (edit_size*) keep their tap in the browser")


# 3d. The app's step logs use dart:developer log(), which is silent in a web release build.
#     Point them at a tiny print-based log() so they reach the console (and the log relay).
pkg = re.search(r"^name:\s*(\S+)", open(os.path.join(app, "pubspec.yaml")).read(), re.M).group(1)
WEB_LOG = (
    "// web test build: dart:developer log() made visible\n"
    "void log(String message, {DateTime? time, int? sequenceNumber, int level = 0, String name = '', Object? zone, Object? error, StackTrace? stackTrace}) {\n"
    "  // ignore: avoid_print\n"
    "  print('[log${name.isEmpty ? '' : ' ' + name}] ' + (message.length > 600 ? message.substring(0, 600) + '...' : message) + (error != null ? ' | error: ' + error.toString() : ''));\n"
    "}\n")
for _r in ROOTS:
    open(os.path.join(_r, "lib", "web_log.dart"), "w").write(WEB_LOG)
n_log = 0
for f in dart_files():
    if f.endswith("web_log.dart"):
        continue
    s0 = open(f, errors="ignore").read(); fpkg = _pkg(root_of(f))
    s1 = re.sub(r"^import\s+'dart:developer'\s*;", f"import 'dart:developer' hide log;\nimport 'package:{fpkg}/web_log.dart';", s0, flags=re.M)
    s1 = re.sub(r"^import\s+'dart:developer'\s+show\s+log\s*;", f"import 'package:{fpkg}/web_log.dart';", s1, flags=re.M)
    if s1 != s0:
        open(f, "w").write(s1); n_log += 1
report.append(f"step logs made visible on the web: {n_log} files")

# 3e. In a browser, Dio's connect timeout runs until the server starts answering; the catalogue
#     (GetProductsWithSizes, ~7 MB) takes about 5 s to start, so a 5 s limit cuts it off. Allow 3 minutes.
n_to = 0
for f in dart_files():
    s0 = open(f, errors="ignore").read()
    s1, n = re.subn(r"connectTimeout(\s*[:=]\s*)(?:const\s+)?Duration\([^)]*\)", r"connectTimeout\1const Duration(minutes: 3)", s0)
    if n:
        open(f, "w").write(s1); n_to += n
report.append(f"connect timeouts raised to 3 min for the web: {n_to}")

# 3f. Print where a catalogue-load error happened (the app's catch logs only the message).
n_st = 0
for f in dart_files():
    s0 = open(f, errors="ignore").read()
    s1, n = re.subn(r"catch\s*\((\w+)\)\s*\{(\s*(?:log|print|debugPrint|dPrint)\(\s*[\"']fetchProducts error)",
                    r"catch (\1, __webStack) { print('[stack] ' + __webStack.toString());\2", s0)
    if n:
        open(f, "w").write(s1); n_st += n
report.append(f"catalogue error stack printed: {n_st}")

# 3g. dart:io Platform.isAndroid / isIOS / operatingSystem throw in a browser. The web build answers
#     "Android" (like the APK): isAndroid -> true, other isX -> false, operatingSystem -> "android".
W = "identical(0, 0.0)"
n_pf = 0
PF = re.compile(r"(?<![\w.])((?:\w+\.)?)Platform\.(isAndroid|isIOS|isMacOS|isWindows|isLinux|isFuchsia|operatingSystem)\b(?!\s*=)")
def _pf(m):
    pre, prop = m.group(1), m.group(2)
    orig = f"{pre}Platform.{prop}"
    if prop == "isAndroid":
        return f"({W} || {orig})"
    if prop == "operatingSystem":
        return f"({W} ? 'android' : {orig})"
    return f"(!{W} && {orig})"
for f in dart_files():
    s0 = open(f, errors="ignore").read()
    s1, n = PF.subn(_pf, s0)
    if n:
        open(f, "w").write(s1); n_pf += n
report.append(f"phone-type checks answered as Android on the web: {n_pf}")

# 3h. Internet checks via InternetAddress.lookup (DNS) cannot run in a browser and always say "offline".
#     In the web build the enclosing Future<bool> check returns true (a real outage still fails the API call).
n_net, n_left = 0, 0
_mainpkg = re.search(r"^name:\s*(\S+)", open(os.path.join(app, "pubspec.yaml")).read(), re.M).group(1)
HDR = re.compile(r"Future<bool>\s+\w+\s*\([^)]*\)\s*async\s*\{")
for f in dart_files():
    s0 = open(f, errors="ignore").read()
    if "InternetAddress.lookup" not in s0:
        continue
    ins = set()
    for m in re.finditer(r"InternetAddress\.lookup", s0):
        hs = [h for h in HDR.finditer(s0, 0, m.start())]
        if hs:
            ins.add(hs[-1].end())
        else:
            n_left += 1
    s1 = s0
    for pos in sorted(ins, reverse=True):
        s1 = s1[:pos] + "\n    if (identical(0, 0.0)) return !qtest_net.qtestOffline(); // web test build: no DNS lookups in a browser; the dashboard's internet switch\n" + s1[pos:]
    if ins:
        s1 = re.sub(r"(?m)^(import [^\n]*;\n)", lambda m: m.group(1) + f"import 'package:{_mainpkg}/qtest_bridge.dart' as qtest_net;\n", s1, count=1)
        open(f, "w").write(s1); n_net += len(ins)
report.append(f"internet checks answered online on the web: {n_net} (lookups not covered: {n_left})")

# 3i. Screens that block on "NetworkStatus.Offline" (e.g. Submit on the signature page): the browser
#     reports its connection type differently from a phone, so never treat the web build as offline.
n_off = 0
for f in dart_files():
    s0 = open(f, errors="ignore").read()
    if "NetworkStatus.Offline" not in s0 or re.search(r"enum\s+NetworkStatus", s0):
        continue
    s1, n1 = re.subn(r"([\w.?!()]+)\s*==\s*NetworkStatus\.Offline", r"((!identical(0, 0.0) || qtest_off.qtestOffline()) && \1 == NetworkStatus.Offline)", s0)
    s1, n2 = re.subn(r"([\w.?!()]+)\s*!=\s*NetworkStatus\.Online", r"((!identical(0, 0.0) || qtest_off.qtestOffline()) && \1 != NetworkStatus.Online)", s1)
    if n1 + n2:
        s1 = re.sub(r"(?m)^(import [^\n]*;\n)", lambda m: m.group(1) + f"import 'package:{_mainpkg}/qtest_bridge.dart' as qtest_off;\n", s1, count=1)
        open(f, "w").write(s1); n_off += n1 + n2
report.append(f"offline checks follow the dashboard's internet switch: {n_off}")

# 3i1. The login page's (i) button sits in the very corner of the screen, where a rounded phone screen cuts it: moved in.
n_i = 0
for f in dart_files():
    s0 = open(f, errors="ignore").read()
    s1, n = re.subn(r"IconButton\(\s*icon:\s*(const\s+)?Icon\(\s*Icons\.info_outline", lambda m: "IconButton(padding: const EdgeInsets.fromLTRB(8, 8, 34, 20), " + m.group(0)[len("IconButton("):].lstrip(), s0)
    if n and "login" in os.path.basename(f).lower():
        open(f, "w").write(s1); n_i += n
report.append(f"login page (i) button moved in from the rounded corner: {n_i}")

# 3i2. The app's network watcher starts as "Offline" and a browser never says "wifi" or "mobile", so Login pressed in the
#      first 10 seconds answered "No Internet Connection". A phone on wifi is online at once: so is the web build.
n_on = 0
for f in dart_files():
    s0 = open(f, errors="ignore").read()
    if "NetworkState(" not in s0 and "ConnectivityResult.mobile" not in s0:
        continue
    s1, n1 = re.subn(r"super\(\s*(?:const\s+)?NetworkState\(\s*NetworkStatus\.Offline\s*\)\s*\)", "super(NetworkState(identical(0, 0.0) ? NetworkStatus.Online : NetworkStatus.Offline))", s0)
    s1, n2 = re.subn(r"(\b\w+)\.contains\(ConnectivityResult\.mobile\)", r"(identical(0, 0.0) || \1.contains(ConnectivityResult.mobile))", s1)
    if n1 + n2:
        open(f, "w").write(s1); n_on += n1 + n2
report.append(f"network watcher starts online on the web: {n_on}")

# 3j. dart:io Directory(path) / File(path) throw "_Namespace" in a browser (e.g. logout clearing caches).
#     In the web build they become path-only stand-ins: exists -> false, create/delete/write -> no-op.
WEB_IO = ("""// web test build: browser-safe Directory/File
import 'dart:io' as io;
import 'dart:js_interop' as js;
import 'dart:js_interop';
import 'dart:js_interop_unsafe';

io.Directory webDirectory(String path) => identical(0, 0.0) ? _WebDir(path) : io.Directory(path);
io.File webFile(String path) => identical(0, 0.0) ? _WebFile(path) : io.File(path);

// the folder of the app's saved data, when the dashboard keeps it (window.qDisk): logging out deletes it, as on a phone
bool _kept(Object self, String what) {
  if (self is! _WebDir) return false;
  try {
    final js.JSAny? d = globalContext['qDisk'];
    if (d == null) return false;
    final js.JSAny? r = (d as js.JSObject).callMethod<js.JSAny?>(what.toJS, self.path.toJS);
    return r != null && r.dartify() == true;
  } catch (_) {
    return false;
  }
}

dynamic _common(Object self, Invocation i) {
  final n = i.memberName.toString();
  if (n.contains('exists') && _kept(self, 'has')) return n.contains('Sync') ? true : Future.value(true);
  if (n.contains('delete')) _kept(self, 'drop');
  if (n.contains('exists')) return n.contains('Sync') ? false : Future.value(false);
  if (n.contains('Sync')) return null;
  if (n.contains('create') || n.contains('delete') || n.contains('write') || n.contains('rename') || n.contains('copy')) {
    return Future.value(self);
  }
  if (n.contains('list')) return const Stream<io.FileSystemEntity>.empty();
  throw UnsupportedError('no device files in the web test build: ' + n);
}

class _WebDir implements io.Directory {
  @override
  final String path;
  _WebDir(this.path);
  @override
  Uri get uri => Uri.parse(path);
  @override
  String toString() => "Directory: '$path'";
  @override
  dynamic noSuchMethod(Invocation i) => _common(this, i);
}

class _WebFile implements io.File {
  @override
  final String path;
  _WebFile(this.path);
  @override
  Uri get uri => Uri.parse(path);
  @override
  String toString() => "File: '$path'";
  @override
  dynamic noSuchMethod(Invocation i) => _common(this, i);
}
""")
for _r in ROOTS:
    open(os.path.join(_r, "lib", "web_io.dart"), "w").write(WEB_IO)
n_io = 0
CTOR = re.compile(r"(?<![\w.$])(Directory|File)\(")
for f in dart_files():
    if f.endswith(("web_io.dart", "web_log.dart")) or f.endswith(".g.dart"):
        continue
    s0 = open(f, errors="ignore").read()
    if "dart:io" not in s0:
        continue
    s1, n = CTOR.subn(lambda m: "webDirectory(" if m.group(1) == "Directory" else "webFile(", s0)
    if n:
        imp = f"import 'package:{_pkg(root_of(f))}/web_io.dart';\n"
        m0 = re.search(r"^import\s", s1, re.M)
        s1 = s1[:m0.start()] + imp + s1[m0.start():] if m0 else imp + s1
        open(f, "w").write(s1); n_io += n
report.append(f"device folder/file objects made browser-safe: {n_io}")

# 3k. Keep Flutter's accessibility layer on for the whole session, so the dashboard's test driver can read
#     every screen (by default the framework can stop updating it after a route change, e.g. after login).
mq = os.path.join(app, "lib", "main_qserve.dart")
n_sem = 0
if os.path.exists(mq):
    s0 = open(mq).read()
    if "ensureSemantics" not in s0:
        s1 = "import 'package:flutter/widgets.dart' as web_w;\nimport 'package:flutter/semantics.dart' as web_s;\n" + s0
        s1 = s1.replace("void main() {", "web_s.SemanticsHandle? webSemanticsHandle;\n\nvoid main() {\n  web_w.WidgetsFlutterBinding.ensureInitialized();\n  webSemanticsHandle = web_s.SemanticsBinding.instance.ensureSemantics(); // web test build: keep semantics on\n", 1)
        if s1.count("ensureSemantics") == 1:
            open(mq, "w").write(s1); n_sem = 1
report.append(f"accessibility layer kept on for the test driver: {'yes' if n_sem else 'NOT FOUND'}")

# 3b. test bridge (web test build only): lib/qtest_bridge.dart, installed at start-up from main_qserve.dart.
#     It lets the driver read and press the app's own widgets (see the file's header); the APK never has it.
n_br = 0
if os.path.exists(mq):
    src = os.path.join(os.path.dirname(os.path.abspath(__file__)), "qtest_bridge.dart")
    pkg = (re.search(r"^name:\s*(\S+)", open(os.path.join(app, "pubspec.yaml")).read(), re.M) or [None, None])[1]
    s0 = open(mq).read()
    if os.path.exists(src) and pkg and "qtestInstall" not in s0:
        open(os.path.join(app, "lib", "qtest_bridge.dart"), "w").write(open(src).read())
        s1 = f"import 'package:{pkg}/qtest_bridge.dart' as qtest;\n" + s0
        if "webSemanticsHandle = web_s.SemanticsBinding.instance.ensureSemantics();" in s1:
            s1 = s1.replace("webSemanticsHandle = web_s.SemanticsBinding.instance.ensureSemantics(); // web test build: keep semantics on\n",
                            "webSemanticsHandle = web_s.SemanticsBinding.instance.ensureSemantics(); // web test build: keep semantics on\n  qtest.qtestInstall(); // web test build: driver bridge\n", 1)
        else:
            s1 = s1.replace("void main() {", "void main() {\n  qtest.qtestInstall(); // web test build: driver bridge\n", 1)
        if "qtestInstall();" in s1:
            open(mq, "w").write(s1); n_br = 1
report.append(f"test bridge (qtest: read / press the app's widgets, idle, animation speed): {'yes' if n_br else 'NOT ADDED'}")

# 3c. main.dart (web test build only): no background sync while a dashboard test runs (the app's 5-minute
#     _syncAllRetailers), and the dashboard phone's status bar given to the app as its safe area (MaterialApp builder)
md = os.path.join(app, "lib", "main.dart")
n_hold = n_frame = 0
if n_br and os.path.exists(md):
    s0 = open(md).read()
    s1 = re.sub(r"(\n\s*Future<void>\s+_syncAllRetailers\(\)\s*async\s*\{\s*\n)", r'\1    if (qtest.qtestHold()) { return; } // web test build: the test saves on screen, never in the background\n', s0)
    n_hold = 1 if s1 != s0 else 0
    # the live MaterialApp( (not the commented one), when it has no builder of its own
    ms = [m for m in re.finditer(r"\n[ \t]*return MaterialApp\(", s1)]
    if ms:
        m = ms[-1]; depth = 0; e = m.end() - 1
        for k in range(m.end() - 1, len(s1)):
            if s1[k] == "(": depth += 1
            elif s1[k] == ")":
                depth -= 1
                if depth == 0: e = k; break
        body = s1[m.end():e]
        if not re.search(r"\n\s*builder\s*:", body):
            s1 = s1[:m.end()] + "\n        builder: qtest.qtestFrame, // web test build: phone status bar as safe area" + s1[m.end():]
            n_frame = 1
    if s1 != s0:
        s1 = f"import 'package:{pkg}/qtest_bridge.dart' as qtest;\n" + s1
        open(md, "w").write(s1)
report.append(f"background sync held during a dashboard test: {'yes' if n_hold else 'NOT FOUND'} · status bar safe area: {'yes' if n_frame else 'NOT ADDED'}")

# 3c3. the safe area at the root of every app the build starts (the Open Portal library runs its own MaterialApp)
def _close(t, i):
    """index of the ')' that closes the '(' at t[i] (strings and comments skipped)"""
    d, j, q = 0, i, None
    while j < len(t):
        c = t[j]
        if q:
            if c == "\\": j += 2; continue
            if t.startswith(q, j): j += len(q); q = None; continue
        elif t.startswith("//", j): j = t.find("\n", j); j = len(t) if j < 0 else j; continue
        elif t.startswith("/*", j): j = t.find("*/", j) + 2; continue
        elif t.startswith('"""', j) or t.startswith("\'\'\'", j): q = t[j:j + 3]; j += 3; continue
        elif c in "\"'": q = c
        elif c == "(": d += 1
        elif c == ")":
            d -= 1
            if d == 0: return j
        j += 1
    return -1
n_run, where = 0, []
_apppkg = re.search(r"^name:\s*(\S+)", open(os.path.join(app, "pubspec.yaml")).read(), re.M).group(1)
for f in dart_files():
    s0 = open(f, errors="ignore").read()
    if "runApp(" not in s0 or f.endswith("qtest_bridge.dart"): continue
    out, pos, hit = "", 0, 0
    for m in re.finditer(r"(?m)^(?P<pre>[^\n]*?)\brunApp\(", s0):
        if "//" in m.group("pre") or "void " in m.group("pre") or m.start() < pos: continue
        a = m.end() - 1; b = _close(s0, a)
        if b < 0: continue
        out += s0[pos:a + 1] + "qtest_root.qtestRoot(" + s0[a + 1:b] + ")" ; pos = b; hit += 1
    if not hit: continue
    s1 = out + s0[pos:]
    s1 = re.sub(r"(?m)^(import [^\n]*;\n)", lambda m: m.group(1) + f"import 'package:{_apppkg}/qtest_bridge.dart' as qtest_root;\n", s1, count=1)
    open(f, "w").write(s1); n_run += hit; where.append(os.path.relpath(f, app))
n_ma = sum(len([1 for m in re.finditer(r"(?m)^(?!\s*//)[^\n]*\bMaterialApp(?:\.router)?\(", open(f, errors="ignore").read())]) for f in dart_files())
report.append(f"safe area at the app root: {n_run} runApp ({', '.join(where) or 'NOT FOUND'}) · MaterialApp count {n_ma}")

# 3c4. no background saving in the dashboard's phone, whichever part of the app is running (the Open Portal library has its
#      own 5-minute save): every repeating timer of a minute or more, and every one that syncs, does nothing there.
n_tm, tm_files, tm_other = 0, [], 0
for f in dart_files():
    s0 = open(f, errors="ignore").read()
    if "Timer.periodic(" not in s0 or f.endswith("qtest_bridge.dart"): continue
    out, pos, hit = "", 0, 0
    for m in re.finditer(r"(?m)^(?P<pre>[^\n]*?)\bTimer\.periodic\(", s0):
        if "//" in m.group("pre") or m.start() < pos: continue
        a = m.end() - 1; b = _close(s0, a)
        if b < 0: continue
        args = s0[a + 1:b]
        # split at the first comma that is not inside brackets
        d = 0; cut = -1
        for k, ch in enumerate(args):
            if ch in "([{": d += 1
            elif ch in ")]}": d -= 1
            elif ch == "," and d == 0: cut = k; break
        if cut < 0: continue
        dur, cb = args[:cut], args[cut + 1:].strip()
        if cb.endswith(","): cb = cb[:-1].rstrip()
        secs = re.search(r"seconds:\s*(\d+)", dur)
        if not (re.search(r"minutes|hours", dur) or (secs and int(secs.group(1)) >= 60) or re.search(r"sync", re.sub(r"\basync\b|\bawait\b", "", dur + cb), re.I)):
            tm_other += 1; continue
        out += s0[pos:a + 1] + dur + ", (qTimer) { if (qtest_hold.qtestHold()) { return; } (" + cb + ")(qTimer); }"
        pos = b; hit += 1
    if not hit: continue
    s1 = out + s0[pos:]
    s1 = re.sub(r"(?m)^(import [^\n]*;\n)", lambda m: m.group(1) + f"import 'package:{_apppkg}/qtest_bridge.dart' as qtest_hold;\n", s1, count=1)
    open(f, "w").write(s1); n_tm += hit; tm_files.append(os.path.relpath(f, app))
n_sa = 0
for f in dart_files():
    if os.path.abspath(f) == os.path.abspath(os.path.join(app, "lib", "main.dart")): continue   # done in 3c
    s0 = open(f, errors="ignore").read()
    s1, k = re.subn(r"(\n\s*(?:static\s+)?Future<void>\s+_syncAllRetailers\(\)\s*async\s*\{\s*\n)", r"\1    if (qtest_hold2.qtestHold()) { return; } // web test build: no background saving\n", s0)
    if k:
        s1 = re.sub(r"(?m)^(import [^\n]*;\n)", lambda m: m.group(1) + f"import 'package:{_apppkg}/qtest_bridge.dart' as qtest_hold2;\n", s1, count=1)
        open(f, "w").write(s1); n_sa += k; tm_files.append(os.path.relpath(f, app))
report.append(f"background saves off in the dashboard's phone: {n_tm} repeating timer(s), {n_sa} sync function(s) ({', '.join(tm_files) or 'none found'}) · {tm_other} short timer(s) left alone")

# 3e. saved orders (web test build only): the phone's database keeps only an order's stored fields, so an order read back
#     never carries the server's own size/month lists (sizeWiseRatios / offerMonthWiseSets, not stored). The web stand-in
#     hands back the same object, and the app's update then restored those lists over the user's change: deleting or
#     editing an option that came from the server did nothing. Drop them once the order is saved, as on the phone.
n_det = 0
for _root in ROOTS:
    _lib = os.path.join(_root, "lib")
    _files = [os.path.join(d, f) for d, _, fs in os.walk(_lib) for f in fs if f.endswith(".dart")]
    if not any(re.search(r"List<SizeWiseRatios>\s+sizeWiseRatios\s*;", open(f, errors="ignore").read()) for f in _files): continue
    for f in _files:
        s0 = open(f, errors="ignore").read()
        if "class OrderDatabase" not in s0: continue
        drop = lambda v: f"{v}.sizeWiseRatios = []; {v}.offerMonthWiseSets = []; // web test build: only stored fields stay, as on the phone"
        s1 = re.sub(r"(?m)^(?!\s*//)(\s*)((?:getBox|box|_box)\.put\((order|orderItem)\);)", lambda m: f"{m.group(1)}{m.group(2)}{m.group(1)}{drop(m.group(3))}", s0)
        s1 = re.sub(r"(?m)^(?!\s*//)(\s*)((?:getBox|box|_box)\.putMany\((orders)\);)", lambda m: f"{m.group(1)}{m.group(2)}{m.group(1)}for (final webO in {m.group(3)}) {{ {drop('webO').split(' //')[0]} }} // web test build: as on the phone", s1)
        if s1 != s0:
            n_det += s1.count("web test build: only stored fields stay") + s1.count("web test build: as on the phone")
            open(f, "w").write(s1)
report.append(f"saved orders keep only stored fields (delete / edit of server orders works as on the phone): {n_det if n_det else 'NOT FOUND'} place(s)")

# 3f. export cart (menu, the icon beside the version): the app makes one Excel with a sheet per retailer, then zips it into
#     the phone's Download folder. The browser has no folder: the finished Excel is handed to the page right after it is made.
n_ex, ex_files, ex_seen = 0, [], 0
ENC = re.compile(r"(?m)^(?P<ind>[ \t]*)(?P<st>(?:(?:final|var|late)\s+)?(?:(?:List<int>|Uint8List)\s*\??\s+)?(?P<v>\w+)\s*=\s*(?:await\s+)?\w+\s*!?\.encode\(\s*\)\s*!?\s*;)")
for f in dart_files():
    s0 = open(f, errors="ignore").read()
    if f.endswith("qtest_bridge.dart") or ".encode()" not in s0.replace(" ", "") or not re.search(r"package:excel|Excel\b", s0): continue
    ex_seen += 1
    s1, k = ENC.subn(lambda m: f"{m.group('ind')}{m.group('st')}\n{m.group('ind')}{{ final webX = {m.group('v')}; if (webX != null) {{ qtest_export.qtestExported('cart_all_retailers.xlsx', webX); }} }} // web test build: the page gets the Excel", s0)
    if k:
        s1 = re.sub(r"(?m)^(import [^\n]*;\n)", lambda m: m.group(1) + f"import 'package:{_apppkg}/qtest_bridge.dart' as qtest_export;\n", s1, count=1)
        open(f, "w").write(s1); n_ex += k; ex_files.append(os.path.relpath(f, app))
report.append(f"export cart: Excel handed to the page in {n_ex} place(s) ({', '.join(ex_files) or 'NOT FOUND'}; files with an Excel: {ex_seen})")

# 3d. app version shown and sent (APP_VERSION_SHOWN, e.g. 8.10.010+810010): what the app reports at login and in its (i)
#     dialog. The code is still the branch's own (its version is kept in qserve-build.json as "source").
shown = os.environ.get("APP_VERSION_SHOWN", "").strip()
if shown:
    pp = os.path.join(app, "pubspec.yaml"); ys = open(pp).read()
    src_v = (re.search(r"^version:\s*(\S+)", ys, re.M) or [None, "?"])[1]
    open(pp, "w").write(re.sub(r"^version:.*$", f"version: {shown}", ys, count=1, flags=re.M))
    report.append(f"app version: {shown} (source code version {src_v})")

# 4. web/index.html: send the app's debug-server calls to the dashboard's same-origin /api proxy
idx = os.path.join(app, "web", "index.html")
if os.path.exists(idx):
    h = open(idx).read()
    # timers and animation frames that keep running when the dashboard tab is in the background: first thing in <head>
    _bg = os.path.join(os.path.dirname(os.path.abspath(__file__)), "bg_timers.js")
    if os.path.exists(_bg) and "__qTimers" not in h:
        h = re.sub(r"<head>", lambda m: "<head>\n<script>\n" + open(_bg).read() + "\n</script>", h, count=1)
        report.append("web/index.html: timers and frames keep running in a background tab")
    # every dashboard tab is its own phone: the app's saved settings and logins stay in that tab
    if "__qOwnStore" not in h:
        h = re.sub(r"<head>", lambda m: "<head>\n<script>\n  // own storage per tab: this tab's phone keeps its own saved settings (two tabs never mix)\n"
            "  try { Object.defineProperty(window, 'localStorage', { configurable: true, get: function () { return window.sessionStorage; } }); window.__qOwnStore = true; } catch (e) {}\n</script>", h, count=1)
        report.append("web/index.html: each dashboard tab keeps its own app storage")
    # the dashboard's own hook, the very first thing of the page: a tradeshow test gives this phone its own storage,
    # an internet switch and its own clock before the app starts. Without it nothing changes.
    if "__qBoot" not in h:
        h = re.sub(r"<head>", lambda m: "<head>\n<script>\n  (function () { var e = null; try { e = window.frameElement; } catch (x) {} if (e && typeof e.__qBoot === 'function') { try { e.__qBoot(window); } catch (x) { console.error('phone set-up: ' + (x && x.stack || x)); } } })();\n</script>", h, count=1)
        report.append("web/index.html: hook for the dashboard's phone set-up (own storage, internet switch, clock)")
    js = """<script>
  // QServe web test build: debug-server API calls go through this site's /api proxy (same origin, no CORS)
  (function () {
    var HOSTS = /^https?:\\/\\/(debug\\.qartsolutions\\.com|debug\\.qart\\.fashion)(?=\\/api\\/)/i;
    // which portal: the dashboard tab that holds this app says (window.__qPortal); QA calls go to /qa/api, debug to /api.
    // Per tab, so two dashboard tabs on different portals never mix. Opened alone: debug.
    function pfx() { try { return window.parent && window.parent !== window && window.parent.__qPortal === 'qa' ? '/qa' : ''; } catch (e) { return ''; } }
    function fix(u) { if (typeof u !== 'string') return u; var v = u.replace(HOSTS, ''); return /^\\/api\\//.test(v) ? pfx() + v : v; }
    // trace: method, path, query keys only (no values, no bodies), status, time, size
    function short(u) { try { var x = new URL(u, location.href); var k = []; x.searchParams.forEach(function (v, n) { k.push(n); });
      return (x.host === location.host ? '' : x.host) + x.pathname + (k.length ? '?' + k.join(',') : ''); } catch (e) { return String(u).split('?')[0]; } }
    var open = XMLHttpRequest.prototype.open;
    // internet checks (e.g. www.google.com/generate_204) are blocked cross-site in a browser and read as "offline":
    // answer them from this site with the 204 a phone would get
    var PING = /^https?:\\/\\/[^\\/]*(google\\.com|gstatic\\.com|googleapis\\.com)\\/(generate_204|gen_204)/i;
    if (window.fetch) { var f0 = window.fetch; window.fetch = function (r) { var u = typeof r === 'string' ? r : (r && r.url) || '';
      if (PING.test(u)) return Promise.resolve(new Response(null, { status: 204 })); return f0.apply(this, arguments); }; }
    XMLHttpRequest.prototype.open = function (m, u) {
      if (PING.test(String(u))) { Object.defineProperty(this, 'status', { get: function () { return 204; } });
        Object.defineProperty(this, 'statusText', { get: function () { return 'No Content'; } }); arguments[1] = '/app/version.json?ping'; }
      arguments[1] = fix(arguments[1]);
      var x = this, t0 = Date.now(), d = m + ' ' + short(arguments[1]);
      if (!/supabase\\.co/.test(String(u))) {
        console.log('[net] start ' + d);
        window.__qnet = (window.__qnet || 0) + 1;
        x.addEventListener('loadend', function () { window.__qnet = Math.max(0, (window.__qnet || 1) - 1); });
        x.addEventListener('loadend', function () {
          var n = 0; try { n = x.responseType === '' || x.responseType === 'text' ? (x.responseText || '').length : (x.response && x.response.byteLength) || 0; } catch (e) {}
          console.log('[net] ' + d + ' -> ' + x.status + ' in ' + (Date.now() - t0) + ' ms, ' + n + ' bytes');
        });
      }
      return open.apply(this, arguments);
    };
    var f = window.fetch;
    window.fetch = function (r, o) {
      if (typeof r === 'string') r = fix(r); else if (r && r.url && (HOSTS.test(r.url) || r.url.indexOf(location.origin + '/api/') === 0)) r = new Request(fix(r.url.replace(location.origin, '')), r);
      var u = typeof r === 'string' ? r : (r && r.url) || '';
      if (/supabase\\.co/.test(u)) return f.call(this, r, o);
      var t0 = Date.now(), d = ((o && o.method) || (r && r.method) || 'GET') + ' ' + short(u);
      window.__qnet = (window.__qnet || 0) + 1;
      var done = function () { window.__qnet = Math.max(0, (window.__qnet || 1) - 1); };
      return f.call(this, r, o).then(function (res) { done(); console.log('[net] ' + d + ' -> ' + res.status + ' in ' + (Date.now() - t0) + ' ms'); return res; },
        function (e) { done(); console.log('[net] ' + d + ' -> failed: ' + e); throw e; });
    };
    // heartbeat: if these stop, the page is frozen (busy loop) rather than waiting
    var hb = 0, hbT = setInterval(function () { console.log('[alive] ' + (++hb * 5) + ' s'); if (hb >= 60) clearInterval(hbT); }, 5000);
  })();
</script>
"""
    js += """<script>
  // QServe web test build: copy the app's console lines to the test dashboard's log table (insert-only),
  // so problems seen in anyone's browser can be read later. Lines that mention a password are not sent.
  (function () {
    var URL_ = 'https://iswxmlqbhndhhetvicfy.supabase.co/rest/v1/webapp_logs';
    var KEY = 'sb_publishable_Xs3EJ48siHD78sBhGjrt6g_8kbRnCYZ';
    var sid = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    window.__qlogSession = sid;
    var q = [], sent = 0, MAX = 8000;
    function str(a) { try { return typeof a === 'string' ? a : (a && a.stack) ? String(a.stack) : JSON.stringify(a); } catch (e) { return String(a); } }
    function add(level, args) {
      if (sent + q.length >= MAX) return;
      var m = Array.prototype.map.call(args, str).join(' ');
      if (/pass(word)?|"PS"|pwd/i.test(m)) m = '[line not sent: it mentions a password]';
      q.push({ session: sid, level: level, msg: m.slice(0, 3900) });
    }
    ['log', 'info', 'warn', 'error'].forEach(function (lv) {
      var o = console[lv];
      console[lv] = function () { add(lv, arguments); return o.apply(console, arguments); };
    });
    window.addEventListener('error', function (e) {
      var er = e.error, st = '';
      try { st = er && er.stack ? String(er.stack) : ''; } catch (x) {}
      var msg = '';
      try { msg = er ? String(er.toString ? er.toString() : er) : ''; } catch (x) {}
      add('error', ['window error: ' + (e.message || '') + ' | ' + msg.slice(0, 300) + ' @ ' + (e.filename || '') + ':' + (e.lineno || '') + ':' + (e.colno || '') + (st ? ' | stack: ' + st.slice(0, 1500) : '')]);
    });
    window.addEventListener('unhandledrejection', function (e) { add('error', ['unhandled promise: ' + str(e.reason)]); });
    add('info', ['page open ' + location.href.split('?')[0] + ' · ' + navigator.userAgent]);
    setInterval(function () {
      if (!q.length) return;
      var batch = q.splice(0, 50); sent += batch.length;
      fetch(URL_, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify(batch) }).catch(function () {});
    }, 2000);
  })();
</script>
"""
    js += """<script>
  // QServe web test build: window.qtest - the driver's way into the app (the Dart side is lib/qtest_bridge.dart).
  //  qtest.ready()        bridge installed
  //  qtest.scan()         the current screen: buttons, text boxes (with their real value) and texts, with positions
  //  qtest.press(id) / setText(id, v) / submit(id)
  //  qtest.idle()         no frame, no animation and no server call pending
  //  qtest.waitIdle(ms)   resolves once idle twice in a row (or after ms)
  //  qtest.speed(f)       animation speed (0.05 = 20x faster)
  //  qtest.mirror()       hidden HTML copy of the screen's buttons and boxes, named like the simulator's page
  //                       (#qaAdd, #qaDouble, #qaTriple, .qrt-g[data-grade], .qa-size input[data-size], ...):
  //                       element.click() presses the real widget, setting an input's value types into the real box
  // the Excel of "export cart": the dashboard's phone hands it to the dashboard, the app opened on its own downloads it
  window.qtestExport = function (x) {
    window.__qexport = x;
    try { if (window.parent !== window && typeof window.parent.__qOnExport === 'function') { window.parent.__qOnExport(x); return; } } catch (e) {}
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([x.bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    a.download = x.name; document.body.appendChild(a); a.click(); a.remove();
  };
  (function () {
    var Q = window.qtest = {
      ready: function () { return !!window.qtestDart; },
      scan: function () { try { return JSON.parse(window.qtestDart.scan()); } catch (e) { return []; } },
      // version 2: the screen with its lists, tables and pop-ups - every tile, row and icon has its own place name
      scan2: function () { try { return window.qtestDart.scan2 ? JSON.parse(window.qtestDart.scan2()) : null; } catch (e) { return null; } },
      showItem: function (l, i) { try { return JSON.parse(window.qtestDart.showItem(+l, +i)); } catch (e) { return null; } },
      toEnd: function (l) { try { return JSON.parse(window.qtestDart.toEnd(+l)); } catch (e) { return null; } },
      back: function () { try { return String(window.qtestDart.back()); } catch (e) { return 'none'; } },
      net: function () { return window.__qnet || 0; },
      press: function (id) { return !!(window.qtestDart && window.qtestDart.press(id)); },
      setText: function (id, v) { return !!(window.qtestDart && window.qtestDart.setText(id, String(v))); },
      submit: function (id) { return !!(window.qtestDart && window.qtestDart.submit(id)); },
      speed: function (f) { if (window.qtestDart) window.qtestDart.speed(+f || 1); },
      scrollBy: function (dy) { try { return JSON.parse(window.qtestDart.scrollBy(+dy || 0)); } catch (e) { return null; } },
      idle: function () { return !!(window.qtestDart && window.qtestDart.frameIdle()) && !(window.__qnet > 0); },
      waitIdle: function (ms) {
        var end = Date.now() + (ms || 3000), streak = 0;
        return new Promise(function (ok) { (function tick() {
          streak = Q.idle() ? streak + 1 : 0;
          if (streak >= 2 || Date.now() >= end) return ok(streak >= 2);
          setTimeout(tick, 40);
        })(); });
      },
      // the hidden mirror: rebuilt on demand (the ids of a scan are valid until the next scan)
      mirror: function () {
        var list = Q.scan(), box = document.getElementById('qtest');
        if (!box) { box = document.createElement('div'); box.id = 'qtest'; box.setAttribute('aria-hidden', 'true');
          box.style.cssText = 'position:fixed;left:-20000px;top:0;width:1px;height:1px;overflow:hidden'; document.body.appendChild(box); }
        var html = [], sim = function (n) {
          var l = n.label, a = '';
          if (/^(Add to cart|Update cart|Update)$/i.test(l)) a = ' id="qaAdd"';
          else if (/^Double Digit$/i.test(l)) a = ' id="qaDouble"';
          else if (/^Triple Digit$/i.test(l)) a = ' id="qaTriple"';
          else if (/^Deselect$/i.test(l)) a = ' id="qrtDeselect"';
          else if (/^See Ratio/i.test(l)) a = ' id="qrtSeeRatio"';
          else if (/^(SAVE|CONFIRM ORDER)$/.test(l)) a = ' id="qaCartSave"';
          else if (/^Save$/.test(l)) a = ' class="qrt-save"';
          else if (/^Log ?in$/i.test(l)) a = ' id="qaLogin"';
          else if (/^[A-J]$/.test(l) && n.w >= 50 && n.w <= 90) a = ' class="qrt-g" data-grade="' + l + '"';
          return a;
        };
        list.forEach(function (n) {
          var pos = ' data-q="' + n.id + '" data-x="' + n.x + '" data-y="' + n.y + '" data-w="' + n.w + '" data-h="' + n.h + '"' + (n.on ? '' : ' data-off="1"');
          var lab = String(n.label || '').replace(/"/g, '&quot;');
          if (n.kind === 'button') html.push('<button' + sim(n) + pos + ' data-label="' + lab + '"' + (n.enabled ? '' : ' disabled') + '>' + lab.replace(/</g, '&lt;') + '</button>');
          else if (n.kind === 'input') html.push('<label class="qa-size"><input' + pos + ' data-size="' + lab + '" value="' + String(n.value || '').replace(/"/g, '&quot;') + '"></label>');
          else html.push('<span' + pos + '>' + lab.replace(/</g, '&lt;') + '</span>');
        });
        box.innerHTML = html.join('');
        box.querySelectorAll('button').forEach(function (b) { b.onclick = function () { Q.press(+b.getAttribute('data-q')); }; });
        box.querySelectorAll('input').forEach(function (i) {
          i.oninput = function () { Q.setText(+i.getAttribute('data-q'), i.value); };
          i.onkeydown = function (e) { if (e.key === 'Enter') Q.submit(+i.getAttribute('data-q')); };
        });
        return box;
      }
    };
  })();
</script>
"""
    if "window.qtest = {" not in h:
        parts = js.split("</script>\n")
        h = h.replace("</head>", parts[1] + "</script>\n" + parts[0] + "</script>\n" + parts[2] + "</script>\n" + "</head>", 1)
        open(idx, "w").write(h)
    h2 = open(idx).read()
    report.append("web/index.html: debug API calls routed to same-origin /api: " + ("yes" if "function pfx()" in h2 else "MISSING") + " · test bridge page part: " + ("yes" if "window.qtest = {" in h2 else "MISSING"))
    if "function pfx()" not in h2 or "window.qtest = {" not in h2:
        print("\n".join(report)); sys.exit("web/index.html: the page scripts are missing - not publishing this build")

print("\n".join(report))
