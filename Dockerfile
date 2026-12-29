# --- build the mobile-first web app (Preact + Vite PWA) ---
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# --- runtime ---
FROM node:22-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends tzdata \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm install --omit=dev

COPY server.js ./
COPY lib ./lib
COPY tools ./tools
COPY seed ./seed
COPY public ./public
COPY --from=web /web/dist ./public
COPY storage/.gitkeep ./storage/.gitkeep

ENV NODE_ENV=production
ENV PORT=3000
ENV DATA_DIR=/app/storage
ENV TZ=UTC

EXPOSE 3000

CMD ["node", "server.js"]
