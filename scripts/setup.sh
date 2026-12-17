#!/usr/bin/env bash
# GenCenter setup for macOS. Safe to re-run: it only installs what is missing and never
# overwrites your .env, your cloner config or your library.
#
#   bash scripts/setup.sh            install everything (asks before Homebrew installs)
#   bash scripts/setup.sh --yes      no questions (for AI agents and scripted installs)
#   bash scripts/setup.sh --no-cloner   Image + Video only; skip the Ad Cloner tools
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
YES=0; CLONER=1
for a in "$@"; do case "$a" in --yes|-y) YES=1;; --no-cloner) CLONER=0;; esac; done

say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
die()  { printf '  \033[31m✕\033[0m %s\n' "$*"; exit 1; }
ask()  { [ "$YES" = 1 ] && return 0; read -r -p "  $1 [Y/n] " r; [[ -z "$r" || "$r" =~ ^[Yy] ]]; }

[ "$(uname -s)" = Darwin ] || die "GenCenter supports macOS only for now."

say "1. Homebrew"
if ! command -v brew >/dev/null; then
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [ -x "$b" ] && eval "$("$b" shellenv)"; done
fi
if command -v brew >/dev/null; then ok "brew $(brew --version | head -1 | cut -d' ' -f2)"
else
  ask "Homebrew is not installed. Install it now?" || die "Homebrew is needed. See https://brew.sh"
  NONINTERACTIVE=$YES /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  for b in /opt/homebrew/bin/brew /usr/local/bin/brew; do [ -x "$b" ] && eval "$("$b" shellenv)"; done
fi

need() { # need <command> <brew formula> <why>
  if command -v "$1" >/dev/null; then ok "$1 ($3)"; return; fi
  ask "Install $2 ($3)?" && brew install "$2" && ok "$1 installed" || warn "$1 missing: $3"
}

say "2. Node.js (runs GenCenter)"
if command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ]; then ok "node $(node -v)"
else need node node "Node 20 or newer"; fi

if [ "$CLONER" = 1 ]; then
  say "3. Ad Cloner tools"
  if command -v python3 >/dev/null && python3 -c 'import sys; sys.exit(sys.version_info < (3,9))'; then ok "python3 $(python3 -V | cut -d' ' -f2)"
  else need python3 python "Python 3.9+ runs the cloner engine"; fi
  need ffmpeg ffmpeg "cuts, renders and captions video"
  if command -v ffmpeg >/dev/null && ! grep -q ' subtitles ' <<<"$(ffmpeg -hide_banner -filters 2>/dev/null)"; then
    warn "your ffmpeg has no 'subtitles' filter (libass), so captions can't be burned in. Fix: brew reinstall ffmpeg"
  fi
  need yt-dlp yt-dlp "downloads reference ads from TikTok, Instagram, YouTube, Meta"
  if [ -d cloner/scripts/node_modules/playwright ]; then ok "playwright (reads Meta Ad Library links)"
  elif ask "Install playwright + Chromium so Meta Ad Library links work (about 150 MB)?"; then
    (cd cloner/scripts && npm install --no-fund --no-audit >/dev/null && npx playwright install chromium >/dev/null) \
      && ok "playwright installed" || warn "playwright failed: Ad Library links won't work, uploads and other links still do"
  else warn "skipped playwright: Meta Ad Library links won't work (uploads and TikTok/YouTube links still do)"; fi
  if command -v claude >/dev/null; then ok "claude (Claude Code does the cloner's thinking steps)"
  else
    warn "Claude Code is not installed. The Ad Cloner uses it to read shots and write scripts."
    if ask "Install Claude Code now (npm install -g @anthropic-ai/claude-code)?"; then
      npm install -g @anthropic-ai/claude-code && ok "installed: now run 'claude' once in a terminal to sign in"
    fi
  fi
fi

say "4. App dependencies"
npm install --no-fund --no-audit
ok "node_modules ready"

say "5. Settings"
if [ -f .env ]; then ok ".env exists (left as is)"; else cp .env.example .env; ok "created .env: put your API keys in it (SETUP.md, step 4)"; fi
if [ "$CLONER" = 1 ]; then
  if [ -f cloner/config/cloner.json ]; then ok "cloner/config/cloner.json exists (left as is)"
  else cp cloner/config/cloner.gencenter.example.json cloner/config/cloner.json; ok "created cloner/config/cloner.json: add your ElevenLabs voice IDs (SETUP.md, step 8)"; fi

  say "6. Libraries"
  mkdir -p library/products library/cast data
  if [ -z "$(ls -A library/products 2>/dev/null)" ]; then
    # the example's pack shot and the synthetic test ad are generated, not stored in git
    command -v ffmpeg >/dev/null && cloner/examples/brightline/make_reference.sh "$ROOT/data/example-reference" >/dev/null 2>&1 \
      && ok "made a synthetic test ad: data/example-reference/reference.mp4 (upload it in the Ad Cloner to try it)" || true
    cp -R cloner/examples/brightline/library/products/brightline-beam library/products/
    ok "added an example product (library/products/brightline-beam, fictional): replace it with yours (SETUP.md, step 7)"
  else ok "library/products has $(ls library/products | wc -l | tr -d ' ') product(s)"; fi
  [ -f library/cast/roster.json ] || echo '[]' > library/cast/roster.json

  say "7. Caption fonts (SIL Open Font License, from each font's upstream repo)"
  mkdir -p fonts
  get_font() { # file url
    [ -s "fonts/$1" ] && { ok "$1"; return; }
    curl -fsSL "$2" -o "fonts/$1" && ok "$1" || warn "couldn't download $1 (captions fall back to another font)"
  }
  get_font Montserrat-Bold.ttf    https://github.com/JulietaUla/Montserrat/raw/master/fonts/ttf/Montserrat-Bold.ttf
  get_font Rubik-Bold.ttf         https://github.com/googlefonts/rubik/raw/main/old/version-2/fonts/ttf/Rubik-Bold.ttf
  get_font Poppins-Bold.ttf       https://github.com/google/fonts/raw/main/ofl/poppins/Poppins-Bold.ttf
fi

say "8. Build"
npm run build >/dev/null && ok "built the app into dist/"

say "Done."
cat <<MSG
  Next:
    1. Put your keys in .env (KIE_API_KEY, and ELEVENLABS_API_KEY for the Ad Cloner).
    2. npm start, then open http://localhost:5180
    3. Check everything is green:  npm run doctor   (or the Status button in the app)
  To keep GenCenter running in the background and start it at login:  bash scripts/service.sh install
MSG
