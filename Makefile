# Project Makefile
# The Make contract is the r-project-setup skill and the delivery contract is the
# r-github-pipeline skill. This file sets the command variables, includes sdlc.mk
# from the installed skill before any target, and defines the project targets.
# It defines no contract target again. Change what setup, build, test,
# editorconfig, format, format-fix, lint, integration, coverage, test-changed,
# docs, login or publish-container does through its command variable.
# `make dev` is the Vite dev server. `make ci` is the shared target: setup,
# build, editorconfig, format, lint, test, integration, coverage, docs, report.
# It does not publish. `make run` / `make stop` are the Podman HTTPS server.
# No target needs Node on the host: every npm and node call runs in NODE_IMAGE
# under Podman, so a laptop needs only make, git, and Podman. node_modules is
# the Linux install from that image (`make setup`).
#
# Podman is the only container engine.
# sdlc.mk owns help, version, ci, report, and the cleanups. Include it before any target.
# The shell is the POSIX sh of Make. The recipes use no shell flag from this file.

MAKEFLAGS += --warn-undefined-variables
# Used by verbose mode (`make V=1 …`); define so --warn-undefined-variables stays quiet.
V ?=
# `make version PRINT=tag` prints the vX.Y.Z tag. Empty prints MAJOR.MINOR.PATCH-run.
PRINT ?=
# sdlc.mk reads these. Empty means a normal publish: no dry run, tag comes from version.
DRY_RUN ?=
PUBLISHED_TAG ?=

# Product. NAME is the name of the npm package, of the GitHub repository, and of
# the image ghcr.io/rbe/orgme. The branch that publishes is main.
NAME ?= orgme
OWNER ?= rbe
# PORT, API_PORT and PREVIEW_PORT are ports inside the container. DEV_PORT is
# the port of the Vite dev server, the same in the container and on the host.
# The host side of every `podman run -p` is a *_HOST_PORT in 8000-8999, so a
# user without admin rights can bind it (ADR-0018). DEV_PORT is in this range. https://127.0.0.1:$(RUN_HOST_PORT) is `make run`.
# RUN_HOST_PORT is the host port of this project. references/ports.md of
# r-github-pipeline holds the port rules.
PORT ?= 8443
DEV_PORT ?= 8175
RUN_HOST_PORT ?= 8444
PREVIEW_HOST_PORT ?= 8173
# DATA_DIR is the host folder that holds the OrgMe data root. A relative path
# starts at the checkout, an absolute path is used as it is: make run DATA_DIR=/srv/orgme.
# Make does not expand ~. Let the shell expand it: make run DATA_DIR="$$HOME/OrgMe".
DATA_DIR ?= data
DATA_ENV ?= ORGME_DATADIR
API_PATH ?= /api/session
# DEMO_DIR is the demo folder of make demo-data: orgme/ in it is a complete data
# root, and to-import/ holds files to import by hand. DEMO=1 on the command line
# makes that data root the DATA_DIR of make run and the dev servers, so they
# never read the data of the owner: make run DEMO=1.
DEMO =
DEMO_DIR ?= build/demo
DEMO_PATH = $(abspath $(DEMO_DIR))
ifeq ($(DEMO),1)
DATA_DIR = $(DEMO_DIR)/orgme
# Only the first Make checks, and make demo-data itself needs no demo data.
ifeq ($(MAKELEVEL)$(filter demo-data,$(MAKECMDGOALS)),0)
ifneq ($(shell test -f "$(DEMO_PATH)/.demo-data" && echo yes),yes)
$(error The demo data is missing in $(DEMO_PATH). Run make demo-data first)
endif
endif
endif
DATA_PATH = $(abspath $(DATA_DIR))
# REELBOX_DOWNLOADS is a host folder that make run mounts as the downloads folder
# of reelbox, in place of DATA_DIR/reelbox/downloads (ADR-0025 decision 6). Set
# it in the environment or on the command line. Empty: the folder in the data
# root. DEMO=1 never mounts it. The script checks the path and prints it. $(value)
# and the single quotes keep each character of the path as the owner wrote it.
REELBOX_DOWNLOADS ?=
REELBOX_DOWNLOADS_CMD = sh scripts/reelbox-downloads.sh '$(if $(filter 1,$(DEMO)),,$(subst ','\'',$(value REELBOX_DOWNLOADS)))'
SMOKE_NEEDLE ?= signedIn

