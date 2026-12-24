#!/bin/bash
# An Android tablet in the cloud with the test app on it, for trying the tests before they go to a real tablet. It stays open for
# MINUTES or until the table tablet_wake says stop (row 900000, seq = number of this run). Its number for the dashboard is 900001.
P=com.qart.qserve.test; MINUTES=${MINUTES:-60}; SIZE=${SIZE:-800x1340}; DENSITY=${DENSITY:-213}
API="https://iswxmlqbhndhhetvicfy.supabase.co/rest/v1/tablet_wake?code=eq.900000&select=seq"; KEY=sb_publishable_Xs3EJ48siHD78sBhGjrt6g_8kbRnCYZ
adb wait-for-device
adb shell wm size "$SIZE"; adb shell wm density "$DENSITY"
adb shell settings put system screen_off_timeout 2147480000; adb shell svc power stayon true
adb shell settings put secure show_ime_with_hard_keyboard 1
adb shell setprop log.tag.FirebaseCrashlytics DEBUG
adb install -r out/dashboard/emulator.apk && echo "installed"
adb shell pm grant $P android.permission.CAMERA 2>/dev/null
start() { adb shell am start -n $P/com.qart.qserve.MainActivity --es qtest_code 900001 2>&1 | tail -1; }
adb logcat -c; (adb logcat -v time > logcat.txt 2>/dev/null &)
start; sleep 20
echo "running: $(adb shell pidof $P)"
# the dashboard in a browser of this machine, see ci/tablet-drive.mjs
git clone -q --depth 1 -b claude/tradeshow "https://github.com/$GITHUB_REPOSITORY.git" live-src
npm i --silent --no-audit --no-fund --no-save playwright-core@1 > /dev/null 2>&1; cp ci/tablet-drive.mjs ./drive.mjs
(node drive.mjs 2>&1 | cut -c1-200 &)
end=$(( $(date +%s) + MINUTES * 60 )); gone=0
while [ "$(date +%s)" -lt "$end" ]; do
  sleep 12
  s=$(curl -s -m 10 "$API" -H "apikey: $KEY" || true); case "$s" in *"\"seq\":$RUN_NO}"*|*"\"seq\": $RUN_NO}"*) echo "stop"; break;; esac
  if [ -z "$(adb shell pidof $P)" ] && [ -z "$(adb shell pidof $P:again)" ]; then gone=$((gone + 1)); else gone=0; fi
  if [ $gone -ge 3 ]; then echo "$(date -u +%T) the app was gone: started again"; start; gone=0; fi
done
pkill -f "adb logcat" || true
exit 0
