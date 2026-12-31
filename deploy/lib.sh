#!/bin/sh

set -eu

DEPLOY_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
REPO_ROOT=$(CDPATH= cd -- "$DEPLOY_DIR/.." && pwd -P)

SERVICES="daemon"
GIT_MIN_VERSION=2.31
LINGER_DIR=/var/lib/systemd/linger
RUNTIME_ROOT=/run/user

valid_service() {
  case "$1" in
    daemon) return 0 ;;
    *) return 1 ;;
  esac
}

unit_label() {
  case "$INIT_SYSTEM" in
    launchd) printf 'com.reemoat.%s' "$1" ;;
    systemd) printf 'reemoat-%s' "$1" ;;
  esac
}

service_exec() {
  case "$1" in
    daemon) printf '%s/run-daemon.sh' "$DEPLOY_DIR" ;;
  esac
}

env_file() {
  case "$1" in
    daemon) printf '%s' "${REEMOAT_ENV_FILE:-$HOME/.reemoat/daemon.env}" ;;
  esac
}

env_example() {
  case "$1" in
    daemon) printf '%s/.env.example' "$REPO_ROOT" ;;
  esac
}

file_value() {
  case "$2" in
    '' | *[!A-Za-z0-9_]*)
      echo "file_value: bad key \"$2\"" >&2
      exit 2
      ;;
  esac
  (
    if [ -f "$1" ]; then
      set -a
      # shellcheck disable=SC1090
      . "$1"
      set +a
    fi
    eval "printf '%s' \"\${$2:-}\""
  )
}

env_value() {
  file_value "$(env_file "$1")" "$2"
}

interactive() {
  [ "${NON_INTERACTIVE:-0}" = "0" ] && [ -t 0 ] && [ -t 2 ]
}

ask() {
  printf '  %s' "$1" >&2
  if [ -n "${2:-}" ]; then printf ' [%s]' "$2" >&2; fi
  printf ': ' >&2
  IFS= read -r _reply || _reply=""
  printf '%s' "${_reply:-${2:-}}"
}

_TTY_STATE=""

restore_tty() {
  [ -n "$_TTY_STATE" ] || return 0
  stty "$_TTY_STATE" 2>/dev/null || true
  _TTY_STATE=""
}

confirm() {
  while :; do
    case "$(ask "$1 (y/n)" "$2")" in
      y | Y | yes | Yes) return 0 ;;
      n | N | no | No) return 1 ;;
      *) echo "  please answer y or n" >&2 ;;
    esac
  done
}

choose() {
  _prompt="$1"
  shift
  _n=0
  for _label in "$@"; do
    _n=$((_n + 1))
    printf '    %d) %s\n' "$_n" "$_label" >&2
  done
  while :; do
    _pick=$(ask "$_prompt" 1)
    case "$_pick" in
      '' | *[!0-9]*) ;;
      *) if [ "$_pick" -ge 1 ] && [ "$_pick" -le "$_n" ]; then
        printf '%s' "$_pick"
        return 0
      fi ;;
    esac
    echo "  pick a number between 1 and $_n" >&2
  done
}

sq() {
  _sq=$(printf '%sx' "$1" | sed "s/'/'\\\\''/g")
  printf "'%s'" "${_sq%x}"
}

set_env() {
  _key="$1"
  _val="$2"
  _file="$3"
  _nl='
'
  case "$_val" in
    *"$_nl"*)
      echo "refusing to write a newline into $_file ($_key)." >&2
      echo "  the replace arm matches a physical line, so a multi-line value" >&2
      echo "  orphans its continuation and leaves the file unsourceable." >&2
      exit 2
      ;;
  esac
  _tmp="$_file.tmp.$$"
  _q=$(sq "$_val")
  if grep -Eq "^$_key=" "$_file"; then
    (
      umask 077
      _SET_ENV_KEY="$_key" _SET_ENV_VAL="$_q" awk '
        BEGIN { k = ENVIRON["_SET_ENV_KEY"]; v = ENVIRON["_SET_ENV_VAL"] }
        index($0, k "=") == 1 { if (!seen) { print k "=" v; seen = 1 } ; next }
        { print }
      ' "$_file" >"$_tmp"
    )
  else
    (
      umask 077
      cp "$_file" "$_tmp"
      printf '%s=%s\n' "$_key" "$_q" >>"$_tmp"
    )
  fi
  mv "$_tmp" "$_file"
  chmod 600 "$_file"
}

