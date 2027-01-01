#!/usr/bin/env bash
# Prüft am echten PHP-Endpunkt, wer eine Sync-Kennung anlegen und damit den Coach erreichen kann.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT=8097
TMP=$(mktemp -d)
PID=
stop() { [ -z "$PID" ] || { kill "$PID" 2>/dev/null || true; wait "$PID" 2>/dev/null || true; PID=; }; }
trap 'stop; rm -rf "$TMP"' EXIT
start() { # $1 = Einladungscode auf dem Server
  stop
  # Das Gateway zeigt ins Leere: 502 heißt "Zugang erlaubt, Coach gefragt", ohne echte Kosten
  IRONYMOUS_DATA_DIR="$TMP" SYNC_INVITE_CODE="$1" COACH_GATEWAY_URL=http://127.0.0.1:9 \
    php -S 127.0.0.1:$PORT -t public >"$TMP/php.log" 2>&1 &
  PID=$!
  for _ in $(seq 50); do curl -s --noproxy 127.0.0.1 -o /dev/null "http://127.0.0.1:$PORT/api/sync.php" && return; sleep 0.1; done
  echo "PHP-Server startet nicht"; cat "$TMP/php.log"; exit 1
}
expect() { # Beschreibung, erwarteter Status, Endpunkt, JSON
  local got
  got=$(curl -s --noproxy 127.0.0.1 -o "$TMP/out" -w '%{http_code}' -H 'Content-Type: application/json' -d "$4" "http://127.0.0.1:$PORT/api/$3")
  if [ "$got" != "$2" ]; then echo "FEHLER $1: $got statt $2"; cat "$TMP/out"; exit 1; fi
  echo "ok  $1 ($got)"
}
hex() { printf "$1%.0s" $(seq 64); }
A="\"id\":\"$(hex a)\",\"token\":\"$(hex 1)\""
B="\"id\":\"$(hex b)\",\"token\":\"$(hex 2)\""
ASK='"messages":[{"role":"user","content":"Hallo"}]'
CODE=ein-langer-testcode-123

start "$CODE"
expect "Fremde Kennung per push" 403 sync.php "{\"op\":\"push\",$A,\"blob\":\"AAAA\"}"
expect "Unbekannte Kennung per pull" 403 sync.php "{\"op\":\"pull\",$A,\"since\":0}"
expect "Anlegen ohne Code" 403 sync.php "{\"op\":\"create\",$A}"
expect "Anlegen mit falschem Code" 403 sync.php "{\"op\":\"create\",$A,\"invite\":\"falsch\"}"
expect "Coach mit fremder Kennung" 403 coach.php "{$A,$ASK}"
expect "Anlegen mit Code" 200 sync.php "{\"op\":\"create\",$A,\"invite\":\"$CODE\"}"

start ""
expect "Bestehende Kennung synchronisiert weiter" 200 sync.php "{\"op\":\"push\",$A,\"blob\":\"AAAA\"}"
expect "Anlegen ohne Code auf dem Server" 403 sync.php "{\"op\":\"create\",$B,\"invite\":\"\"}"
if [ -f server/vendor/autoload.php ]; then
  expect "Bestehende Kennung erreicht den Coach" 502 coach.php "{$A,$ASK}"
fi

start "kurz"
expect "Zu kurzer Code gilt nicht" 403 sync.php "{\"op\":\"create\",$B,\"invite\":\"kurz\"}"