PACKAGE ?= $(OWNER)/$(NAME)
KEEP_VERSIONS ?= 2
HELP_LEAD ?= OrgMe. Vite dev server: http://127.0.0.1:$(DEV_PORT). make run is https://127.0.0.1:$(RUN_HOST_PORT). Image smoke: GET $(API_PATH) contains "$(SMOKE_NEEDLE)".
# The overview of make help: the default list of help.mk, and images.
HELP_COMMANDS = setup build test gates dev images run sign-in stop install all pull-request doctor

NODE_VERSION ?= 24
NODE_IMAGE ?= node:$(NODE_VERSION)-bookworm-slim
# curl runs in this image for the smoke check of make build. It joins the
# network of the smoke container, so no port of the host is used.
CURL_IMAGE ?= curlimages/curl:8.17.0

# sdlc.mk and container.mk read these. CI sets them. Empty on a laptop.
GITHUB_REPOSITORY ?=
GITHUB_SHA ?=
GITHUB_RUN_NUMBER ?=

# r-node (node.mk) builds the podman run line of $(NODE). NODE_USER is empty,
# so the container runs as root: the tests install git with apt-get (NODE_GIT).
# NODE_RUN_ARGS adds the environment of the jobs. GITHUB_TOKEN is the job token.
NODE_USER =
NODE_ENV_ARGS = -e NODE_VERSION="$(NODE_VERSION)" -e GITHUB_TOKEN -e GITHUB_RUN_NUMBER -e GITHUB_REF -e GITHUB_REF_NAME -e GITHUB_SHA -e GITHUB_REPOSITORY -e GITHUB_SERVER_URL
NODE_RUN_ARGS = $(NODE_ENV_ARGS)

# The test suite reads the tracked tree with git. The slim Node image does not
# ship git, so npm test and coverage install it first.
NODE_GIT = apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends git ca-certificates && git config --global --add safe.directory /work

# Host mode (TOOLS=host of r-project-setup): npm and node run from PATH, for a
# machine without Podman, such as a cloud session. The host has git already. make
# format and make lint then need shfmt and shellcheck on PATH too.
ifeq ($(value TOOLS),host)
NODE_GIT = true
# ESLint here has no ignore for build/, so the pinned Python tools of host mode
# stay outside the checkout.
HOST_TOOLS_DIR ?= $(HOME)/.cache/orgme-host-tools
endif

