#!/usr/bin/env bash
# This file is a part of Julia. License is MIT: https://julialang.org/license
#
# Runs browser checks in a headless browser and supervises its processes; the
# list of checks is test/areas/web.mjs.
#
#   run-web-checks.sh --case CASE WHERE [N] [serve.mjs options...]
#   run-web-checks.sh --page NAME [serve.mjs options...] PAGE
#   run-web-checks.sh --interrupted INT|TERM
#
# --case runs cases/CASE.json (FILE.VARIANT: a variant of cases/FILE.json) N times
# (default 1) in WHERE (worker or page) and
# reports each run's status, for example
#   run-web-checks.sh --case e-1plus1 worker 10
# CASE32 and CASE64 run CASE at that memory width. Besides the cases:
#   --case persist worker   reload, crash and offline Pkg in a kept profile
#   --case persist-reload worker   write and verify after reopening, in a kept profile
#   --case persist-store worker   filesystem only, no Julia installation
#   --case packaged-store worker  delayed metadata, split-image digest relay, file views
# A run's log is $WORK/case-CASE-WHERE-I.log and its output $WORK/case-CASE-WHERE-I.out.
# --page serves PAGE (paths under /h are this repository, under /t test/web) with a
# fresh profile; its log is $WORK/NAME.log. --interrupted ends a running --case hang
# the way a terminal (INT, to its process group) or a supervisor (TERM) does, and
# checks it exits 130 or 143 with none of its browser's processes left.
#
# Environment:
#   BROWSER    browser executable (Chromium, or Firefox if its name says so)
#   NODE       Node 24 (runs the local server only)
#   RUN        prefix for every server run (for example a resource limiter)
#   WORK       scratch directory (profiles, outputs)
#   INSTALL    an installed wasm64 Julia: bin/julia.wasm and share/julia
#   INSTALLED_WEB_HOST   set to 1 to serve the host modules from INSTALL/share/wasi-host
#   BUNDLE     optional reusable tar of INSTALL's share/julia (made if missing)
#   JIT_INSTALL  optional compiler command and standard libraries, in the same layout
#   JIT_BUNDLE   optional reusable tar for JIT_INSTALL
#   LOOP64     the directory holding julia.wasm that ../loop-poll/check.sh links
#              at wasm64 (its OUT/wasm64-O2-register)
#   FIXTURES32, FIXTURES64  directories of fixture modules (test/fixtures.mk) of
#              that width, served at /fixtures32 and /fixtures64
#
# Every server runs as a child this script waits for, records its browser's
# process group in $WORK/pids, and must leave none of the browser's
# processes behind. SIGINT or SIGTERM to this script ends the running server
# (which ends its browser), kills whatever is left in every recorded group,
# and exits 130 or 143.

set -u
here=$(cd "$(dirname "$0")" && pwd)
one= page= interrupted=
case ${1:-} in
  --case) one=$2; one_where=$3; shift 3
    one_n=1; if [[ "${1:-}" =~ ^[0-9]+$ ]]; then one_n=$1; shift; fi ;;
  --page) page=$2; shift 2 ;;
  --interrupted) interrupted=$2; shift 2 ;;
  *) sed -n '7,9s/^# *//p' "$0" >&2; exit 2 ;;
esac
if [[ -z ${BROWSER:-} ]] || ! type -P -- "$BROWSER" >/dev/null || [[ -d $BROWSER ]]; then
  echo 'SKIP: web checks require an executable BROWSER'
  exit 0
fi
case $one in
  ''|hang) ;;
  jit-install|jit-install-csp|jit-install-throw)
    if [[ -z ${JIT_INSTALL:-} || ! -f $JIT_INSTALL/bin/julia.wasm ]]; then
      printf '%s: requires $JIT_INSTALL/bin/julia.wasm\n' "$one" >&2
      exit 2
    fi
    ;;
  spin-compiled64|stack-canary64) : "${LOOP64:?}" ;;
  fatal-stack-task) : "${FIXTURES64:?}" ;;
esac
: "${NODE:?set NODE}" "${WORK:?set WORK}"
RUN=${RUN:-}
mkdir -p "$WORK/profiles" "$WORK/pids"
WORK=$(realpath "$WORK") || exit 2
inputs=()
host_maps=(--map=h=../..)
if [[ ${INSTALLED_WEB_HOST:-0} == 1 ]]; then
  host=$(realpath "${INSTALL:?}/share/wasi-host") || exit 2
  host_maps=(--map=h/test/web=. --map=h="$host")
