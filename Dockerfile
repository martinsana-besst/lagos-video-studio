FROM node:20-bookworm-slim

WORKDIR /app

# Dependências de sistema para Remotion (Chromium) + FFmpeg + fontes
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    ffmpeg \
    espeak-ng \
    fonts-liberation \
    fonts-dejavu-core \
    ca-certificates \
    curl \
    dumb-init \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY packages/video-engine/package.json packages/video-engine/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json

RUN npm ci

COPY packages ./packages
COPY apps ./apps
COPY scripts ./scripts
COPY docs ./docs

# Garante fim de linha LF no script de entrada mesmo se o repo foi clonado no Windows
RUN sed -i 's/\r$//' scripts/start-cloudrun.sh && chmod +x scripts/start-cloudrun.sh

RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080
ENV API_INTERNAL_URL=http://127.0.0.1:4001
ENV CHROME_EXECUTABLE_PATH=/usr/bin/chromium
ENV REMOTION_CHROME_EXECUTABLE=/usr/bin/chromium
ENV LOCAL_S3_DIR=/tmp/lagos-s3
ENV LOCAL_DRIVE_OUTBOX_DIR=/tmp/lagos-drive
ENV PGLITE_DATA_DIR=/tmp/lagos-pgdata
ENV AUTO_SEED_DEMO=true
ENV RENDER_MODE=remotion

EXPOSE 8080

ENTRYPOINT ["dumb-init", "--"]
CMD ["sh", "scripts/start-cloudrun.sh"]
