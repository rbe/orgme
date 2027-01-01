#!/bin/sh
# Prints the host folder that make run mounts as the downloads folder of
# reelbox (ADR-0025 decision 6). The one argument is REELBOX_DOWNLOADS. A ~/ at
# its start is the home folder. An empty argument prints nothing: the downloads
# stay in the data root. A path that Podman cannot mount stops with a message.
set -eu

folder=${1:-}

fail() {
  printf 'REELBOX_DOWNLOADS %s: %s\n' "$1" "$folder" >&2
  exit 1
}

case "$folder" in
'') exit 0 ;;
[~]/*) folder=$HOME/${folder#??} ;;
esac
case "$folder" in
*:*) fail "must not contain a colon" ;;
/*) ;;
*) fail "must be an absolute path or start with ~/" ;;
esac
[ -d "$folder" ] || fail "names no folder"
case "$(cd "$folder" && pwd -P)" in
/ | // | "$(cd "$HOME" && pwd -P)") fail "must be a folder that holds only downloads" ;;
esac
printf '%s\n' "$folder"
