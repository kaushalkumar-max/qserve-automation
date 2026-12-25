#!/usr/bin/env python3
"""Prepare a checkout of the QServe app (NewQVenue) for "QServe Test", the app for the test tablet.

Usage: patch_tablet.py <app-dir> <repo-dir>
Not one line of the app's own Dart code is changed. Added are: two files beside it (the way in, and the test part with the element
IDs and the line to the dashboard), the Android page below the app, and a name and number of its own so that it can be installed
beside the store app. Works on the temporary checkout inside the build job only (Azure DevOps is read-only). Prints counts and
file names, never source.
"""
import glob
import json
import os
import re
import subprocess
import sys

app, repo = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
here = os.path.join(repo, "tabletport")
APP_ID = "com.qart.qserve.test"
report, bad = [], []


def read(f):
    return open(f, errors="ignore").read()


def swap(s, old, new, what):
    if s.count(old) != 1:
        bad.append(f"{what} ({s.count(old)} times)")
        return s
    return s.replace(old, new, 1)


# 1. the test part: the scan of the web build (so the IDs are the same) and the tablet's own part, as new files
core = read(os.path.join(repo, "webport", "qtest_bridge.dart"))
core = core[: core.index("void qtestInstall() {")]
core = re.sub(r"(?m)^import 'dart:js_interop[^\n]*\n", "", core)
core = re.sub(r"(?m)^import 'package:flutter/foundation\.dart';\n", "", core)
core = swap(core, "import 'dart:convert';\n", "import 'dart:async';\nimport 'dart:convert';\nimport 'dart:io';\nimport 'dart:math';\nimport 'dart:typed_data';\nimport 'dart:ui' as ui;\n\n"
            "import 'package:cached_network_image/cached_network_image.dart';\nimport 'package:flutter/foundation.dart';\nimport 'package:flutter/gestures.dart';\n", "imports")
core = swap(core, "import 'package:flutter/services.dart';\n", "import 'package:flutter/services.dart';\nimport 'package:shared_preferences/shared_preferences.dart';\n", "imports 2")
# a text box also says which box of the app it is, so that text arrives through the keyboard's way
core = swap(core, "_QNode(this.kind, String text, this.rect, {this.tap, this.ctl,", "_QNode(this.kind, String text, this.rect, {this.ed, this.tap, this.ctl,", "box 1")
core = swap(core, "  final TextEditingController? ctl;\n", "  final TextEditingController? ctl;\n  final EditableTextState? ed;\n", "box 2")
core = swap(core, "_QNode('input', c.field, r, ctl: w.controller,", "_QNode('input', c.field, r, ed: e is StatefulElement && e.state is EditableTextState ? e.state as EditableTextState : null, ctl: w.controller,", "box 3")
# the app's round "please wait" sign
core = swap(core, "    final Widget w = e.widget;\n    if (w is Offstage && w.offstage) return;\n", "    final Widget w = e.widget;\n    if (w is Offstage && w.offstage) return;\n    if (w is ProgressIndicator && w.value == null && _isCurrent(e)) _spinner(e);\n", "please wait")
head = "// ignore_for_file: type=lint, unused_element, unused_import\n"
open(os.path.join(app, "lib", "qtest_bridge.dart"), "w").write(head + core + read(os.path.join(here, "qtest_tablet.dart")))
open(os.path.join(app, "lib", "main_test.dart"), "w").write(read(os.path.join(here, "main_test.dart")))
if not re.search(r"(?m)^void main\(\)", read(os.path.join(app, "lib", "main_qserve.dart"))):
    bad.append("main_qserve.dart")
report.append("added beside the app: lib/main_test.dart, lib/qtest_bridge.dart")

# 2. Android: a name and number of its own
a = os.path.join(app, "android")
f = os.path.join(a, "app", "build.gradle")
s = read(f)
s, k = re.subn(r'(applicationId\s*=?\s*)"com\.qart\.qserve"', rf'\1"{APP_ID}"', s)
s, k2 = re.subn(r'(resValue\(?\s*"string",\s*"app_name",\s*)"QServe"', r'\1"QServe Test"', s)
open(f, "w").write(s)
if not k or not k2:
    bad.append("application id / name")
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
report.append(f"own app: {APP_ID} ({k} place(s) in Gradle, {n_gs} in the Firebase settings)")

# 3. the page below the app, which opens it and opens it again. The app's own page is not touched
mf = os.path.join(a, "app", "src", "main", "AndroidManifest.xml")
s = read(mf)
name = (re.search(r'<activity[^>]*?android:name="([^"]*MainActivity)"', s) or [None, ""])[1]
space = (re.search(r'namespace\s*=?\s*"([^"]+)"', read(os.path.join(a, "app", "build.gradle"))) or [None, "com.qart.qserve"])[1]
page_class = space + name if name.startswith(".") else name
kt = glob.glob(os.path.join(a, "app", "src", "main", "**", "MainActivity.*"), recursive=True)
if not name or len(kt) != 1:
    bad.append("MainActivity")