# Dev servers (dev, dev-server, preview) in the full Node image: same Node,
# plus `ps`, which concurrently needs to stop its children (the slim image has
# none, so Ctrl-C crashed it before the API flushed its last write).
# Ports are published on 127.0.0.1 only; the servers listen on 0.0.0.0 inside
# the container so the published port reaches them. DATA_DIR is mounted at
# /data, the same folder `make run` uses. From a terminal the container
# gets a TTY, so Ctrl-C reaches every process in it, as it does without Podman.
API_PORT ?= 8765
API_HOST_PORT ?= 8765
PREVIEW_PORT ?= 4173
# SETTINGS_PATH holds the login of iCloud, outside the data root
# (ADR-2027-01-01-rs6). The label z is shared, because each container of OrgMe
# mounts it. --tz=local: see RUN_ARGS.
SETTINGS_PATH = $${ORGME_SETTINGS_DIR:-$${XDG_CONFIG_HOME:-$$HOME/.config}/orgme}
SETTINGS_MOUNT = -e ORGME_SETTINGS_DIR=/settings -v "$(SETTINGS_PATH):/settings:z"
SETTINGS_PREPARE = mkdir -p "$(SETTINGS_PATH)" && chmod 700 "$(SETTINGS_PATH)"
DEV_DATA_ARGS = --tz=local -e ORGME_HOST=0.0.0.0 -v "$(DATA_PATH)":/data:Z -e $(DATA_ENV)=/data $(SETTINGS_MOUNT)
# make dev is the shared target dev of r-node (node.mk). It runs the API and
# Vite in one container and publishes DEV_PORT and the API port.
DEV_SERVER = 1
DEV_IMAGE = $(NODE_DEPS_IMAGE)
DEV_RUN_ARGS = $(DEV_DATA_ARGS) -p 127.0.0.1:$(API_HOST_PORT):$(API_PORT)
DEV_CMD = node_modules/.bin/concurrently "npm run sign-in-link -- http://127.0.0.1:$(DEV_PORT) && npm run dev:server" "npm run dev:client -- --host $(DEV_ADDRESS) --port $(DEV_PORT) --strictPort"
# dev-server and preview run through $(NODE) of r-node. For these two targets
# only, NODE_IMAGE is NODE_DEPS_IMAGE, and NODE_RUN_ARGS adds -it, --init, the
# data folder, and the published ports of DEV_PORTS. Host mode runs them from PATH.
NODE_TTY := $(shell [ -t 0 ] && printf '%s' -it)
NODE_DEV_TARGETS = preview dev-server
$(NODE_DEV_TARGETS): NODE_IMAGE = $(NODE_DEPS_IMAGE)
$(NODE_DEV_TARGETS): NODE_RUN_ARGS = $(NODE_ENV_ARGS) $(NODE_TTY) --init $(DEV_DATA_ARGS) $(DEV_PORTS)
preview: DEV_PORTS = -p 127.0.0.1:$(PREVIEW_HOST_PORT):$(PREVIEW_PORT)
dev-server: DEV_PORTS = -p 127.0.0.1:$(API_HOST_PORT):$(API_PORT)

# The command variables of the Make contract. A # inside one is written \#.
# The contract targets are not defined here. NODE_SETUP and NODE_DEPS come from
# node.mk of r-node. The log wrapper of the contract writes the summaries.
SETUP_CMD = $(NODE_SETUP)
# make build writes the esbuild bundle to build/dist: server.cjs holds the
# server and the client assets, and pod-plan.cjs and sign-in-link.cjs are the
# files of make run and make sign-in. The
# image copies that output and compiles nothing.
BUILD_CMD = set -eu; \
	$(NODE_DEPS); \
	$(NODE) node scripts/build-bundle.mjs; \
	rm -rf build/dist; \
	mkdir -p build/dist; \
	cp dist/server.cjs dist/pod-plan.cjs dist/sign-in-link.cjs build/dist/; \
	$(THIS_MAKE) --no-print-directory image-ci
# make test runs the project checks and the unit tests. Lint, format and
# EditorConfig are their own targets. make coverage runs the suite once more with coverage.
TEST_CMD = set -eu; \
	$(NODE_DEPS); \
	$(NODE) sh -c '$(NODE_GIT) && npm test'
