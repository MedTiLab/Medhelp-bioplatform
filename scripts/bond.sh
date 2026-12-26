#!/bin/bash
set -eu
cd "$(dirname "$0")"/..
export RUSTUP_HOME="$PWD/vendor/rustup"
export RUSTUP_TOOLCHAIN=1.96.0
export CARGO_BUILD_JOBS=3
if ! rustup run 1.96.0 rustc --version >/dev/null 2>&1; then
  rustup toolchain install 1.96.0 --profile minimal --target wasm32-unknown-unknown --no-self-update 
fi
target="$PWD/.cache/rust/bondsmith"
engines="$PWD/vendor/wasm"
mkdir -p "$engines"
cd reference/bondsmith
RUSTFLAGS="--remap-path-prefix=$HOME/.cargo=/cargo --remap-path-prefix=$PWD=/bondsmith --remap-path-prefix=$RUSTUP_HOME=/rustup" cargo build --release --target wasm32-unknown-unknown --locked --manifest-path crates/bondsmith-wasm/Cargo.toml --target-dir "$target"
cp "$target/wasm32-unknown-unknown/release/bondsmith_wasm.wasm" "$engines/"
