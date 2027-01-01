#!/bin/sh
# Starts the login service for make run, and prints the folder that OrgMe mounts.
# It prints nothing when OrgMe uses its own sign-in link: the image is missing, or
# OrgMe is on a port that the service does not know (ADR-0004 decision 13).
# The sign-in link goes to stderr, because make reads stdout.
#
# Use: sh scripts/login-service.sh PORT. LOGIN_IMAGE and LOGIN_STATE_DIR are in
# the environment.
set -eu

KNOWN_PORT=8444

is_wanted() {
  [ "$1" = "$KNOWN_PORT" ] && podman image exists "$LOGIN_IMAGE"
}

runs_newest_image() {
  running=$(podman container inspect -f '{{.State.Status}} {{.Image}}' orgme-login 2>/dev/null) || return 1
  [ "$running" = "running $(podman image inspect -f '{{.Id}}' "$LOGIN_IMAGE")" ]
}

start_service() {
  podman run -d --quiet --replace --name orgme-login -p 127.0.0.1:8453:8443 \
    -v "$LOGIN_STATE_DIR:/state:z" "$LOGIN_IMAGE" >/dev/null
}

print_sign_in_link() {
  podman run --rm --quiet -v "$LOGIN_STATE_DIR:/state:z" "$LOGIN_IMAGE" sign-in --to orgme >&2
}

is_wanted "$1" || exit 0
mkdir -p "$LOGIN_STATE_DIR/clients/orgme"
chmod 700 "$LOGIN_STATE_DIR"
runs_newest_image || start_service
print_sign_in_link
printf '%s\n' "$LOGIN_STATE_DIR/clients/orgme"
