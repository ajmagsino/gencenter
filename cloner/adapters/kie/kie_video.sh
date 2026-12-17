#!/usr/bin/env bash
#
# kie_video.sh — render one clip on kie.ai. All four approved video models.
# This is the reference video path this skill ships with.
#
#   Usage:
#     kie_video.sh --model h3 --mode reference --prompt "..." \
#                  --image char.png --audio vo.mp3 --out clip.mp4
#     kie_video.sh --model seedance --prompt "..." --image a.png \
#                  --last-frame b.png --out transform.mp4
#     kie_video.sh --model kling --prompt "..." --image still.png --out anim.mp4
#     kie_video.sh --model veo --tier veo3_fast --prompt "..." --out shot.mp4
#
#   Models (alias -> kie.ai model id):
#     h3        minimax-h3/{text,image,reference}-to-video   picked by --mode
#     seedance  bytedance/seedance-2-fast                    first+last frame, audio ref
#     kling     kling/v3-turbo-image-to-video                image->video ONLY, no end frame
#     veo       veo3 (separate endpoint, flat body)          native synced audio
#
#   Flags:
#     --model       h3 | seedance | kling | veo        (default: h3)
#     --mode        text | image | reference           h3 only, inferred if omitted
#     --tier        veo3_fast | veo3 | veo3_lite       veo only (default: veo3_fast)
#     --prompt      required
#     --duration    seconds, model-checked             (default: model's own)
#     --resolution  model-checked
#     --aspect      model-checked                      (default: 9:16)
#     --image       local file, repeatable             START FRAME (seedance/kling/veo)
#                                                      or reference (h3 reference mode)
#     --ref         local file, repeatable             style/consistency reference that is
#                                                      NOT the opening frame (seedance, h3)
#     --last-frame  local file                         h3 image mode, seedance
#     --audio       local file, repeatable             h3 reference, seedance
#     --video       local file, repeatable             h3 reference mode; seedance25 (motion ref, untested w/ frame)
#     --no-audio    seedance: generate_audio = false
#     --out         output .mp4 path (required)
#
#   Prints one line of JSON: {"taskId","credits","seconds","model","out"}
#
SCRIPT_NAME=kie_video
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/kie_lib.sh"

KEY=$(kie_key)

ALIAS=h3; MODE=""; TIER="veo3_fast"; PROMPT=""; DURATION=""; RESOLUTION=""
ASPECT="9:16"; OUT=""; LAST=""; GEN_AUDIO=true
IMAGES=(); AUDIOS=(); VIDEOS=(); REFS=()

while [ $# -gt 0 ]; do
  case "$1" in
    --model)      ALIAS="$2"; shift 2 ;;
    --mode)       MODE="$2"; shift 2 ;;
    --tier)       TIER="$2"; shift 2 ;;
    --prompt)     PROMPT="$2"; shift 2 ;;
    --duration)   DURATION="$2"; shift 2 ;;
    --resolution) RESOLUTION="$2"; shift 2 ;;
    --aspect)     ASPECT="$2"; shift 2 ;;
    --image)      IMAGES+=("$2"); shift 2 ;;
    --ref)        REFS+=("$2"); shift 2 ;;
    --last-frame) LAST="$2"; shift 2 ;;
    --audio)      AUDIOS+=("$2"); shift 2 ;;
    --video)      VIDEOS+=("$2"); shift 2 ;;
    --no-audio)   GEN_AUDIO=false; shift ;;
    --out)        OUT="$2"; shift 2 ;;
    *) die "unknown flag: $1" ;;
  esac
done

[ -n "$PROMPT" ] || die "--prompt is required"
[ -n "$OUT" ]    || die "--out is required"

API_KIND=jobs

