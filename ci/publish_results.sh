#!/usr/bin/env bash
# Copies this run's artifacts to the `ci-results` branch:
#   runs/<run number>-<test case>/{video.mp4, result.json, steps/*.png, ...}
#   runs/latest.json  -> which folder is newest
set -eu
CASE="${CASE:-unknown}"
RUN_DIR="runs/${GITHUB_RUN_NUMBER}-${CASE}"
SRC="$GITHUB_WORKSPACE/artifacts"
mkdir -p "$SRC"
[ -f "$SRC/result.json" ] || echo '{"status":"error","message":"Run stopped before a result was written. Check the Actions log."}' > "$SRC/result.json"

WORK=$(mktemp -d)
cd "$WORK"
git init -q
git config user.name "qserve-ci"
git config user.email "qserve-ci@users.noreply.github.com"
git remote add origin "https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git"
if git fetch -q --depth 1 origin ci-results 2>/dev/null; then
  git checkout -q -b ci-results FETCH_HEAD
else
  git checkout -q --orphan ci-results
fi

mkdir -p "$RUN_DIR"
cp -r "$SRC"/. "$RUN_DIR"/
python3 - "$RUN_DIR" <<'EOF'
import json, os, sys
d = sys.argv[1]
r = json.load(open(os.path.join(d, "result.json")))
json.dump({"folder": d, "test_case": r.get("test_case"), "status": r.get("status"),
           "run_url": f"{os.environ['GITHUB_SERVER_URL']}/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{os.environ['GITHUB_RUN_ID']}"},
          open("runs/latest.json", "w"), indent=2)
EOF
git add -A
git commit -q -m "results: run ${GITHUB_RUN_NUMBER} ${CASE}"
for i in 1 2 3; do
  git push -q origin HEAD:ci-results && break
  git fetch -q --depth 1 origin ci-results && git rebase -q FETCH_HEAD || true
done
echo "Published to ci-results/${RUN_DIR}"
