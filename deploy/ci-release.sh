#!/bin/sh
# Release verbs plan|image|manifest|publish, each re-running every gate; GH, DOCKER and RELEASE_ROOT are seams deploycheck stubs.
set -eu

GH=${GH:-gh}
DOCKER=${DOCKER:-docker}

_here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
RELEASE_ROOT=${RELEASE_ROOT:-$(dirname -- "$_here")}

# A name of its own: installs of the older server follow tags under `control-plane`.
RELEASE_IMAGE=${RELEASE_IMAGE:-ghcr.io/rends-east/reemoat/team-identity}

# linux/amd64 only until imagecheck has built and run this image on arm64.
RELEASE_PLATFORMS=${RELEASE_PLATFORMS:-linux/amd64}
RELEASE_PLATFORM=${RELEASE_PLATFORM:-$RELEASE_PLATFORMS}

RELEASE_LATEST=${RELEASE_LATEST:-1}
# Off while the older system is live: its documented installer is `releases/latest/download/install.sh`.
RELEASE_MARK_LATEST=${RELEASE_MARK_LATEST:-0}

RELEASE_WORK=${RELEASE_WORK:-${RUNNER_TEMP:-/tmp}/reemoat-release}
RELEASE_NOTES_FILE=${RELEASE_NOTES_FILE:-$RELEASE_WORK/notes.md}
RELEASE_DIGEST_DIR=${RELEASE_DIGEST_DIR:-$RELEASE_WORK/digests}

fail() {
  echo "$@" >&2
  exit 2
}

verb=${1:-}
case "$verb" in
  plan | image | manifest | publish) ;;
  "") fail "usage: deploy/ci-release.sh plan|image|manifest|publish" ;;
  *) fail "unknown verb \"$verb\". One of: plan, image, manifest, publish" ;;
esac

R=$RELEASE_ROOT

missing=""
[ -n "${RELEASE_TAG:-}" ] || missing="$missing RELEASE_TAG"
[ -n "${RELEASE_REF:-}" ] || missing="$missing RELEASE_REF"

if [ -n "$missing" ]; then
  fail "missing:$missing

  RELEASE_TAG  the tag being released, e.g. v0.1.0
  RELEASE_REF  the commit that tag points at

Until they are set, release by hand: git tag v0.1.0 && git push origin v0.1.0,
which is what triggers .github/workflows/release.yml."
fi

