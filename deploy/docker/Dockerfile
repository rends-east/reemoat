# The identity server and the team server, as images. Built from the repository root (`docker build -f deploy/docker/Dockerfile .`), because it
# imports `../../../src/*`. No procps, util-linux, curl or git: it spawns nothing and touches no repository.

# Not alpine: 24 on glibc is the one combination CI runs this code on.
FROM node:24-slim AS manifests
WORKDIR /app

# Exactly the root package.json's `packageManager`, or pnpm fetches a second copy of itself at run time. Not corepack, which
# also downloads at first use.
RUN npm install -g --no-fund --no-audit pnpm@11.17.0

# Every manifest: `--frozen-lockfile` verifies the lockfile against every importer before it installs the filtered subset.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# pnpm opens every `patchedDependencies` file before it installs, filter or not (Q6.121).
COPY patches ./patches
COPY packages/control-plane/package.json ./packages/control-plane/
COPY packages/web/package.json ./packages/web/
# For `--frozen-lockfile`, as above; nothing in the runtime image imports it.
COPY packages/protocol/package.json ./packages/protocol/
# The board package is a workspace member too, for the same reason.
COPY packages/board/package.json ./packages/board/
# And the external client, a member nothing in the image runs (Q4.131).
COPY packages/cli/package.json ./packages/cli/
# The team server, a member this image does not run.
COPY packages/team/package.json ./packages/team/
# The kit the page imports, a member of the workspace.
COPY packages/ui/package.json ./packages/ui/

# The gate and not the app: sign-up, mailed links and the legal pages have nowhere else to land (Q4.118).
# A stage of its own, so that vite never reaches the runtime image.

FROM manifests AS gate

# Never copied from the host: esbuild and rollup link a binary for the platform that installs them.
RUN pnpm install --frozen-lockfile --filter @reemoat/web...

COPY tsconfig.json ./
COPY packages/web/tsconfig.json packages/web/vite.gate.config.ts packages/web/gate.html ./packages/web/
COPY packages/web/src ./packages/web/src
# The gate's imports reach the crypto package, which is consumed as source. Only this build notices a missing line:
# `webcheck`'s closure walk does not follow a bare workspace name.
COPY packages/protocol/src ./packages/protocol/src
# The board package the same way: the app's board, and with it the store the gate shares, read it as source.
COPY packages/board/src ./packages/board/src
# The kit, as source: the page imports it and its tokens.css by name.
COPY packages/ui/src ./packages/ui/src
# A directory, so a COPY of its own. Without it the build succeeds and the page links two 404s.
COPY packages/web/public ./packages/web/public
RUN pnpm --filter @reemoat/web build:gate

# Pruned here, because COPY cannot exclude a pattern. No source maps ship, and each asset keeps its original beside the `.gz`
# that `serveStatic`'s `precompressed` reads.
RUN find /app/packages/web/dist-gate -name '*.map' -type f -delete \
 && find /app/packages/web/dist-gate -type f \
      \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.json' \) \
      -exec gzip -9 -k {} +

# ---------------------------------------------------------------------------
# deps — the control plane's node_modules, and nothing else's
# ---------------------------------------------------------------------------
FROM manifests AS deps

# No --prod: `tsx` is a devDependency and runs this service, which has no build step. --filter still installs the root
# importer, which is the daemon's dependencies, so the store is pruned below (Q4.26, Q4.114).
RUN pnpm install --frozen-lockfile --filter @reemoat/control-plane

# Down to what the control plane can reach; it refuses rather than empty the store if the entry point moves (Q4.26).
COPY deploy/docker/prune-store.mjs /tmp/prune-store.mjs
RUN node /tmp/prune-store.mjs /app && rm /tmp/prune-store.mjs

# ---------------------------------------------------------------------------
# team — the team server with the page it serves (`--target team`). Above `runtime`, which stays the default target.
# ---------------------------------------------------------------------------
FROM gate AS page

COPY packages/web/vite.team.config.ts packages/web/team.html ./packages/web/
RUN pnpm --filter @reemoat/web build:team
RUN find /app/packages/web/dist-team -name '*.map' -type f -delete \
 && find /app/packages/web/dist-team -type f \
      \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.json' \) \
      -exec gzip -9 -k {} +

FROM manifests AS team-deps

# With its workspace dependencies: the protocol package's own are what its source imports.
RUN pnpm install --frozen-lockfile --filter @reemoat/team...

COPY deploy/docker/prune-store.mjs /tmp/prune-store.mjs
RUN node /tmp/prune-store.mjs /app packages/team packages/protocol && rm /tmp/prune-store.mjs

FROM node:24-slim AS team

WORKDIR /app