fi
if [[ -n ${INSTALL:-} && -n $one && $one != persist-store && $one != packaged-store && $one != hang && $one != spin-compiled64 && $one != stack-canary64 &&
      $one != fatal-stack-task && $one != jit-install* ]]; then
  if [[ -z ${BUNDLE:-} || ! -f $BUNDLE ]]; then
    BUNDLE=${BUNDLE:-"$WORK/julia-share.tar"}
    tar --format=gnu --owner=0 --group=0 -cf "$BUNDLE" -C "$INSTALL" share/julia || exit 2
  fi
  inputs+=(--map=bin-cached="$(realpath "$INSTALL/bin")" --file=/b/julia-share.tar="$(realpath "$BUNDLE")")
fi
if [[ -n ${JIT_INSTALL:-} && $one == jit-install* ]]; then
  if [[ -z ${JIT_BUNDLE:-} || ! -f $JIT_BUNDLE ]]; then
    JIT_BUNDLE=${JIT_BUNDLE:-"$WORK/jit-share.tar"}
    tar --dereference --format=gnu --owner=0 --group=0 -cf "$JIT_BUNDLE" -C "$JIT_INSTALL" share/julia || exit 2
  fi
  inputs+=(--map=jit-cached="$(realpath "$JIT_INSTALL/bin")" --file=/b/jit-share.tar="$(realpath "$JIT_BUNDLE")")
fi
if [[ -n ${LOOP64:-} ]]; then inputs+=(--map=loop64="$(realpath "$LOOP64")"); fi
if [[ -n ${FIXTURES32:-} ]]; then inputs+=(--map=fixtures32="$(realpath "$FIXTURES32")"); fi
if [[ -n ${FIXTURES64:-} ]]; then inputs+=(--map=fixtures64="$(realpath "$FIXTURES64")"); fi

failures=()
fail() { failures+=("$1"); echo "FAIL: $1"; }

live_in_group() {
  local pids
  pids=$(pgrep -d , -g "$1") || return 0
  ps -o stat= -p "$pids" | awk 'NF && $1 !~ /^Z/'
}

