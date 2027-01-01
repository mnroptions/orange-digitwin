#!/usr/bin/env bash
# One command from zero to running: creates .env with a random database password if missing,
# builds and starts the whole stack, waits until the services are healthy.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v docker >/dev/null 2>&1; then
  echo "docker is not installed or not in PATH" >&2
  exit 1
fi

if [ ! -f .env ]; then
  # Generate a random password for the database and write it to .env without ever printing it.
  password="$(node -e 'console.log(require("node:crypto").randomBytes(18).toString("base64url"))')"
  (umask 077; printf 'POSTGRES_PASSWORD=%s\n' "$password" > .env)
fi

docker compose up -d --build --wait

# Read APP_PORT from .env for the message (docker compose reads .env itself; this shell has not sourced it).
port="${APP_PORT:-}"
if [ -z "$port" ] && [ -f .env ]; then
  port="$(sed -n 's/^APP_PORT=//p' .env | tail -n 1)"
fi
echo "Orange DigiTwin is running: http://127.0.0.1:${port:-8470}"