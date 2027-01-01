#!/usr/bin/env bash
# Runs the built app for your own checks.  tools/app.sh fresh | restart | stop | logs
# fresh: builds, recreates the database "twin_dev", migrates, seeds, starts server (http://127.0.0.1:8080) and simulator.
# Accounts: see BRIEF.md (demouser, demoadmin, superadmin)
cd "$(dirname "$0")/.."; D=/tmp/app; mkdir -p $D; A=postgres://twin:twin@127.0.0.1:5432
export DATABASE_URL=$A/twin_dev COOKIE_SECURE=false PORT=8080
stop() { for f in $D/*.pid; do [ -f "$f" ] && kill -- -"$(cat "$f")" 2>/dev/null; rm -f "$f"; done; sleep 1; }
start() { setsid npm run -s start >$D/server.log 2>&1 & echo $! >$D/server.pid; setsid npm run -s sim >$D/sim.log 2>&1 & echo $! >$D/sim.pid
  for _ in $(seq 40); do curl -fs -m 2 http://127.0.0.1:8080/api/health >/dev/null && { echo "running: http://127.0.0.1:8080"; return; }; sleep .5; done; echo "NOT RUNNING"; tail -20 $D/server.log; return 1; }
case "$1" in
  fresh) stop; psql -qX $A/postgres -c 'DROP DATABASE IF EXISTS twin_dev WITH (FORCE)' -c 'CREATE DATABASE twin_dev TEMPLATE template0' && psql -qX $DATABASE_URL -c "CREATE EXTENSION timescaledb VERSION '2.32.2'" 2>/dev/null; npm run -s build && npm run -s db:migrate && npm run -s db:seed && start;;
  restart) stop; npm run -s build && start;; stop) stop;; logs) tail -40 $D/server.log $D/sim.log;; *) sed -n 2,4p "$0"; exit 1;;
esac
