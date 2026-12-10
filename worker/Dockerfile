# OmniConvert worker (OC-SRS-001 v1.1 CR-03, CR-12): BullMQ consumers on Linux.
# Build from the repository root:  docker build -f worker/Dockerfile .
FROM node:24-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY server/package.json server/
COPY worker/package.json worker/
RUN npm ci --omit=dev --workspace worker --workspace server \
 && npm cache clean --force

COPY server/src server/src
COPY worker/index.js worker/
COPY worker/src worker/src

USER node
CMD ["node", "worker/index.js"]
