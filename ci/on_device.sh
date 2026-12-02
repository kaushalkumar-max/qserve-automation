#!/usr/bin/env bash
# Runs INSIDE the emulator-runner action, after the emulator has booted.
# Kept in a file because the action runs each inline YAML line in its own shell.
set -u

CASE="${TEST_CASE:-boot_check}"
PKG="com.qart.qserve"
ART="artifacts"
mkdir -p "$ART/segments" "$ART/frames" "$ART/steps"
echo "########## TEST CASE = $CASE ##########"

adb wait-for-device
echo "Android $(adb shell getprop ro.build.version.release) / API $(adb shell getprop ro.build.version.sdk)"

# Same screen geometry as the BrowserStack Pixel 8 the runner's tap positions
# were tuned on (1080x2400 @ 420dpi).
adb shell wm size 1080x2400
adb shell wm density 420
adb shell settings put global hide_error_dialogs 1
adb shell settings put system accelerometer_rotation 0
adb shell am wait-for-broadcast-idle >/dev/null 2>&1 || true
sleep 5

# ---------- Recording ----------
# screenrecord stops by itself after 180 s, so record back-to-back parts.
rm -f /tmp/stop_rec
record_loop() {
  local i=0
  while [ ! -f /tmp/stop_rec ]; do
    adb shell screenrecord --bit-rate 1500000 --time-limit 170 "/sdcard/seg_$(printf %03d $i).mp4" || sleep 1
    i=$((i + 1))
  done
}
# Backup: a screenshot every 2 s, turned into a video if screenrecord fails.
frame_loop() {
  local n=0
  while [ ! -f /tmp/stop_rec ]; do
    adb exec-out screencap -p > "$ART/frames/$(printf %05d $n).png" 2>/dev/null || true
    n=$((n + 1))
    sleep 2
  done
}
record_loop & REC_PID=$!
frame_loop & FRAME_PID=$!

stop_recording() {
  touch /tmp/stop_rec
  adb shell pkill -INT screenrecord >/dev/null 2>&1 || true
  sleep 4
  kill "$REC_PID" "$FRAME_PID" >/dev/null 2>&1 || true
  wait "$REC_PID" "$FRAME_PID" 2>/dev/null || true
  for f in $(adb shell ls /sdcard/ 2>/dev/null | tr -d '\r' | grep -E '^seg_[0-9]+\.mp4$'); do
    adb pull "/sdcard/$f" "$ART/segments/$f" >/dev/null 2>&1 || true
  done
  bash ci/make_video.sh "$ART"
}

# ---------- Run ----------
CODE=0
if [ "$CASE" = "boot_check" ]; then
  echo "Boot check: emulator up, recording for 20 s"
  adb shell input keyevent KEYCODE_HOME
  sleep 20
  adb exec-out screencap -p > "$ART/steps/01_home_screen.png"
  python3 -c "import json; json.dump({'test_case':'boot_check','status':'passed','message':'Emulator booted and recording works','steps':[{'index':0,'name':'Emulator boots','status':'pass','passed':True}]}, open('$ART/result.json','w'), indent=2)"
else
  echo "########## INSTALLING APK ##########"
  adb install -g -r build/app.apk || { echo "APK install failed"; CODE=1; }
  adb shell pm clear "$PKG" >/dev/null 2>&1 || true
  adb shell dumpsys package "$PKG" | grep -m1 versionName || true
  adb logcat -c

  if [ "$CODE" = 0 ]; then
    echo "########## STARTING APPIUM ##########"
    # adb_shell lets runner.py use "mobile: shell" (rotation lock, media scan)
    appium --allow-insecure "*:adb_shell" --log-level error --log "$ART/appium.log" &
    for i in $(seq 1 60); do
      curl -sf http://127.0.0.1:4723/status >/dev/null && { echo "Appium ready"; break; }
      sleep 1
    done
    python3 ci/run_case.py --case "$CASE"
    CODE=$?
  fi
  adb logcat -d | grep -E "FATAL EXCEPTION|ANR in|E/flutter" > "$ART/crashes.txt" \
    || echo "no crashes detected" > "$ART/crashes.txt"
fi

stop_recording
echo "########## DONE (exit $CODE) ##########"
exit $CODE
