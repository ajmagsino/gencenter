#!/usr/bin/env bash
#
# kie_image.sh — generate stills on kie.ai. This is the reference
# image path this skill ships with.
#
#   Usage:
#     kie_image.sh --model gpt --prompt "..." --aspect 4:5 --out shot.png
#     kie_image.sh --model nb2 --prompt "..." --ref pack.png --n 4 --out c.png
#
#   Models (alias -> kie.ai model id):
#     gpt       gpt-image-2-text-to-image  (or -image-to-image when --ref given)
#     gpt25     gpt-image-2-5-flare-text-to-image  (or -image-to-image)
#     nb2       nano-banana-2
#     seedream  seedream/5-lite-text-to-image
#
#   Flags:
#     --model       gpt | gpt25 | nb2 | seedream    (default: gpt)
#     --prompt      required
#     --aspect      see the table below             (default: 4:5, model-checked)
#     --resolution  1K | 2K | 4K             gpt + gpt25 + nb2 only (default: 1K)
#     --quality     basic | high | ultra            seedream only (2K/3K/4K)
#     --format      jpg | png                       (default: png)
#     --background  auto | opaque | transparent     gpt25 only (default: auto)
#     --ref         local image, repeatable   gpt/gpt25 (16 max), nb2 (14 max)
#     --n           1-6, how many variations        (default: 1)
#     --out         output path (required)
#
#   With --n > 1 the outputs are numbered: shot_1.png, shot_2.png, ...
#   Prints one line of JSON per image: {"taskId","credits","model","out","url"}
#   `url` is kie's hosted copy — short-lived, so `out` is the durable file.
#
SCRIPT_NAME=kie_image
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/kie_lib.sh"

KEY=$(kie_key)

MODEL=gpt; PROMPT=""; ASPECT="4:5"; RESOLUTION="1K"; QUALITY="basic"
FORMAT="png"; OUT=""; N=1; REFS=(); BACKGROUND=""

while [ $# -gt 0 ]; do
  case "$1" in
    --model)      MODEL="$2"; shift 2 ;;
    --prompt)     PROMPT="$2"; shift 2 ;;
    --aspect)     ASPECT="$2"; shift 2 ;;
    --resolution) RESOLUTION="$2"; shift 2 ;;
    --quality)    QUALITY="$2"; shift 2 ;;
    --format)     FORMAT="$2"; shift 2 ;;
    --background) BACKGROUND="$2"; shift 2 ;;
    --ref)        REFS+=("$2"); shift 2 ;;
    --n)          N="$2"; shift 2 ;;
    --out)        OUT="$2"; shift 2 ;;
    *) die "unknown flag: $1" ;;
  esac
done

[ -n "$PROMPT" ] || die "--prompt is required"
[ -n "$OUT" ]    || die "--out is required"
[ "$N" -ge 1 ] 2>/dev/null && [ "$N" -le 6 ] || die "--n must be 1-6 (got: $N)"
case "$FORMAT" in jpg|jpeg|png) ;; *) die "--format must be jpg or png (got: $FORMAT)" ;; esac

nrefs=${#REFS[@]}
# Per-model prompt caps from kie.ai; seedream's 2995 is the one you'll actually hit.
case "$MODEL" in seedream) MAXP=2995 ;; *) MAXP=20000 ;; esac
[ "${#PROMPT}" -le "$MAXP" ] || die "prompt is ${#PROMPT} chars; $MODEL caps at $MAXP"
CROP_TO=""   # set when we render a taller ratio and trim down to the one asked for

# --- the 4:5 resolution trap --------------------------------------------
#
# Measured, not guessed: at 4:5 gpt-image-2 caps at 1K (1122x1402) and
# nano-banana-2 *silently ignores* 4K — it returns 928x1152 and bills the 1K
# price. 4:5 is a primary social ratio, so asking for a big one is
# normal and getting a small one quietly is the worst outcome.
#
# 3:4 does render at 4K on both (nb2 3584x4800, gpt 2448x3264), and 3:4 -> 4:5
# is a 6.7% centre trim off the height. So above 1K we render 3:4 and crop.
# gpt is restricted at 4:5/5:4 above 1K outright; nb2 only misbehaves at 4K
# (measured). Don't crop nb2 at 2K, where it may well render 4:5 natively.
#
# gpt25 is the harsher case: GPT Image 2.5 Flare has NO 4:5 and NO 5:4 at any
# resolution — the API rejects the ratio outright ("This aspect_ratio is not
# within the range of allowed options", measured 2026-09-16). So it remaps at
# every resolution, 1K included, rather than only above 1K.
NEEDS_REMAP=""
[ "$MODEL" = "gpt" ]   && [ "$RESOLUTION" != "1K" ] && NEEDS_REMAP=1
[ "$MODEL" = "nb2" ]   && [ "$RESOLUTION" = "4K" ]  && NEEDS_REMAP=1
[ "$MODEL" = "gpt25" ] && NEEDS_REMAP=1
if [ -n "$NEEDS_REMAP" ]; then
  # Why the ratio is unavailable differs by model, and the operator deserves
  # the real reason on stderr rather than a one-size-fits-all line.
  if [ "$MODEL" = "gpt25" ]; then WHY="is not supported by gpt-image-2.5-flare"
  else WHY="is capped at 1K"; fi
  case "$ASPECT" in
    4:5) ASPECT="3:4"; CROP_TO="4:5"
         echo "$SCRIPT_NAME: 4:5 $WHY — rendering 3:4 @ $RESOLUTION and cropping to 4:5" >&2 ;;
    5:4) ASPECT="4:3"; CROP_TO="5:4"
         echo "$SCRIPT_NAME: 5:4 $WHY — rendering 4:3 @ $RESOLUTION and cropping to 5:4" >&2 ;;
  esac
