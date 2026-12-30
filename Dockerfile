# One image recipe for the whole app. `docker compose up` builds the `server` and `web` targets.

# The API in Rust, compiled here, so running the app needs no Rust on the machine. The cache mounts keep the compiled
# dependencies between builds.
FROM rust:1-alpine AS build-server
RUN apk add --no-cache build-base cmake perl
WORKDIR /app/src/server
COPY src/server/Cargo.toml src/server/Cargo.lock src/server/build.rs ./
COPY src/server/migrations migrations
COPY src/server/src src
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/app/src/server/target \
    cargo build --release --locked && cp target/release/magnetary-server /magnetary-server

# One binary with its migrations inside. The certificates are for the services it calls.
FROM alpine:3 AS server
RUN apk add --no-cache ca-certificates
COPY --from=build-server /magnetary-server /usr/local/bin/magnetary-server
USER nobody
EXPOSE 4000
CMD ["magnetary-server"]

FROM node:22-alpine AS build-web
WORKDIR /app
# Every workspace's package.json, so npm ci can check the lockfile.
COPY package.json package-lock.json tsconfig.base.json ./
COPY src/shared/package.json src/shared/
COPY src/server/package.json src/server/
COPY src/web/package.json src/web/
RUN npm ci --workspace=@magnetary/web --workspace=@magnetary/shared
COPY src/shared src/shared
COPY src/web src/web
RUN npm run build -w src/web && node src/web/scripts/service-worker.mjs src/web/dist \
    && node src/web/scripts/precompress.mjs src/web/dist

# The web app: the built SPA served by Caddy, which also passes /api to the server (docker/Caddyfile).
FROM caddy:2-alpine AS web
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build-web /app/src/web/dist /srv
EXPOSE 80