# SHFMT and SHELLCHECK of r-shell (shell.mk) check the scripts of SHELL_FILES.
SHELL_FILES = scripts/build-images.sh scripts/move-names.sh scripts/reelbox-downloads.sh
FORMAT_CMD = set -eu; $(NODE_DEPS); $(NODE) npm run format:check; $(SHFMT) -d $(SHELL_FILES)
FORMAT_FIX_CMD = set -eu; $(NODE_DEPS); $(NODE) npm run format; $(SHFMT) -w $(SHELL_FILES)
# make lint also runs tsc --noEmit for both tsconfig files (NODE_TYPECHECK of r-node).
TYPECHECK_PROJECTS = tsconfig.client.json tsconfig.server.json
LINT_CMD = set -eu; $(NODE_DEPS); $(NODE) npm run lint && $(NODE_TYPECHECK) && $(SHELLCHECK) -x $(SHELL_FILES)
# There is no integration test.
INTEGRATION_CMD = true
# Vitest workers write no V8 coverage, so there is no coverage map. diff-cover
# reads the lcov file of the client and of the server. The client paths are
# relative to client/.
COVERAGE_REPORTS = build/coverage/client/lcov.info@client build/coverage/server/lcov.info
COVERAGE_CMD = set -eu; \
	$(NODE_DEPS); \
	mkdir -p build/coverage build/test-results; \
	$(NODE) sh -c '$(NODE_GIT) && npm run test:client:coverage -- --coverage.reporter=lcov && npm run test:server:coverage -- --coverage.reporter=lcov'; \
	$(DIFF_COVER_ALL)
RENDER_DOCS = 1
DOCS_OPTIONS = --index-title "OrgMe docs"
PUBLISH_IMAGE = 1

# The image targets come from container.mk. make build builds the image once
# and runs the smoke check. The image holds build/dist (IMAGE_FROM_DIST), so
# the image build needs no secret.
IMAGE_FROM_DIST = 1
IMAGE_BUILD_ARGS = --build-arg NODE_VERSION=$(NODE_VERSION) --label org.opencontainers.image.title=$(NAME)
SMOKE_PATH = $(API_PATH)
SMOKE_PAGE_NEEDLE = id="root"
SMOKE_RUN_ARGS = -e ORGME_HOST=0.0.0.0 -e ORGME_HTTPS=1 -e ORGME_DATADIR=/app/data

