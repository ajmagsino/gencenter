#!/usr/bin/env bash
# Builds the worked example's inputs with no third-party material and no spend:
#   reference.mp4  a synthetic narrated "competitor" ad (6 scenes, hard cuts, macOS `say` voiceover)
#   the Brightline pack shot and placeholder cast masters
# Usage: examples/brightline/make_reference.sh [out_dir]   (default: output/brightline-ref)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="${1:-$here/../../output/brightline-ref}"; mkdir -p "$out"
FF="${FFMPEG:-ffmpeg}"
lines=(
 "Still riding home in the dark with a light that dies halfway?"
 "Most cheap bike lights fade after twenty minutes, and drivers stop seeing you."
 "Lumo uses a sealed lithium cell that holds full brightness for six hours."
 "It clips on in two seconds. No tools."
 "Twelve thousand riders switched last month."
 "Tap the link and get yours forty percent off today."
)
looks=("color=c=0x0b1a3a:" "color=c=0x3a0b0b:" "testsrc2=" "color=c=0x0b3a1a:" "mandelbrot=" "color=c=0x3a2a0b:")
list="$out/list.txt"; : > "$list"
for i in "${!lines[@]}"; do
  say -v Daniel -o "$out/l$i.aiff" "${lines[$i]}"
  d=$("${FFPROBE:-ffprobe}" -v error -show_entries format=duration -of csv=p=0 "$out/l$i.aiff")
  d=$(python3 -c "print(round($d+0.25,2))")
  "$FF" -loglevel error -y -f lavfi -i "${looks[$i]}s=720x1280:r=30" -i "$out/l$i.aiff" -t "$d" \
     -vf "drawbox=x=180+$i*40:y=500:w=360:h=280:color=white@0.5:t=fill" -af apad -c:v libx264 -pix_fmt yuv420p -c:a aac -ar 44100 "$out/s$i.mp4"
  echo "file 's$i.mp4'" >> "$list"
done
"$FF" -loglevel error -y -f concat -safe 0 -i "$list" -c:v libx264 -pix_fmt yuv420p -c:a aac "$out/reference.mp4"
# pack shot: a black rounded body with a clear lens on a light background
"$FF" -loglevel error -y -f lavfi -i "color=c=0xeeeeee:s=800x800" -vf \
  "drawbox=x=150:y=320:w=500:h=160:color=0x111111:t=fill,drawbox=x=600:y=330:w=110:h=140:color=0xcfe8ff:t=fill" \
  -frames:v 1 "$here/library/products/brightline-beam/pack.png"
for c in K01 K02 N01; do
  mkdir -p "$here/library/cast/$c"
  "$FF" -loglevel error -y -f lavfi -i "color=c=0x$(printf '%s' $c | shasum | cut -c1-6):s=768x1024" -frames:v 1 "$here/library/cast/$c/master.png"
done
echo "$out/reference.mp4"
