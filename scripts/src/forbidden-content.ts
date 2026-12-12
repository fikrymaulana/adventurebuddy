/**
 * Rules that keep private Adventure Buddy content and credentials out of this public repository.
 * Pure functions: the CLI wrapper lives in check-forbidden-content.ts.
 */

export interface Finding {
  path: string;
  reason: string;
}

const forbiddenPathRules: { test: (path: string) => boolean; reason: string }[] = [
  {
    test: (p) => /(^|\/)\.env(\.|$)/.test(p) && !p.endsWith('.env.example'),
    reason: 'environment file (may contain secrets)',
  },
  { test: (p) => /\.(pem|key|p12|pfx)$/i.test(p), reason: 'private key or certificate file' },
  {
    test: (p) => /(^|\/)(\.private-content|private-content|local-assets)\//.test(p),
    reason: 'private content directory',
  },
  {
    test: (p) => /(^|\/)\.gitmodules$/.test(p),
    reason: 'git submodules are not allowed (no private repository references)',
  },
  {
    test: (p) =>
      /\.(mp3|wav|ogg|m4a|aac|flac|mp4|mov|webm|psd|ai|aep|blend)$/i.test(p) &&
      !p.startsWith('examples/demo-content/'),
    reason: 'media/source asset outside examples/demo-content/',
  },
];

const forbiddenContentRules: { pattern: RegExp; reason: string }[] = [
  { pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, reason: 'private key material' },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/, reason: 'AWS access key ID' },
];

export function checkPath(path: string): Finding[] {
  return forbiddenPathRules
    .filter((rule) => rule.test(path))
    .map((rule) => ({ path, reason: rule.reason }));
}

/**
 * `privatePatterns` are case-insensitive literal strings (e.g. proprietary character or
 * storyline names). They are supplied at runtime so the names themselves never get committed.
 */
export function checkContent(path: string, content: string, privatePatterns: string[]): Finding[] {
  const findings: Finding[] = forbiddenContentRules
    .filter((rule) => rule.pattern.test(content))
    .map((rule) => ({ path, reason: rule.reason }));
  const lower = content.toLowerCase();
  for (const [index, pattern] of privatePatterns.entries()) {
    if (lower.includes(pattern.toLowerCase())) {
      // Report the pattern number, not the pattern itself, so CI logs never reveal private names.
      findings.push({ path, reason: `matches private content pattern #${String(index + 1)}` });
    }
  }
  return findings;
}

/** Parses newline-separated patterns; blank lines and `#` comments are ignored. */
export function parsePatterns(text: string | undefined): string[] {
  if (!text) return [];
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length >= 3 && !line.startsWith('#'));
}
