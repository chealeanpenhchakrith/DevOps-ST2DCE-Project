# --- Stage 1: Build TypeScript ---
FROM node:22.24.0-alpine AS builder

WORKDIR /usr/src/app

COPY package.json package-lock.json tsconfig.json ./

RUN npm ci

COPY app/src ./app/src
RUN npm run build


# --- Stage 2: Production runtime ---
FROM node:22.24.0-alpine

WORKDIR /usr/src/app

ENV NODE_ENV=production

# Apply latest Alpine security patches
RUN apk upgrade --no-cache

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && \
    rm -rf /usr/local/lib/node_modules/npm \
           /usr/local/lib/node_modules/corepack \
           /opt/yarn* \
           /usr/local/bin/npm \
           /usr/local/bin/npx \
           /usr/local/bin/corepack \
           /usr/local/bin/yarn \
           /usr/local/bin/yarnpkg \
           /root/.npm

COPY --from=builder --chown=node:node /usr/src/app/dist ./dist

USER node

EXPOSE 3000

CMD ["node", "dist/index.js"]