case "$ALIAS" in
  h3)
    # Infer the mode: audio means a driven performance, an image alone means
    # animate that frame, nothing means text-to-video.
    if [ -z "$MODE" ]; then
      if   [ ${#AUDIOS[@]} -gt 0 ] || [ ${#VIDEOS[@]} -gt 0 ]; then MODE=reference
      elif [ ${#IMAGES[@]} -gt 0 ];                                then MODE=image
      else                                                              MODE=text
      fi
    fi
    case "$MODE" in
      text)      MODEL_ID="minimax-h3/text-to-video" ;;
      image)     MODEL_ID="minimax-h3/image-to-video" ;;
      reference) MODEL_ID="minimax-h3/reference-to-video" ;;
      *) die "--mode must be text, image or reference (got: $MODE)" ;;
    esac
    DURATION=${DURATION:-6}; RESOLUTION=${RESOLUTION:-768P}
    case "$RESOLUTION" in 768P|2K) ;; *) die "minimax h3 supports 768P or 2K (got: $RESOLUTION)" ;; esac
    case "$ASPECT" in
      adaptive|9:16|16:9|1:1|4:3|3:4|21:9) ;;
      *) die "minimax h3 does not support aspect $ASPECT" ;;
    esac
    # kie.ai forbids `adaptive` without a frame to adapt to, and answers with a
    # message about aspect_ratio being required for text-to-video, which points
    # at the wrong field entirely.
    [ "$MODE" = "text" ] && [ "$ASPECT" = "adaptive" ] \
      && die "minimax h3 text mode cannot use aspect adaptive — there is no frame to adapt to"
    [ "$MODE" = "image" ] && [ ${#IMAGES[@]} -eq 0 ] \
      && die "minimax h3 image mode requires --image (the opening frame)"
    # Attachment caps (kie.ai rejects past these).
    [ $(( ${#IMAGES[@]} + ${#REFS[@]} )) -le 6 ] || die "minimax h3 takes at most 6 image references"
    [ ${#AUDIOS[@]} -le 3 ] || die "minimax h3 takes at most 3 audio references"
    [ ${#VIDEOS[@]} -le 3 ] || die "minimax h3 takes at most 3 video references"
    DURATION=${DURATION%.*}
    { [ "$DURATION" -ge 4 ] 2>/dev/null && [ "$DURATION" -le 15 ]; } \
      || die "minimax h3 duration must be 4-15s (got: $DURATION)"
    POLL_INTERVAL=15; POLL_TRIES=80
    ;;
  seedance)
    MODEL_ID="bytedance/seedance-2-fast"
    DURATION=${DURATION:-5}; RESOLUTION=${RESOLUTION:-720p}
    case "$RESOLUTION" in 480p|720p) ;; *) die "seedance 2.0 fast caps at 720p (got: $RESOLUTION)" ;; esac
    case "$ASPECT" in 16:9|9:16|1:1|4:3|3:4|21:9|adaptive) ;; *) die "seedance does not support aspect $ASPECT" ;; esac
    DURATION=${DURATION%.*}
    [ "$DURATION" -ge 4 ] 2>/dev/null && [ "$DURATION" -le 15 ] || die "seedance duration must be 4-15s"
    [ ${#VIDEOS[@]} -eq 0 ] || die "seedance takes no --video reference"
    [ ${#REFS[@]} -le 9 ] || die "seedance takes at most 9 --ref image references"
    [ ${#AUDIOS[@]} -le 3 ] || die "seedance takes at most 3 audio references"
    [ ${#IMAGES[@]} -le 1 ] || die "seedance takes one --image (the opening frame); extra images go in --ref"
    POLL_INTERVAL=15; POLL_TRIES=80
    ;;
  seedance25)
    # Seedance 2.5 (for accent-accurate native dialogue).
    # Same input contract as 2.0 Fast; adds 1080p and 4-30s. List price: 28 cr/s @480p, 63 cr/s @720p (no video input).
    MODEL_ID="bytedance/seedance-2-5"
    DURATION=${DURATION:-5}; RESOLUTION=${RESOLUTION:-720p}
    case "$RESOLUTION" in 480p|720p|1080p) ;; *) die "seedance 2.5 supports 480p, 720p or 1080p (got: $RESOLUTION)" ;; esac
    case "$ASPECT" in 16:9|9:16|1:1|4:3|3:4|21:9|adaptive) ;; *) die "seedance 2.5 does not support aspect $ASPECT" ;; esac
    DURATION=${DURATION%.*}
    [ "$DURATION" -ge 4 ] 2>/dev/null && [ "$DURATION" -le 30 ] || die "seedance 2.5 duration must be 4-30s"
    [ ${#REFS[@]} -le 9 ] || die "seedance 2.5 takes at most 9 --ref image references"
    [ ${#AUDIOS[@]} -le 3 ] || die "seedance 2.5 takes at most 3 audio references"
    [ ${#IMAGES[@]} -le 1 ] || die "seedance 2.5 takes one --image (the opening frame)"
    # --video = reference_video_urls (kie-api: <=3, transfers motion/camera).
    # UNTESTED whether kie accepts it together with a first frame; a rejection at submit bills 0.
    [ ${#VIDEOS[@]} -le 3 ] || die "seedance 2.5 takes at most 3 --video references"
    { [ ${#REFS[@]} -eq 0 ] || { [ ${#IMAGES[@]} -eq 0 ] && [ -z "$LAST" ]; }; } || die "seedance 2.5: --ref cannot be combined with --image/--last-frame (kie.ai: mutually exclusive)"
    POLL_INTERVAL=15; POLL_TRIES=120
    ;;
  kling)
    MODEL_ID="kling/v3-turbo-image-to-video"
    # The hard one: Kling V3 Turbo is image->video only and has no end frame.
    # A start+end transformation must go to seedance instead.
    [ ${#IMAGES[@]} -eq 1 ] || die "kling v3 turbo needs exactly one --image (image->video only)"
    [ -z "$LAST" ] || die "kling v3 turbo has no end frame — use --model seedance for a start+end transformation"
    [ ${#AUDIOS[@]} -eq 0 ] && [ ${#VIDEOS[@]} -eq 0 ] || die "kling v3 turbo takes no audio/video reference"
    DURATION=${DURATION:-5}; RESOLUTION=${RESOLUTION:-1080p}
    case "$RESOLUTION" in 720p|1080p) ;; *) die "kling v3 turbo supports 720p or 1080p (got: $RESOLUTION)" ;; esac
    DURATION=${DURATION%.*}
    [ "$DURATION" -ge 3 ] 2>/dev/null && [ "$DURATION" -le 15 ] || die "kling duration must be 3-15s"
    POLL_INTERVAL=10; POLL_TRIES=60
    ;;
  veo)
    API_KIND=veo
    MODEL_ID="$TIER"
    case "$TIER" in veo3_fast|veo3|veo3_lite) ;; *) die "--tier must be veo3_fast, veo3 or veo3_lite" ;; esac
    [ ${#IMAGES[@]} -le 2 ] || die "veo takes at most 2 images (one = start frame, two = first and last)"
    [ ${#AUDIOS[@]} -eq 0 ] && [ ${#VIDEOS[@]} -eq 0 ] || die "veo takes no audio/video reference — its audio is native"
    DURATION=${DURATION:-8}; RESOLUTION=${RESOLUTION:-1080p}
    case "$DURATION" in 4|6|8) ;; *) die "veo duration must be 4, 6 or 8 (got: $DURATION)" ;; esac
    case "$RESOLUTION" in 720p|1080p|4k) ;; *) die "veo supports 720p, 1080p or 4k (got: $RESOLUTION)" ;; esac
    case "$ASPECT" in 16:9|9:16|Auto) ;; *) die "veo supports 16:9, 9:16 or Auto (got: $ASPECT)" ;; esac
    POLL_INTERVAL=15; POLL_TRIES=80
    ;;
  *) die "--model must be h3, seedance, seedance25, kling or veo (got: $ALIAS)" ;;
esac

# --- prompt length (per-model caps; kie.ai truncates or rejects past these)
case "$ALIAS" in
  kling) MAXP=2500 ;; veo) MAXP=5000 ;; h3) MAXP=7000 ;; *) MAXP=20000 ;;
esac
[ "${#PROMPT}" -le "$MAXP" ] || die "prompt is ${#PROMPT} chars; $ALIAS caps at $MAXP"

# --- upload every local file --------------------------------------------
img_urls=(); for f in "${IMAGES[@]:-}"; do [ -n "$f" ] && img_urls+=("$(kie_upload "$f" video)"); done
aud_urls=(); for f in "${AUDIOS[@]:-}"; do [ -n "$f" ] && aud_urls+=("$(kie_upload "$f" video)"); done
vid_urls=(); for f in "${VIDEOS[@]:-}"; do [ -n "$f" ] && vid_urls+=("$(kie_upload "$f" video)"); done
ref_urls=(); for f in "${REFS[@]:-}";   do [ -n "$f" ] && ref_urls+=("$(kie_upload "$f" video)"); done
last_url=""; [ -n "$LAST" ] && last_url=$(kie_upload "$LAST" video)

payload=$(python3 -c '
import json, sys
alias, mode, model_id, prompt, dur, res, asp, last, gen_audio = sys.argv[1:10]
imgs = [u for u in sys.argv[10].split("\n") if u]
auds = [u for u in sys.argv[11].split("\n") if u]
vids = [u for u in sys.argv[12].split("\n") if u]
refs = [u for u in sys.argv[13].split("\n") if u]

if alias == "h3":
    i = {"prompt": prompt, "duration": int(dur), "resolution": res}
    if mode == "image":
        # Single strings here, NOT arrays — an array is rejected outright.
        if imgs: i["first_frame_url"] = imgs[0]
        if last: i["last_frame_url"] = last
        # No aspect_ratio: the frame decides it.
    elif mode == "reference":
        # h3 reference mode has no opening frame — --image and --ref both feed
        # the same reference pool. Pixie relies on --image behaving this way.
        if imgs or refs: i["reference_image_urls"] = imgs + refs
        if auds: i["reference_audio_urls"] = auds
        if vids: i["reference_video_urls"] = vids
        i["aspect_ratio"] = asp
    else:
        i["aspect_ratio"] = asp

elif alias in ("seedance", "seedance25"):
    i = {"prompt": prompt, "duration": int(dur), "resolution": res,
         "aspect_ratio": asp, "generate_audio": gen_audio == "true"}
    # --image is the OPENING FRAME. A consistency/style reference that should
    # not be frame one goes in --ref; conflating them opens the ad on the
    # reference shot, which is silently wrong rather than an error.
    if imgs: i["first_frame_url"] = imgs[0]
    if last: i["last_frame_url"] = last
    if refs: i["reference_image_urls"] = refs
    if auds: i["reference_audio_urls"] = auds
    if vids and alias == "seedance25": i["reference_video_urls"] = vids

elif alias == "kling":
    i = {"prompt": prompt, "image_urls": imgs,
         "resolution": res, "duration": str(int(dur))}

else:  # veo — flat body, model goes in at the top level, no "input" wrapper
    body = {"prompt": prompt, "aspect_ratio": asp, "resolution": res,
            "duration": int(dur), "model": model_id}
    if imgs: body["imageUrls"] = imgs
    print(json.dumps(body)); sys.exit()

print(json.dumps({"model": model_id, "input": i}))
' "$ALIAS" "$MODE" "$MODEL_ID" "$PROMPT" "$DURATION" "$RESOLUTION" "$ASPECT" "$last_url" "$GEN_AUDIO" \
  "$(printf '%s\n' "${img_urls[@]:-}")" \
  "$(printf '%s\n' "${aud_urls[@]:-}")" \
  "$(printf '%s\n' "${vid_urls[@]:-}")" \
  "$(printf '%s\n' "${ref_urls[@]:-}")")

# KIE_DRY_RUN=1 prints the exact body and endpoint without submitting. Use it
# when a job is being rejected and you need to see what actually went over.
if [ -n "${KIE_DRY_RUN:-}" ]; then
  echo "endpoint: $API_KIND"; echo "$payload"; exit 0
fi

# Veo reports no creditsConsumed (see kie_balance), so snapshot the balance
# before submitting and diff it after. Costs one cheap GET on the veo path only.
bal_before=""
[ "$API_KIND" = veo ] && bal_before=$(kie_balance)

# Per-ticket render ledger: every submitted render (ok or failed) is appended to
# state/gen-ledger.jsonl so retries are counted per ticket — `gen_ledger.py report <ticket> --shots`.
# Never blocks or fails a render.
LEDGER_PY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/gen_ledger.py"
ledger() { python3 "$LEDGER_PY" log --out "$OUT" --model "$ALIAS" --vendor kie "$@" >/dev/null 2>&1 || true; }
task=$(kie_submit "$API_KIND" "$payload")
LEDGER_OPEN=1
trap 'rc_=$?; [ $rc_ -ne 0 ] && [ -n "${LEDGER_OPEN:-}" ] && ledger --status failed --why "task ${task:-?} exit $rc_"' EXIT
read -r credits urls <<<"$(kie_poll "$API_KIND" "$task" "$POLL_INTERVAL" "$POLL_TRIES")"
url="${urls%%,*}"
[ -n "$url" ] && [ "$url" != "-" ] || die "no result url (task $task)"

kie_fetch "$url" "$OUT"

# Where the credits number came from, so nobody mistakes a gap for a free render:
#   reported       — the API's own creditsConsumed (jobs contract; trustworthy)
#   balance-delta  — inferred by diffing the account balance (veo; see caveat)
#   unavailable    — neither worked; do NOT read this as zero
credits_source=reported
if [ "$API_KIND" = veo ]; then
  credits_source=unavailable
  if [ -n "$bal_before" ]; then
    bal_after=$(kie_balance)
    if [ -n "$bal_after" ]; then
      delta=$(python3 -c 'import sys;print(round(float(sys.argv[1])-float(sys.argv[2]),2))' \
                "$bal_before" "$bal_after" 2>/dev/null || echo "")
      # A concurrent job on the same account lands in this delta too, and a
      # top-up mid-render makes it negative. Only trust a positive number.
      case "$delta" in
        ""|-*|0|0.0) : ;;
        *) credits="$delta"; credits_source=balance-delta ;;
      esac
    fi
  fi
  [ "$credits_source" = unavailable ] && credits=""
fi

secs=$(ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 "$OUT" 2>/dev/null || echo "")
python3 -c '
import json,sys
print(json.dumps({"taskId":sys.argv[1],"credits":sys.argv[2],"credits_source":sys.argv[3],
                  "seconds":sys.argv[4],"model":sys.argv[5],"out":sys.argv[6]}))
' "$task" "$credits" "$credits_source" "${secs:-}" "$MODEL_ID" "$OUT"
LEDGER_OPEN=""
ledger --status ok --credits "${credits:-}"