# make run and make stop come from container.mk (RUN_IMAGE = 1, R-179, R-189,
# R-190). run starts one Podman pod (ADR-0025 decision 8). The pod publishes
# only the OrgMe port. OrgMe is the container $(NAME) in the pod $(POD)
# (default $(NAME)-pod). Each subsystem that dist/pod-plan.cjs prints from
# $(DATA_DIR)/subsystems.json is the container $(POD)-<name>, from the image
# $(SUBSYSTEM_IMAGE_PREFIX)<name>:$(SUBSYSTEM_IMAGE_TAG). That is the image that
# `make image` builds in the checkout of the subsystem. Its data folder is
# $(DATA_DIR)/<name>, mounted at /data, with the token file /data/token (rule 6
# of rbe/orgme-contract). A subsystem without its image is left out with one
# line, and OrgMe starts without it (decision 9). POD_MEMBERS_CMD stores the
# output of pod-plan.cjs before it reads it, so a failing pod-plan.cjs stops run.
#
# The first member is always the AI service of rbe/orgme-ai (ADR-0007 decision
# 9): the container $(POD)-ai from AI_IMAGE. It writes the token and the
# certificate of each app to AI_DATA_DIR/clients/<app>. AI_DATA_DIR is outside
# the data root, and OrgMe mounts only its own folder of it, read only, so OrgMe
# sees neither the token of another app nor the key of the service (rule 18 of
# rbe/orgme-contract). Both containers use the folder, so its label z is shared.
# The settings of the AI are not in the data root: every copy
# of the service on this machine mounts AI_SETTINGS_DIR, so the label z is
# shared. On a Mac the service needs ORGME_PODMAN_MACHINE=1 to find a model
# server of the Mac. AGENT_MEMORY_DIR holds the notes of the tool Memory, which
# the owner can open and read. With DEMO=1 a folder of the demo takes its place, so the
# demo never reads the notes of the owner. POD_MEMBER_PREPARE sets the arguments of a member as the
# positional parameters of the shell, because the two kinds of member differ.
# --tz=local gives each container the time zone of this machine. Without it a
# note that is written after midnight goes to the day before.
SUBSYSTEM_IMAGE_PREFIX ?= localhost/
SUBSYSTEM_IMAGE_TAG ?= local
SUBSYSTEM_DATA_ENV ?= ORGME_SUBSYSTEM_DIR
ARGS ?=
RUN_IMAGE = 1
HOST_PORT = $(RUN_HOST_PORT)
RUN_PREPARE = $(REELBOX_DOWNLOADS_CMD) >/dev/null || exit 1; mkdir -p "$(DATA_PATH)" "$(AI_DATA_DIR)/clients/orgme" $(foreach app,$(AI_SUBSYSTEMS),"$(AI_DATA_DIR)/clients/$(app)") && chmod 700 "$(AI_DATA_DIR)" && $(SETTINGS_PREPARE) || exit 1; $(LOGIN_PREPARE)
# The sign-in link (ADR-0004 decision 12). make run prints it before OrgMe
# starts, because RUN_PREPARE is the step that container.mk offers. make sign-in
# prints a new one from the running container.
SIGN_IN_ADDRESS = https://127.0.0.1:$(HOST_PORT)
PRINT_SIGN_IN_LINK = podman run --rm --quiet --entrypoint node -e $(DATA_ENV)=/app/data -v "$(DATA_PATH):/app/data:Z" "$(LOCAL_IMAGE)" dist/sign-in-link.cjs "$(SIGN_IN_ADDRESS)"
# The login service of rbe/orgme-login (rule 20 of rbe/orgme-contract) signs the
# browser in for OrgMe and for each app that runs on its own. One container serves
# all of them, so it is not in the pod, and make stop leaves it running. make run
# starts it when it does not run, or when its image is newer. It prints its
# sign-in link, and OrgMe mounts only its own client folder, read only. Without
# the image, OrgMe signs the browser in with its own link, and also on another
# RUN_HOST_PORT, because the service knows only this address. LOGIN_PREPARE sets the
# shell variable login_client, which LOGIN_ARGS reads in the same recipe.
LOGIN_HOST_PORT = 8444
LOGIN_IMAGE ?= $(SUBSYSTEM_IMAGE_PREFIX)orgme-login:$(SUBSYSTEM_IMAGE_TAG)
LOGIN_STATE_DIR ?= $${XDG_STATE_HOME:-$$HOME/.local/state}/orgme-login
LOGIN_RUNS = [ "$$(podman container inspect -f '{{.State.Status}} {{.Image}}' orgme-login 2>/dev/null)" = "running $$(podman image inspect -f '{{.Id}}' "$(LOGIN_IMAGE)")" ]
LOGIN_START = podman run -d --quiet --replace --name orgme-login -p 127.0.0.1:8453:8443 -v "$(LOGIN_STATE_DIR):/state:z" "$(LOGIN_IMAGE)" >/dev/null
LOGIN_PREPARE = login_client=; if [ "$(HOST_PORT)" = $(LOGIN_HOST_PORT) ] && podman image exists "$(LOGIN_IMAGE)"; then \
	  mkdir -p "$(LOGIN_STATE_DIR)/clients/orgme" && chmod 700 "$(LOGIN_STATE_DIR)" || exit 1; \
	  $(LOGIN_RUNS) || $(LOGIN_START) || exit 1; \
	  podman run --rm --quiet -v "$(LOGIN_STATE_DIR):/state:z" "$(LOGIN_IMAGE)" sign-in --to orgme || exit 1; \
	  login_client="$(LOGIN_STATE_DIR)/clients/orgme"; \
	else $(PRINT_SIGN_IN_LINK); fi
