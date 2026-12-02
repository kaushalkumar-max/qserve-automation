#!/usr/bin/env bash
# Joins the screenrecord parts into one small video (artifacts/video.mp4).
# Falls back to a video built from the 2-second screenshots if screenrecord
# produced nothing usable.
set -u
ART="${1:-artifacts}"
OUT="$ART/video.mp4"
ENC=(-vf "scale=540:-2" -c:v libx264 -preset veryfast -crf 30 -pix_fmt yuv420p -movflags +faststart)

segs=$(ls "$ART"/segments/seg_*.mp4 2>/dev/null | sort)
if [ -n "$segs" ]; then
  : > "$ART/segments/list.txt"
  for s in $segs; do
    # skip empty/corrupt parts (e.g. the one cut short when recording stopped)
    if ffprobe -v error -show_entries format=duration -of csv=p=0 "$s" >/dev/null 2>&1; then
      echo "file '$(basename "$s")'" >> "$ART/segments/list.txt"
    fi
  done
  if [ -s "$ART/segments/list.txt" ]; then
    (cd "$ART/segments" && ffmpeg -y -loglevel error -f concat -safe 0 -i list.txt "${ENC[@]}" "../video.mp4") \
      && echo "video: joined $(wc -l < "$ART/segments/list.txt") screenrecord part(s)"
  fi
fi

if [ ! -s "$OUT" ] && ls "$ART"/frames/*.png >/dev/null 2>&1; then
  ffmpeg -y -loglevel error -framerate 0.5 -pattern_type glob -i "$ART/frames/*.png" \
    -r 10 "${ENC[@]}" "$OUT" && echo "video: built from screenshots (screenrecord unavailable)"
fi

[ -s "$OUT" ] && ls -lh "$OUT" || echo "video: none produced"
rm -rf "$ART/segments" "$ART/frames"
