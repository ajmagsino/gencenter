#!/usr/bin/env bash
#
# kie_lib.sh — shared plumbing for every kie.ai call this skill makes.
#
# Source it; don't run it:
#     . "$(dirname "$0")/kie_lib.sh"
#
# Provides: die, kie_key, kie_balance, kie_upload, kie_submit, kie_poll, kie_fetch.
#
# kie.ai is plain HTTP, so one script does upload -> submit -> poll -> download.
# There is no MCP anywhere in this path.
#
set -euo pipefail

API="https://api.kie.ai"
UPLOAD_HOST="https://kieai.redpandaai.co"

die() { echo "${SCRIPT_NAME:-kie}: $*" >&2; exit 1; }

# --- the key ------------------------------------------------------------
# From the environment only. Never write the key into this repo.
kie_key() {
  [ -n "${KIE_API_KEY:-}" ] || die "set KIE_API_KEY in your environment (see adapters/generation.md)"
  printf '%s' "$KIE_API_KEY"
}

# --- account credit balance ---------------------------------------------
#
# GET /api/v1/chat/credit -> {"code":200,"msg":"success","data":<float>}
# (the endpoint is named "chat" but it is the account-wide balance.)
#
# Why this exists: Veo's /api/v1/veo/record-info carries NO creditsConsumed
# field at all — verified 2026-08-16 by dumping a completed 4k job's full
# response. The jobs contract returns creditsConsumed; the veo contract simply
# does not. So the only way to learn a Veo job's real cost is to diff the
# balance across the run. Echoes an empty string if the call fails, so a
# balance hiccup can never take a render down with it.
kie_balance() {
  curl -sS -m 20 "$API/api/v1/chat/credit" -H "Authorization: Bearer $KEY" 2>/dev/null \
    | python3 -c '
import json,sys
try:
    d = json.load(sys.stdin)
    v = d.get("data")
    print(v if d.get("code") == 200 and isinstance(v, (int, float)) else "")
except Exception:
    print("")
' 2>/dev/null || printf ''
}

# --- upload a local file, echo a URL kie.ai can read --------------------
#
# The response field is `downloadUrl`. The docs promise `fileUrl`, which the
# API does not return — reading it yields an empty string, the reference is
# silently dropped, and the model runs on without it. That failure is silent
# and expensive, so this checks.
kie_upload() {
  local f="$1" path="${2:-skill-uploads}" body
  [ -f "$f" ] || die "file not found: $f"
  # --http1.1 is load-bearing: the upload host negotiates HTTP/2 and then dies
  # mid-body with "HTTP/2 stream 1 was not closed cleanly: PROTOCOL_ERROR" or a
  # peer reset, on files as small as 300KB (measured 2026-09-18). The same file
  # uploads first time over 1.1. Failures were intermittent enough to read as a
  # flaky network, which is how this cost a run before it was found.
  body=$(curl -sS -m 300 --http1.1 -X POST "$UPLOAD_HOST/api/file-stream-upload" \
    -H "Authorization: Bearer $KEY" \
    -F "file=@$f" -F "uploadPath=$path") || die "upload failed: $f"
  python3 -c '
import json,sys
d = json.loads(sys.argv[1])
if d.get("code") != 200:
    sys.exit("upload rejected: " + str(d.get("msg")))
u = (d.get("data") or {}).get("downloadUrl") or (d.get("data") or {}).get("fileUrl")
if not u:
    sys.exit("upload returned no usable URL")
print(u)
' "$body"
}

# --- submit a job, echo the taskId --------------------------------------
#
# Two contracts live behind one function:
#   jobs  -> POST /api/v1/jobs/createTask   {"model":..., "input":{...}}
#   veo   -> POST /api/v1/veo/generate      flat body, no "input" wrapper
kie_submit() {
  local api="$1" payload="$2" resp path
  case "$api" in
    jobs) path="/api/v1/jobs/createTask" ;;
    veo)  path="/api/v1/veo/generate" ;;
    *) die "unknown api: $api" ;;
  esac
  resp=$(curl -sS -m 120 -X POST "$API$path" \
    -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
    -d "$payload") || die "createTask request failed"
  python3 -c '
import json,sys
d = json.loads(sys.argv[1])
if d.get("code") != 200:
    sys.exit("kie.ai rejected the job: " + str(d.get("msg")))
t = (d.get("data") or {}).get("taskId")
if not t:
    sys.exit("no taskId in response: " + sys.argv[1][:400])
print(t)
' "$resp"
}

# --- poll until done, echo "<credits> <url> [<url> ...]" ----------------
#
# Image jobs finish in well under a minute; Minimax H3 sits on `waiting` with
# no progress for 3-4 minutes on a 4s clip. Caller sets the interval and cap.
kie_poll() {
  local api="$1" task="$2" interval="${3:-10}" tries="${4:-80}" rec state credits urls path
  case "$api" in
    jobs) path="/api/v1/jobs/recordInfo?taskId=$task" ;;
    veo)  path="/api/v1/veo/record-info?taskId=$task" ;;
  esac
  for _ in $(seq 1 "$tries"); do
    sleep "$interval"
    rec=$(curl -sS -m 60 "$API$path" -H "Authorization: Bearer $KEY") || continue
    read -r state credits urls <<<"$(python3 -c '
import json,sys
d = json.loads(sys.argv[1]).get("data") or {}
# jobs: state + resultJson.resultUrls   veo: successFlag + response.resultUrls
state = d.get("state")
if state is None:
    flag = d.get("successFlag")
    state = {0:"waiting",1:"success",2:"fail",3:"fail"}.get(flag, "waiting")
# kie.ai returns result URLs under several different shapes depending on the
# model, so collect from all of them rather than assuming resultUrls.
us = []
def push(v):
    if isinstance(v, str) and v.startswith("http"): us.append(v)
    elif isinstance(v, list):
        for x in v: push(x)
for src in (d.get("resultJson"), d.get("response")):
    if not src: continue
    try:
        r = json.loads(src) if isinstance(src, str) else src
    except Exception:
        continue
    if not isinstance(r, dict): continue
    push(r.get("resultUrls")); push(r.get("result_urls")); push(r.get("resultUrl"))
    obj = r.get("resultObject")
    if isinstance(obj, dict):
        for v in obj.values(): push(v)
us = list(dict.fromkeys(us))
print(state, d.get("creditsConsumed","0"), ",".join(us) or "-")
' "$rec")"
    case "$state" in
      success) printf '%s %s\n' "$credits" "$urls"; return 0 ;;
      fail)
        msg=$(python3 -c '
import json,sys
d = json.loads(sys.argv[1]).get("data") or {}
print(d.get("failMsg") or d.get("errorMessage") or "unknown")' "$rec")
        die "generation failed: $msg (task $task)"
        ;;
    esac
  done
  die "timed out after ~$((interval * tries / 60)) min (task $task)"
}

# --- download one result ------------------------------------------------
kie_fetch() {
  local url="$1" out="$2"
  mkdir -p "$(dirname "$out")"
  curl -sSL -m 600 -o "$out" "$url" || die "download failed: $url"
  [ -s "$out" ] || die "downloaded file is empty: $out"
}
