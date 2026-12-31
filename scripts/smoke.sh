#!/usr/bin/env bash
# Røyktest etter publisering (jobben deploy i .github/workflows/ci.yml). Ingen hemmeligheter.
#   bash scripts/smoke.sh https://app.hofstad.net
# Konto har ingen egen adresse, så den sjekkes gjennom delene på den samlede siden: fellespakken (shell.js og shell.css)
# svarer 200 og er lengre enn den tomme reserven skallet gir når Konto ikke svarer (emptyShell i hofstadnet/app), også
# gjennom Flylogg, og /api/konto/me og /konto/ stoppes av Access uten innlogging. Hver sjekk prøves i opptil to minutter.
# Skriver bare stier, statuser og lengder.
set -uo pipefail
base="${1:?Adressen til den samlede siden}"
fail=0

# check <sti> <ventede statuser, skilt med |> [minste lengde]
check() {
  local path="$1" want="$2" min="${3:-0}" code body size
  for _ in $(seq 1 12); do
    body=$(mktemp)
    code=$(curl -s -o "$body" -w '%{http_code}' --max-time 20 -H 'Cache-Control: no-cache' "$base$path") || code=000
    size=$(wc -c < "$body"); rm -f "$body"
    if [[ "|$want|" == *"|$code|"* ]] && [ "$size" -ge "$min" ]; then echo "ok   $path ($code, $size byte)"; return 0; fi
    sleep 10
  done
  echo "FEIL $path svarte $code med $size byte (ventet $want, minst $min byte)"
  fail=1
}

check /konto/shell/v1/shell.js 200 1000
check /konto/shell/v1/shell.css 200 1000
check /flylogg/konto/shell/v1/shell.js 200 1000
check /api/konto/me '302|401|403'
check /konto/ '302|401|403'
exit "$fail"
