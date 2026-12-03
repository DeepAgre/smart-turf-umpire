#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SOURCE="${SOURCE:-$ROOT/public/media/batsman-source.mp4}"
OUTPUT="$ROOT/public/loader"
FRAMES="${TMPDIR:-/tmp}/stu-batsman-frames"

if [[ ! -f "$SOURCE" ]]; then
  echo "Licensed source clip not found: $SOURCE" >&2
  exit 2
fi

command -v ffmpeg >/dev/null || { echo "ffmpeg is required." >&2; exit 2; }
command -v ffprobe >/dev/null || { echo "ffprobe is required." >&2; exit 2; }

ffprobe -v error -select_streams v:0 \
  -show_entries stream=width,height,avg_frame_rate,duration \
  -show_entries format=duration -of default=noprint_wrappers=1 "$SOURCE"

mkdir -p "$FRAMES" "$OUTPUT"
ffmpeg -y -i "$SOURCE" -vf "fps=12" "$FRAMES/frame-%05d.jpg"
echo "Review frames in $FRAMES, then provide trim, crop, hit, and contact values."

: "${CLIP_START_SECONDS:?Set CLIP_START_SECONDS after reviewing the extracted frames}"
: "${HIT_TIME_SECONDS:?Set HIT_TIME_SECONDS to bat-ball contact in the source clip}"
: "${CLIP_END_SECONDS:?Set CLIP_END_SECONDS after the follow-through settles}"
: "${CROP:?Set CROP as ffmpeg crop geometry width:height:x:y}"
: "${CONTACT_X_PERCENT:?Set CONTACT_X_PERCENT within the cropped frame}"
: "${CONTACT_Y_PERCENT:?Set CONTACT_Y_PERCENT within the cropped frame}"

TRIMMED_LENGTH="$(awk -v start="$CLIP_START_SECONDS" -v end="$CLIP_END_SECONDS" 'BEGIN { printf "%.8f", end - start }')"
awk -v length="$TRIMMED_LENGTH" 'BEGIN { exit !(length > 0) }' || { echo "CLIP_END_SECONDS must be after CLIP_START_SECONDS." >&2; exit 2; }
SLOWDOWN="$(awk -v length="$TRIMMED_LENGTH" 'BEGIN { printf "%.8f", 2.8 / length }')"
PROCESSED_HIT_TIME="$(awk -v hit="$HIT_TIME_SECONDS" -v start="$CLIP_START_SECONDS" -v scale="$SLOWDOWN" 'BEGIN { printf "%.4f", (hit - start) * scale }')"
VIDEO_FILTER="trim=start=${CLIP_START_SECONDS}:end=${CLIP_END_SECONDS},setpts=(PTS-STARTPTS)*${SLOWDOWN},crop=${CROP},scale=w='min(1280,iw)':h=-2"
if [[ "${MINTERPOLATE:-0}" == "1" ]]; then
  VIDEO_FILTER+=",minterpolate=fps=48:mi_mode=blend"
fi

ffmpeg -y -i "$SOURCE" -an -vf "$VIDEO_FILTER" -r 48 \
  -c:v libx264 -crf 24 -pix_fmt yuv420p -movflags +faststart "$OUTPUT/batsman.mp4"
ffmpeg -y -i "$SOURCE" -an -vf "$VIDEO_FILTER" -r 48 \
  -c:v libvpx-vp9 -deadline good -cpu-used 4 -b:v 0 -crf 36 "$OUTPUT/batsman.webm"
ffmpeg -y -sseof -0.05 -i "$OUTPUT/batsman.mp4" -frames:v 1 \
  -c:v libwebp -quality 78 -compression_level 6 "$OUTPUT/batsman-poster.webp"

TOTAL_BYTES="$(wc -c < "$OUTPUT/batsman.mp4")"
TOTAL_BYTES=$((TOTAL_BYTES + $(wc -c < "$OUTPUT/batsman.webm") + $(wc -c < "$OUTPUT/batsman-poster.webp")))
if (( TOTAL_BYTES > 614400 )); then
  echo "Processed assets total ${TOTAL_BYTES} bytes (limit 614400). Lower resolution/quality or simplify the crop." >&2
  exit 3
fi

node - "$ROOT/src/config/loader.config.js" "$CLIP_START_SECONDS" "$PROCESSED_HIT_TIME" "$CLIP_END_SECONDS" "$CONTACT_X_PERCENT" "$CONTACT_Y_PERCENT" <<'NODE'
const fs = require('node:fs');
const [file, clipStart, hitTime, clipEnd, xPercent, yPercent] = process.argv.slice(2);
let source = fs.readFileSync(file, 'utf8');
source = source.replace(/clipStartSeconds:\s*[^,]+/, `clipStartSeconds: ${clipStart}`);
source = source.replace(/hitTimeSeconds:\s*[^,]+/, `hitTimeSeconds: ${hitTime}`);
source = source.replace(/clipEndSeconds:\s*[^,]+/, `clipEndSeconds: ${clipEnd}`);
source = source.replace(/xPercent:\s*[^,}]+/, `xPercent: ${xPercent}`);
source = source.replace(/yPercent:\s*[^,}]+/, `yPercent: ${yPercent}`);
source = source.replace(/available:\s*(?:true|false)/, 'available: true');
fs.writeFileSync(file, source);
NODE

cat <<EOF
Processed assets: $OUTPUT (total ${TOTAL_BYTES} bytes)
Updated loader.config.js clip metadata:
  clipStartSeconds: ${CLIP_START_SECONDS}
  hitTimeSeconds: ${PROCESSED_HIT_TIME}
  clipEndSeconds: 2.8
  contactPoint: { xPercent: ${CONTACT_X_PERCENT}, yPercent: ${CONTACT_Y_PERCENT} }
EOF
