#!/usr/bin/env bash
# This file is a part of Julia. License is MIT: https://julialang.org/license

set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
builder=$here/../../pkgimage-builder
prefix=$(realpath "${1:?compiler-enabled prefix}")
build=$(realpath "${2:?matching build}")
out=$(realpath -m "${3:?fresh directory}")
: "${NODE:?set NODE to Node 24}" "${BROWSER:?set BROWSER to Chromium}"
. "$here/../lib/offline.sh"
ulimit -S -s 24576
mkdir -m 700 "$out"
"$NODE" "$builder/prepare.mjs" "$prefix" "$build" "$out"
"$NODE" "$builder/cli.mjs" catalog "$prefix" "$out/release.json" "$out/workers" > "$out/catalog.json"
tar --dereference --format=gnu --owner=0 --group=0 -cf "$out/stdlib.tar" -C "$prefix" share/julia/stdlib
"$NODE" "$here/check.mjs" "$prefix" "$out" "${4:-}"
