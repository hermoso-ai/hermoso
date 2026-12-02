# Self-host image: the whole monorepo with ffmpeg (stitching, captions) and Chromium (HTML ad templates).
#   cp .env.example .env && docker compose up -d --build        then open http://localhost:3000/health
# Build context is the repository root:  docker build -f apps/server/Dockerfile .
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg chromium fonts-noto-core fonts-noto-color-emoji ca-certificates tini \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    HERMOSO_DATA_DIR=/data \
    CHROME_PATH=/usr/bin/chromium \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    PUPPETEER_SKIP_DOWNLOAD=1

WORKDIR /app
COPY package.json package-lock.json ./
COPY packages ./packages
COPY satellites ./satellites
COPY apps ./apps
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && node apps/free-tools/build.mjs \
 && mkdir -p /data && chown -R node:node /data

USER node
# No VOLUME instruction: Railway refuses one. docker compose and `docker run -v hermoso-data:/data` mount the data
# volume; a named volume starts as a copy of /data above, so it is owned by node.
EXPOSE 3000 5173 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "apps/server/src/main.js"]
