/**
 * Runs Docker Compose for the local infrastructure using whichever container runtime is
 * installed. Order: $CONTAINER_COMPOSE override, `podman compose`, `docker compose`,
 * `docker-compose`.
 *
 * Usage: node scripts/src/compose.ts <compose args...>
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const composeFile = fileURLToPath(new URL('../../infra/docker/compose.yaml', import.meta.url));

const candidates: string[][] = [['podman', 'compose'], ['docker', 'compose'], ['docker-compose']];

function works(command: string[]): boolean {
  const [bin, ...args] = command;
  if (!bin) return false;
  const result = spawnSync(bin, [...args, 'version'], { stdio: 'ignore' });
  return result.status === 0;
}

function resolveCompose(): string[] {
  const override = process.env.CONTAINER_COMPOSE?.trim();
  if (override) return override.split(/\s+/);
  const found = candidates.find(works);
  if (!found) {
    console.error(
      'No container compose tool found. Install Podman (`brew install podman docker-compose`) ' +
        'or Docker, or set CONTAINER_COMPOSE.',
    );
    process.exit(1);
  }
  return found;
}

const [bin, ...prefix] = resolveCompose();
if (!bin) process.exit(1);
const result = spawnSync(bin, [...prefix, '-f', composeFile, ...process.argv.slice(2)], {
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
