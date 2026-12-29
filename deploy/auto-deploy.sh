#!/usr/bin/env bash
# Run by ironlog-deploy.timer: deploys origin/main when it changes.
# Each commit is tried once, so a broken build does not loop.
set -euo pipefail
main() {
  exec 9>/run/ironlog-deploy.lock
  flock -n 9 || exit 0
  cd /opt/ironlog/app
  git fetch -q origin main
  local target last
  target=$(git rev-parse origin/main)
  last=$(cat /opt/ironlog/last-attempt 2>/dev/null || true)
  [ "$target" != "$last" ] || exit 0
  echo "Deploying $target"
  echo "$target" > /opt/ironlog/last-attempt
  git reset -q --hard "$target"
  bash deploy/deploy.sh
  echo "Deployed $target"
}
# Wrapped in a function so git can replace this file while it runs.
main "$@"; exit
