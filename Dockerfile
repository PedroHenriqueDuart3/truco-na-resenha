# ---------- build ----------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/
RUN npm ci
COPY packages packages
RUN npm run build

# ---------- runtime ----------
FROM node:22-alpine
ENV NODE_ENV=production PORT=3001 HOST=0.0.0.0 CLIENT_DIST=/app/packages/client/dist
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/
RUN npm ci --omit=dev -w @truco/server --include-workspace-root=false && npm cache clean --force
COPY --from=build /app/packages/server/dist packages/server/dist
COPY --from=build /app/packages/client/dist packages/client/dist
WORKDIR /app/packages/server
# O processo roda sem root: a pasta do snapshot precisa pertencer ao usuário node.
RUN mkdir -p data && chown node:node data
EXPOSE 3001
USER node
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- "http://127.0.0.1:${PORT}/health" || exit 1
CMD ["node", "dist/index.js"]
