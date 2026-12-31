#!/bin/bash
# second_mac.sh <root> <patch name> "<ix:iz;...>": one import on a second Mac, its signs and doors, and the pack that carries it
# home (carry_area.py). Everything stands in <root>, nothing outside it is written:
#   UE_5.8/   Kerbside/ (the project; Content with its links followed)   tree/   areas/in-<name>/   areas/doors-<name>/   packs/   (Xcode.app/)
# One at a time. An import that does not end well leaves the project as it was (a clone of the content, which costs no room).
set -u; ROOT="$(cd "$1" && pwd)" || exit 1; N="$2"; TI="$3"
P="$ROOT/Kerbside"; T="$ROOT/tree"; IN="$ROOT/areas/in-$N"; DOORS="$ROOT/areas/doors-$N"; OUT="$ROOT/packs"; C="$P/Content"; WAS="$ROOT/content-before-$N"
CMD="$ROOT/UE_5.8/Engine/Binaries/Mac/UnrealEditor-Cmd"; CARRY="$T/tools/unreal/carry_area.py"; mkdir -p "$OUT"
# (Unreal brings a Python; the one of a Mac without developer tools is only a question on the screen.)
PY="$ROOT/UE_5.8/Engine/Binaries/ThirdParty/Python3/Mac/bin/python3"; [ -x "$PY" ] || PY=/usr/bin/python3
# (Unreal takes its shader compiler from Xcode: the one in <root>, else the Mac's own.)
[ -d "$ROOT/Xcode.app" ] && export DEVELOPER_DIR="$ROOT/Xcode.app/Contents/Developer"
say() { echo "$(date +%H:%M) $N $*"; }
# (The leaves' pictures: Unreal's Python cannot paint them. foliage_setup.py <P>/Saved/KerbsideFoliage does, or is run elsewhere and brought.)
for f in "$P/Saved/KerbsideFoliage/textures/T_White.png" "$CMD" "$P/Kerbside.uproject" "$P/Plugins/KerbsideWorld/Binaries/Mac/libUnrealEditor-KerbsideWorld.dylib" "$IN/manifest.json" "$CARRY"; do [ -s "$f" ] || { say "missing: $f"; exit 1; }; done
[ -e "$OUT/$N.tar" ] && { say "packed already"; exit 0; }
pgrep -x "UnrealEditor|UnrealEditor-Cmd" > /dev/null && { say "Unreal runs"; exit 1; }
[ "$(df -m "$ROOT" | awk 'NR==2{print $4}')" -gt 15000 ] || { say "less than 15 GB free"; exit 1; }
[ -e "$WAS" ] && { say "$WAS is still there: an import broke off; put it back first"; exit 1; }
[ -s "$OUT/base.json" ] || "$PY" "$CARRY" state "$C" "$OUT/base.json" || exit 1
"$PY" "$CARRY" state "$C" "$OUT/before-$N.json" || exit 1
# (Again: the record takes a minute, and somebody started one in it. 30 December.)
pgrep -x "UnrealEditor|UnrealEditor-Cmd" > /dev/null && { say "Unreal runs"; exit 1; }
cp -Rpc "$C" "$WAS" || { say "no clone of the content"; rm -rf "$WAS"; exit 1; }
# Unreal, kept awake, and ended before the Mac runs out of memory: the one started here and no other (memory_guard.sh's rule).
unreal() {
  # (Its caches and settings in <root>: another Unreal of the owner's shares the usual places, and the cache's own service, Zen,
  # is one for all of them. So no Zen here, plain files, a home of its own, and no trace service: it writes to ~/UnrealEngine.)
  mkdir -p "$ROOT/ddc" "$ROOT/home"
  CFFIXED_USER_HOME="$ROOT/home" "$CMD" "$P/Kerbside.uproject" -run=pythonscript "$@" -notraceserver -ddc=InstalledNoZenLocalFallback "-LocalDataCachePath=$ROOT/ddc" & local u=$! bad=0 swap free
  caffeinate -ims -w $u & 
  while kill -0 $u 2> /dev/null; do
    sleep "${KERBSIDE_LOOK_S:-5}"
    swap=$(sysctl -n vm.swapusage | sed -E 's/.*used = ([0-9]+)\..*/\1/'); free=$(memory_pressure -Q | tail -1 | grep -oE '[0-9]+')
    if [ "${swap:-0}" -gt "${KERBSIDE_SWAP_MB:-9500}" ] || [ "${free:-100}" -lt 5 ]; then bad=$((bad+1)); else bad=0; fi
    [ $bad -ge 2 ] && { echo "KERBSIDE GUARD: swap $swap MB, $free % free: Unreal ended"; kill $u; sleep 12; kill -9 $u 2> /dev/null; break; }
  done
  wait $u
}
back() { say "$1: the content is put back (the failed one is in content-failed-$N)"; rm -rf "$ROOT/content-failed-$N"; mv "$C" "$ROOT/content-failed-$N" && mv "$WAS" "$C"; exit 1; }
export KERBSIDE_IMPORT_PHASE=tiles KERBSIDE_WORLD_REVISION=r1223d KERBSIDE_KEEP_DEFAULT_MAP=1 KERBSIDE_TILES="$TI" KERBSIDE_TILE_MANIFEST="$IN/manifest.json"
KERBSIDE_EXPORTED_PAGE="$("$PY" -c "import json,sys;print(json.load(open(sys.argv[1]))['renderer_sha256'])" "$IN/manifest.json")"; export KERBSIDE_EXPORTED_PAGE
# (One start a square: an import gives its memory back only when Unreal ends. 30 December: three squares in one, over 10 GB of swap.)
: > "$OUT/$N-in.log"; ONE="$ROOT/areas/one-$N"; IFS=';' read -ra EACH <<< "$TI"
for t in "${EACH[@]}"; do
  "$PY" "$T/tools/unreal/one_tile.py" "$IN" "$t" "$ONE" > /dev/null || back "$t could not be taken alone"
  export KERBSIDE_TILES="$t" KERBSIDE_TILE_MANIFEST="$ONE/manifest.json"; say "import $t"
  unreal -script="$T/tools/unreal/setup_world.py" -unattended -AllowCommandletRendering -nosplash > "$OUT/$N-one.log" 2>&1
  cat "$OUT/$N-one.log" >> "$OUT/$N-in.log"; grep -a "KERBSIDE GUARD" "$OUT/$N-one.log"
  grep -qa "KERBSIDE PATCHED" "$OUT/$N-one.log" || back "the import of $t did not end"