LOGIN_ARGS = $${login_client:+-e ORGME_LOGIN_CLIENT_DIR=/login-client -v "$$login_client:/login-client:ro,z"}
AI_IMAGE ?= $(SUBSYSTEM_IMAGE_PREFIX)orgme-ai:$(SUBSYSTEM_IMAGE_TAG)
AI_SETTINGS_DIR ?= $${XDG_CONFIG_HOME:-$$HOME/.config}/orgme-ai
AI_DATA_DIR ?= $${XDG_STATE_HOME:-$$HOME/.local/state}/orgme-ai/$(POD)
AGENT_MEMORY_DIR ?= $(HOME)/OrgMe/agent-memory
AGENT_MEMORY_PATH = $(if $(filter 1,$(DEMO)),$(DEMO_PATH)/agent-memory,$(abspath $(AGENT_MEMORY_DIR)))
# The subsystems that ask the AI service themselves. Each one mounts only its own client
# folder, read only (ADR-0025 decision 15).
AI_SUBSYSTEMS = foodie emailtodisk
AI_MAC_ENV = $(if $(filter Darwin,$(shell uname -s)),-e ORGME_PODMAN_MACHINE=1)
RUN_ARGS = --tz=local -e ORGME_HOST=0.0.0.0 -e ORGME_HTTPS=1 -e ORGME_AI_CLIENT_DIR=/ai-client -v "$(AI_DATA_DIR)/clients/orgme:/ai-client:ro,z" -e $(DATA_ENV)=/app/data -v "$(DATA_PATH):/app/data:Z" $(SETTINGS_MOUNT) $(LOGIN_ARGS)
POD_MEMBERS_CMD = plan=$$(podman run --rm --quiet --entrypoint node -e $(DATA_ENV)=/app/data -v "$(DATA_PATH):/app/data:ro,Z" "$(LOCAL_IMAGE)" dist/pod-plan.cjs) || exit 1; echo "ai $(AI_IMAGE)"; printf '%s\n' "$$plan" | while read -r name port; do if [ -n "$$name" ]; then echo "$$name $(SUBSYSTEM_IMAGE_PREFIX)$$name:$(SUBSYSTEM_IMAGE_TAG)"; fi; done
POD_MEMBER_PREPARE = if [ "$$name" = ai ]; then \
	  mkdir -p "$(AI_SETTINGS_DIR)" "$(AGENT_MEMORY_PATH)" && chmod 700 "$(AI_SETTINGS_DIR)" "$(AGENT_MEMORY_PATH)" || exit 1; \
	  set -- -v "$(AI_DATA_DIR):/data:z" -v "$(AI_SETTINGS_DIR):/settings:z" -v "$(AGENT_MEMORY_PATH):/memory:z" -e ORGME_AI_MEMORY_DIR=/memory $(AI_MAC_ENV); \
	else \
	  mkdir -p "$(DATA_PATH)/$$name" || exit 1; \
	  set -- -v "$(DATA_PATH)/$$name:/data:Z" -e ORGME_TOKEN_FILE=/data/token; \
	  case " $(AI_SUBSYSTEMS) " in *" $$name "*) set -- "$$@" -v "$(AI_DATA_DIR)/clients/$$name:/ai-client:ro,z" -e ORGME_AI_CLIENT_DIR=/ai-client ;; esac; \
	  if [ "$$name" = reelbox ]; then \
	    downloads=$$($(REELBOX_DOWNLOADS_CMD)) || exit 1; \
	    if [ -n "$$downloads" ]; then \
	      printf 'pod: reelbox downloads in %s\n' "$$downloads"; \
	      set -- "$$@" -v "$$downloads:/data/downloads:z"; \
	    fi; \
	  fi; \
	fi
