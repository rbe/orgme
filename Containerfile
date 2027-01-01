# Full OrgMe image. This file compiles nothing. make build writes the tested
# esbuild bundle to build/dist, and IMAGE_PREPARE copies it into the image
# context as dist/. The bundle holds the client assets and every dependency,
# so the image needs no node_modules, no npm, and no git.
# NODE_VERSION is the Node major. The Container workflow passes the same value.
# No model runs here. OrgMe asks the AI service, another container of its pod.

ARG NODE_VERSION=24

FROM docker.io/library/node:${NODE_VERSION}-bookworm-slim

WORKDIR /app

# dist/server.cjs is the server. dist/pod-plan.cjs is the file that make run
# reads for the members of the pod (ADR-0025 decision 8). dist/sign-in-link.cjs
# prints the sign-in link of make run and make sign-in (ADR-0004 decision 12).
COPY dist/ dist/

# Root inside the container is the invoking user under rootless Podman,
# so the mounted data directory stays owned by that user.
USER root

ENV PORT=8443
ENV ORGME_HOST=0.0.0.0
ENV ORGME_HTTPS=1
ENV ORGME_DATADIR=/app/data

EXPOSE 8443

ENTRYPOINT ["node", "dist/server.cjs"]
