#!/bin/bash
# guarded.sh <command...>: run one job and end it, and only it, before the Mac runs short of memory.
# Another session's Unreal ends itself at 9,500 MB of swap or under 5 % free (second_mac.sh); this lets go long before:
#   KB_SWAP_MB (5500)  KB_FREE_PCT (14)   looked at every second, two looks in a row.
set -u
swap() { sysctl -n vm.swapusage | sed -E 's/.*used = ([0-9]+)\..*/\1/'; }
free() { memory_pressure -Q | tail -1 | grep -oE '[0-9]+' | tail -1; }
SW="${KB_SWAP_MB:-5500}"; FR="${KB_FREE_PCT:-14}"
s=$(swap); f=$(free)
if [ "$s" -gt $((SW - 1000)) ] || [ "$f" -lt $((FR + 8)) ]; then echo "guarded: not started (swap $s MB, $f % free)" >&2; exit 75; fi
tree() { local p; for p in $(pgrep -P "$1"); do tree "$p"; done; echo "$1"; }
"$@" & job=$!; bad=0; top=$s; low=$f
trap 'kill $(tree $job) 2>/dev/null' INT TERM
while kill -0 $job 2>/dev/null; do
  sleep 1; s=$(swap); f=$(free); [ "$s" -gt "$top" ] && top=$s; [ "$f" -lt "$low" ] && low=$f
  if [ "$s" -gt "$SW" ] || [ "$f" -lt "$FR" ]; then bad=$((bad+1)); else bad=0; fi
  [ $bad -ge 2 ] && { echo "guarded: ended (swap $s MB, $f % free)" >&2; t=$(tree $job); kill $t 2>/dev/null; sleep 4; kill -9 $t 2>/dev/null; break; }
done
wait $job; code=$?; echo "guarded: exit $code, most swap $top MB, least free $low %" >&2; exit $code
