#!/usr/bin/env bash
# The quick checks before a push (about a minute): what most often turned main red.
#   bash tools/check.sh            what changed against origin/main
#   bash tools/check.sh --all      everything these checks know, whatever changed
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

base=origin/main
git rev-parse -q --verify "$base" >/dev/null || base=HEAD~1
changed="$( { git diff --name-only "$base"...HEAD; git diff --name-only HEAD; git ls-files --others --exclude-standard; } | sort -u)"
all=0; [ "${1:-}" = "--all" ] && all=1
touched() { [ "$all" = 1 ] || grep -qE "$1" <<<"$changed"; }
step() { printf '\n== %s\n' "$1"; }
has_modules() { [ -d "$1/node_modules" ] || { echo "пропущено: нет $1/node_modules (npm ci)"; return 1; }; }

if touched '^src/core-backend/' && has_modules src/core-backend; then
  step 'backend: types'
  (cd src/core-backend && npm run -s typecheck)
  # the two tests that a new route or a new error text breaks, and the tests that changed
  step 'backend: error catalogue, route guards and the changed tests'
  tests="test/errors.test.ts test/route-authz.test.ts"
  for f in $(grep -E '^src/core-backend/test/.*\.test\.ts$' <<<"$changed" || true); do
    f="${f#src/core-backend/}"; [ -f "src/core-backend/$f" ] && tests="$tests $f"
  done
  # shellcheck disable=SC2086
  (cd src/core-backend && node --import tsx --test --test-concurrency=2 $(printf '%s\n' $tests | sort -u))
fi

if touched '^src/core-frontend/' && has_modules src/core-frontend; then
  step 'frontend: types'
  (cd src/core-frontend && npm run -s typecheck)
  step 'frontend: lint'
  (cd src/core-frontend && npm run -s lint:ratchet)
  step 'frontend: the tests related to the change'
  if [ "$all" = 1 ]; then (cd src/core-frontend && npx vitest run)
  else (cd src/core-frontend && npx vitest run --changed "$base" --passWithNoTests); fi
fi

if touched '^src/core-bot/' && has_modules src/core-bot; then
  step 'bot: types and tests'
  (cd src/core-bot && npm run -s typecheck && npm test)
fi

printf '\nПроверки пройдены.\n'
