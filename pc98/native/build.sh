#!/bin/bash
# Builds the WebAssembly modules. Needs git, cmake, ninja and emscripten (emsdk 3.1.61) in PATH.
# usage: native/build.sh [work directory]
set -e
here="$(cd "$(dirname "$0")" && pwd)"
work="${1:-$here/../work}"; mkdir -p "$work"; work="$(cd "$work" && pwd)"
fetch() { # directory, repository, commit, patch
  [ -d "$work/$1" ] && return
  git clone -q -c core.autocrlf=false "$2" "$work/$1"
  git -C "$work/$1" checkout -q "$3"
  if [ -n "$4" ]; then git -C "$work/$1" apply "$here/patches/$4"; fi
}
fetch np2-wasm https://github.com/irori/np2-wasm 563082adc69ef883a04a50f936538745502c6fa7 np2.patch
fetch np2kai https://github.com/AZO234/NP2kai 5939e0c6d5985c4c08fc70f289a83290e5d3e6f7 np2kai.patch
fetch munt https://github.com/munt/munt f5b968c4faf180c7e687346a4e0ad426eee5f2af
fetch nuked-sc55 https://github.com/jcmoyer/Nuked-SC55 786a47b42311baa62a2dbd1631dfdcfb9920e1f8
emcmake cmake -GNinja -DCMAKE_BUILD_TYPE=Release -S "$here" -B "$work/out" \
  -DNP2="$work/np2-wasm/src" -DKAI="$work/np2kai" -DMUNT="$work/munt/mt32emu/src" -DSC55="$work/nuked-sc55/src/backend"
ninja -C "$work/out"
mkdir -p "$here/../wasm"
for m in np2 np2kai np21kai mt32 sc55; do cp "$work/out/$m.js" "$work/out/$m.wasm" "$here/../wasm/"; done
