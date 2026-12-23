# The multiplayer server. (The website is static and lives on GitHub Pages.)
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build:server

FROM node:22-alpine
WORKDIR /app
COPY --from=build /app/dist/server/index.mjs .
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node", "index.mjs"]
