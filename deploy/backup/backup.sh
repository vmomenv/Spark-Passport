#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

set -a
. ./.env
set +a

COMPOSE_FILES="${COMPOSE_FILES:-docker-compose.yml}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DIR="${BACKUP_DIR:-$ROOT/backups}"
mkdir -p "$DIR"

docker compose -f $COMPOSE_FILES -f docker-compose.prod.yml exec -T db \
  pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner \
  > "$DIR/spark-pass-$STAMP.dump"

sha256sum "$DIR/spark-pass-$STAMP.dump" > "$DIR/spark-pass-$STAMP.dump.sha256"
echo "Backup written: $DIR/spark-pass-$STAMP.dump"

# Keep 30 days by default.
find "$DIR" -name 'spark-pass-*.dump' -mtime +30 -delete
find "$DIR" -name 'spark-pass-*.dump.sha256' -mtime +30 -delete
