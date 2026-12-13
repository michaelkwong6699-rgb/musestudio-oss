# Build from the repo root:  docker build -f apps/api/Dockerfile .
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/api --include-workspace-root=false
COPY apps/api apps/api
# apps/api/private (gitignored: private blocklist) is optional; make sure the folder exists for the COPY below.
RUN mkdir -p apps/api/private
RUN npm -w apps/api run build && npm prune --omit=dev --workspace apps/api

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/apps/api/package.json apps/api/package.json
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/private apps/api/private
WORKDIR /app/apps/api
RUN mkdir -p .data/storage && chown -R node:node .data
USER node
EXPOSE 4000
CMD ["node", "dist/server.js"]
