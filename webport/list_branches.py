#!/usr/bin/env python3
"""List NewQVenue branches: app version (pubspec), last commit date and id, and whether the branch still uses the
Open Portal library. Read-only (GET) with AZURE_DEVOPS_PAT. No source is printed."""
import base64, json, os, re, urllib.parse, urllib.request

ORG, PROJ, REPO = "QartClub", "QFAR", "NewQVenue"
auth = "Basic " + base64.b64encode((":" + os.environ["PAT"].strip()).encode()).decode()
base = f"https://dev.azure.com/{ORG}/{PROJ}/_apis/git/repositories/{REPO}"


def get(url):
    req = urllib.request.Request(url, headers={"Authorization": auth, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


rows = []
for ref in get(f"{base}/refs?filter=heads/&api-version=7.1")["value"]:
    b = ref["name"].replace("refs/heads/", "")
    try:
        c = get(f"{base}/commits?searchCriteria.itemVersion.version={urllib.parse.quote(b)}&searchCriteria.$top=1&api-version=7.1")["value"][0]
        y = get(f"{base}/items?path=/pubspec.yaml&includeContent=true&versionDescriptor.version={urllib.parse.quote(b)}"
                f"&versionDescriptor.versionType=branch&api-version=7.1").get("content") or ""
    except Exception:
        continue
    m = re.search(r"^version:\s*(\S+)", y, re.M)
    rows.append((c["committer"]["date"][:16].replace("T", " "), b, m.group(1) if m else "?", c["commitId"][:7],
                 "yes" if "open_portal_qstream_for_qserve" in y else "no"))
rows.sort(reverse=True)
print("| last commit (UTC) | branch | app version | commit | Open Portal library |")
print("|---|---|---|---|---|")
for r in rows:
    print("| " + " | ".join(r) + " |")

# every repository in the project, with its newest branch commit (to spot an app moved to another repo)
print("\n| repository | newest commit (UTC) | branch | commit |")
print("|---|---|---|---|")
for r in get(f"https://dev.azure.com/{ORG}/{PROJ}/_apis/git/repositories?api-version=7.1")["value"]:
    rb = f"https://dev.azure.com/{ORG}/{PROJ}/_apis/git/repositories/{r['id']}"
    best = None
    try:
        for ref in get(f"{rb}/refs?filter=heads/&api-version=7.1")["value"]:
            b = ref["name"].replace("refs/heads/", "")
            try:
                c = get(f"{rb}/commits?searchCriteria.itemVersion.version={urllib.parse.quote(b)}&searchCriteria.$top=1&api-version=7.1")["value"][0]
            except Exception:
                continue
            k = (c["committer"]["date"][:16].replace("T", " "), b, c["commitId"][:7])
            if best is None or k > best:
                best = k
    except Exception:
        pass
    print(f"| {r['name']} | " + (" | ".join(best) if best else "- | - | -") + " |")

# tags on NewQVenue (a release may be tagged rather than on a branch)
print("\n| NewQVenue tag | commit |")
print("|---|---|")
try:
    for t in get(f"{base}/refs?filter=tags/&api-version=7.1")["value"][-30:]:
        print(f"| {t['name'].replace('refs/tags/', '')} | {(t.get('peeledObjectId') or t['objectId'])[:7]} |")
except Exception as e:
    print(f"| (tags not readable: {type(e).__name__}) | |")

# recent pipeline runs in the project (a release build can set the version itself)
print("\n| pipeline | run | branch | commit | finished (UTC) | result |")
print("|---|---|---|---|---|---|")
try:
    for r in get(f"https://dev.azure.com/{ORG}/{PROJ}/_apis/build/builds?$top=15&queryOrder=finishTimeDescending&api-version=7.1")["value"]:
        print(f"| {r['definition']['name']} | {r.get('buildNumber','')} | {r.get('sourceBranch','').replace('refs/heads/','')} | "
              f"{(r.get('sourceVersion') or '')[:7]} | {(r.get('finishTime') or '')[:16].replace('T',' ')} | {r.get('result','')} |")
except Exception as e:
    print(f"| (pipelines not readable: {type(e).__name__}) | | | | | |")

# any NewQVenue commit since 1 Dec, on any branch
print("\n| NewQVenue commit since 1 Dec | date (UTC) | branch |")
print("|---|---|---|")
seen = set()
for ref in get(f"{base}/refs?filter=heads/&api-version=7.1")["value"]:
    b = ref["name"].replace("refs/heads/", "")
    try:
        cs = get(f"{base}/commits?searchCriteria.itemVersion.version={urllib.parse.quote(b)}&searchCriteria.fromDate=2026-12-01&api-version=7.1")["value"]
    except Exception:
        continue
    for c in cs:
        if c["commitId"] in seen: continue
        seen.add(c["commitId"])
        print(f"| {c['commitId'][:7]} | {c['committer']['date'][:16].replace('T',' ')} | {b} |")
