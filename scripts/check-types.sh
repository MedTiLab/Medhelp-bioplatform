#!/bin/bash
set -eu
cd "$(dirname "$0")"/..
mkdir -p .cache/logs
failed=0
for config in app/tsconfig.json $(node -e 'for (const id of Object.keys(require("./app/shared/installed.json"))) console.log("app/"+id+"/tsconfig.json")'); do
  test -f "$config" || continue
  name=$(basename "$(dirname "$config")")
  log=".cache/logs/ts-$name.log"
  if node vendor/packages/sigcurve/node_modules/typescript/bin/tsc -p "$config" --noEmit >"$log" 2>&1; then
    echo "$name 通过"
  else
    head -5 "$log"; failed=1
  fi
done
exit "$failed"
