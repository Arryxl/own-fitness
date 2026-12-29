#!/usr/bin/env bash
# Replaces the live database with a backup:
#   bash deploy/restore.sh /var/backups/ironlog/ironlog-....db.gz
# The current database is backed up first.
set -euo pipefail
FILE=$(realpath "$1")
export CONTAINER=${CONTAINER:-ironlog-app-1}
VOLUME=${VOLUME:-ironlog_data}
gzip -t "$FILE"
bash "$(dirname "$0")/backup.sh"
IMAGE=$(docker inspect -f '{{.Image}}' "$CONTAINER")
docker stop "$CONTAINER" >/dev/null
trap 'docker start "$CONTAINER" >/dev/null' EXIT
gunzip -c "$FILE" | docker run --rm -i -v "$VOLUME:/data" "$IMAGE" \
  sh -c 'cat > /data/restore.tmp && rm -f /data/ironlog.db-wal /data/ironlog.db-shm && mv /data/restore.tmp /data/ironlog.db'
echo "Restored $FILE"
