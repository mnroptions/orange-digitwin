#!/bin/bash
# Restores the database from a backup file. With no argument, the newest backup is used;
# with an argument, that file name (in /backups) is used.
# The database is dropped and recreated, then timescaledb_pre_restore / pg_restore /
# timescaledb_post_restore run in order. Any failing step stops the script with an error.
set -euo pipefail

# The password reaches this container through compose's environment (.env, interpolated by docker compose);
# never hardcode it here.
export PGPASSWORD="${PGPASSWORD:-${POSTGRES_PASSWORD:-}}"
if [ -z "$PGPASSWORD" ]; then
  echo "No database password: run scripts/start.sh to create .env" >&2
  exit 1
fi

BACKUPS=/backups
DB="${PGDATABASE:-twin}"

file="${1:-}"
if [ -n "$file" ] && [ ! -f "$file" ] && [ -f "$BACKUPS/$file" ]; then
  file="$BACKUPS/$file"
fi
if [ -z "$file" ]; then
  shopt -s nullglob
  files=("$BACKUPS"/*.dump)
  if [ "${#files[@]}" -eq 0 ]; then
    echo "No backups found in $BACKUPS" >&2
    exit 1
  fi
  mapfile -t sorted < <(printf '%s\n' "${files[@]}" | sort)
  file="${sorted[${#sorted[@]}-1]}"
fi
if [ ! -f "$file" ]; then
  echo "Backup file not found: ${1:-$file}" >&2
  exit 1
fi

# End other connections to the database so it can be dropped.
psql -X -v ON_ERROR_STOP=1 --dbname=postgres <<SQL
SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$DB' AND pid <> pg_backend_pid();
SQL

# Drop and recreate the database from template0: template1 carries the newest timescaledb
# version (2.32.3), and copying it would make timescaledb_post_restore() fail with a
# catalog version mismatch against a dump taken from the pinned 2.32.2 database.
psql -X -v ON_ERROR_STOP=1 --dbname=postgres <<SQL
DROP DATABASE IF EXISTS "$DB" WITH (FORCE);
CREATE DATABASE "$DB" TEMPLATE template0;
SQL

# Install the pinned extension version (a fresh template0 database has none), then run the
# restore inside the timescaledb_pre_restore() / timescaledb_post_restore() bracket.
psql -X -v ON_ERROR_STOP=1 --dbname="$DB" <<SQL
CREATE EXTENSION IF NOT EXISTS timescaledb VERSION '2.32.2';
SELECT timescaledb_pre_restore();
SQL

pg_restore --dbname="$DB" --exit-on-error "$file"

psql -X -v ON_ERROR_STOP=1 --dbname="$DB" -c "SELECT timescaledb_post_restore();"

echo "Restored $file into $DB"