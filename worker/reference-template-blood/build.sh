#!/bin/sh
# Rebuild the checked-in browser analysis artifact using audited local tools.
# Does not download or install tools. Requires Blood 0.0.30, LLVM clang + wasm-ld >=16.
set -eu
cd "$(dirname "$0")"
BLOOD_BIN=${BLOOD_BIN:-blood}
case "$("$BLOOD_BIN" --version)" in "blood 0.0.30 "*) ;; *) echo "Expected Blood 0.0.30" >&2; exit 1 ;; esac
export BLOOD_JOBS=${BLOOD_JOBS:-1}
"$BLOOD_BIN" check
"$BLOOD_BIN" test --engine vm
"$BLOOD_BIN" lint
"$BLOOD_BIN" build reference_template --target wasm32-unknown-unknown --emit cdylib -o ../../public/reference-template-blood-v0.0.30.wasm
sha256sum ../../public/reference-template-blood-v0.0.30.wasm
