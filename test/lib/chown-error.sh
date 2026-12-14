# This file is a part of Julia. License is MIT: https://julialang.org/license
# Prints the error the host gives a guest's chown to root here, EPERM or EINVAL, as uv-modes
# expects it in TEST_ROOT_CHOWN_ERROR. Needs NODE and TEST_GID.

root_chown_error() {
  local gid=0 error
  # Guest group zero maps to host 65534 when the process group is zero.
  if [[ $TEST_GID == 0 ]]; then gid=65534; fi
  if [[ -r /proc/self/uid_map && -r /proc/self/gid_map ]] &&
    error=$(awk -v gid="$gid" '
      FILENAME == ARGV[1] && $1 == 0 && $3 > 0 { uid_mapped = 1 }
      FILENAME == ARGV[2] && $1 <= gid && gid - $1 < $3 { gid_mapped = 1 }
      END { print uid_mapped && gid_mapped ? "EPERM" : "EINVAL" }
    ' /proc/self/uid_map /proc/self/gid_map); then
    printf '%s\n' "$error"
  elif [[ $OSTYPE == linux* && $(id -u) != 0 ]]; then
    local probe status=0
    probe=$(mktemp .chown-probe.XXXXXXXX) || return 1
    "$NODE" - "$probe" "$gid" <<'JS' || status=$?
const { chownSync } = require('node:fs');
try {
  chownSync(process.argv[2], 0, Number(process.argv[3]));
  throw new Error('host chown to root unexpectedly succeeded');
} catch (error) {
  if (error.code !== 'EPERM' && error.code !== 'EINVAL') throw error;
  console.log(error.code);
}
JS
    rm -- "$probe" || return 1
    return "$status"
  else
    printf '%s\n' EPERM
  fi
}
