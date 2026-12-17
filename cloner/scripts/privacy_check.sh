#!/usr/bin/env bash
# privacy_check.sh: run before every push. Exits non-zero on any hit.
#  1. your private terms (company, product, people names) from .privacy-terms (git-ignored, one per line)
#  2. generic leaks: emails, home-directory paths (put your ticket-id format, e.g. \bB1[0-9]{3}\b, in .privacy-terms)
#  3. gitleaks secrets scan of the working tree and every commit
# swipes/ is skipped for the term grep (third-party ads carry their own brand names).
set -uo pipefail
cd "$(dirname "$0")/.."
fail=0
# Scan exactly what git would commit (tracked + untracked, minus .gitignore'd), text files only.
if git rev-parse --git-dir >/dev/null 2>&1; then
  files=(); while IFS= read -r f; do [ -f "$f" ] && files+=("$f"); done < <(git ls-files -co --exclude-standard \
    | grep -vE '^swipes/|(^|/)\.privacy-terms(\.example)?$|(^|/)privacy_check\.sh$')
else
  files=(); while IFS= read -r f; do files+=("$f"); done < <(find . -type f -not -path './.git/*' -not -path './.venv/*' \
    -not -path './swipes/*' -not -path './output/*' -not -path './assets/*' -not -name '.privacy-terms*' -not -name privacy_check.sh)
fi
ex=(-I)   # -I: skip binary files

if [ -f .privacy-terms ]; then
  pat=$(grep -v '^\s*#' .privacy-terms | sed '/^\s*$/d' | paste -sd'|' -)
  if [ -n "$pat" ] && grep -InE -i "${ex[@]}" "$pat" "${files[@]}" ; then
    echo "FAIL: private terms found (above)"; fail=1
  fi
else
  echo "WARN: no .privacy-terms file; copy .privacy-terms.example and list your real names"
fi

# generic: emails and /Users/<name> or /home/<name> paths
if grep -InE "${ex[@]}" -e '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.(com|io|co|net|org)\b' \
     -e '/(Users|home)/[a-z]' "${files[@]}" \
   | grep -vE 'noreply@|example\.(com|org)|[0-9]{3,4}x[0-9]{3,4}|REF[0-9]{3}' ; then
  echo "FAIL: generic leak pattern found (above). If it is a false positive, rename it or narrow the pattern."; fail=1
fi

if command -v gitleaks >/dev/null; then
  gitleaks detect --source . --no-git --no-banner --redact || fail=1          # working tree
  if git rev-parse HEAD >/dev/null 2>&1; then                                  # every commit
    gitleaks detect --source . --no-banner --redact --log-opts="--all" || fail=1
  fi
else
  echo "WARN: gitleaks not installed (brew install gitleaks); secrets not scanned"
fi

[ $fail -eq 0 ] && echo "PASS" || { echo "privacy check FAILED"; exit 1; }
