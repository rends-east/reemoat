#!/bin/sh
set -eu

trap '' PIPE

CHECK=0
SKIP=" "
ONLY=" "
REFRESH_ONLY=0
FAIL_IF_LOCKED=0
SOURCE=vendor
CHANNEL=latest

AGENTS="claude codex opencode kimi grok cursor"

_want_skip=0
_want_only=0
_want_source=0
_want_channel=0
for _arg in "$@"; do
  if [ "$_want_skip" = 1 ]; then SKIP="$SKIP$_arg "; _want_skip=0; continue; fi
  if [ "$_want_only" = 1 ]; then
    case " $AGENTS " in
      *" $_arg "*) ONLY="$ONLY$_arg " ;;
      *) printf -- '--only takes one of %s, not %s\n' "$AGENTS" "$_arg" >&2; exit 2 ;;
    esac
    _want_only=0
    continue
  fi
  if [ "$_want_source" = 1 ]; then
    case "$_arg" in
      vendor | npm) SOURCE=$_arg ;;
      *) printf -- '--source takes vendor or npm, not %s\n' "$_arg" >&2; exit 2 ;;
    esac
    _want_source=0
    continue
  fi
  if [ "$_want_channel" = 1 ]; then
    case "$_arg" in
      stable | latest) CHANNEL=$_arg ;;
      *) printf -- '--channel takes stable or latest, not %s\n' "$_arg" >&2; exit 2 ;;
    esac
    _want_channel=0
    continue
  fi
  case "$_arg" in
    --check)          CHECK=1 ;;
    --refresh-only)   REFRESH_ONLY=1 ;;
    --fail-if-locked) FAIL_IF_LOCKED=1 ;;
    --skip)           _want_skip=1 ;;
    --only)           _want_only=1 ;;
    --source)         _want_source=1 ;;
    --channel)        _want_channel=1 ;;
    *) printf 'unknown flag: %s\n' "$_arg" >&2; exit 2 ;;
  esac
done
[ "$_want_skip" = 1 ] && { printf -- '--skip needs an agent name\n' >&2; exit 2; }
[ "$_want_only" = 1 ] && { printf -- '--only needs an agent name\n' >&2; exit 2; }
[ "$_want_source" = 1 ] && { printf -- '--source needs vendor or npm\n' >&2; exit 2; }
[ "$_want_channel" = 1 ] && { printf -- '--channel needs stable or latest\n' >&2; exit 2; }

skipped() { case "$SKIP" in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

wanted() { case "$ONLY" in " ") return 0 ;; *" $1 "*) return 0 ;; *) return 1 ;; esac; }

not_installed() { note "$1 not installed; --refresh-only fetches nothing new"; }

say()  { ( printf '%s\n' "$*" ) 2>/dev/null || :; }
note() { ( printf '  %s\n' "$*" ) 2>/dev/null || :; }
warn() { ( printf '%s\n' "$*" >&2 2>/dev/null ) || :; }
have() { command -v "$1" >/dev/null 2>&1; }

step() { [ "$CHECK" = 1 ] || ( printf 'step: %s %s\n' "$1" "$2" ) 2>/dev/null || :; }

HOME_DIR=${HOME:?HOME is not set}
PATH="$PATH:$HOME_DIR/.local/bin:$HOME_DIR/.opencode/bin:$HOME_DIR/.reemoat/toolchain/bin"
export PATH

TOOLCHAIN="$HOME_DIR/.reemoat/toolchain"

TMP=$(mktemp -d "${TMPDIR:-/tmp}/reemoat-agents.XXXXXX") || { warn "  cannot make a temporary directory; nothing was changed"; exit 0; }

LOCK="$TOOLCHAIN/.agents.lock"
LOCK_HELD=0
finish() {
  rm -rf "$TMP"
  [ "$LOCK_HELD" = 1 ] && rm -rf "$LOCK"
  return 0
}
trap finish EXIT

take_lock() {
  [ "$CHECK" = 1 ] && return 0
  mkdir -p "$TOOLCHAIN" 2>/dev/null || { warn "  cannot create $TOOLCHAIN; nothing was changed"; exit 0; }
  _tries=0
  while [ "$_tries" -lt 3 ]; do
    _tries=$((_tries + 1))
    if mkdir "$LOCK" 2>/dev/null; then
      LOCK_HELD=1
      printf '%s\n' "$$" > "$LOCK/pid"
      return 0
    fi
    _pid=$(cat "$LOCK/pid" 2>/dev/null || true)
    if [ -z "$_pid" ]; then
      sleep 1
      _pid=$(cat "$LOCK/pid" 2>/dev/null || true)
    fi
    case "$_pid" in
      "" | *[!0-9]*) : ;;
      *) if kill -0 "$_pid" 2>/dev/null; then
           warn "another run of deploy/agents.sh (pid $_pid) is in progress; nothing was changed"
           [ "$FAIL_IF_LOCKED" = 1 ] && exit 3
           exit 0
         fi ;;
    esac
    rm -rf "$LOCK"
  done
  warn "  could not take $LOCK after 3 tries; nothing was changed"
  [ "$FAIL_IF_LOCKED" = 1 ] && exit 3
  exit 0
}

