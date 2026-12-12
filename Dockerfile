# One image recipe for the whole app. `docker compose up` builds the `server` and `web` targets.

FROM node:22-alpine AS deps
WORKDIR /app
# Every workspace's package.json, so npm ci can check the lockfile.
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci

FROM deps AS build-server
COPY shared shared
COPY server server
RUN npm run build -w server

FROM deps AS build-web
COPY shared shared
COPY web web
RUN npm run build -w web

# The API: the bundled server (shared is inlined), its production dependencies and the migrations it runs on boot.
FROM node:22-alpine AS server
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev --workspace=@magnetary/server && npm cache clean --force
COPY --from=build-server /app/server/dist server/dist
COPY server/drizzle server/drizzle
USER node
EXPOSE 4000
CMD ["node", "server/dist/index.js"]

# The web app: the built SPA behind nginx, which also passes /api to the server.
FROM nginx:1.27-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build-web /app/web/dist /usr/share/nginx/html
EXPOSE 80