POD_MEMBER_ARGS = --tz=local -e $(SUBSYSTEM_DATA_ENV)=/data "$$@"
# make install writes the launcher $(PREFIX)/bin/$(NAME) (container.mk). The
# launcher runs the OrgMe image alone, with the same environment and data mount
# as make run, on 127.0.0.1:$(HOST_PORT). The data root is $ORGME_DATADIR, else
# ~/Documents/OrgMe, created when missing. The pod members (the AI service
# and the subsystems) are not part of the launcher: only make run starts them.
INSTALL_LAUNCHER = 1
LAUNCH_DATA = -e $(DATA_ENV)=/app/data -v "$$(d=$${$(DATA_ENV):-$$HOME/Documents/OrgMe}; mkdir -p "$$d"; printf '%s' "$$d"):/app/data:Z"
LAUNCH_SETTINGS = -e ORGME_SETTINGS_DIR=/settings -v "$$(d=$(SETTINGS_PATH); mkdir -p "$$d"; chmod 700 "$$d"; printf '%s' "$$d"):/settings:z"
# The launcher prints the sign-in link first. An older image has no such program and
# needs no sign-in, so the launcher goes on. $$image is a variable of its script.
LAUNCH_PREPARE = podman run --rm --quiet --entrypoint node $(LAUNCH_DATA) "$$image" dist/sign-in-link.cjs "$(SIGN_IN_ADDRESS)" || printf "%s\n" "$(NAME): no sign-in link. Print one with make sign-in when OrgMe runs." >&2
LAUNCH_ARGS = --tz=local -e ORGME_HOST=0.0.0.0 -e ORGME_HTTPS=1 $(LAUNCH_DATA) $(LAUNCH_SETTINGS)

# After a push to the default branch passed, the CI job release-tag tags the
# version of this file, if it is higher than the newest v* tag.
TAG_VERSION_FILE = package.json

include .claude/skills/r-github-pipeline/sdlc.mk
include .claude/skills/r-node/node.mk
include .claude/skills/r-shell/shell.mk

# Sub-invocations: $(MAKE) preserves jobserver / recursion semantics; --no-print-directory avoids "Entering directory" noise.
SUBMAKE := $(MAKE) --no-print-directory

# Verbose recipes: `make V=1 test` (or any target) prints each $(SUBMAKE) line like plain @-less recipes.
ifeq ($(V),1)
Q :=
else
Q := @
endif

# The data folder must exist before Podman mounts it.
dev: data-folder

data-folder:
	@mkdir -p "$(DATA_PATH)"
	@$(SETTINGS_PREPARE)

preview: ensure-deps data-folder ## Vite production build, then serve it at http://127.0.0.1:8173
	@echo "Serving preview at http://127.0.0.1:$(PREVIEW_HOST_PORT)…"
	$(Q)$(NODE) sh -c 'npm run build && npm run preview -- --host 0.0.0.0 --port $(PREVIEW_PORT)'

dev-server: ensure-deps data-folder ## Run API server only (tsx) at http://127.0.0.1:8765
	@echo "Running dev server…"
	$(Q)$(NODE) npm run dev:server

# An internal step of the dev targets: node_modules, the archive of setup, or
# npm ci. It runs in a sub-make, so the NODE_RUN_ARGS of a dev target do not
# reach npm ci.
ensure-deps:
	$(Q)$(SUBMAKE) _ensure-deps

_ensure-deps:
	@$(NODE_DEPS)

# make demo-data writes the demo folder anew (ADR-0006 decision 8). Each program
# writes its own data: OrgMe here, and a subsystem of DEMO_SUBSYSTEMS with the
# target demo-data of its checkout, a folder beside this one. A subsystem
# without that checkout or that target is left out with one line. The variable
# demo is /demo in Podman and the folder itself in host mode.
DEMO_SUBSYSTEMS ?= bookmarks foodie erechnung finance odisee reelbox emailtodisk
SUBSYSTEM_CHECKOUTS ?= ..
DEMO_TARGET = $(if $(filter host,$(value TOOLS)),$(DEMO_PATH),/demo)
_demo-data: NODE_RUN_ARGS = $(NODE_ENV_ARGS) -v "$(DEMO_PATH)":/demo:Z
_demo-data:
	@mkdir -p "$(DEMO_PATH)"
	$(Q)$(NODE) node_modules/.bin/tsx server/src/demo/demoDataMain.ts "$(DEMO_TARGET)"

