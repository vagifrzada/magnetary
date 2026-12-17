# One image recipe for the whole app. `docker compose up` builds the `server` and `web` targets.

FROM node:22-alpine AS deps
WORKDIR /app
# Every workspace's package.json, so npm ci can check the lockfile.
COPY package.json package-lock.json tsconfig.base.json ./
COPY src/shared/package.json src/shared/
COPY src/server/package.json src/server/
COPY src/web/package.json src/web/
RUN npm ci

FROM deps AS build-server
COPY src/shared src/shared
COPY src/server src/server
RUN npm run build -w src/server

FROM deps AS build-web
COPY src/shared src/shared
COPY src/web src/web
RUN npm run build -w src/web

# The API: the bundled server (shared is inlined), its production dependencies and the migrations it runs on boot.
FROM node:22-alpine AS server
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY src/shared/package.json src/shared/
COPY src/server/package.json src/server/
COPY src/web/package.json src/web/
RUN npm ci --omit=dev --workspace=@magnetary/server && npm cache clean --force
COPY --from=build-server /app/src/server/dist src/server/dist
COPY src/server/drizzle src/server/drizzle
USER node
EXPOSE 4000
CMD ["node", "src/server/dist/index.js"]

# The web app: the built SPA served by Caddy, which also passes /api to the server (docker/Caddyfile).
FROM caddy:2-alpine AS web
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build-web /app/src/web/dist /srv
EXPOSE 80
