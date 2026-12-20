#!/bin/sh
set -eu

cd "$(git rev-parse --show-toplevel)"
base=08190e956a89c7e1f664a9cd76f246a536837bb2
out="$PWD/.artifacts/issue-history/$(date -u +%F)"
mkdir -p "$out"
snapshot=$(mktemp "$out/preview.XXXXXXXX")
export COMPOSE_PROJECT_NAME="plane-history-$$"
trap 'rm -f "$snapshot"; docker compose -f docker-compose-test.yml down -v' EXIT

git show "$base:apps/api/plane/app/views/issue/activity.py" > "$snapshot"
docker compose -f docker-compose-test.yml run --rm -T --build \
    -v "$snapshot:/preview_activity.py:ro" \
    -v "$PWD/docs/issue-history:/evidence:ro" \
    api-tests python -m pytest -c /code/pytest.ini \
    -qs --tb=short /evidence/benchmark.py /evidence/parity.py /evidence/live.py "$@"
