import { execFileSync } from 'node:child_process';

/**
 * Publishes the public demo pack to the catalogue the API uses (idempotent), so child-mode tests
 * have an adventure to play. Uses DATABASE_URL from the environment or the repository .env.
 */
export default function globalSetup(): void {
  execFileSync('pnpm', ['-s', 'content:publish', 'colour-hunt@1.0.0'], { stdio: 'inherit' });
}
