#!/bin/sh
# make images: builds the local image of each checkout beside this one, one after
# the other. Each checkout runs its own make build and make image, as the owner
# types them there. A failure does not stop the next build. The end lists what
# was built and from which commit.
#
#   build-images.sh NAME...
#
# IMAGES_CHECKOUTS  the folder that holds the checkouts
# IMAGES_OWN        the checkout of this script, wherever it is
# IMAGES_PULL       not empty pulls the default branch of each checkout first
# IMAGES_ONLY       not empty when the owner chose the names: a missing checkout then fails
# IMAGES_MAKE       the make command
set -eu

checkouts=$IMAGES_CHECKOUTS
own_checkout=${IMAGES_OWN:-}
pull=${IMAGES_PULL:-}
only=${IMAGES_ONLY:-}
make_command=${IMAGES_MAKE:-make}
report=
failed=0

# The options of the outer make, and what it sets for OrgMe, must not change the
# build of a checkout. Another variable that the owner sets does reach each build.
unset MAKEFLAGS MFLAGS MAKEOVERRIDES MAKELEVEL ONLY PULL V LAUNCH_ARGS LAUNCH_PREPARE

add_to_report() {
  report="$report  $1
"
}

add_failure() {
  failed=1
  add_to_report "failed    $1"
}

has_open_changes() {
  test -n "$(git -C "$1" status --porcelain --untracked-files=no)"
}

branch_of() {
  git -C "$1" symbolic-ref --quiet --short HEAD || echo "no branch"
}

default_branch_of() {
  git -C "$1" ls-remote --symref origin HEAD | sed -n 's|^ref: refs/heads/\(.*\)[[:space:]]HEAD$|\1|p'
}

commit_of() {
  git -C "$1" log -1 --format='%h of %cd' --date=short
}

# Sets not_pulled to the reason when the checkout stays as it is.
pull_default_branch() {
  default=$(default_branch_of "$1")
  if [ -z "$default" ]; then return 1; fi
  if [ "$(branch_of "$1")" != "$default" ]; then
    not_pulled=", not pulled: it is not on $default"
  elif has_open_changes "$1"; then
    not_pulled=", not pulled: it has open changes"
  else
    git -C "$1" pull --quiet --prune --ff-only
  fi
}

checkout_of() {
  if [ "$1" = "$(basename "$own_checkout")" ]; then
    printf '%s' "$own_checkout"
  else
    printf '%s' "$checkouts/$1"
  fi
}

is_checkout() {
  test -f "$1/Makefile" && test -e "$1/.git"
}

build_image() {
  "$make_command" --no-print-directory -C "$1" build </dev/null &&
    "$make_command" --no-print-directory -C "$1" image </dev/null
}

describe_checkout() {
  changes=
  if has_open_changes "$1"; then changes=" with open changes"; fi
  printf '%s, commit %s%s%s' "$(branch_of "$1")" "$(commit_of "$1")" "$changes" "$not_pulled"
}

update_image() {
  name=$1
  checkout=$(checkout_of "$name")
  not_pulled=
  printf '\nimages: %s\n' "$name"
  if ! is_checkout "$checkout"; then
    if [ -n "$only" ]; then
      add_failure "$name: there is no checkout in $checkout"
    else
      add_to_report "left out  $name: there is no checkout in $checkout"
    fi
  elif [ -n "$pull" ] && ! pull_default_branch "$checkout"; then
    add_failure "$name: git could not pull, so the image was not built"
  elif build_image "$checkout"; then
    add_to_report "built     $name: $(describe_checkout "$checkout")"
  else
    add_failure "$name: $(describe_checkout "$checkout")"
  fi
}

# Without these traps a shell goes on with the next checkout after Ctrl-C.
trap 'exit 130' INT
trap 'exit 143' TERM

for name in "$@"; do update_image "$name"; done
printf '\nimages:\n%s' "$report"
exit "$failed"
