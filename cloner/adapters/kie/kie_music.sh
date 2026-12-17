#!/usr/bin/env bash
#
# kie_music.sh — Suno on kie.ai. The music script, alongside kie_image / kie_video.
#
# Suno is a THIRD contract on kie.ai — its own paths, its own poll endpoint, its own status
# enum, no `input` wrapper — so it cannot ride kie_lib's kie_submit/kie_poll. It borrows the
# key, the balance probe and the downloader from kie_lib and does its own submit/poll here.
#
#   Usage:
#     # generate (2 tracks per call, ~60-75s)
#     kie_music.sh --lyrics song.md --style "heartland rock, male vocal, 140bpm" \
#                  --title "Summer Road" --duration 140 --out songs/take.mp3
#
#     # word-level lyric timings for the caption track (~0.5 credits)
#     kie_music.sh --mode timings --task <taskId> --audio-id <audioId> --out timings.json
#
#     # instrumental + vocal stems (~10 credits)
#     kie_music.sh --mode stems --task <taskId> --audio-id <audioId> --out stems/song
#
#   Flags:
#     --mode          generate | timings | stems          (default: generate)
#     --lyrics        file containing the lyric sheet     generate (or --prompt)
#     --prompt        inline lyrics                       generate
#     --style         required in custom mode, ≤1000 chars on V4_5+
#     --title         ≤80 chars                           (default: the --out basename)
#     --duration      10-360s, V5_5 custom mode ONLY      (default: 140)
#     --model         V4|V4_5|V4_5PLUS|V4_5ALL|V5|V5_5    (default: V5_5)
#     --vocal-gender  m | f
#     --negative-tags comma list
#     --style-weight / --weirdness / --audio-weight   0-1
#     --persona       personaId — a reusable voice across a campaign
#     --instrumental  no vocal
#     --calls N       repeat the generate call N times = 2N tracks   (default: 1)
#     --task          taskId          timings / stems
#     --audio-id      audioId         timings / stems (omit to use the first track)
#     --out           output path (required)
#
#   Prints one line of JSON per track: {"taskId","audioId","credits","seconds","title","out"}
#
#   ⚠️ Two things this script cannot do for you, both documented in
#      references/kie-api.md §3b — read it before trusting a track:
#      1. `duration` TRUNCATES a lyric that doesn't fit, silently. --mode timings prints an
#         aligned-word count; compare it against your lyric or you will ship a song that
#         stops singing halfway. hootCer > ~0.35 is the same warning.
#      2. Intro length is not promptable. Every track needs its intro measured and trimmed —
#         and get-timestamped-lyrics CANNOT measure it. Use the free centre-channel gate in
#         a centre-channel vocal gate (scripts/music_check.sh), or listen.
#
SCRIPT_NAME=kie_music
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/kie_lib.sh"

KEY=$(kie_key)
CB="https://example.invalid/kie-callback"   # mandatory field; we poll regardless

MODE=generate; LYRICS=""; PROMPT=""; STYLE=""; TITLE=""; DURATION=140; MODEL="V5_5"
GENDER=""; NEGTAGS=""; SW=""; WEIRD=""; AW=""; PERSONA=""; INSTRUMENTAL=false
CALLS=1; TASK=""; AUDIO_ID=""; OUT=""

while [ $# -gt 0 ]; do
  case "$1" in
    --mode)           MODE="$2"; shift 2 ;;
    --lyrics)         LYRICS="$2"; shift 2 ;;
    --prompt)         PROMPT="$2"; shift 2 ;;
    --style)          STYLE="$2"; shift 2 ;;
    --title)          TITLE="$2"; shift 2 ;;
    --duration)       DURATION="$2"; shift 2 ;;
    --model)          MODEL="$2"; shift 2 ;;
    --vocal-gender)   GENDER="$2"; shift 2 ;;
    --negative-tags)  NEGTAGS="$2"; shift 2 ;;
    --style-weight)   SW="$2"; shift 2 ;;
    --weirdness)      WEIRD="$2"; shift 2 ;;
    --audio-weight)   AW="$2"; shift 2 ;;
    --persona)        PERSONA="$2"; shift 2 ;;
    --instrumental)   INSTRUMENTAL=true; shift ;;
    --calls)          CALLS="$2"; shift 2 ;;
    --task)           TASK="$2"; shift 2 ;;
    --audio-id)       AUDIO_ID="$2"; shift 2 ;;
    --out)            OUT="$2"; shift 2 ;;
    *) die "unknown flag: $1" ;;
  esac
