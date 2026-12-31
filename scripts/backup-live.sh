#!/bin/bash
# Makes a backup of the live database in ~/NOVA-backups/<date>. It only reads from live.
# The files hold client health data. They stay on this Mac, in a folder only this user can open. Never commit or email them,
# and never move them to the Desktop or Documents (those sync to iCloud).
# Not included: uploaded files (photos, videos, documents). This is the database only.
# Run:  bash scripts/backup-live.sh
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077

base="$HOME/NOVA-backups"
name="$(date +%Y-%m-%d_%H%M%S)"
work="$base/.unfinished-$name"
mkdir -p "$work"
chmod 700 "$base"
trap 'echo "The backup did not finish. Nothing was kept."; rm -rf "$work"' ERR

echo "Saving the structure..."
supabase db dump --remote --yes -f "$work/1-schema.sql" >/dev/null 2>"$work/log.txt"
echo "Saving the data..."
supabase db dump --remote --yes --data-only --use-copy -f "$work/2-data.sql" >/dev/null 2>>"$work/log.txt"
echo "Saving the list of database changes..."
supabase db dump --remote --yes --data-only --use-copy --schema supabase_migrations -f "$work/3-migrations.sql" >/dev/null 2>>"$work/log.txt"
echo "Saving the access rules for uploaded files..."
supabase db dump --remote --yes --schema storage -f "$work/4-storage-rules.sql" >/dev/null 2>>"$work/log.txt"

# A dump that stopped half way must not pass for a backup.
for f in 1-schema 2-data 3-migrations 4-storage-rules; do
  [ -s "$work/$f.sql" ] || { echo "$f.sql is empty"; false; }
done
grep -q 'COPY "public"."clients"' "$work/2-data.sql"
grep -q 'COPY "auth"."users"' "$work/2-data.sql"
grep -q 'CREATE POLICY' "$work/4-storage-rules.sql"
rm -f "$work/log.txt"
(cd "$work" && shasum -a 256 ./*.sql > checksums.txt)

mv "$work" "$base/$name"
echo "Backup saved: $base/$name"
