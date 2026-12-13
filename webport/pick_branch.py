#!/usr/bin/env python3
"""Pick the NewQVenue branch with the highest app version (pubspec `version:`), newest commit on a tie.
Read-only (GET) with AZURE_DEVOPS_PAT. Prints: <branch> <version> <commit>"""
import base64, json, os, re, urllib.parse, urllib.request

ORG, PROJ, REPO = "QartClub", "QFAR", "NewQVenue"
pat = os.environ["PAT"].strip()
auth = "Basic " + base64.b64encode((":" + pat).encode()).decode()
base = f"https://dev.azure.com/{ORG}/{PROJ}/_apis/git/repositories/{REPO}"


def get(url):
    req = urllib.request.Request(url, headers={"Authorization": auth, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def vkey(v):
    m = re.match(r"(\d+)\.(\d+)\.(\d+)(?:\+(\d+))?", v or "")
    return tuple(int(x or 0) for x in m.groups()) if m else (0, 0, 0, 0)


best = None
for ref in get(f"{base}/refs?filter=heads/&api-version=7.1")["value"]:
    b = ref["name"].replace("refs/heads/", "")
    try:
        c = get(f"{base}/commits?searchCriteria.itemVersion.version={urllib.parse.quote(b)}&searchCriteria.$top=1&api-version=7.1")["value"][0]
        y = get(f"{base}/items?path=/pubspec.yaml&includeContent=true&versionDescriptor.version={urllib.parse.quote(b)}"
                f"&versionDescriptor.versionType=branch&api-version=7.1").get("content") or ""
    except Exception:
        continue
    m = re.search(r"^version:\s*(\S+)", y, re.M)
    if not m:
        continue
    cand = (vkey(m.group(1)), c["committer"]["date"], b, m.group(1), c["commitId"][:7])
    if best is None or cand[:2] > best[:2]:
        best = cand
print(f"{best[2]} {best[3]} {best[4]}" if best else "remove-new-post-qvenue-dependency ? ?")
