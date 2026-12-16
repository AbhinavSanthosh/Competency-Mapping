# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim

ENV NODE_ENV=production \
    PORT=4010
WORKDIR /app

# argon2 ships prebuilt binaries for linux glibc (including arm64), so no compiler toolchain is needed.
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

RUN mkdir -p /app/logs /app/data/outbox && chown -R node:node /app/logs /app/data

# curl is used by Coolify's HTTP health check.
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

COPY --chown=node:node . .

USER node
EXPOSE 4010

CMD ["node", "app.js"]
