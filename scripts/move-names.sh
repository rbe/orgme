#!/bin/sh
# Moves the stored data of the subsystems to their new names (ADR-0025 decision
# 16). make move-names calls it with each place as KIND=FOLDER. It leaves out a
# folder that does not exist, and stops while a program runs that uses one.
# MOVE_APPLY=1 moves the data. Without it the script only prints the steps.
# MOVE_NODE_IMAGE is the Node image; empty means the Node of the host.
set -eu

scripts=$(cd "$(dirname "$0")" && pwd -P)

# The folders, one on each line, that no running container may have as a mount.
guarded=

# guard KIND FOLDER
guard() {
  case "$1" in
  # The folder of the launchers also holds the data of other programs.
  launcher)
    for name in dashboard bookmarks ernaehrung foodie odisee26 odisee; do
      guarded="$guarded$2/$name
"
    done
    ;;
  *) guarded="$guarded$2
" ;;
  esac
}

# Prints the name of each running container that has a guarded folder, a folder
# in it, or a folder above it as a mount.
containers_with_data() {
  ids=$(podman ps --quiet)
  [ -n "$ids" ] || return 0
  # Not in the pipe below, because a pipe loses the exit code of podman.
  mounts=$(printf '%s\n' "$ids" | xargs podman container inspect --format '{{.Name}}{{range .Mounts}}|{{.Source}}{{end}}') || return 1
  printf '%s\n' "$mounts" |
    GUARDED="$guarded" awk -F '|' '
      function overlap(a, b) { return index(a "/", b "/") == 1 || index(b "/", a "/") == 1 }
      BEGIN { count = split(ENVIRON["GUARDED"], folder, "\n") }
      {
        for (i = 2; i <= NF; i++)
          for (k = 1; k <= count; k++)
            if ($i != "" && folder[k] != "" && overlap($i, folder[k])) { print $1; next }
      }'
}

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
  guard "$kind" "$folder"
  folder=$(cd "$folder" && pwd -P)
  guard "$kind" "$folder"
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
if [ -n "$MOVE_NODE_IMAGE" ]; then
  used=$(containers_with_data) || {
    echo "move-names: podman could not show the running containers, so nothing was changed. Run the command again." >&2
    exit 1
  }
  if [ -n "$used" ]; then
    printf 'move-names: these containers run and use the data. Stop each one, with make stop in its checkout or with podman stop NAME:\n%s\n' "$used" >&2
    exit 1
  fi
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