demo-data: ensure-deps ## Write invented data for OrgMe and its subsystems to DEMO_DIR. Then: make run DEMO=1
	$(Q)$(SUBMAKE) _demo-data
	@set -eu; for name in $(DEMO_SUBSYSTEMS); do \
	  checkout="$(SUBSYSTEM_CHECKOUTS)/$$name"; \
	  if grep -q '^demo-data:' "$$checkout/Makefile" 2>/dev/null; then \
	    $(SUBMAKE) -C "$$checkout" demo-data DEMO_DIR="$(DEMO_PATH)"; \
	  else echo "demo-data: $$name is left out, $$checkout has no target demo-data."; fi; \
	done
	@echo "demo-data: $(DEMO_PATH). Start it with make run DEMO=1. The files to import are in to-import/."

# make images builds the images that make run starts: the login service, the AI
# service, the subsystems, and OrgMe last (ADR-0025 decision 8). Each name is a checkout, a
# folder beside this one. ONLY replaces the list. PULL=1 pulls the default branch
# of each checkout first. The recipe names MAKE_COMMAND, because make -n runs a
# line that names MAKE.
IMAGE_CHECKOUTS ?= orgme-login orgme-ai $(DEMO_SUBSYSTEMS) $(notdir $(CURDIR))
ONLY ?=
PULL ?=
images: ## Build the images of the login service, the AI service, the subsystems, and OrgMe. ONLY="NAME NAME" builds some, PULL=1 pulls first
	@IMAGES_CHECKOUTS="$(SUBSYSTEM_CHECKOUTS)" IMAGES_PULL="$(PULL)" IMAGES_ONLY="$(strip $(ONLY))" IMAGES_OWN="$(CURDIR)" IMAGES_MAKE="$(MAKE_COMMAND)" \
	  sh scripts/build-images.sh $(or $(strip $(ONLY)),$(IMAGE_CHECKOUTS))

# make move-names moves the stored data of bookmarks, foodie, and odisee from their
# old names (ADR-0025 decision 16). It looks at the data root of make run and of the
# launcher, at the folders of the AI service of every pod, and at the folders of
# the launchers. It prints the steps and changes nothing until APPLY=1.
APPLY ?=
move-names: ## Move the data of bookmarks, foodie, and odisee from their old names. Prints the steps; APPLY=1 moves it
	@MOVE_APPLY="$(APPLY)" MOVE_NODE_IMAGE="$(if $(filter host,$(value TOOLS)),,$(NODE_IMAGE))" sh scripts/move-names.sh \
	  "data-root=$(DATA_PATH)" "data-root=$${$(DATA_ENV):-$$HOME/Documents/OrgMe}" \
	  "ai-settings=$(AI_SETTINGS_DIR)" "ai-state=$${XDG_STATE_HOME:-$$HOME/.local/state}/orgme-ai" \
	  "launcher=$${XDG_DATA_HOME:-$$HOME/.local/share}"

# A new sign-in link from the OrgMe that runs: the container of make run, or the
# one of the launcher.
sign-in: ## Print a new sign-in link for the browser. OrgMe must run (make run or the launcher)
	@for name in "$(NAME)" "$(NAME)-launcher"; do \
	  if podman container inspect -f "{{.State.Status}}" "$$name" 2>/dev/null | grep -qx running; then \
	    if podman exec "$$name" sh -c 'test -n "$$ORGME_LOGIN_CLIENT_DIR"'; then \
	      exec podman exec orgme-login node server/main.js sign-in --to orgme; \
	    fi; \
	    exec podman exec "$$name" node dist/sign-in-link.cjs "$(SIGN_IN_ADDRESS)"; \
	  fi; \
	done; \
	echo "sign-in: OrgMe does not run. Start it with make run, which prints a link. If make dev runs, start that again." >&2; exit 1

clean: ## Remove build outputs: dist/ (Vite)
	@echo "Removing dist/"
	$(Q)rm -rf dist

.PHONY: \
	preview \
	dev-server \
	data-folder \
	ensure-deps \
	_ensure-deps \
	demo-data \
	_demo-data \
	move-names \
	images \
	sign-in \
	clean
