#!/bin/bash
set -eu
parent="$(cd "$(dirname "$0")"/.. && pwd)"
cd "$parent"
mkdir -p .cache/logs vendor/bin vendor/wasm
export CARGO_BUILD_JOBS=3
for suite in FigSmith Pixelogy; do
  lower=$(printf %s "$suite" | tr A-Z a-z)
  echo "Building $suite"
  (
    cd "reference/$lower"
    flags="--remap-path-prefix=$HOME/.cargo=/cargo --remap-path-prefix=$PWD=/$lower"
    if [ "$suite" = Pixelogy ]; then flags="$flags -C target-feature=+simd128"; fi
    target="$parent/.cache/rust/$lower"
    RUSTFLAGS="$flags" cargo build --target-dir "$target" --release --target wasm32-unknown-unknown --locked -p "$lower-wasm"
  ) >".cache/logs/$suite-rust.log" 2>&1 || { tail -n 16 ".cache/logs/$suite-rust.log"; exit 1; }
done
bash scripts/bond.sh
if ! test -x vendor/bin/wasm-bindgen && ! command -v wasm-bindgen >/dev/null; then
  cargo install --locked --root "$parent/vendor" wasm-bindgen-cli --version 0.2.130
fi
bindgen="$parent/vendor/bin/wasm-bindgen"
if [ ! -x "$bindgen" ]; then bindgen=wasm-bindgen; fi
for tool in figsmith pixelogy; do
  "$bindgen" --target web --out-dir "$parent/vendor/wasm" \
    "$parent/.cache/rust/$tool/wasm32-unknown-unknown/release/${tool}_wasm.wasm"
done
