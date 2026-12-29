#!/usr/bin/env bash
# Runs on the VPS: builds the app and swaps the container only if the build works.
set -euo pipefail
cd "$(dirname "$0")"
dc() { docker compose --env-file /opt/ironlog/.env -f compose.yml "$@"; }
if docker image inspect ironlog-app:latest >/dev/null 2>&1; then
  docker tag ironlog-app:latest ironlog-app:previous
fi
dc build app
dc up -d --wait
dc exec -T caddy caddy reload --config /etc/caddy/Caddyfile
docker image prune -f >/dev/null
dc ps
