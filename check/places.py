#!/usr/bin/env python3
"""Where in the app are the known memory spots? Prints file names, line numbers and yes/no - never a line of the source."""
import glob, os, re, sys
app = sys.argv[1]
def files(d): return [f for f in glob.glob(os.path.join(d, "**", "*.dart"), recursive=True) if os.path.isfile(f)]
def code(f): return [("" if l.lstrip().startswith("//") else l) for l in open(f, errors="ignore").read().split("\n")]
def where(rx, d, name=None):
    out = []
    for f in files(d):
        if name and os.path.basename(f) != name: continue
        for i, l in enumerate(code(f), 1):
            if re.search(rx, l): out.append(f"{os.path.relpath(f, app)}:{i}")
    return out
lib = os.path.join(app, "lib"); op = os.path.join(os.path.dirname(app), "open_portal_qstream_for_qserve", "lib")
print("flutter:", re.sub(r"\s+", " ", open(os.path.join(app, ".fvmrc")).read()) if os.path.exists(os.path.join(app, ".fvmrc")) else "no .fvmrc")
print("version:", [l.split()[1] for l in open(os.path.join(app, "pubspec.yaml")) if l.startswith("version:")][0])
mf = open(os.path.join(app, "android/app/src/main/AndroidManifest.xml"), errors="ignore").read()
print("EnableImpeller in the manifest:", "EnableImpeller" in mf, "| largeHeap:", "largeHeap" in mf)
for label, rx in [("sound player made", r"AudioPlayer\(\)"), ("page animation set", r"pageTransitionsTheme"), ("MaterialApp", r"\bMaterialApp\("), ("ThemeData", r"\bThemeData\("), ("picture cache touched", r"imageCache"), ("memCacheWidth", r"memCacheWidth"),
                  ("picture from the internet", r"CachedNetworkImage\("), ("full picture used", r"imageUrl:.*\.image\b(?!T)"), ("thumbnail used", r"imageUrl:.*imageThumbNail"), ("nav listen", r"bottomNavState\.listen"), ("scan opens BookingPage", r"BookingPage\(")]:
    a, b = where(rx, lib), where(rx, op) if os.path.isdir(op) else []
    print(f"{label}: app {len(a)} {a[:14]} | open portal {len(b)} {[x.split('/')[-1] for x in b[:10]]}")
for n in ("booking_size_modal.dart", "rating_size_modal.dart", "RTB_size_modal.dart", "multi_booking_size_modal.dart", "home_page.dart", "products_list_grid.dart", "product_list_page.dart"):
    for f in files(lib):
        if os.path.basename(f) != n: continue
        s = "\n".join(code(f))
        print(f"{n}: {s.count(chr(10))} lines, text boxes made {len(re.findall(r'TextEditingController\(', s))}, focus nodes made {len(re.findall(r'FocusNode\(', s))}, dispose() methods {len(re.findall(r'void dispose\(', s))}, things released in them {len(re.findall(r'\.dispose\(\)', s)) - len(re.findall(r'super\.dispose\(\)', s))}, cancel() {len(re.findall(r'\.cancel\(\)', s))}")
s = "\n".join("\n".join(code(f)) for f in files(lib))
print("database queries built:", len(re.findall(r"\.build\(\)", s)), "closed:", len(re.findall(r"[qQ]uery\w*\.close\(\)", s)))
print("objectbox:", re.search(r"\n  objectbox:\n(?:    .*\n)*?    version: \"([^\"]+)\"", open(os.path.join(app, "pubspec.lock")).read())[1], "| cached_network_image:", re.search(r"\n  cached_network_image:\n(?:    .*\n)*?    version: \"([^\"]+)\"", open(os.path.join(app, "pubspec.lock")).read())[1])