failed=0
attempted=0

done_note() {
  if [ "$CHECK" = 1 ]; then note "$1 would $2"
  else note "$1 $2 $($3 --version 2>/dev/null | head -1)"; fi
}

attempt() {
  _what=$1
  shift
  if [ "$CHECK" = 1 ]; then
    note "$_what: would run: $*"
    return 0
  fi
  step "$_what" install
  if "$@" >/dev/null 2>&1; then
    return 0
  fi
  return 1
}

provenance() {
  case "$(command -v "$1" 2>/dev/null || true)" in
    "") printf '' ;;
    "$TOOLCHAIN"/bin/*) printf 'toolchain' ;;
    "$HOME_DIR"/.local/bin/* | "$HOME_DIR"/.opencode/bin/*) printf 'vendor' ;;
    *) printf 'outside' ;;
  esac
}

outside_note() {
  note "$1 $("$2" --version 2>/dev/null | head -1) — installed outside reemoat, not updated from here"
}

vendor_copy_stays() {
  warn "  $1 $("$2" --version 2>/dev/null | head -1) at $(command -v "$2") was installed by the vendor's installer, which --source npm does not reach; remove it and the next run installs from the npm registry"
  failed=$((failed + 1))
}

download() {
  if [ "$CHECK" = 1 ]; then note "$1: would download $2"; return 0; fi
  step "$1" download
  curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 30 --max-time 600 -o "$TMP/$1.sh" "$2" >/dev/null 2>&1
}

prune_builds() {
  if skipped "$_agent"; then
    note "$_pad previous build kept: an agent is using it"
  else
    for _d in "$TOOLCHAIN/$_agent"-* "$TOOLCHAIN/$_agent".stage.*; do
      [ -d "$_d" ] && [ "$_d" != "$_build" ] && [ "$_d" != "$_prev" ] && rm -rf "$_d"
    done
    for _l in "$TOOLCHAIN/bin/$_agent".new.*; do
      [ -L "$_l" ] && rm -f "$_l"
    done
  fi
  return 0
}

ensure_npm() {
  _agent=$1
  _pkg=$2
  _pad=$3
  _prev=""
  if [ -L "$TOOLCHAIN/bin/$_agent" ]; then
    _prev=$(readlink "$TOOLCHAIN/bin/$_agent" 2>/dev/null || true)
    _prev=${_prev%/bin/*}
  fi
  case "$(provenance "$_agent")" in
    "") if [ "$REFRESH_ONLY" = 1 ]; then not_installed "$_pad"; return 0; fi
        _verb=install ;;
    toolchain) _verb=refresh ;;
    *) outside_note "$_pad" "$_agent"; return 0 ;;
  esac
  _npm=$TOOLCHAIN/bin/npm
  have "$_npm" || _npm=npm
  have "$_npm" || { warn "  $_pad skipped: no npm to install it with"; failed=$((failed + 1)); return 0; }
  _node=$(dirname -- "$(command -v "$_npm")")/node
  [ -x "$_node" ] || _node=node
  _cur=""
  case "$_prev" in "$TOOLCHAIN/$_agent-"?*) _cur=${_prev#"$TOOLCHAIN/$_agent-"} ;; esac
  if [ "$CHECK" = 1 ]; then
    if [ "$_verb" = refresh ] && [ -n "$_cur" ]; then
      note "$_agent: would ask the registry for $_pkg@latest, and stage nothing if it is still $_cur"
    fi
    note "$_agent: would run: $_npm i -g --prefix $TOOLCHAIN/$_agent-<version> $_pkg@latest, then repoint $TOOLCHAIN/bin/$_agent"
    done_note "$_pad" "$_verb" "$_agent"
    return 0
  fi
  if [ "$_verb" = refresh ] && [ -n "$_cur" ]; then
    _latest=$("$_npm" view "$_pkg@latest" version 2>/dev/null || true)
    if [ -n "$_latest" ] && [ "$_latest" = "$_cur" ]; then
      _build=$_prev
      prune_builds
      done_note "$_pad" current "$_agent"
      return 0
    fi
  fi
  mkdir -p "$TOOLCHAIN/bin"
  _stage=$(mktemp -d "$TOOLCHAIN/$_agent.stage.XXXXXX") || { warn "  $_pad install failed; cannot stage under $TOOLCHAIN"; failed=$((failed + 1)); return 0; }
  step "$_agent" install
  if ! "$_npm" i -g --prefix "$_stage" "$_pkg@latest" >/dev/null 2>&1 || [ ! -x "$_stage/bin/$_agent" ]; then
    rm -rf "$_stage"
    if [ "$_verb" = refresh ]; then
      warn "  $_pad refresh failed; keeping $("$_agent" --version 2>/dev/null | head -1)"
    else
      warn "  $_pad install failed; this machine has no copy of it until the next run"
    fi
    failed=$((failed + 1))
    return 0
  fi
  _manifest=$_stage/lib/node_modules/$_pkg/package.json
  _ver=$("$_node" -p 'require(process.argv[1]).version' "$_manifest" 2>/dev/null || true)
  [ -n "$_ver" ] || _ver=$(grep -o '"version": *"[^"]*"' "$_manifest" 2>/dev/null | head -1 | sed 's/.*"\([^"]*\)"$/\1/')
  [ -n "$_ver" ] || _ver=$(date +%Y%m%d%H%M%S)
  _build=$TOOLCHAIN/$_agent-$_ver
  if [ -d "$_build" ]; then
    rm -rf "$_stage"
  else
    mv "$_stage" "$_build"
  fi
  rm -f "$TOOLCHAIN/bin/$_agent.new.$$"
  step "$_agent" link
  if ! { ln -s "$_build/bin/$_agent" "$TOOLCHAIN/bin/$_agent.new.$$" && mv -f "$TOOLCHAIN/bin/$_agent.new.$$" "$TOOLCHAIN/bin/$_agent"; }; then
    warn "  $_pad could not repoint $TOOLCHAIN/bin/$_agent; the build that ran before still does"
    failed=$((failed + 1))
    return 0
  fi
  prune_builds
  done_note "$_pad" "$_verb" "$_agent"
}

ensure_claude() {
  [ -z "${CLAUDE_CODE_EXECUTABLE:-}" ] || { note "claude        left alone: CLAUDE_CODE_EXECUTABLE names the build that runs"; return 0; }
  case "$(provenance claude)" in
    "") if [ "$REFRESH_ONLY" = 1 ]; then not_installed "claude       "; return 0; fi ;;
    toolchain) ensure_npm claude @anthropic-ai/claude-code "claude       "; return 0 ;;
    outside) outside_note "claude       " claude; return 0 ;;
    vendor)
      if [ "$SOURCE" = npm ]; then vendor_copy_stays "claude       " claude; return 0; fi
      if attempt "claude" claude install "$CHANNEL"; then done_note "claude       " refresh claude
      else warn "  claude        install $CHANNEL failed; keeping $(claude --version 2>/dev/null | head -1)"; failed=$((failed + 1)); fi
      return 0
      ;;
  esac
  if [ "$SOURCE" = npm ]; then ensure_npm claude @anthropic-ai/claude-code "claude       "; return 0; fi
  have curl || { warn "  claude        skipped: curl is not on PATH"; failed=$((failed + 1)); return 0; }
  if download claude https://claude.ai/install.sh && attempt "claude" bash "$TMP/claude.sh" "$CHANNEL"; then
    done_note "claude       " install claude
  else
    warn "  claude        install failed; this machine has no copy of it until the next run"
    failed=$((failed + 1))
  fi
}

ensure_codex() {
  [ -z "${CODEX_PATH:-}" ] || { note "codex         left alone: CODEX_PATH names the build that runs"; return 0; }
  case "$(provenance codex)" in
    "") if [ "$REFRESH_ONLY" = 1 ]; then not_installed "codex        "; return 0; fi ;;
    toolchain) ensure_npm codex @openai/codex "codex        "; return 0 ;;
    outside) outside_note "codex        " codex; return 0 ;;
    vendor)
      if [ "$SOURCE" = npm ]; then vendor_copy_stays "codex        " codex; return 0; fi
      if attempt "codex" codex update; then done_note "codex        " refresh codex
      else warn "  codex         update failed; keeping $(codex --version 2>/dev/null | head -1)"; failed=$((failed + 1)); fi
      return 0
      ;;
  esac
  if [ "$SOURCE" = npm ]; then ensure_npm codex @openai/codex "codex        "; return 0; fi
  have curl || { warn "  codex         skipped: curl is not on PATH"; failed=$((failed + 1)); return 0; }
  if download codex https://chatgpt.com/codex/install.sh && attempt "codex" env CODEX_NON_INTERACTIVE=1 sh "$TMP/codex.sh"; then
    done_note "codex        " install codex
  else
    warn "  codex         install failed; this machine has no copy of it until the next run"
    failed=$((failed + 1))
  fi
}

ensure_opencode() {
  case "$(provenance opencode)" in
    "") if [ "$REFRESH_ONLY" = 1 ]; then not_installed "opencode     "; return 0; fi ;;
    toolchain) ensure_npm opencode opencode-ai "opencode     "; return 0 ;;
    outside) outside_note "opencode     " opencode; return 0 ;;
    vendor)
      if [ "$SOURCE" = npm ]; then vendor_copy_stays "opencode     " opencode; return 0; fi
      if attempt "opencode" opencode upgrade --method curl; then done_note "opencode     " refresh opencode
      else warn "  opencode      upgrade failed; keeping $(opencode --version 2>/dev/null | head -1)"; failed=$((failed + 1)); fi
      return 0
      ;;
  esac
  if [ "$SOURCE" = npm ]; then ensure_npm opencode opencode-ai "opencode     "; return 0; fi
  have curl || { warn "  opencode      skipped: curl is not on PATH"; failed=$((failed + 1)); return 0; }
  if download opencode https://opencode.ai/install && attempt "opencode" bash "$TMP/opencode.sh" --no-modify-path; then
    done_note "opencode     " install opencode
  else
    warn "  opencode      install failed; this machine has no copy of it until the next run"
    failed=$((failed + 1))
  fi
}

ensure_kimi() {
  ensure_npm kimi @moonshot-ai/kimi-code "kimi         "
}

ensure_grok() {
  ensure_npm grok @xai-official/grok "grok         "
}

ensure_cursor() {
  case "$(provenance cursor-agent)" in
    "") if [ "$REFRESH_ONLY" = 1 ]; then not_installed "cursor       "; return 0; fi ;;
    outside) outside_note "cursor       " cursor-agent; return 0 ;;
    *)
      if attempt "cursor" cursor-agent --disable-auto-update update; then done_note "cursor       " refresh cursor-agent
      else warn "  cursor        update failed; keeping $(cursor-agent --version 2>/dev/null | head -1)"; failed=$((failed + 1)); fi
      return 0
      ;;
  esac
  _other=$HOME_DIR/.local/bin/agent
  if [ -e "$_other" ] || [ -L "$_other" ]; then
    case "$(readlink "$_other" 2>/dev/null || true)" in
      "$HOME_DIR"/.local/share/cursor-agent/*) : ;;
      *) warn "  cursor        not installed: its installer would replace $_other, which is not cursor's"; failed=$((failed + 1)); return 0 ;;
    esac
  fi
  have curl || { warn "  cursor        skipped: curl is not on PATH"; failed=$((failed + 1)); return 0; }
  if download cursor https://cursor.com/install && attempt "cursor" bash "$TMP/cursor.sh"; then
    done_note "cursor       " install cursor-agent
  else
    warn "  cursor        install failed; this machine has no copy of it until the next run"
    failed=$((failed + 1))
  fi
}

main() {
  take_lock
  if [ "$SOURCE" = npm ]; then _how="from the npm registry"
  elif wanted claude; then _how="with each vendor's own installer, claude on its $CHANNEL channel"
  else _how="with each vendor's own installer"; fi
  if [ "$SOURCE" = npm ] && [ "$CHANNEL" != latest ]; then note "claude        --channel $CHANNEL does not apply under --source npm: the registry has no channels, so @latest is what is installed"; fi
  if [ "$SOURCE" = npm ] && wanted cursor; then note "cursor        has no npm package, so --source npm installs it with the vendor's installer too"; fi
  _mode=""
  if [ "$REFRESH_ONLY" = 1 ]; then _mode="refresh only, nothing new is installed; "; fi
  if [ "$ONLY" != " " ]; then _named=${ONLY# }; _mode="$_mode${_named% } only; "; fi
  if [ "$CHECK" = 1 ]; then _mode="--check: nothing will be changed; $_mode"; fi
  say "agents ($_mode$_how)"
  for _which in $AGENTS; do
    wanted "$_which" || continue
    attempted=$((attempted + 1))
    _was=$failed
    step "$_which" start
    case "$_which" in
      claude)   ensure_claude ;;
      codex)    ensure_codex ;;
      opencode) ensure_opencode ;;
      kimi)     ensure_kimi ;;
      grok)     ensure_grok ;;
      cursor)   ensure_cursor ;;
    esac
    if [ "$failed" = "$_was" ]; then step "$_which" done; else step "$_which" failed; fi
  done
  if [ "$failed" -gt 0 ]; then
    warn "  $failed of $attempted agents were not installed or refreshed; the lines above say why"
  fi
  return 0
}

main "$@"