done
[ -n "$OUT" ] || die "--out is required"

# --- submit to the suno contract, echo the taskId -----------------------
music_submit() {
  local path="$1" payload="$2" resp
  resp=$(curl -sS -m 120 -X POST "$API$path" \
    -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
    -d "$payload") || die "request failed: $path"
  python3 -c '
import json,sys
d = json.loads(sys.argv[1])
if d.get("code") != 200:
    sys.exit("kie.ai rejected the job: %s" % d.get("msg"))
t = (d.get("data") or {}).get("taskId")
if not t:
    sys.exit("no taskId in response: " + sys.argv[1][:400])
print(t)
' "$resp"
}

# --- poll the suno contract, echo the raw record-info JSON --------------
#
# Suno reports `status` (a string enum), not `state`/`successFlag`. SUCCESS is terminal;
# so is anything containing FAILED or ERROR. TEXT_SUCCESS / FIRST_SUCCESS are intermediate —
# treating them as done gets you a half-generated track.
music_poll() {
  local path="$1" task="$2" interval="${3:-10}" tries="${4:-40}" rec st
  for _ in $(seq 1 "$tries"); do
    sleep "$interval"
    rec=$(curl -sS -m 60 "$API$path?taskId=$task" -H "Authorization: Bearer $KEY") || continue
    st=$(python3 -c '
import json,sys
d = json.loads(sys.argv[1]).get("data") or {}
print((d.get("status") or d.get("successFlag") or "PENDING"))' "$rec" 2>/dev/null) || continue
    case "$st" in
      SUCCESS|success) printf '%s' "$rec"; return 0 ;;
      *FAILED*|*ERROR*|*failed*)
        die "generation failed: $(python3 -c '
import json,sys
d = json.loads(sys.argv[1]).get("data") or {}
print(d.get("errorMessage") or d.get("failMsg") or d.get("status"))' "$rec") (task $task)" ;;
    esac
  done
  die "timed out after ~$((interval * tries / 60)) min (task $task)"
}

case "$MODE" in

