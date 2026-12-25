#!/usr/bin/env bash
# Applies the files of db/migrations in order.
#
#   bash db/migrate.sh            # applies what is missing
#   bash db/migrate.sh --reset    # ERASES everything, then applies all
#
# Uses psql if installed (PG* / DATABASE_URL), otherwise the Docker container.
# Files already applied are skipped (schema_migrations table).
set -euo pipefail
cd "$(dirname "$0")/.."

# The same database as the API and the indexer, without exporting .env by hand.
if [ -z "${DATABASE_URL:-}" ] && [ -z "${PGHOST:-}" ] && [ -f .env ]; then
  DATABASE_URL="$(sed -n 's/^DATABASE_URL=//p' .env | tail -n 1 | tr -d '\r')"
fi

if command -v psql >/dev/null 2>&1; then
  if [ -n "${DATABASE_URL:-}" ]; then
    PSQL=(psql -v ON_ERROR_STOP=1 -X -q "$DATABASE_URL")
  else
    PSQL=(psql -v ON_ERROR_STOP=1 -X -q)
  fi
elif docker info >/dev/null 2>&1; then
  PSQL=(docker compose exec -T postgres psql -U "${POSTGRES_USER:-explorer}" -d "${POSTGRES_DB:-explorer}" -v ON_ERROR_STOP=1 -X -q)
else
  echo "migrate: neither psql nor docker is available" >&2
  exit 1
fi

if [ "${1:-}" = "--reset" ]; then
  "${PSQL[@]}" -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
  shift
fi

"${PSQL[@]}" -c 'CREATE TABLE IF NOT EXISTS schema_migrations (
  version    TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);'

for file in db/migrations/*.sql; do
  version="$(basename "$file")"
  if [ -n "$("${PSQL[@]}" -tAc "SELECT 1 FROM schema_migrations WHERE version = '$version'")" ]; then
    echo "skip  $version"
    continue
  fi
  echo "apply $version"
  { cat "$file"; echo "INSERT INTO schema_migrations(version) VALUES ('$version');"; } \
    | "${PSQL[@]}" --single-transaction -f -
done

echo "database up to date"