# Live processes left in the browser groups recorded under $1 (default $WORK).
left_in() {
  local f g n=0
  for f in "${1:-$WORK}"/pids/*; do
    [ -f "$f" ] || continue
    g=$(cat "$f")
    n=$((n + $(live_in_group "$g" | wc -l)))
  done
  echo $n
}
reap_all() {
  local f
  for f in "${1:-$WORK}"/pids/*; do [ -f "$f" ] && kill -KILL -- "-$(cat "$f")" 2> /dev/null; done
  return 0
}
current=
nested=
starting=0
pending_signal=()
on_signal() {
  # A child must be recorded before its parent starts cleanup.
  if [ "$starting" -eq 1 ]; then
    pending_signal=("$@")
    return
  fi
  trap '' INT TERM
  echo "run-web-checks: $1: ending the running check"
  if [ -n "$current" ]; then
    kill -TERM "$current" 2> /dev/null
    wait "$current"
  fi
  reap_all
  if [ -n "$nested" ]; then reap_all "$nested"; fi
  sleep 0.5
  local left
  left=$(left_in)
  if [ -n "$nested" ]; then left=$((left + $(left_in "$nested"))); fi
  echo "run-web-checks: browser processes left: $left"
  exit "$2"
}
trap 'on_signal SIGINT 130' INT
trap 'on_signal SIGTERM 143' TERM

track_check() {
  current=$1
  starting=0
  if [ "${#pending_signal[@]}" -ne 0 ]; then on_signal "${pending_signal[@]}"; fi
}

# server NAME [serve.mjs options...] PAGE: runs serve.mjs with a fresh
# profile; log in $WORK/NAME.log; returns its status, or 126 when processes
# of the browser's tree outlive it.
server() {
  local n=$1; shift
  local profile=${shared_profile:-$WORK/profiles/$n}
  if [[ -z ${shared_profile:-} ]]; then rm -rf "$profile" "$profile.browser.log"; fi
  rm -f "$WORK/pids/$n"
  starting=1
  (cd "$here" && exec $RUN "$NODE" serve.mjs --browser="$BROWSER" --profile="$profile" \
    --pidfile="$WORK/pids/$n" "$@") > "$WORK/$n.log" 2>&1 &
  track_check "$!"
  wait "$current"
  local rc=$?
  current=
  if [[ -z ${shared_profile:-} ]]; then rm -rf "$profile"; fi
  if [ -f "$WORK/pids/$n" ] && [ -n "$(live_in_group "$(cat "$WORK/pids/$n")")" ]; then
    fail "$n: browser processes outlived the server"
    kill -KILL -- "-$(cat "$WORK/pids/$n")" 2> /dev/null
    return 126
  fi
  return $rc
}

# serve NAME CASE WHERE [options...]: runs the case; output in $WORK/NAME.out.
serve() {
  local n=$1 c=$2 where=$3; shift 3
  local rc
  if [[ $c == hang ]]; then
    server "$n" --map=h=../.. --timeout=900 "$@" /h/test/web/hang.html
    rc=$?
  else
    # NAME32 and NAME64 run cases/NAME.json at that width; FILE.VARIANT runs a variant of
    # cases/FILE.json.
    local width=64 variant=
    if [[ ! -f $here/cases/$c.json && $c =~ ^(.*)(32|64)$ && -f $here/cases/${BASH_REMATCH[1]%%.*}.json ]]; then
      c=${BASH_REMATCH[1]} width=${BASH_REMATCH[2]}
    fi
    if [[ ! -f $here/cases/$c.json && $c == *.* && -f $here/cases/${c%%.*}.json ]]; then
      variant=${c#*.} c=${c%%.*}
    fi
    server "$n" "${host_maps[@]}" "${inputs[@]}" --out="$WORK/$n.out" \
      --file=/base/boot.jl=${JULIA_SOURCE:?}/base/boot.jl \
      --file=/base/optimized_generics.jl=${JULIA_SOURCE:?}/base/optimized_generics.jl \
      --timeout=900 --query="case=/h/test/web/cases/$c.json&where=$where&width=$width${variant:+&variant=$variant}" "$@" /h/test/web/run.html
    rc=$?
  fi
  if [[ $rc -eq 0 && $c == jit-install-csp ]] &&
      ! grep -qF 'CSP refused the generated WebAssembly module' "$WORK/profiles/$n.browser.log"; then
    echo 'FAILED: expected a wasm-eval CSP violation' >> "$WORK/$n.log"
    rc=1
  fi
  grep -E 'started in|first byte|done:|FAILED|failed|error|exited|left' "$WORK/$n.log" | sed "s/^/  $n: /"
  return $rc
}
# The services case's results, from $WORK/$1.out.
check_services() {
  local bad=0
  for k in 'SERVICE connect("127.0.0.1", 80): throws IOError: connect: connection refused (ECONNREFUSED)' \
    'SERVICE connect("192.0.2.1", 80): throws IOError: connect: network is unreachable (ENETUNREACH)' \
    'SERVICE loopback echo: returns "ping!"' 'SERVICE listen(8080): returns "listened"' \
    'SERVICE run(`true`): throws IOError: could not spawn `true`: function not implemented (ENOSYS)' \
    'SERVICE getaddrinfo("example.org"): throws DNSError: example.org, permanent failure (EAI_FAIL)' \
    'SERVICE getaddrinfo("12345::1"): throws DNSError: 12345::1, permanent failure (EAI_FAIL)' \
    'SERVICE getaddrinfo("256.1.1.1"): throws DNSError: 256.1.1.1, permanent failure (EAI_FAIL)' \
    'SERVICE getaddrinfo("1::2::3"): throws DNSError: 1::2::3, permanent failure (EAI_FAIL)' \
    'SERVICE getaddrinfo("::ffff:1.2.3.4"): returns ip"::ffff:102:304"' \
    'SERVICE chmod/stat round trip: returns "600"' 'SERVICES DONE'; do
    grep -qxF "$k" "$WORK/$1.out" || { fail "services: $k"; bad=1; }
  done
  return $bad
}

persistent_cases() {
  local where=$1
  shift
  local shared_profile
  shared_profile=$(mktemp -d "$WORK/profiles/persist.XXXXXXXX") || return 1
  local common=(--keep-profile --fresh-tab --port="$((20000 + RANDOM))" "$@")
  local rc=0
  if [[ $one == persist-store ]]; then
    server store-write --map=h=../.. "${common[@]}" --out="$WORK/store.json" \
      --query="where=$where&step=write" /h/test/web/idbfs-check.html &&
    server store-verify --map=h=../.. "${common[@]}" --file=/snap="$WORK/store.json" \
      --query="where=$where&step=verify&expected=/snap" /h/test/web/idbfs-check.html &&
    server store-client --map=h=../.. "${common[@]}" --query="where=page&step=client" /h/test/web/idbfs-check.html || rc=$?
  else
    local c cases=(write verify)
    if [[ $one != persist-reload ]]; then
      cases+=(crash-write crash-verify pkg-add pkg-use pkg-quota pkg-retry)
    fi
    for c in "${cases[@]}"; do
      serve "persist-$c" "persist-$c" "$where" "${common[@]}" --file=/expected.txt="$WORK/persist-write.out" ||
        { rc=$?; break; }
    done
    if [[ $rc == 0 && $one != persist-reload ]]; then
      grep -q 'WebPackage v0.1.0' "$WORK/persist-pkg-use.out" || rc=1
    fi
  fi
  rm -rf "$shared_profile"
  return "$rc"
}

packaged_store_cases() {
  local common=(--map=h=../.. --handler=packaged-store-server.mjs --timeout=45)
  local page=/h/test/web/packaged-store.html
  local query=relay
  if [[ ${BROWSER##*/} == *firefox* ]]; then query+='&force-digest'; fi
  server packaged-delay "${common[@]}" "$@" "$page" &&
    server packaged-relay "${common[@]}" --query="$query" "$@" "$page" &&
    server packaged-adjacent "${common[@]}" --query=views=adjacent "$@" "$page" &&
    server packaged-overlapping "${common[@]}" --query=views=overlapping "$@" "$page"
}

