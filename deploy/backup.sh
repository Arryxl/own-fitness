#!/usr/bin/env bash
# Run daily by ironlog-backup.timer. Makes a consistent copy of the live
# database, checks that it opens and is intact, and keeps the last 14.
set -euo pipefail
umask 077
DIR=${BACKUP_DIR:-/var/backups/ironlog}
mkdir -p "$DIR"
NAME="ironlog-$(date +%F-%H%M%S).db"
C=${CONTAINER:-ironlog-app-1}
docker exec -i "$C" node --no-warnings - "/data/$NAME" <<'JS'
const { DatabaseSync } = require("node:sqlite");
const out = process.argv[2];
const live = new DatabaseSync("/data/ironlog.db");
live.prepare("VACUUM INTO ?").run(out);
const copy = new DatabaseSync(out, { readOnly: true });
const check = copy.prepare("PRAGMA integrity_check").get().integrity_check;
const n = (t) => copy.prepare("SELECT count(*) AS n FROM " + t).get().n;
if (check !== "ok" || (n("users") === 0 && live.prepare("SELECT count(*) AS n FROM users").get().n > 0)) throw new Error("bad copy: " + check);
console.log("ok: " + n("users") + " users, " + n("docs") + " documents");
JS
docker cp -q "$C:/data/$NAME" "$DIR/$NAME"
docker exec "$C" rm "/data/$NAME"
chmod 600 "$DIR/$NAME"
gzip "$DIR/$NAME"
find "$DIR" -name 'ironlog-*.db.gz' -mtime +14 -delete
ls -l "$DIR/$NAME.gz"
