#!/usr/bin/env bash
# Runs Docker Compose for the home server with its settings file.
#   ./infra/home/compose.sh up -d --build --wait
# HOME_ENV overrides the settings file; CONTAINER_COMPOSE the command (e.g. "podman compose").
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
env_file=${HOME_ENV:-$HOME/adventure-buddy/home.env}
if [[ ! -f $env_file ]]; then
  echo "Settings file not found: $env_file (see infra/home/home.env.example)" >&2
  exit 1
fi
read -r -a compose <<<"${CONTAINER_COMPOSE:-docker compose}"
exec "${compose[@]}" --env-file "$env_file" -f "$here/compose.yaml" "$@"
