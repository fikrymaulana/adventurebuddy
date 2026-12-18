#!/usr/bin/env bash
# Writes a database dump to an existing folder and keeps the newest 14.
#   ./infra/home/backup.sh /path/to/backups
# The folder is never created: if the drive is not mounted, the backup fails instead of filling
# the system disk. Dumps hold account and child data and are not encrypted.
set -euo pipefail
umask 077

keep=14
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
target=${1:?usage: backup.sh <existing folder>}
[[ -d $target ]] || { echo "Backup folder does not exist: $target" >&2; exit 1; }

file="$target/adventure-buddy-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$file.partial"' EXIT
"$here/compose.sh" exec -T postgres \
  pg_dump -U adventure_buddy -d adventure_buddy --format=custom >"$file.partial"
# Read the dump back before trusting it.
"$here/compose.sh" exec -T postgres pg_restore --list <"$file.partial" >/dev/null
mv "$file.partial" "$file"
echo "Wrote $file"

# Names sort by time. Only files this script names are ever removed.
dumps=("$target"/adventure-buddy-????????T??????Z.dump)
for ((i = 0; i < ${#dumps[@]} - keep; i++)); do
  rm -- "${dumps[i]}"
done
