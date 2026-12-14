FROM node:24.13.1-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --engine-strict
COPY index.html tsconfig.json vite.config.ts ./
COPY src/ src/
RUN npm run build

FROM caddy:2-alpine
WORKDIR /srv
COPY --from=build /app/dist/ dist/
COPY Caddyfile /etc/caddy/Caddyfile
ENV SITE_ADDRESS=:8080 SITE_BIND=0.0.0.0 API_UPSTREAM=backend:4001
EXPOSE 8080
