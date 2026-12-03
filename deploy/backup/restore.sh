#!/usr/bin/env bash
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "Usage: $0 <backup.dump>"
  exit 1
fi

BACKUP="$1"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

if [ ! -f "$BACKUP" ]; then
  echo "Backup file not found: $BACKUP"
  exit 1
fi

set -a
. ./.env
set +a

COMPOSE_FILES="${COMPOSE_FILES:-docker-compose.yml}"

echo "WARNING: this replaces the current database contents."
read -r -p "Type RESTORE to continue: " confirmation
[ "$confirmation" = "RESTORE" ] || { echo "Aborted."; exit 1; }

docker compose -f $COMPOSE_FILES -f docker-compose.prod.yml stop api
docker compose -f $COMPOSE_FILES -f docker-compose.prod.yml exec -T db \
  pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner < "$BACKUP"
docker compose -f $COMPOSE_FILES -f docker-compose.prod.yml start api
echo "Restore complete."