fi

# --- resolve the model id and validate against kie.ai's real limits ------
#
# These constraints are enforced here rather than discovered from a rejected
# job, because a rejection costs a round trip and returns a vague message.
case "$MODEL" in
  gpt)
    [ "$N" -le 4 ] || die "gpt-image-2 allows at most 4 variations (got --n $N)"
    [ "$nrefs" -le 16 ] || die "gpt-image-2 takes at most 16 references (got $nrefs)"
    MODEL_ID=$([ "$nrefs" -gt 0 ] && echo "gpt-image-2-image-to-image" || echo "gpt-image-2-text-to-image")
    case "$ASPECT" in
      auto|1:1|4:5|5:4|2:3|3:2|3:4|4:3|9:16|16:9|1:2|2:1|9:21|21:9) ;;
      *) die "gpt-image-2 does not support aspect $ASPECT" ;;
    esac
    [ "$ASPECT" = "auto" ] && [ "$RESOLUTION" != "1K" ] && die "aspect auto is limited to 1K"
    [ "$ASPECT" = "1:1" ]  && [ "$RESOLUTION" = "4K" ] && die "1:1 cannot generate 4K"
    ;;
  gpt25)
    [ "$N" -le 4 ] || die "gpt-image-2.5-flare allows at most 4 variations (got --n $N)"
    [ "$nrefs" -le 16 ] || die "gpt-image-2.5-flare takes at most 16 references (got $nrefs)"
    MODEL_ID=$([ "$nrefs" -gt 0 ] \
      && echo "gpt-image-2-5-flare-image-to-image" || echo "gpt-image-2-5-flare-text-to-image")
    # Note what is NOT here: 4:5, 5:4, 1:2, 2:1, 9:21. The first two are handled
    # by the remap above; the rest simply do not exist on this model.
    case "$ASPECT" in
      auto|1:1|3:2|2:3|4:3|3:4|16:9|9:16|21:9|27:16|16:27|9:8|8:9) ;;
      *) die "gpt-image-2.5-flare does not support aspect $ASPECT" ;;
    esac
    # Deliberately no auto/4K or 1:1/4K guard: measured live, 2.5 accepts both
    # and returns a real 2880x2880. Those are GPT Image 2's limits, not this
    # model's — do not copy them across. kie.ai's docs claim 9:8/8:9/27:16/16:27
    # are 1K-only; 9:8 @4K measured 3024x2688, so that claim is wrong too.
    ;;
  nb2)
    [ "$nrefs" -le 14 ] || die "nano-banana-2 takes at most 14 references (got $nrefs)"
    MODEL_ID="nano-banana-2"
    case "$ASPECT" in
      auto|1:1|4:5|5:4|2:3|3:2|3:4|4:3|9:16|16:9|21:9) ;;
      *) die "nano-banana-2 does not support aspect $ASPECT" ;;
    esac
    [ "$ASPECT" = "auto" ] && [ "$RESOLUTION" != "1K" ] && die "aspect auto is limited to 1K"
    [ "$ASPECT" = "1:1" ]  && [ "$RESOLUTION" = "4K" ] && die "1:1 cannot generate 4K"
    ;;
  seedream)
    [ "$nrefs" -eq 0 ] || die "seedream 5 lite is text-to-image only — it takes no --ref"
    MODEL_ID="seedream/5-lite-text-to-image"
    case "$ASPECT" in
      1:1|4:3|3:4|2:3|3:2|16:9|9:16|21:9) ;;
      4:5|5:4) die "seedream 5 lite has no $ASPECT — use --model gpt or nb2 for statics" ;;
      *) die "seedream 5 lite does not support aspect $ASPECT" ;;
    esac
    case "$QUALITY" in basic|high|ultra) ;; *) die "--quality must be basic, high or ultra" ;; esac
    [ "$FORMAT" = "jpg" ] && FORMAT=jpeg   # seedream spells it jpeg
    ;;
  *) die "--model must be gpt, gpt25, nb2 or seedream (got: $MODEL)" ;;
esac

# --background is a 2.5-only parameter. Reject it elsewhere rather than let it
# be silently dropped, or a "cutout" run would quietly come back opaque.
if [ -n "$BACKGROUND" ]; then
  [ "$MODEL" = "gpt25" ] || die "--background is only on gpt25 (got --model $MODEL)"
  case "$BACKGROUND" in
    auto|opaque|transparent) ;;
    *) die "--background must be auto, opaque or transparent (got: $BACKGROUND)" ;;
  esac
