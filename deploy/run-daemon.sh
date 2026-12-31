#!/bin/sh
set -eu

REPO_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)

ENV_FILE=${REEMOAT_ENV_FILE:-$HOME/.reemoat/daemon.env}
if [ ! -f "$ENV_FILE" ]; then
  echo "no environment file at $ENV_FILE" >&2
  echo "  run: $REPO_ROOT/deploy/install.sh daemon" >&2
  exit 2
fi

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

cd "$REPO_ROOT"

UV_THREADPOOL_SIZE=${UV_THREADPOOL_SIZE:-64}
export UV_THREADPOOL_SIZE

exec "$REPO_ROOT/node_modules/.bin/tsx" scripts/daemon.ts
