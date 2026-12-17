#!/usr/bin/env bash
# Checks a GenCenter install and says exactly what to fix. Spends nothing.
#   bash scripts/doctor.sh   (or: npm run doctor)
cd "$(dirname "$0")/.."
PASS=0; FAIL=0
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; PASS=$((PASS+1)); }
bad()  { printf '  \033[31m✕\033[0m %s\n      fix: %s\n' "$1" "$2"; FAIL=$((FAIL+1)); }
note() { printf '  \033[33m!\033[0m %s\n' "$*"; }
envval() { [ -f .env ] && grep -E "^$1=" .env | tail -1 | cut -d= -f2- | tr -d '"' ; }
PORT=$(envval PORT); PORT=${PORT:-5180}

echo "Image + Video"
command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] && ok "node $(node -v)" || bad "Node 20+ not found" "brew install node"
[ -d node_modules ] && ok "dependencies installed" || bad "node_modules missing" "npm install"
[ -f dist/index.html ] && ok "app built" || bad "app not built" "npm run build"
[ -f .env ] && ok ".env present" || bad ".env missing" "cp .env.example .env, then add your keys"
[ -n "$(envval KIE_API_KEY)" ] && ok "KIE_API_KEY set" || bad "KIE_API_KEY is empty" "add it to .env (https://kie.ai/api-key)"

echo "Ad Cloner"
command -v python3 >/dev/null && python3 -c 'import sys; sys.exit(sys.version_info < (3,9))' && ok "python3 $(python3 -V | cut -d' ' -f2)" || bad "Python 3.9+ not found" "brew install python"
if command -v ffmpeg >/dev/null; then
  ok "ffmpeg"
  ffmpeg -hide_banner -filters 2>/dev/null | grep -q ' subtitles ' && ok "ffmpeg can burn captions (libass)" || bad "ffmpeg has no subtitles filter" "brew reinstall ffmpeg"
else bad "ffmpeg not found" "brew install ffmpeg"; fi
command -v yt-dlp >/dev/null && ok "yt-dlp" || note "yt-dlp not found: links to TikTok/Instagram/YouTube won't download (brew install yt-dlp). Uploading a file still works."
[ -f cloner/config/cloner.json ] && ok "cloner/config/cloner.json present" || bad "no cloner config" "cp cloner/config/cloner.gencenter.example.json cloner/config/cloner.json"
if [ -f cloner/config/cloner.json ]; then
  prov=$(python3 -c 'import json;print(json.load(open("cloner/config/cloner.json"))["llm"]["provider"])' 2>/dev/null)
  case "$prov" in
    cli) command -v claude >/dev/null && ok "llm: Claude Code CLI" || bad "llm.provider is cli but 'claude' is not installed" "npm install -g @anthropic-ai/claude-code, then run 'claude' once to sign in";;
    openai) [ -n "$(envval OPENAI_API_KEY)" ] && ok "llm: OpenAI-compatible API" || bad "llm.provider is openai but OPENAI_API_KEY is empty" "add it to .env";;
    *) bad "llm.provider is '$prov'" "set it to \"cli\" (or \"openai\") in cloner/config/cloner.json: GenCenter can't use \"agent\"";;
  esac
  grep -q YOUR-VOICE-ID cloner/config/cloner.json && bad "voice IDs are still placeholders" "put your ElevenLabs voice IDs in voice.voices (SETUP.md, step 8)" || ok "voice IDs filled in"
fi
[ -n "$(envval ELEVENLABS_API_KEY)" ] && ok "ELEVENLABS_API_KEY set" || bad "ELEVENLABS_API_KEY is empty" "add it to .env"
n=$(ls -d library/products/*/ 2>/dev/null | while read d; do [ -f "$d/PRODUCT.md" ] && echo x; done | wc -l | tr -d ' ')
[ "$n" -gt 0 ] && ok "$n product(s) in library/products" || bad "no products" "add a folder with PRODUCT.md (SETUP.md, step 7)"
ls fonts/*.ttf >/dev/null 2>&1 && ok "caption fonts in fonts/" || note "no caption fonts in fonts/: re-run scripts/setup.sh"

echo "Server"
if curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null; then
  ok "GenCenter is running on http://localhost:$PORT"
  [ -n "$(envval KIE_API_KEY)" ] && curl -fs -X POST "http://127.0.0.1:$PORT/api/kie" -H 'content-type: application/json' \
     -d '{"path":"/api/v1/chat/credit","method":"GET"}' | python3 -c 'import json,sys;d=json.load(sys.stdin);print("  \033[32m✓\033[0m kie.ai balance:",d["data"],"credits") if d.get("code")==200 else print("  \033[31m✕\033[0m kie.ai rejected the key:",d.get("msg"))'
else note "GenCenter is not running (npm start, or bash scripts/service.sh install)"; fi

echo; [ "$FAIL" = 0 ] && echo "All good ($PASS checks)." || { echo "$FAIL problem(s) to fix."; exit 1; }