detect_init() {
  case "$(uname -s)" in
    Darwin) INIT_SYSTEM=launchd ;;
    Linux)
      if command -v systemctl >/dev/null 2>&1; then
        INIT_SYSTEM=systemd
      else
        INIT_SYSTEM=none
      fi
      ;;
    *) INIT_SYSTEM=none ;;
  esac
}

require_init() {
  [ "$INIT_SYSTEM" = none ] || return 0
  echo "no supported init system here (launchd or systemd)." >&2
  echo "  Run the daemon's wrapper from your own supervisor:" >&2
  echo "    $DEPLOY_DIR/run-daemon.sh" >&2
  exit 2
}

linger_on() {
  [ -e "$LINGER_DIR/$(id -un)" ] && return 0
  [ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null || true)" = yes ]
}

linger_step() {
  if linger_on; then printf on; return 0; fi
  loginctl --no-ask-password enable-linger "$(id -un)" </dev/null >/dev/null 2>&1 || true
  if ! linger_on; then
    case "$1" in
      yes)   sudo -n loginctl enable-linger "$(id -un)" </dev/null >/dev/null 2>&1 || true ;;
      asked) sudo loginctl enable-linger "$(id -un)" </dev/null >&2 || true ;;
    esac
  fi
  if linger_on; then printf on; else printf off; fi
}

user_bus() {
  [ "$INIT_SYSTEM" = systemd ] || return 0
  _rt=${XDG_RUNTIME_DIR:-$RUNTIME_ROOT/$(id -u)}
  _n=0
  while [ "${1:-}" = wait ] && [ ! -S "$_rt/systemd/private" ] && [ "$_n" -lt 10 ] && linger_on; do
    _n=$((_n + 1))
    sleep 1
  done
  if [ -z "${XDG_RUNTIME_DIR:-}" ] && [ -d "$_rt" ]; then
    XDG_RUNTIME_DIR=$_rt
    export XDG_RUNTIME_DIR
  fi
}

require_git_floor() {
  _v=$(git --version 2>/dev/null | sed -n 's/^git version \([0-9][0-9]*\)\.\([0-9][0-9]*\).*/\1 \2/p')
  [ -n "$_v" ] || return 0
  [ "${_v% *}" -gt "${GIT_MIN_VERSION%.*}" ] && return 0
  if [ "${_v% *}" -eq "${GIT_MIN_VERSION%.*}" ] && [ "${_v#* }" -ge "${GIT_MIN_VERSION#*.}" ]; then
    return 0
  fi
  echo >&2
  echo "git here is $(git --version 2>/dev/null | sed 's/^git version //'), and a session in a repository needs $GIT_MIN_VERSION or newer." >&2
  echo "  update git, then run this again." >&2
  exit 2
}

