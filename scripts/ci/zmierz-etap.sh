#!/usr/bin/env bash
set -uo pipefail

if [ "$#" -lt 2 ]; then
  echo "Użycie: $0 <nazwa-etapu> <komenda...>" >&2
  exit 2
fi

etap="$1"
shift

start=$(date +%s)
"$@"
rc=$?
koniec=$(date +%s)
czas=$(( koniec - start ))

if [ "$rc" -eq 0 ]; then
  wynik="ok"
else
  wynik="błąd ($rc)"
fi

echo "Czas etapu [$etap]: ${czas} s ($wynik)"

if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  if [ ! -f "$GITHUB_STEP_SUMMARY" ] || ! grep -q '^| Etap | Czas | Wynik |$' "$GITHUB_STEP_SUMMARY" 2>/dev/null; then
    {
      echo "| Etap | Czas | Wynik |"
      echo "|---|---:|---|"
    } >> "$GITHUB_STEP_SUMMARY"
  fi
  echo "| $etap | ${czas} s | $wynik |" >> "$GITHUB_STEP_SUMMARY"
fi

exit "$rc"
