#!/usr/bin/env bash
set -euo pipefail

# Nightly logical backup of the Supabase database.
# Intended for the Oracle Always Free server - pg_dump of a small/medium database
# fits easily in 1 GB RAM.
#
# Env (put in /etc/supabase-backup.env, chmod 600):
#   SUPABASE_DB_HOST=db.<project-ref>.supabase.co
#   SUPABASE_DB_PORT=5432
#   SUPABASE_DB_USER=postgres
#   SUPABASE_DB_PASSWORD=<database password>
#   SUPABASE_DB_NAME=postgres
#   BACKUP_DIR=/var/backups/supabase
#   RETENTION_DAYS=14
#
# Optional:
#   RCLONE_REMOTE=b2:my-bucket/supabase   # off-site copy if rclone is configured

: "${SUPABASE_DB_HOST:?SUPABASE_DB_HOST is required}"
: "${SUPABASE_DB_USER:?SUPABASE_DB_USER is required}"
: "${SUPABASE_DB_PASSWORD:?SUPABASE_DB_PASSWORD is required}"

SUPABASE_DB_PORT="${SUPABASE_DB_PORT:-5432}"
SUPABASE_DB_NAME="${SUPABASE_DB_NAME:-postgres}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/supabase}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"

umask 077
mkdir -p "$BACKUP_DIR"

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$BACKUP_DIR/supabase-$timestamp.sql.gz"

echo "Dumping $SUPABASE_DB_NAME from $SUPABASE_DB_HOST..."
PGPASSWORD="$SUPABASE_DB_PASSWORD" pg_dump \
  --host "$SUPABASE_DB_HOST" \
  --port "$SUPABASE_DB_PORT" \
  --username "$SUPABASE_DB_USER" \
  --dbname "$SUPABASE_DB_NAME" \
  --format plain \
  --no-owner \
  --no-privileges \
  | gzip > "$file"

if [ ! -s "$file" ]; then
  echo "Backup failed: empty file" >&2
  rm -f "$file"
  exit 1
fi

gzip -t "$file"

if [ -n "${RCLONE_REMOTE:-}" ]; then
  echo "Uploading to $RCLONE_REMOTE..."
  rclone copy "$file" "$RCLONE_REMOTE"
fi

find "$BACKUP_DIR" -name 'supabase-*.sql.gz' -mtime +"$RETENTION_DAYS" -delete

echo "Backup written: $file"