resolve_bin() {
  _p=$(command -v "$1" 2>/dev/null || true)
  if [ -z "$_p" ]; then
    echo "$1 not found on PATH — needed by $2." >&2
    exit 2
  fi
  case "$_p" in
    /*) ;;
    *)
      echo "$1 resolves to \"$_p\", which is not an absolute path." >&2
      exit 2
      ;;
  esac
  printf '%s' "$_p"
}

runtime_path() {
  if [ -n "${REEMOAT_UNIT_PATH:-}" ]; then
    printf '%s' "$REEMOAT_UNIT_PATH"
    return 0
  fi

  _acc=""
  for _d in /usr/local/bin /usr/bin /bin /usr/sbin /sbin; do
    _acc="${_acc:+$_acc:}$_d"
  done
  for _p in "$@"; do
    _d=$(dirname -- "$_p")
    case ":$_acc:" in
      *":$_d:"*) ;;
      *) _acc="$_acc:$_d" ;;
    esac
  done

  for _p in "$@"; do
    _n=$(basename -- "$_p")
    if [ "$(PATH="$_acc" command -v "$_n" 2>/dev/null || true)" = "$_p" ]; then
      continue
    fi
    _d=$(dirname -- "$_p")

    _rebuilt="$_d"
    _rest="$_acc"
    while [ -n "$_rest" ]; do
      _head=${_rest%%:*}
      case "$_rest" in
        *:*) _rest=${_rest#*:} ;;
        *) _rest="" ;;
      esac
      if [ "$_head" != "$_d" ]; then _rebuilt="$_rebuilt:$_head"; fi
    done
    _acc="$_rebuilt"

    echo "  note: $_n here is $_p, so $_d goes ahead of the system directories." >&2
    _mode=$(ls -ld -- "$_d" 2>/dev/null | awk '{print $1 " " $3 ":" $4}')
    case "$_mode" in
      d????w* | d???????w*)
        echo "  WARNING: $_d is writable by more than its owner ($_mode)," >&2
        echo "           and it now shadows the system directories in this unit's" >&2
        echo "           PATH. The daemon spawns bare \"git\", so" >&2
        echo "           anything planted there runs as this service." >&2
        echo "           Fix the mode, or set REEMOAT_UNIT_PATH to a PATH you control." >&2
        ;;
    esac
  done

  printf '%s' "$_acc"
}

unit_target() {
  case "$INIT_SYSTEM" in
    launchd) printf '%s/Library/LaunchAgents/%s.plist' "$HOME" "$(unit_label "$1")" ;;
    systemd) printf '%s/systemd/user/%s.service' "${XDG_CONFIG_HOME:-$HOME/.config}" "$(unit_label "$1")" ;;
  esac
}

unit_template() {
  case "$INIT_SYSTEM" in
    launchd) printf '%s/launchd/reemoat.plist.in' "$DEPLOY_DIR" ;;
    systemd) printf '%s/systemd/reemoat.service.in' "$DEPLOY_DIR" ;;
  esac
}

log_dir() {
  case "$INIT_SYSTEM" in
    launchd) printf '%s/Library/Logs/reemoat' "$HOME" ;;
    systemd) printf '' ;;
  esac
}

svc_installed() {
  [ "$INIT_SYSTEM" = none ] && return 1
  [ -f "$(unit_target "$1")" ]
}

svc_start() {
  require_init
  case "$INIT_SYSTEM" in
    launchd)
      launchctl bootstrap "gui/$(id -u)" \
        "$HOME/Library/LaunchAgents/$(unit_label "$1").plist" 2>/dev/null || true
      launchctl kickstart "gui/$(id -u)/$(unit_label "$1")"
      ;;
    systemd)
      systemctl --user enable --now "$(unit_label "$1").service"
      ;;
  esac
}

svc_restart() {
  require_init
  case "$INIT_SYSTEM" in
    launchd) launchctl kickstart -k "gui/$(id -u)/$(unit_label "$1")" ;;
    systemd) systemctl --user restart "$(unit_label "$1").service" ;;
  esac
}

svc_reload() {
  require_init
  case "$INIT_SYSTEM" in
    launchd)
      _svc_label=$(unit_label "$1")
      launchctl bootout "gui/$(id -u)/$_svc_label" 2>/dev/null || true
      _n=0
      while [ "$_n" -lt 50 ] && launchctl print "gui/$(id -u)/$_svc_label" >/dev/null 2>&1; do
        _n=$((_n + 1))
        sleep 0.1
      done
      if ! launchctl bootstrap "gui/$(id -u)" "$(unit_target "$1")"; then
        echo "  launchctl bootstrap refused $(unit_target "$1")" >&2
        return 1
      fi
      launchctl kickstart -k "gui/$(id -u)/$_svc_label"
      ;;
    systemd)
      systemctl --user daemon-reload
      systemctl --user enable "$(unit_label "$1").service" >/dev/null 2>&1 || true
      systemctl --user restart "$(unit_label "$1").service"
      ;;
  esac
}

svc_uninstall() {
  require_init
  case "$INIT_SYSTEM" in
    launchd)
      _svc_label=$(unit_label "$1")
      launchctl bootout "gui/$(id -u)/$_svc_label" 2>/dev/null || true
      _n=0
      while [ "$_n" -lt 300 ] && launchctl print "gui/$(id -u)/$_svc_label" >/dev/null 2>&1; do
        _n=$((_n + 1))
        sleep 0.1
      done
      if launchctl print "gui/$(id -u)/$_svc_label" >/dev/null 2>&1; then
        echo "$_svc_label is still loaded 30s after bootout; not removing its unit." >&2
        return 1
      fi
      ;;
    systemd)
      systemctl --user disable --now "$(unit_label "$1").service" >/dev/null 2>&1 || true
      _n=0
      while [ "$_n" -lt 300 ] && systemctl --user is-active --quiet "$(unit_label "$1").service"; do
        _n=$((_n + 1))
        sleep 0.1
      done
      if systemctl --user is-active --quiet "$(unit_label "$1").service"; then
        echo "$(unit_label "$1").service is still active 30s after disable --now; not removing its unit." >&2
        return 1
      fi
      ;;
  esac
  rm -f "$(unit_target "$1")"
  rm -f "$(dirname -- "$(env_file "$1")")/$(basename -- "$(unit_target "$1")").pending"
  case "$INIT_SYSTEM" in systemd) systemctl --user daemon-reload >/dev/null 2>&1 || true ;; esac
  echo "  removed      $(unit_target "$1")"
}

service_desc() {
  case "$1" in
    daemon) printf 'Reemoat daemon (agent sessions on this host)' ;;
  esac
}

esc_sed() {
  printf '%s' "$1" | sed -e 's/[\\&|]/\\&/g'
}

esc_xml() {
  printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'
}

subst_value() {
  case "$INIT_SYSTEM" in
    launchd) esc_sed "$(esc_xml "$1")" ;;
    systemd) esc_sed "$1" ;;
  esac
}

render_unit() {
  _svc="$1"
  require_init
  _node=$(resolve_bin node "$_svc")
  _git=$(resolve_bin git "deploy/deploy.sh")
  _path=$(runtime_path "$_node" "$_git")

  _target=${2:-$(unit_target "$_svc")}
  _logs=$(log_dir)
  mkdir -p "$(dirname -- "$_target")"
  if [ -n "$_logs" ]; then
    mkdir -p "$_logs"
    chmod 700 "$_logs"
  fi

  _tmp="$_target.tmp.$$"
  sed \
    -e "s|@LABEL@|$(subst_value "$(unit_label "$_svc")")|g" \
    -e "s|@SERVICE@|$(subst_value "$_svc")|g" \
    -e "s|@DESC@|$(subst_value "$(service_desc "$_svc")")|g" \
    -e "s|@EXEC@|$(subst_value "$(service_exec "$_svc")")|g" \
    -e "s|@REPO_ROOT@|$(subst_value "$REPO_ROOT")|g" \
    -e "s|@PATH@|$(subst_value "$_path")|g" \
    -e "s|@HOME@|$(subst_value "$HOME")|g" \
    -e "s|@LOG_DIR@|$(subst_value "$_logs")|g" \
    -e "s|@ENV_FILE@|$(subst_value "$(env_file "$_svc")")|g" \
    "$(unit_template "$_svc")" >"$_tmp"
  mv "$_tmp" "$_target"
}

svc_log_lines() {
  require_init
  case "$INIT_SYSTEM" in
    launchd)
      _lf="$(log_dir)/$1.log"
      if [ -f "$_lf" ]; then tail -n "${2:-200}" "$_lf"; fi
      ;;
    systemd)
      _lines=$(journalctl -q --user -u "$(unit_label "$1")" -n "${2:-200}" --no-pager 2>/dev/null || true)
      [ -n "$_lines" ] || _lines=$(journalctl -q --user-unit "$(unit_label "$1")" -n "${2:-200}" --no-pager 2>/dev/null || true)
      [ -z "$_lines" ] || printf '%s\n' "$_lines"
      ;;
  esac
}

require_deploy_tools() {
  NODE_BIN=$(resolve_bin node "deploy/deploy.sh")
  GIT_BIN=$(resolve_bin git "deploy/deploy.sh")
  PNPM_BIN=""
  for _t in "$@"; do
    [ -n "$PNPM_BIN" ] || PNPM_BIN=$(resolve_bin pnpm "deploy/deploy.sh ($_t)")
  done
}

svc_pid() {
  require_init
  case "$INIT_SYSTEM" in
    launchd)
      launchctl print "gui/$(id -u)/$(unit_label "$1")" 2>/dev/null |
        awk '$1 == "pid" && $2 == "=" { print $3; exit }'
      ;;
    systemd)
      _v=$(systemctl --user show -p MainPID --value "$(unit_label "$1").service" 2>/dev/null || true)
      [ "${_v:-0}" = "0" ] || printf '%s' "$_v"
      ;;
  esac
}

service_origin() {
  _svc="$1"
  _env=$(env_file "$_svc")
  if [ ! -f "$_env" ]; then
    printf ''
    return 0
  fi
  (
    set -a
    # shellcheck disable=SC1090
    . "$_env"
    set +a
    _host=${REEMOAT_HOST:-0.0.0.0}
    _port=${REEMOAT_PORT:-7887}
    case "$_host" in
      0.0.0.0 | '' | '*') _host=127.0.0.1 ;;
      '::' | '[::]') _host='[::1]' ;;
    esac
    [ "$_port" = "0" ] || printf 'http://%s:%s' "$_host" "$_port"
  )
}

health_probe_target() {
  _svc="$1"
  _env=$(env_file "$_svc")
  if [ ! -f "$_env" ]; then
    printf 'skip no environment file at %s' "$_env"
    return 0
  fi
  _origin=$(service_origin "$_svc")
  if [ -z "$_origin" ]; then
    printf 'skip %s listens on a kernel-assigned port' "$_svc"
  else
    printf 'ok %s/health' "$_origin"
  fi
}

http_ok() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --noproxy '*' --max-time 2 "$1" >/dev/null 2>&1
  else
    "${NODE_BIN:-node}" -e '
      fetch(process.argv[1], { signal: AbortSignal.timeout(2000) })
        .then((r) => process.exit(r.ok ? 0 : 1))
        .catch(() => process.exit(1));
    ' "$1" >/dev/null 2>&1
  fi
}

wait_healthy() {
  _svc="$1"
  _rc=0
  _ans=$(health_probe_target "$_svc") || _rc=$?
  if [ "$_rc" -ne 0 ]; then
    echo "  health: skipped (could not read $(env_file "$_svc") — rc=$_rc)" >&2
    echo "    it exists but would not source; check it for an unquoted value." >&2
    return 0
  fi
  case "$_ans" in
    'skip '*)
      echo "  health: skipped (${_ans#skip })"
      return 0
      ;;
    'ok '*) _url=${_ans#ok } ;;
    *)
      echo "  health: skipped (unrecognised probe answer for $_svc)" >&2
      return 0
      ;;
  esac

  _n=0
  while [ "$_n" -lt 30 ]; do
    if http_ok "$_url"; then
      echo "  health: ok ($_url)"
      return 0
    fi
    _n=$((_n + 1))
    sleep 1
  done

  echo "  health: FAILED after 30s ($_url)" >&2
  echo "    logs: $(log_hint "$_svc")" >&2
  return 1
}

log_hint() {
  case "$INIT_SYSTEM" in
    launchd) printf 'tail -n 50 %s/Library/Logs/reemoat/%s.log' "$HOME" "$1" ;;
    systemd)
      if [ -z "$(journalctl -q --user -u "$(unit_label "$1")" -n 1 --no-pager 2>/dev/null || true)" ] \
        && [ -n "$(journalctl -q --user-unit "$(unit_label "$1")" -n 1 --no-pager 2>/dev/null || true)" ]; then
        printf 'journalctl --user-unit %s -n 50' "$(unit_label "$1")"
      else
        printf 'journalctl --user -u %s -n 50' "$(unit_label "$1")"
      fi
      ;;
    none) printf '(no log location: this host has no supported init system)' ;;
  esac
}

detect_init
user_bus
