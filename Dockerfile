# The multiplayer server. (The website is static and lives on GitHub Pages.)
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build:server

FROM node:22-slim
WORKDIR /app
COPY --from=build /app/dist/server/index.mjs .
# Only the game's own website may connect. Set ALLOWED_ORIGINS on the host if it moves to another address.
ENV PORT=8080 ALLOWED_ORIGINS=https://y0da-monkey.github.io
# Give memory back that is only needed for a moment while the physics engine warms up. Saves about 130 MB.
ENV MALLOC_ARENA_MAX=1 MALLOC_TRIM_THRESHOLD_=100000 MALLOC_MMAP_THRESHOLD_=100000
EXPOSE 8080
# A volume for the statistics (see docs/DEPLOYMENT.md) belongs to root at first. Hand it over, then run without root's powers.
CMD ["sh", "-c", "[ -z \"$RAILWAY_VOLUME_MOUNT_PATH\" ] || chown node \"$RAILWAY_VOLUME_MOUNT_PATH\"; exec setpriv --reuid=node --regid=node --init-groups --no-new-privs node index.mjs"]
