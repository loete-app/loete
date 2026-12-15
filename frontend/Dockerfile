# syntax=docker/dockerfile:1.7

FROM node:22-bookworm-slim@sha256:d415caac2f1f77b98caaf9415c5f807e14bc8d7bdea62561ea2fef4fbd08a73c AS build
RUN corepack enable pnpm
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm run build

FROM nginxinc/nginx-unprivileged:1.27-alpine@sha256:65e3e85dbaed8ba248841d9d58a899b6197106c23cb0ff1a132b7bfe0547e4c0
COPY --from=build /app/dist/frontend/browser /usr/share/nginx/html

# The entrypoint's 40-envsubst-on-templates.sh rewrites *.tmpl at container start, substituting
# only environment variables it finds. NGINX_* settings point it at the template below; nginx's
# own $host/$uri stay untouched because no such environment variable is defined. BACKEND_HOST is
# the /api proxy target — set per deployment (Container Apps env var), defaults to localhost so a
# bare `docker run` still boots with a usable config instead of an invalid one.
ENV NGINX_ENVSUBST_TEMPLATE_DIR=/etc/nginx/templates \
    NGINX_ENVSUBST_OUTPUT_DIR=/etc/nginx/conf.d \
    NGINX_ENVSUBST_TEMPLATE_SUFFIX=.tmpl \
    BACKEND_HOST=http://127.0.0.1:8080

COPY nginx.conf.tmpl /etc/nginx/templates/default.conf.tmpl

EXPOSE 4000