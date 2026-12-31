FROM node:24-slim AS manifests
WORKDIR /app

RUN npm install -g --no-fund --no-audit pnpm@11.17.0

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY packages/control-plane/package.json ./packages/control-plane/
COPY packages/web/package.json ./packages/web/
COPY packages/protocol/package.json ./packages/protocol/
COPY packages/board/package.json ./packages/board/
COPY packages/cli/package.json ./packages/cli/
COPY packages/team/package.json ./packages/team/
COPY packages/ui/package.json ./packages/ui/

FROM manifests AS gate

RUN pnpm install --frozen-lockfile --filter @reemoat/web...

COPY tsconfig.json ./
COPY packages/web/tsconfig.json packages/web/vite.gate.config.ts packages/web/gate.html ./packages/web/
COPY packages/web/src ./packages/web/src
COPY packages/protocol/src ./packages/protocol/src
COPY packages/board/src ./packages/board/src
COPY packages/ui/src ./packages/ui/src
COPY packages/web/public ./packages/web/public
RUN pnpm --filter @reemoat/web build:gate

RUN find /app/packages/web/dist-gate -name '*.map' -type f -delete \
 && find /app/packages/web/dist-gate -type f \
      \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.json' \) \
      -exec gzip -9 -k {} +

FROM manifests AS deps

RUN pnpm install --frozen-lockfile --filter @reemoat/control-plane

COPY deploy/docker/prune-store.mjs /tmp/prune-store.mjs
RUN node /tmp/prune-store.mjs /app && rm /tmp/prune-store.mjs

FROM gate AS page

COPY packages/web/vite.team.config.ts packages/web/team.html ./packages/web/
RUN pnpm --filter @reemoat/web build:team
RUN find /app/packages/web/dist-team -name '*.map' -type f -delete \
 && find /app/packages/web/dist-team -type f \
      \( -name '*.js' -o -name '*.css' -o -name '*.html' -o -name '*.svg' -o -name '*.json' \) \
      -exec gzip -9 -k {} +

FROM manifests AS team-deps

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

FROM node:24-slim AS runtime

WORKDIR /app

COPY --from=deps /app /app
COPY LICENSE NOTICE ./

COPY src/token.ts src/auth.ts src/cors.ts src/http.ts ./src/
COPY tsconfig.json ./
COPY packages/control-plane/src ./packages/control-plane/src

COPY packages/control-plane/scripts ./packages/control-plane/scripts

COPY deploy/bootstrap.sh ./deploy/

COPY --from=gate /app/packages/web/dist-gate ./packages/web/dist-gate

RUN install -d -m 0700 -o node -g node /var/lib/reemoat

ENV REEMOAT_CP_DB=/var/lib/reemoat/control-plane.db

ENV REEMOAT_CP_HOST=0.0.0.0

ENV NODE_ENV=production TMPDIR=/tmp

ENV UV_THREADPOOL_SIZE=64

USER node
EXPOSE 7888

HEALTHCHECK --interval=15s --timeout=6s --start-period=10s --retries=3 \
  CMD ["node", "-e", "const p=process.env.REEMOAT_CP_PORT||'7888';fetch('http://127.0.0.1:'+p+'/health',{signal:AbortSignal.timeout(5000)}).then(x=>{if(!x.ok)throw new Error('api '+x.status)}).then(()=>process.exit(0),e=>{console.error(String(e));process.exit(1)})"]

WORKDIR /app/packages/control-plane

CMD ["node", "--enable-source-maps", "--import", "tsx", "src/main.ts"]
