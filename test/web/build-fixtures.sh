#!/usr/bin/env bash
# This file is a part of Julia. License is MIT: https://julialang.org/license

set -euo pipefail
if [[ $# != 4 || ( $1 != 32 && $1 != 64 ) ]]; then
    echo "usage: $0 32|64 RUNTIME_BUILD STAGE OUTPUT" >&2
    exit 2
fi
: "${NODE:?}"
stage=$(realpath -m "$3")
dest=$(realpath -m "$4")
fixtures=(gc-ceiling signal-watch)
if [[ $1 == 64 ]]; then
    fixtures+=(web-file-mapping uv-fs-event web-signals web-fatal-stack-task)
fi
make -j4 -C "$2/cli" "${fixtures[@]/#/wasm-fixture-}" WASI_FIXTURE_ARCH="wasm$1" \
    WASI_FIXTURE_DIR="$stage" WASI_NODE="$NODE"
mkdir -p "$dest"
if [[ $stage != "$dest" ]]; then
    for f in "${fixtures[@]}"; do install -m 644 "$stage/$f.wasm" "$dest/"; done
fi