else:
    own = read(kt[0])
    report.append(f"the app's own Android page: untouched ({len(own.splitlines())} lines, {'FlutterFragmentActivity' if 'FlutterFragmentActivity' in own else 'FlutterActivity' if 'FlutterActivity' in own else 'another kind'})")
to = os.path.join(a, "app", "src", "main", "kotlin", *space.split("."))
os.makedirs(to, exist_ok=True)
for n in ("GuardActivity.kt", "TestPart.kt"):
    t = read(os.path.join(here, n)).replace("@APP_PAGE@", page_class)
    open(os.path.join(to, n), "w").write(re.sub(r"(?m)^package .*$", "package " + space, t, count=1))
report.append("added: GuardActivity.kt (the page below the app), TestPart.kt")
START = re.compile(r"\n?[ \t]*<intent-filter>\s*<action android:name=\"android\.intent\.action\.MAIN\"\s*/>\s*<category android:name=\"android\.intent\.category\.LAUNCHER\"\s*/>\s*</intent-filter>")
s, k = START.subn("", s, count=1)
page = ('\n  <!-- QServe Test: the page below the app, in a process and a task of its own -->\n'
        '  <activity android:name=".GuardActivity" android:process=":guard" android:exported="true" android:launchMode="singleTask"\n'
        '      android:taskAffinity="${applicationId}.guard" android:excludeFromRecents="true"\n'
        '      android:configChanges="orientation|keyboardHidden|keyboard|screenSize|smallestScreenSize|locale|layoutDirection|fontScale|screenLayout|density|uiMode"\n'
        '      android:theme="@android:style/Theme.Black.NoTitleBar">\n'
        '    <intent-filter>\n      <action android:name="android.intent.action.MAIN"/>\n      <category android:name="android.intent.category.LAUNCHER"/>\n    </intent-filter>\n'
        '  </activity>\n'
        '  <provider android:name=".TestPart" android:authorities="${applicationId}.qtest" android:exported="false"/>\n')
# 3b. IMPELLER=off: the one line that lets Flutter draw with Skia, to see whether the memory stays then. Nothing else is different
if os.environ.get("IMPELLER") == "off":
    if "EnableImpeller" in s:
        bad.append("EnableImpeller is in the manifest already")
    page += '  <meta-data android:name="io.flutter.embedding.android.EnableImpeller" android:value="false"/>\n'
    report.append("Impeller: off (one line in the manifest)")
s = swap(s, "</application>", page + "  </application>", "manifest")
open(mf, "w").write(s)
if k != 1:
    bad.append("start page in the manifest")

# 4. only so that it can be built on this machine: memory for the build, and older plugins against the app's own Android version
gp = os.path.join(a, "gradle.properties")
s = re.sub(r"(?m)^org\.gradle\.(java\.home|jvmargs)=.*$", "", read(gp))
open(gp, "w").write(s.rstrip("\n") + "\norg.gradle.jvmargs=-Xmx9G -XX:MaxMetaspaceSize=2G -XX:+UseParallelGC\norg.gradle.workers.max=3\n")
bg = os.path.join(a, "build.gradle")
s = read(bg)
sdk = (re.search(r"compileSdk(?:Version)?\s*=?\s*(\d+)", read(os.path.join(a, "app", "build.gradle"))) or [None, "36"])[1]
new = ("subprojects {\n    afterEvaluate { p ->\n        if (p.name != 'app' && p.hasProperty('android')) { p.android.compileSdkVersion " + sdk + " }\n    }\n}\n\n")
m = re.search(r"(?m)^subprojects\s*\{", s)
open(bg, "w").write(s[: m.start()] + new + s[m.start():] if m else s + "\n" + new)
report.append(f"build machine: memory, plugins compiled for Android SDK {sdk}")

# 5. proof: what differs from the checkout
d = subprocess.run(["git", "-C", app, "status", "--porcelain"], capture_output=True, text=True).stdout.splitlines()
changed = sorted(x[3:] for x in d if x[:2].strip() == "M")
added = sorted(x[3:] for x in d if x[:2] == "??")
report.append("changed files: " + ", ".join(changed))
report.append("new files: " + ", ".join(added))
own = [x for x in changed if x.startswith("lib/") or x == "pubspec.yaml"]
if own:
    bad.append("the app's own code was changed: " + ", ".join(own))

print("\n".join(report))
if bad:
    print("MISSING: " + ", ".join(bad))
    sys.exit(1)