VERSION=${RELEASE_TAG#v}

case "$RELEASE_TAG" in
  v*.*.*-*)
    fail "refusing \"$RELEASE_TAG\": prereleases are not published from here.

  Nothing has decided whether a prerelease moves \`latest\`, whether the release
  is flagged on GitHub, or what CHANGELOG.md's heading looks like for one. All
  three are cheap; none is guessable from this script."
    ;;
esac

case "$RELEASE_TAG" in
  v*) ;;
  *) fail "refusing \"$RELEASE_TAG\": a release tag is v<major>.<minor>.<patch>, e.g. v0.1.0" ;;
esac

case "$VERSION" in
  *[!0-9.]* | "" | *..* | .* | *.)
    fail "refusing \"$RELEASE_TAG\": \"$VERSION\" is not a version" ;;
esac

# Three parts exactly, which the pattern above cannot say on its own.
if [ "$(printf '%s' "$VERSION" | tr -cd '.' | wc -c | tr -d ' ')" != "2" ]; then
  fail "refusing \"$RELEASE_TAG\": \"$VERSION\" is not major.minor.patch"
fi

# Re-checked here because RELEASE_SKIP_CHECK_GATE skips pincheck; read with sed since a ci-* script needs nothing but a shell.

manifest_version() {
  sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$1" | head -1
}

# An empty read means the pattern stopped matching, and must fail as loudly as a disagreement.
require_read() {
  [ -n "$2" ] || fail "refusing $RELEASE_TAG: could not read a version out of $1.

  The file is there and the pattern found nothing, which means it was reformatted.
  Fix the pattern in deploy/ci-release.sh rather than the file."
}

agree() {
  require_read "$1" "$2"
  [ "$2" = "$VERSION" ] || fail "refusing $RELEASE_TAG: $1 says \"$2\", the tag says \"$VERSION\".

  Bump every place the version is written and commit that before tagging.
  \`pnpm pincheck\` is what tells you whether you got all of them."
}

agree "package.json" "$(manifest_version "$R/package.json")"
agree "packages/web/package.json" "$(manifest_version "$R/packages/web/package.json")"
agree "packages/control-plane/package.json" "$(manifest_version "$R/packages/control-plane/package.json")"

offer_version=$(sed -n 's/^const VERSION = "\([^"]*\)";$/\1/p' "$R/packages/control-plane/src/app.ts")
agree "packages/control-plane/src/app.ts" "$offer_version"

changelog_version=$(sed -n 's/^## \[\([0-9][0-9.]*\)\] - .*/\1/p' "$R/CHANGELOG.md" | head -1)
agree "CHANGELOG.md" "$changelog_version"

daemon_version=$(sed -n 's/^export const DAEMON_VERSION = "\([^"]*\)";$/\1/p' "$R/src/version.ts")
agree "src/version.ts" "$daemon_version"

# Stops at the next heading or at the trailing link-reference block, then trims blank lines at both ends.
extract_notes() {
  awk -v head="## [$VERSION] " '
    index($0, head) == 1 { inside = 1; next }
    inside && /^## / { exit }
    inside && /^\[[^]]+\]:[ \t]/ { exit }
    inside { print }
  ' "$R/CHANGELOG.md" | sed -e '/./,$!d' | awk '{ lines[NR] = $0 } END { last = 0; for (i = 1; i <= NR; i++) if (lines[i] ~ /[^ \t]/) last = i; for (i = 1; i <= last; i++) print lines[i] }'
}

notes=$(extract_notes)
[ -n "$notes" ] || fail "refusing $RELEASE_TAG: CHANGELOG.md's section for $VERSION is empty.

  The GitHub Release is that section and nothing else. Write it before tagging."

# A pending check is waited on, bounded by the slowest check leg; none is refused at once, since it means a missing actions: read.

if [ "${RELEASE_SKIP_CHECK_GATE:-0}" = "1" ]; then
  echo "check gate skipped by RELEASE_SKIP_CHECK_GATE"
else
  check_wait=${RELEASE_CHECK_WAIT_SECONDS:-2700}
  check_poll=${RELEASE_CHECK_POLL_SECONDS:-15}
  waited=0
  while :; do
    verdict=$("$GH" run list --workflow check --commit "$RELEASE_REF" \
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
    echo "check for $RELEASE_REF: still running, ${waited}s of ${check_wait}s"
    sleep "$check_poll"
    waited=$((waited + check_poll))
  done
  echo "check for $RELEASE_REF: $verdict"
  if [ "$verdict" = "timeout" ]; then
    fail "refusing to release $RELEASE_REF: its \`check\` run was still going after ${check_wait}s.

  Something is stuck, or a check got slower than this gate expects. Look at it,
  then re-run this job — the tag and the commit do not move.
  RELEASE_CHECK_WAIT_SECONDS raises the bound."
  fi
  if [ "$verdict" != "success" ]; then
    fail "refusing to release $RELEASE_REF: its \`check\` run is \"$verdict\".

  Wait for it, or fix it. If you mean to go around it, say so out loud:
  RELEASE_SKIP_CHECK_GATE=1"
  fi
fi

# GHCR moves an existing tag silently, so a re-release is refused here rather than left to the forge.

if [ "${RELEASE_ALLOW_RETAG:-0}" = "1" ]; then
  echo "existing-release check skipped by RELEASE_ALLOW_RETAG"
else
  if "$GH" release view "$RELEASE_TAG" >/dev/null 2>&1; then
    fail "refusing $RELEASE_TAG: a GitHub Release for it already exists.

  Releases are not edited in place here. Cut the next version, or say so out
  loud: RELEASE_ALLOW_RETAG=1"
  fi
  # Not asked by publish: manifest has just created this tag, and plan already caught a genuine re-release.
  if [ "$verb" != "publish" ] && "$DOCKER" buildx imagetools inspect "$RELEASE_IMAGE:$RELEASE_TAG" >/dev/null 2>&1; then
    fail "refusing $RELEASE_TAG: $RELEASE_IMAGE:$RELEASE_TAG is already published.

  Somebody may have pulled it. Moving a tag under them is the one thing a
  release must not do. Cut the next version, or say so out loud:
  RELEASE_ALLOW_RETAG=1"
  fi
fi

json_field() {
  sed -n "s/.*\"$2\": *\"\([^\"]*\)\".*/\1/p" "$1" | head -1
}

source_url=$(sed -n 's/^const SOURCE_URL = "\([^"]*\)";$/\1/p' "$R/packages/control-plane/src/app.ts")
require_read "packages/control-plane/src/app.ts (SOURCE_URL)" "$source_url"

license=$(json_field "$R/package.json" license)
require_read "package.json (license)" "$license"
homepage=$(json_field "$R/package.json" homepage)
require_read "package.json (homepage)" "$homepage"
vendor=$(json_field "$R/package.json" author)
require_read "package.json (author)" "$vendor"
description=$(json_field "$R/packages/control-plane/package.json" description)
require_read "packages/control-plane/package.json (description)" "$description"
created=$(date -u +%Y-%m-%dT%H:%M:%SZ)
short_sha=$(printf '%s' "$RELEASE_REF" | cut -c1-12)

tag_version="$RELEASE_IMAGE:$RELEASE_TAG"
tag_sha="$RELEASE_IMAGE:sha-$short_sha"
tag_latest=""
[ "$RELEASE_LATEST" = "1" ] && tag_latest="$RELEASE_IMAGE:latest"

emit() {
  echo "$1=$2"
  [ -n "${GITHUB_OUTPUT:-}" ] && echo "$1=$2" >> "$GITHUB_OUTPUT"
  return 0
}

case "$verb" in

  plan)
    mkdir -p "$RELEASE_WORK"
    printf '%s\n' "$notes" > "$RELEASE_NOTES_FILE"
    # AGPL section 6 source offer naming this tag.
    printf '\n---\n\nWhat this release publishes is AGPL-3.0-only.\nThe corresponding source for this release is the `Source code` archive on this\npage and %s/tree/%s.\n' \
      "$source_url" "$RELEASE_TAG" >> "$RELEASE_NOTES_FILE"
    emit version "$VERSION"
    emit tag "$RELEASE_TAG"
    emit image "$RELEASE_IMAGE"
    emit platforms "$RELEASE_PLATFORMS"
    emit tag_version "$tag_version"
    emit tag_sha "$tag_sha"
    emit tag_latest "$tag_latest"
    emit source "$source_url"
    emit notes_file "$RELEASE_NOTES_FILE"
    echo "notes: $(printf '%s\n' "$notes" | wc -l | tr -d ' ') lines from CHANGELOG.md for $VERSION"
    ;;

  image)
    mkdir -p "$RELEASE_DIGEST_DIR"
    meta="$RELEASE_WORK/metadata-$(printf '%s' "$RELEASE_PLATFORM" | tr '/' '-').json"
    mkdir -p "$RELEASE_WORK"

    # Labels go into the positional parameters so a description with spaces is not word-split.
    set --
    set -- "$@" --label "org.opencontainers.image.title=reemoat control plane"
    set -- "$@" --label "org.opencontainers.image.description=$description"
    set -- "$@" --label "org.opencontainers.image.version=$VERSION"
    set -- "$@" --label "org.opencontainers.image.revision=$RELEASE_REF"
    set -- "$@" --label "org.opencontainers.image.created=$created"
    set -- "$@" --label "org.opencontainers.image.source=$source_url"
    set -- "$@" --label "org.opencontainers.image.url=$homepage"
    set -- "$@" --label "org.opencontainers.image.licenses=$license"
    set -- "$@" --label "org.opencontainers.image.documentation=$source_url/blob/$RELEASE_TAG/deploy/README.md"
    set -- "$@" --label "org.opencontainers.image.vendor=$vendor"

    # Pushed by digest with no tag (manifest names it); no --load, which deploycheck asserts absent.
    echo "building $RELEASE_PLATFORM for $RELEASE_IMAGE at $RELEASE_TAG"
    "$DOCKER" buildx build \
      --platform "$RELEASE_PLATFORM" \
      --file "$R/deploy/docker/Dockerfile" \
      "$@" \
      --provenance=false \
      --output "type=image,name=$RELEASE_IMAGE,push-by-digest=true,name-canonical=true,push=true" \
      --metadata-file "$meta" \
      "$R"

    [ -f "$meta" ] || fail "refusing $RELEASE_TAG: the build wrote no metadata at $meta.

  buildx writes that file at the end of a successful build, so its absence means
  the build did not finish."

    digest=$(sed -n 's/.*"containerimage.digest": *"\([^"]*\)".*/\1/p' "$meta" | head -1)
    [ -n "$digest" ] || fail "refusing $RELEASE_TAG: $meta carries no containerimage.digest.

  The build finished and buildx reported no digest under that key, which means
  the key moved. Fix the pattern in deploy/ci-release.sh."
    printf '%s\n' "$digest" > "$RELEASE_DIGEST_DIR/$(printf '%s' "$RELEASE_PLATFORM" | tr '/' '-')"
    echo "digest: $RELEASE_PLATFORM $digest"
    ;;

  manifest)
    [ -d "$RELEASE_DIGEST_DIR" ] || fail "refusing $RELEASE_TAG: no digests at $RELEASE_DIGEST_DIR."

    set --
    set -- "$@" --tag "$tag_version" --tag "$tag_sha"
    [ -n "$tag_latest" ] && set -- "$@" --tag "$tag_latest"

    refs=""
    for f in "$RELEASE_DIGEST_DIR"/*; do
      [ -f "$f" ] || continue
      refs="$refs $RELEASE_IMAGE@$(cat "$f")"
    done

    [ -n "$refs" ] || fail "refusing $RELEASE_TAG: $RELEASE_DIGEST_DIR holds no digests.

  Every \`image\` job was skipped or failed to write one. Publishing the tags now
  would create names that resolve to nothing."

    echo "merging$refs"
    # shellcheck disable=SC2086 -- refs is a list of image references, deliberately split
    "$DOCKER" buildx imagetools create "$@" $refs

    # The index digest, not a platform's, is the attestation subject.
    index_digest=$("$DOCKER" buildx imagetools inspect "$tag_version" --format '{{json .Manifest.Digest}}' 2>/dev/null | tr -d '"' || true)
    [ -n "$index_digest" ] || fail "refusing $RELEASE_TAG: $tag_version was created and then could not be inspected.

  The tags are published; only the attestation subject is missing. Re-run this
  verb with RELEASE_ALLOW_RETAG=1 rather than rebuilding."
    emit digest "$index_digest"
    emit image "$RELEASE_IMAGE"
    ;;

  publish)
    [ -f "$RELEASE_NOTES_FILE" ] || fail "refusing $RELEASE_TAG: no notes at $RELEASE_NOTES_FILE.

  \`plan\` writes that file. Run it first, or pass RELEASE_NOTES_FILE."

    # --verify-tag releases only an existing tag; install.sh is bootstrap.sh with its placeholder unsubstituted.
    [ -f "$RELEASE_ROOT/deploy/bootstrap.sh" ] \
      || fail "refusing $RELEASE_TAG: no deploy/bootstrap.sh to publish as install.sh.

  README.md's one-liner points at that asset; a release without it publishes a
  URL that 404s for everybody who reads it."
    cp "$RELEASE_ROOT/deploy/bootstrap.sh" "$RELEASE_WORK/install.sh"

    # What an updater checks a download against (Q4.132): one line per asset, `<sha256>  <name>`.
    sums="$RELEASE_WORK/SHA256SUMS"
    : > "$sums"
    for asset in "$RELEASE_WORK/install.sh"; do
      if command -v sha256sum > /dev/null 2>&1; then
        digest=$(sha256sum "$asset" | cut -d' ' -f1)
      else
        digest=$(shasum -a 256 "$asset" | cut -d' ' -f1)
      fi
      printf '%s  %s\n' "$digest" "$(basename "$asset")" >> "$sums"
    done

    mark_latest=false
    [ "$RELEASE_MARK_LATEST" = "1" ] && mark_latest=true
    echo "publishing $RELEASE_TAG with the installer and its checksum"
    "$GH" release create "$RELEASE_TAG" \
      --title "$RELEASE_TAG" \
      --notes-file "$RELEASE_NOTES_FILE" \
      --verify-tag \
      --latest="$mark_latest" \
      "$RELEASE_WORK/install.sh" \
      "$sums"
    ;;

esac