if [ -n "$one" ]; then
  passed=0
  for i in $(seq "$one_n"); do
    if [[ $one == persist || $one == persist-reload || $one == persist-store ]]; then
      persistent_cases "$one_where" "$@"
    elif [[ $one == packaged-store ]]; then
      packaged_store_cases "$@"
    else
      serve "case-$one-$one_where-$i" "$one" "$one_where" "$@"
    fi
    rc=$?
    if [ $rc -eq 0 ] && [ "$one" = services ]; then check_services "case-$one-$one_where-$i" || rc=1; fi
    echo "run $i of $one_n: status $rc"
    [ $rc -eq 0 ] && passed=$((passed + 1))
  done
  echo "$passed of $one_n passed"
  [ "$passed" -eq "$one_n" ]
  exit
fi

if [ -n "$page" ]; then
  server "$page" "$@"
  rc=$?
  grep -E 'started in|done:|FAILED|failed|error|exited|left' "$WORK/$page.log" | sed "s/^/  $page: /"
  exit $rc
fi

# A run interrupted the way a terminal does (SIGINT to its process group)
# or the way a supervisor does (SIGTERM to the runner).
sig=$interrupted
[[ $sig == INT || $sig == TERM ]] || { echo "--interrupted INT or TERM" >&2; exit 2; }
nested=$WORK/interrupted-$sig
rm -rf "$nested"
set -m
starting=1
WORK=$nested "$0" --case hang worker > "$WORK/interrupted-$sig.log" 2>&1 &
track_check "$!"
set +m
g=
for i in $(seq 150); do
  g=$(cat "$nested"/pids/* 2> /dev/null)
  [ -n "$g" ] && [ "$(pgrep -g "$g" | wc -l)" -ge 3 ] && break
  sleep 0.2
done
had=0; [ -n "$g" ] && had=$(pgrep -g "$g" | wc -l)
sleep 1
if [ $sig = INT ]; then kill -INT -- "-$current"; else kill -TERM "$current"; fi
wait "$current"
rc=$?
current=
sleep 0.5
left=$(left_in "$nested")
nested=
echo "runner interrupted by SIG$sig: status $rc; its browser had $had processes, $left left"
[ "$had" -ge 3 ] || fail "the browser did not start"
[ "$left" -eq 0 ] || fail "$left browser processes left"
[ $rc -eq "$([ $sig = INT ] && echo 130 || echo 143)" ] || fail "status $rc"
[ ${#failures[@]} -eq 0 ]
