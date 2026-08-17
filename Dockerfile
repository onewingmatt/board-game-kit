# Runtime stage that works with better-sqlite3 (verified 2026-08):
# bookworm-slim (glibc) + --ignore-scripts. Do NOT use node:22-alpine —
# alpine rebuilds better-sqlite3 via node-gyp and there is no python.
# Do NOT add `npm config set allow-scripts true` (npm 11.16+ only; image npm rejects it).
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY shared/ shared/
COPY server/ server/
COPY client/ client/
ENV PORT=3001
EXPOSE 3001
CMD ["npx", "tsx", "server/index.ts"]