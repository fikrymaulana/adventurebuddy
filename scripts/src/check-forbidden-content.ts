/**
 * Fails when files that would be committed contain private content markers or credentials.
 *
 * Scans tracked files plus untracked files that are not ignored (`git ls-files -co
 * --exclude-standard`). Private name patterns come from the FORBIDDEN_CONTENT_PATTERNS
 * environment variable (CI secret) and/or the git-ignored `.forbidden-patterns.local` file.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { checkContent, checkPath, parsePatterns, type Finding } from './forbidden-content.ts';

const MAX_TEXT_BYTES = 1_000_000;
const localPatternsFile = '.forbidden-patterns.local';

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
process.chdir(root);

const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
  encoding: 'utf8',
})
  .split('\0')
  .filter((file) => file.length > 0 && existsSync(file));

const patterns = [
  ...parsePatterns(process.env.FORBIDDEN_CONTENT_PATTERNS),
  ...(existsSync(localPatternsFile) ? parsePatterns(readFileSync(localPatternsFile, 'utf8')) : []),
];

const findings: Finding[] = [];
for (const file of files) {
  findings.push(...checkPath(file));
  if (statSync(file).size > MAX_TEXT_BYTES) continue;
  const buffer = readFileSync(file);
  if (buffer.includes(0)) continue; // binary
  findings.push(...checkContent(file, buffer.toString('utf8'), patterns));
}

if (findings.length > 0) {
  console.error(`Forbidden content check failed (${String(findings.length)} finding(s)):`);
  for (const finding of findings) console.error(`  ${finding.path}: ${finding.reason}`);
  process.exit(1);
}
console.log(
  `Forbidden content check passed: ${String(files.length)} files, ${String(patterns.length)} private pattern(s).`,
);
