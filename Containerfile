# =============================================================================
# Indentia Scholar - one image: BFF (node:http, Node type stripping, no server
# build) + Vite SPA in dist/ + the gold dataset. Only the assistant has npm
# packages at run time (pi SDK, d3, a code parser; in assistent/). The rest of
# the server does without, and keeps working when the assistant is off.
#
# Nothing is fetched at run time: no CDN fonts, no remote data. The IndentiaGraph
# runs next to it as a separate container and is filled by the BFF at start.
#
# Buildah only. LABEL values stay strictly ASCII: Quay answers HTTP 500 on the
# manifest push when a label holds a multi-byte character.
# =============================================================================
ARG NODE_IMAGE=docker.io/library/node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build
ARG NPM_REGISTRY=https://registry.npmjs.org
# Baked into the SPA (vite `base`); must equal APP_BASE_PATH of the running BFF.
ARG APP_BASE_PATH=/scholar
ENV CI=true
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY vendor ./vendor
COPY assistent/package.json ./assistent/package.json
# The package manager comes through npm, in the version package.json names.
RUN npm install -g --registry=${NPM_REGISTRY} "$(node -p 'require("./package.json").packageManager')" && pnpm --version
RUN pnpm install --frozen-lockfile --registry=${NPM_REGISTRY}
COPY . .
RUN pnpm typecheck
RUN APP_BASE_PATH=${APP_BASE_PATH} pnpm exec vite build
# The assistant with only its own production packages.
RUN pnpm --filter @indentia/scholar-assistent deploy --prod /runtime/assistent
# Offline guard: the page and its stylesheets may not load anything from another host.
RUN set -eu; \
    if grep -En "(src|href)=[\"']?(https?:)?//" dist/index.html; then \
      echo "dist/index.html loads an external resource" >&2; exit 1; fi; \
    if grep -REno --include='*.css' "(url\(|@import)[^)]{0,3}[\"']?(https?:)?//[^)\"' ]+" dist; then \
      echo "a stylesheet in dist/ loads an external resource" >&2; exit 1; fi

FROM ${NODE_IMAGE} AS runtime
ARG DEBIAN_MIRROR=http://deb.debian.org/debian
ARG DEBIAN_SECURITY_MIRROR=http://deb.debian.org/debian-security
# CI passes the date: the upgrade layer comes from the build cache for at most a day,
# so Debian fixes are picked up the next day at the latest (the Trivy gate fails on older ones).
ARG APT_REFRESH=local
LABEL org.opencontainers.image.title="Indentia Scholar" \
      org.opencontainers.image.description="Publications of TNO, MARIN and NLR with claims, weighed evidence and effect chains" \
      org.opencontainers.image.vendor="Indentia"
RUN echo "apt refresh: ${APT_REFRESH}" \
    && mkdir -p /etc/ssl/certs \
    && . /etc/os-release \
    && printf 'Types: deb\nURIs: %s\nSuites: %s %s-updates\nComponents: main\nSigned-By: /usr/share/keyrings/debian-archive-keyring.gpg\n\nTypes: deb\nURIs: %s\nSuites: %s-security\nComponents: main\nSigned-By: /usr/share/keyrings/debian-archive-keyring.gpg\n' \
        "${DEBIAN_MIRROR}" "$VERSION_CODENAME" "$VERSION_CODENAME" "${DEBIAN_SECURITY_MIRROR}" "$VERSION_CODENAME" \
        > /etc/apt/sources.list.d/debian.sources \
    && rm -f /etc/apt/sources.list \
    && apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
    && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ca-certificates \
    && update-ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn-* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
       /usr/local/bin/pnpm /usr/local/bin/pnpx /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
# --chmod here instead of a RUN chmod afterwards: that would store every file a second time.
COPY --from=build --chmod=0755 /app/package.json ./package.json
COPY --from=build --chmod=0755 /app/server ./server
COPY --from=build --chmod=0755 /app/shared ./shared
COPY --from=build --chmod=0755 /runtime/assistent ./assistent
COPY --from=build --chmod=0755 /app/ontologie ./ontologie
COPY --from=build --chmod=0755 /app/dataset ./dataset
COPY --from=build --chmod=0755 /app/dist ./dist
# Only /app/data is writable: group 0 + g=u for an arbitrary OpenShift UID. A volume is mounted there.
RUN mkdir -p /app/data && chgrp -R 0 /app/data && chmod -R g=u /app/data
ARG APP_BASE_PATH=/scholar
ARG IMAGE_VERSION=local
ENV NODE_ENV=production \
    BIND=0.0.0.0 \
    PORT=3000 \
    AUTH_MODE=gateway \
    APP_BASE_PATH=${APP_BASE_PATH} \
    SCHOLAR_DATA_DIR=/app/data \
    IMAGE_VERSION=${IMAGE_VERSION} \
    HOME=/tmp
# The server and the assistant must load with only what is in this image, and the dataset must be readable.
RUN node --input-type=module -e "const { Gegevens } = await import('/app/server/gegevens.ts'); await import('/app/server/app.ts'); await import('/app/assistent/src/agent.ts'); const { codefouten } = await import('/app/assistent/src/code.ts'); if ((await codefouten('d3.max(GEGEVENS.g1, d => d.n); fout()', new Map([['g1', ['n']]]))).length !== 1) process.exit(1); (await import('node:fs')).accessSync('/app/assistent/node_modules/d3/dist/d3.min.js'); await import('/app/server/graaf.ts'); const g = Gegevens.lees('/app/dataset'); if (g.d.werken.length < 1000) process.exit(1); console.log('runtime check ok:', g.d.werken.length, 'publications');"
USER 1001:0
EXPOSE 3000
CMD ["node", "server/index.ts"]
