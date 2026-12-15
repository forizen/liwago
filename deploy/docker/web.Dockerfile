# LiwaGo web: the built app (PWA) behind nginx, which also forwards /api, /panel and /media to the backend.
# Built from the repository root by docker-compose.yml. See docs/docker.md.
FROM node:22-alpine AS build
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# Public values: they end up in the JavaScript every visitor downloads (Supabase → Project Settings → API).
# The Docker setup is for real sign-in only (Supabase + Google): no dev tokens in this build.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ARG VITE_TURNSTILE_SITE_KEY=
ENV VITE_API_MODE=http \
    VITE_DEV_TOKEN= \
    VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY \
    VITE_TURNSTILE_SITE_KEY=$VITE_TURNSTILE_SITE_KEY
RUN test -n "$VITE_SUPABASE_URL" && test -n "$VITE_SUPABASE_ANON_KEY" \
      || { echo "set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env" >&2; exit 1; } \
    && npm run build

FROM nginx:1.27-alpine
COPY deploy/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/docker/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /src/dist /usr/share/nginx/html