fi

# --- upload references once, reuse across all N variations --------------
ref_urls=()
for f in "${REFS[@]:-}"; do [ -n "$f" ] && ref_urls+=("$(kie_upload "$f" statics)"); done

payload=$(python3 -c '
import json, sys
model_id, alias, prompt, aspect, res, quality, fmt, background = sys.argv[1:9]
refs = [u for u in sys.argv[9].split("\n") if u]

if alias == "gpt":
    i = {"prompt": prompt, "aspect_ratio": aspect, "resolution": res}
    if refs: i["input_urls"] = refs
elif alias == "gpt25":
    # Same reference parameter as GPT Image 2, plus `background`. No
    # output_format on this model — the result is served as PNG.
    i = {"prompt": prompt, "aspect_ratio": aspect, "resolution": res}
    if refs: i["input_urls"] = refs
    if background: i["background"] = background
elif alias == "nb2":
    i = {"prompt": prompt, "aspect_ratio": aspect, "resolution": res, "output_format": fmt}
    if refs: i["image_input"] = refs
else:
    i = {"prompt": prompt, "aspect_ratio": aspect, "quality": quality, "output_format": fmt}

print(json.dumps({"model": model_id, "input": i}))
' "$MODEL_ID" "$MODEL" "$PROMPT" "$ASPECT" "$RESOLUTION" "$QUALITY" "$FORMAT" "$BACKGROUND" \
  "$(printf '%s\n' "${ref_urls[@]:-}")")

# --- submit all N up front, then collect ---------------------------------
# Submitting first means N renders run concurrently on kie's side instead of
# serially behind each other's polls.
if [ -n "${KIE_DRY_RUN:-}" ]; then echo "$payload"; exit 0; fi

tasks=()
for _ in $(seq 1 "$N"); do tasks+=("$(kie_submit jobs "$payload")"); done

# A path with no dot would make ext==base and yield "out_1.out"; default it.
case "$(basename "$OUT")" in
  *.*) ext="${OUT##*.}"; base="${OUT%.*}" ;;
  *)   ext="png";        base="$OUT" ;;
esac
idx=0
for task in "${tasks[@]}"; do
  idx=$((idx + 1))
  read -r credits urls <<<"$(kie_poll jobs "$task" 6 60)"
  url="${urls%%,*}"
  [ -n "$url" ] && [ "$url" != "-" ] || die "no result url (task $task)"
  dest=$([ "$N" -eq 1 ] && echo "$OUT" || echo "${base}_${idx}.${ext}")
  kie_fetch "$url" "$dest"

  # Centre-trim the taller render down to the ratio that was actually asked for.
  if [ -n "$CROP_TO" ]; then
    w=$(sips -g pixelWidth  "$dest" | awk '/pixelWidth/{print $2}')
    h=$(sips -g pixelHeight "$dest" | awk '/pixelHeight/{print $2}')
    case "$CROP_TO" in
      4:5) tw=$w; th=$(( w * 5 / 4 )); [ "$th" -gt "$h" ] && { th=$h; tw=$(( h * 4 / 5 )); } ;;
      5:4) th=$h; tw=$(( h * 5 / 4 )); [ "$tw" -gt "$w" ] && { tw=$w; th=$(( w * 4 / 5 )); } ;;
    esac
    sips -c "$th" "$tw" "$dest" --out "$dest" >/dev/null 2>&1 \
      || die "crop to $CROP_TO failed on $dest"
  fi

  # Some models (gpt25) return PNG whatever output_format says. Make the bytes match the
  # extension, or a ".jpg" holds PNG data and breaks size limits and tools downstream.
  case "${dest##*.}" in
    jpg|jpeg|JPG|JPEG)
      if [ "$(head -c 4 "$dest" | od -An -tx1 | tr -d ' \n')" = "89504e47" ]; then
        if command -v ffmpeg >/dev/null; then
          ffmpeg -nostdin -v error -y -i "$dest" -q:v 2 "$dest.tmp.jpg" && mv "$dest.tmp.jpg" "$dest"
        else
          sips -s format jpeg "$dest" --out "$dest" >/dev/null 2>&1
        fi
      fi ;;
  esac

  # `url` is the kie-hosted result. Useful when an edit
  # brief carries a clickable frame link for a reviewer. Two caveats:
  #   1. kie's file host is short-lived (see references/kie-api.md) — the local
  #      `out` file is the durable copy, the URL is a convenience.
  #   2. When --aspect 4:5 triggered the crop path above, `out` has been trimmed
  #      locally but `url` still points at the UNCROPPED 3:4 render.
  python3 -c '
import json,sys
print(json.dumps({"taskId":sys.argv[1],"credits":sys.argv[2],"model":sys.argv[3],"out":sys.argv[4],"url":sys.argv[5]}))
' "$task" "$credits" "$MODEL_ID" "$dest" "$url"
done
