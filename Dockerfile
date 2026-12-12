# Discord moderation bot (@workspace/api-server) inside a pnpm workspace.
# The repository's root preinstall guard rejects npm/yarn, so pnpm is used here.
FROM node:26-alpine AS build
RUN apk upgrade --no-cache
RUN npm install -g pnpm@10.33.3 --no-fund --no-audit
WORKDIR /app
ENV CI=1
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @workspace/api-server run build

FROM node:26-alpine
# The date keys the build cache so this layer installs today's OS fixes; AppJet keeps it current on deploy.
RUN echo "os-refresh 2026-12-12" && apk upgrade --no-cache
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
COPY --from=build /app ./
# Runtime data (AFK store) is written relative to the working directory.
RUN mkdir -p /app/artifacts/api-server/.data /home/appjet \
  && chown -R 10001:10001 /app/artifacts/api-server/.data /home/appjet
ENV HOME=/home/appjet
WORKDIR /app/artifacts/api-server
EXPOSE 3000
USER 10001:10001
CMD ["node", "--enable-source-maps", "dist/index.mjs"]