generate)
  [ -n "$LYRICS$PROMPT" ] || die "generate needs --lyrics <file> or --prompt"
  [ -n "$STYLE" ] || die "custom mode needs --style"
  if [ -n "$LYRICS" ]; then
    [ -f "$LYRICS" ] || die "lyric file not found: $LYRICS"
    PROMPT=$(cat "$LYRICS")
  fi
  [ -n "$TITLE" ] || TITLE=$(basename "${OUT%.*}")
  case "$MODEL" in V4|V4_5|V4_5PLUS|V4_5ALL|V5|V5_5) ;; *) die "unknown suno model: $MODEL" ;; esac
  if [ "$MODEL" != "V5_5" ] && [ -n "$DURATION" ]; then
    echo "$SCRIPT_NAME: duration is V5_5-only — $MODEL will return whatever length it likes" >&2
  fi

  BEFORE=$(kie_balance)
  n=0
  for call in $(seq 1 "$CALLS"); do
    payload=$(python3 -c '
import json,sys
p = dict(prompt=sys.argv[1], style=sys.argv[2], title=sys.argv[3], model=sys.argv[4],
         customMode=True, instrumental=sys.argv[5]=="true", callBackUrl=sys.argv[6])
if sys.argv[4] == "V5_5" and sys.argv[7]: p["duration"] = int(float(sys.argv[7]))
for key, val in (("vocalGender",8), ("negativeTags",9), ("personaId",12)):
    if sys.argv[val]: p[key] = sys.argv[val]
for key, val in (("styleWeight",10), ("weirdnessConstraint",11), ("audioWeight",13)):
    if sys.argv[val]: p[key] = round(float(sys.argv[val]), 2)
print(json.dumps(p))
' "$PROMPT" "$STYLE" "$TITLE" "$MODEL" "$INSTRUMENTAL" "$CB" "$DURATION" \
  "$GENDER" "$NEGTAGS" "$SW" "$WEIRD" "$PERSONA" "$AW")

    task=$(music_submit "/api/v1/generate" "$payload")
    rec=$(music_poll "/api/v1/generate/record-info" "$task" 10 40)

    # one line per returned track: "<audioId>\t<url>\t<duration>\t<title>"
    while IFS=$'\t' read -r aid url dur ttl; do
      [ -n "$url" ] || continue
      n=$((n + 1))
      base="${OUT%.*}"; ext="${OUT##*.}"; [ "$ext" = "$OUT" ] && ext=mp3
      dest="${base}_${n}.${ext}"
      kie_fetch "$url" "$dest"
      printf '{"taskId": "%s", "audioId": "%s", "seconds": "%s", "title": "%s", "out": "%s"}\n' \
        "$task" "$aid" "$dur" "$ttl" "$dest"
    done <<<"$(python3 -c '
import json,sys
d = json.loads(sys.argv[1]).get("data") or {}
resp = d.get("response") or d
if isinstance(resp, str):
    try: resp = json.loads(resp)
    except Exception: resp = {}
tracks = resp.get("sunoData") or resp.get("data") or []
if isinstance(tracks, dict): tracks = [tracks]
for t in tracks:
    if not isinstance(t, dict): continue
    url = t.get("audioUrl") or t.get("streamAudioUrl") or t.get("source_audio_url") or ""
    print("\t".join([str(t.get("id") or ""), url, str(t.get("duration") or ""),
                     str(t.get("title") or "")]))
' "$rec")"
  done
  [ "$n" -gt 0 ] || die "no tracks returned — dump the record-info payload and check the shape"

  AFTER=$(kie_balance)
  if [ -n "$BEFORE" ] && [ -n "$AFTER" ]; then
    python3 -c 'import sys; print("kie_music: %d track(s), %.1f credits (balance-delta; suno record-info has no creditsConsumed)" % (int(sys.argv[3]), float(sys.argv[1]) - float(sys.argv[2])))' \
      "$BEFORE" "$AFTER" "$n" >&2
  fi
  ;;

timings)
  [ -n "$TASK" ] || die "timings needs --task <taskId>"
  payload=$(python3 -c '
import json,sys
p = {"taskId": sys.argv[1]}
if sys.argv[2]: p["audioId"] = sys.argv[2]
print(json.dumps(p))' "$TASK" "$AUDIO_ID")
  resp=$(curl -sS -m 120 -X POST "$API/api/v1/generate/get-timestamped-lyrics" \
    -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" -d "$payload") \
    || die "timings request failed"
  mkdir -p "$(dirname "$OUT")"
  printf '%s' "$resp" > "$OUT"
  python3 -c '
import json,sys
d = json.loads(open(sys.argv[1]).read())
if d.get("code") != 200: sys.exit("kie.ai rejected the request: %s" % d.get("msg"))
data = d.get("data") or {}
words = [w for w in (data.get("alignedWords") or []) if not str(w.get("word","")).lstrip().startswith("[")]
cer = data.get("hootCer")
flag = "  ⚠️ hootCer high — the lyric probably did not fit; check for truncation" \
       if isinstance(cer,(int,float)) and cer > 0.35 else ""
print(json.dumps({"words": len(words), "hootCer": cer, "out": sys.argv[1]}) + flag)
' "$OUT"
  echo "$SCRIPT_NAME: compare that word count against your lyric sheet — a short count means duration truncated the song" >&2
  ;;

stems)
  [ -n "$TASK" ] || die "stems needs --task <taskId>"
  BEFORE=$(kie_balance)
  payload=$(python3 -c '
import json,sys
p = {"taskId": sys.argv[1], "callBackUrl": sys.argv[3]}
if sys.argv[2]: p["audioId"] = sys.argv[2]
print(json.dumps(p))' "$TASK" "$AUDIO_ID" "$CB")
  t=$(music_submit "/api/v1/vocal-removal/generate" "$payload")
  rec=$(music_poll "/api/v1/vocal-removal/record-info" "$t" 8 40)
  base="${OUT%.*}"
  while IFS=$'\t' read -r kind url; do
    [ -n "$url" ] || continue
    kie_fetch "$url" "${base}_${kind}.mp3"
    printf '{"taskId": "%s", "stem": "%s", "out": "%s"}\n' "$t" "$kind" "${base}_${kind}.mp3"
  done <<<"$(python3 -c '
import json,sys
d = json.loads(sys.argv[1]).get("data") or {}
r = d.get("response") or d
if isinstance(r, str):
    try: r = json.loads(r)
    except Exception: r = {}
for k, v in r.items():
    if k.endswith("Url") and isinstance(v, str) and v.startswith("http"):
        print("%s\t%s" % (k[:-3], v))
' "$rec")"
  AFTER=$(kie_balance)
  [ -n "$BEFORE" ] && [ -n "$AFTER" ] && python3 -c \
    'import sys; print("kie_music: stems, %.1f credits (balance-delta)" % (float(sys.argv[1])-float(sys.argv[2])))' \
    "$BEFORE" "$AFTER" >&2
  ;;

*) die "unknown mode: $MODE (generate | timings | stems)" ;;
esac
