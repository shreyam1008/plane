#!/bin/sh
set -eu
dir="$(cd "$(dirname "$0")" && pwd)"
[ ! -e "$dir/node_modules" ] && [ ! -L "$dir/node_modules" ] || exit 2
ln -s "$PWD/apps/web/node_modules" "$dir/node_modules"
trap 'unlink "$dir/node_modules"' EXIT
tsx=packages/i18n/node_modules/.bin/tsx
if [ "${1:-}" = "baseline" ]; then
  "$tsx" --tsconfig apps/web/tsconfig.json --import "$dir/base.mjs" --test "$dir/project-page.store.test.ts"
else
  "$tsx" --tsconfig apps/web/tsconfig.json --test "$dir/project-page.store.test.ts"
fi
