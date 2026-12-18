#!/usr/bin/env bash
# Replaces the whole database with a dump from backup.sh. Everything since that dump is lost.
#   ./infra/home/restore.sh /path/to/file.dump --replace-all-data
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
dump=${1:?usage: restore.sh <file.dump> --replace-all-data}
[[ -f $dump ]] || { echo "No such file: $dump" >&2; exit 1; }
if [[ ${2:-} != --replace-all-data ]]; then
  echo "This deletes the current database. Re-run with --replace-all-data to confirm." >&2
  exit 1
fi

compose="$here/compose.sh"
# Check the file before touching anything.
"$compose" exec -T postgres pg_restore --list <"$dump" >/dev/null
"$compose" stop web api
# One transaction: if the restore fails, the current data stays as it was.
"$compose" exec -T postgres pg_restore -U adventure_buddy -d adventure_buddy \
  --clean --if-exists --single-transaction --exit-on-error <"$dump"
# Also applies any migrations newer than the dump.
"$compose" up -d --wait
echo "Restored $dump"
