#!/bin/sh
# The runner's half of a team server update over ssh; the first `deploy/team.sh up` stays the operator's, by hand.
set -eu

SSH=${SSH:-ssh}
GH=${GH:-gh}
SSH_DIR=${SSH_DIR:-$HOME/.ssh}

TEAM_DEPLOY_DIR=${TEAM_DEPLOY_DIR:-\~/reemoat}

fail() {
  echo "$@" >&2
  exit 2
}

missing=""
[ -n "${TEAM_DEPLOY_HOST:-}" ] || missing="$missing TEAM_DEPLOY_HOST"
[ -n "${TEAM_DEPLOY_USER:-}" ] || missing="$missing TEAM_DEPLOY_USER"
[ -n "${TEAM_DEPLOY_SSH_KEY:-}" ] || missing="$missing TEAM_DEPLOY_SSH_KEY"
[ -n "${TEAM_DEPLOY_KNOWN_HOSTS:-}" ] || missing="$missing TEAM_DEPLOY_KNOWN_HOSTS"
[ -n "${DEPLOY_REF:-}" ] || missing="$missing DEPLOY_REF"

if [ -n "$missing" ]; then
  fail "missing:$missing

  TEAM_DEPLOY_HOST         the team server's host, never the older server's
  TEAM_DEPLOY_USER         the account that owns the checkout there
  TEAM_DEPLOY_SSH_KEY      a private key whose public half is in that account's
                           authorized_keys
  TEAM_DEPLOY_KNOWN_HOSTS  that host's public keys as known_hosts lines, checked
                           against its own fingerprints. Pinned, never scanned
  DEPLOY_REF               the commit to deploy

Until they are set, update by hand on the host: git checkout <sha>, then deploy/team.sh update"
fi

case "$DEPLOY_REF" in
  *[!0-9a-f]*) fail "DEPLOY_REF must be a full commit id, got \"$DEPLOY_REF\"" ;;
esac

if [ "${TEAM_DEPLOY_SKIP_CHECK_GATE:-0}" = "1" ]; then
  echo "check gate skipped by TEAM_DEPLOY_SKIP_CHECK_GATE"
else
  check_wait=${TEAM_DEPLOY_CHECK_WAIT_SECONDS:-420}
  check_poll=${TEAM_DEPLOY_CHECK_POLL_SECONDS:-15}
  waited=0
  while :; do
    verdict=$("$GH" run list --workflow check --commit "$DEPLOY_REF" \
      --json conclusion,status --limit 20 \
      --jq 'if length == 0 then "none"
            elif any(.[]; .status == "completed")
            then ([.[] | select(.status == "completed")] | first | .conclusion // "unknown")
            else "pending" end' 2>/dev/null || echo "unknown")
    [ "$verdict" = "pending" ] || break
    if [ "$waited" -ge "$check_wait" ]; then
      verdict="timeout"
      break
    fi
    echo "check for $DEPLOY_REF: still running, ${waited}s of ${check_wait}s"
    sleep "$check_poll"
    waited=$((waited + check_poll))
  done
  echo "check for $DEPLOY_REF: $verdict"
  [ "$verdict" = "success" ] || fail "refusing to deploy $DEPLOY_REF: its \`check\` run is \"$verdict\".

  Wait for it, or fix it. If you mean to go around it, say so out loud:
  TEAM_DEPLOY_SKIP_CHECK_GATE=1"
fi

mkdir -p "$SSH_DIR"
chmod 700 "$SSH_DIR"
key_file="$SSH_DIR/id_reemoat_team_deploy"
known_hosts="$SSH_DIR/known_hosts_reemoat_team_deploy"

# umask before the write, not chmod after: the key is never readable.
(umask 077 && printf '%s\n' "$TEAM_DEPLOY_SSH_KEY" > "$key_file")

# Removed however this exits: a key left on a reused runner outlives the job.
cleanup() { rm -f "$key_file"; }
trap cleanup EXIT INT TERM

printf '%s\n' "$TEAM_DEPLOY_KNOWN_HOSTS" > "$known_hosts"

# Every refusal comes before the checkout moves; `team.sh update` does the backup, the restart and the health wait.
remote="set -eu
cd $TEAM_DEPLOY_DIR
sha=$DEPLOY_REF"'
[ -f "${REEMOAT_TEAM_ENV_FILE:-$HOME/.reemoat/team.env}" ] || { echo "no team server is set up here. Put it up by hand first: deploy/team.sh up" >&2; exit 2; }
[ -z "$(git status --porcelain)" ] || { echo "the checkout has uncommitted changes. Refusing." >&2; exit 2; }
git fetch --quiet --tags origin || echo "warning: git fetch failed; using the local clone" >&2
git cat-file -e "$sha:deploy/team.sh" 2>/dev/null || { echo "this host cannot find $sha with a deploy/team.sh in it. Nothing was changed." >&2; exit 2; }
old=$(git rev-parse HEAD)
git checkout --quiet --detach "$sha"
if ! deploy/team.sh update; then
  echo "the update failed. The checkout was at $old and is now at $sha." >&2
  echo "to go back, on this host: git checkout --detach $old" >&2
  echo "then, if deploy/team.sh printed commands above, run them: they restore the backup it made before restarting." >&2
  echo "if it printed none, the running server was not replaced." >&2
  exit 1
fi'

echo "updating the team server to $DEPLOY_REF"
status=0
"$SSH" -i "$key_file" -o BatchMode=yes -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile="$known_hosts" -o GlobalKnownHostsFile=/dev/null \
  "$TEAM_DEPLOY_USER@$TEAM_DEPLOY_HOST" "$remote" || status=$?
[ "$status" -eq 0 ] || echo "::error::the team server was not updated; the lines above say how to go back to the backup." >&2
exit "$status"