done
rm -rf "$ONE" "$OUT/$N-one.log"; export KERBSIDE_TILES="$TI" KERBSIDE_TILE_MANIFEST="$IN/manifest.json"
grep -aE "KERBSIDE PATCH(ED)? " "$OUT/$N-in.log" | sed 's/.*KERBSIDE/KERBSIDE/' | sort -u | cut -c1-200
if ls "$DOORS"/tile_*.json > /dev/null 2>&1; then
  say "signs and doors"; D=""
  IFS=';' read -ra ALL <<< "$TI"; for t in "${ALL[@]}"; do [ -f "$DOORS/tile_${t%%:*}_${t##*:}.json" ] && D="$D${D:+;}$t"; done
  KERBSIDE_LEVEL=/Game/KerbsideRuntime/Maps/City_r1223d KERBSIDE_TILES="$D" KERBSIDE_STANDS="$DOORS" unreal -script="$T/tools/unreal/room_solids_setup.py" -unattended -nosplash "-abslog=$OUT/$N-solids.log" > /dev/null 2>&1
  grep -aq "KERBSIDE STANDS {" "$OUT/$N-solids.log" || back "signs and doors did not end"
fi
"$PY" "$CARRY" pack "$C" "$OUT/before-$N.json" "$N" "$OUT/$N.tar" --base "$OUT/base.json" --commit "$(cat "$T/COMMIT" 2>/dev/null)" || back "not packed"
rm -rf "$WAS"; say "ready: $OUT/$N.tar"
