#!/bin/bash
# The owner wants TimescaleDB 2.32.2. The image brings several versions and installs its newest one; this replaces it while the database is still empty.
set -e
psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c 'DROP EXTENSION IF EXISTS timescaledb CASCADE'
psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "CREATE EXTENSION timescaledb VERSION '2.32.2'"
