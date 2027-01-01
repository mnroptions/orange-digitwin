#!/bin/bash
# Writes a timestamped backup of the database into the backups volume (mounted at /backups).
# Only complete files get their final name: the dump is written to a .partial temp file and
# moved into place only if pg_dump succeeds. The newest 14 backups are kept.
set -euo pipefail

# The password reaches this container through compose's environment (.env, interpolated by docker compose);
# never hardcode it here.
export PGPASSWORD="${PGPASSWORD:-${POSTGRES_PASSWORD:-}}"
if [ -z "$PGPASSWORD" ]; then
  echo "No database password: run scripts/start.sh to create .env" >&2
  exit 1
fi

BACKUPS=/backups
KEEP=14

mkdir -p "$BACKUPS"

stamp="$(date -u +%Y%m%d-%H%M%S)"
name="backup-$stamp.dump"
# Two backups in the same second: add a counter so the file name stays unique.
n=1
while [ -e "$BACKUPS/$name" ]; do
  name="backup-$stamp-$n.dump"
  n=$((n + 1))
done

partial="$BACKUPS/.$name.partial"
if ! pg_dump --format=custom --no-password --file="$partial"; then
  rm -f "$partial"
  echo "pg_dump failed; no backup written" >&2
  exit 1
fi
mv "$partial" "$BACKUPS/$name"

# Rotate: keep only the newest $KEEP files (names carry timestamps, so sort order is age order).
shopt -s nullglob
files=("$BACKUPS"/*.dump)
if [ "${#files[@]}" -gt "$KEEP" ]; then
  mapfile -t sorted < <(printf '%s\n' "${files[@]}" | sort)
  drop=$((${#sorted[@]} - KEEP))
  for ((i = 0; i < drop; i++)); do
    rm -f -- "${sorted[i]}"
  done
fi

echo "Backup written: $BACKUPS/$name"