COPY --from=team-deps /app /app
COPY LICENSE NOTICE ./

COPY src/http.ts ./src/
COPY tsconfig.json ./
COPY packages/protocol/src ./packages/protocol/src
COPY packages/team/src ./packages/team/src
COPY --from=page /app/packages/web/dist-team ./packages/web/dist-team

# 0700 and node's, so that a fresh named volume inherits both.
RUN install -d -m 0700 -o node -g node /var/lib/reemoat-files

ENV REEMOAT_TEAM_HOST=0.0.0.0 \
    REEMOAT_TEAM_PAGE=/app/packages/web/dist-team \
    REEMOAT_TEAM_FILES=/var/lib/reemoat-files \
    NODE_ENV=production TMPDIR=/tmp

USER node
EXPOSE 7890

HEALTHCHECK --interval=15s --timeout=6s --start-period=10s --retries=3 \
  CMD ["node", "-e", "const p=process.env.REEMOAT_TEAM_PORT||'7890';fetch('http://127.0.0.1:'+p+'/team/v1/health',{signal:AbortSignal.timeout(5000)}).then(x=>{if(!x.ok)throw new Error('team '+x.status)}).then(()=>process.exit(0),e=>{console.error(String(e));process.exit(1)})"]

WORKDIR /app/packages/team

CMD ["node", "--enable-source-maps", "--import", "tsx", "src/main.ts"]

# ---------------------------------------------------------------------------
# runtime
# ---------------------------------------------------------------------------
FROM node:24-slim AS runtime

# The path the install ran at: pnpm bakes it into its bin shims, so at any other `cpctl` breaks while the service runs.
WORKDIR /app

# The whole tree: the package's node_modules are relative symlinks into ../../../node_modules/.pnpm/.
COPY --from=deps /app /app
COPY LICENSE NOTICE ./

# Root-owned, so the process cannot rewrite its own code. Every import from the root is named here and in .dockerignore; a
# missing one passes every driver but `imagecheck`.
COPY src/token.ts src/auth.ts src/cors.ts src/http.ts ./src/
COPY tsconfig.json ./
COPY packages/control-plane/src ./packages/control-plane/src

# `schema.sql` comes with packages/control-plane/src: store.ts reads it beside itself, so never copy the .ts files alone.

# cpctl, so `deploy/team.sh admin` can administer it from inside the container.
COPY packages/control-plane/scripts ./packages/control-plane/scripts

# Served by `GET /install.sh` with this instance's origin in it. Its twin is `!deploy/bootstrap.sh` in .dockerignore.
COPY deploy/bootstrap.sh ./deploy/

# `main.ts` resolves it as `../../web/dist-gate`, the same path here and in a checkout.
COPY --from=gate /app/packages/web/dist-gate ./packages/web/dist-gate

# 0700 and node's, so that a fresh named volume inherits both: the signing key lives here, and store.ts's own chmod fails
# silently.
RUN install -d -m 0700 -o node -g node /var/lib/reemoat

# Never from homedir(), which a `--user` override moves: a database elsewhere is a fresh one with a new signing key.
ENV REEMOAT_CP_DB=/var/lib/reemoat/control-plane.db

# Wide in here: inside a namespace a loopback bind is reachable by nobody, and the published port decides who reaches it.
# team.yml pins it too, against a leftover REEMOAT_CP_HOST.
ENV REEMOAT_CP_HOST=0.0.0.0

# REEMOAT_CP_ISSUER is not set: enrolled daemons check `iss` against the value they recorded, so a typo rejects every token.

ENV NODE_ENV=production TMPDIR=/tmp

# In the environment, because under `tsx` libuv makes its pool before main.ts's first statement (Q4.18). scrypt shares it with
# `serveStatic`: at 4 slots a few logins queue the login page.
ENV UV_THREADPOOL_SIZE=64

USER node
EXPOSE 7888

# Exec form, so no /bin/sh in between.
HEALTHCHECK --interval=15s --timeout=6s --start-period=10s --retries=3 \
  CMD ["node", "-e", "const p=process.env.REEMOAT_CP_PORT||'7888';fetch('http://127.0.0.1:'+p+'/health',{signal:AbortSignal.timeout(5000)}).then(x=>{if(!x.ok)throw new Error('api '+x.status)}).then(()=>process.exit(0),e=>{console.error(String(e));process.exit(1)})"]

WORKDIR /app/packages/control-plane

# `node --import tsx` and not `tsx`, whose CLI spawns a child: main.ts is PID 1, so `docker stop` reaches its own handler.
# --enable-source-maps is what that CLI would pass. Exec form: a shell forwards no signal.
CMD ["node", "--enable-source-maps", "--import", "tsx", "src/main.ts"]
