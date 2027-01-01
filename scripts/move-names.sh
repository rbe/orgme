#!/bin/sh
# Moves the stored data of the subsystems to their new names (ADR-0025 decision
# 16). make move-names calls it with each place as KIND=FOLDER. It leaves out a
# folder that does not exist, and stops while a program runs that uses one.
# MOVE_APPLY=1 moves the data. Without it the script only prints the steps.
# MOVE_NODE_IMAGE is the Node image; empty means the Node of the host.
set -eu

scripts=$(cd "$(dirname "$0")" && pwd -P)

# The containers of OrgMe, of the three subsystems, and of each AI service.
if [ -n "$MOVE_NODE_IMAGE" ]; then
  running=$(podman ps --format '{{.Names}}')
  used=$(printf '%s\n' "$running" | grep -E '^(orgme|dashboard|bookmarks|ernaehrung|foodie|odisee26|odisee)(-|$)|-ai(-|$)' || true)
  if [ -n "$used" ]; then
    printf 'move-names: these containers run and use the data. Stop them first with make stop:\n%s\n' "$used" >&2
    exit 1
  fi
fi

count=$#
found='
'
while [ "$count" -gt 0 ]; do
  kind=${1%%=*}
  folder=${1#*=}
  shift
  count=$((count - 1))
  if [ ! -d "$folder" ]; then
    printf 'left out, no such folder: %s\n' "$folder"
    continue
  fi
  folder=$(cd "$folder" && pwd -P)
  # make run and the launcher of OrgMe can have the same data root.
  case "$found" in
  *"
$folder
"*) continue ;;
  esac
  found="$found$folder
"
  set -- "$@" "$kind=$folder"
done
if [ "$#" -eq 0 ]; then
  echo "move-names: nothing to do. There is no data."
  exit 0
fi
[ "${MOVE_APPLY:-}" != 1 ] || set -- --apply "$@"

if [ -z "$MOVE_NODE_IMAGE" ]; then
  exec node "$scripts/move-names.mjs" "$@"
fi
# Each folder has its own path in the container, so the printed paths are real.
# The mounts change no label, because ~/.local/share holds data of other programs.
count=$#
for argument in "$@"; do
  case "$argument" in
  *=*) set -- "$@" -v "${argument#*=}:${argument#*=}" ;;
  esac
done
# The arguments of the program go behind the mounts and the image.
set -- "$@" "$MOVE_NODE_IMAGE" node /scripts/move-names.mjs
while [ "$count" -gt 0 ]; do
  set -- "$@" "$1"
  shift
  count=$((count - 1))
done
exec podman run --rm --network=none --security-opt label=disable -v "$scripts:/scripts:ro" "$@"
