import { describe, expect, it } from 'vitest';
import { checkContent, checkPath, parsePatterns } from './forbidden-content.ts';

describe('checkPath', () => {
  it.each([
    '.env',
    'apps/api/.env.local',
    'certs/server.key',
    'private-content/pack.json',
    '.gitmodules',
  ])('flags %s', (path) => {
    expect(checkPath(path)).not.toHaveLength(0);
  });

  it.each(['.env.example', 'apps/api/src/config.ts', 'examples/demo-content/audio/hello.mp3'])(
    'allows %s',
    (path) => {
      expect(checkPath(path)).toHaveLength(0);
    },
  );

  it('flags media outside the demo content directory', () => {
    expect(checkPath('apps/web/public/narration.mp3')).not.toHaveLength(0);
  });
});

describe('checkContent', () => {
  it('flags private key material', () => {
    const key = ['-----BEGIN', 'RSA PRIVATE KEY-----'].join(' ');
    expect(checkContent('a.txt', key, [])).toHaveLength(1);
  });

  it('matches private patterns case-insensitively without echoing them', () => {
    const findings = checkContent('story.md', 'Meet Captain SECRETNAME today', ['secretname']);
    expect(findings).toEqual([{ path: 'story.md', reason: 'matches private content pattern #1' }]);
  });

  it('passes clean content', () => {
    expect(checkContent('a.ts', 'export const x = 1;', ['secretname'])).toHaveLength(0);
  });
});

describe('parsePatterns', () => {
  it('ignores comments, blanks, and very short entries', () => {
    expect(parsePatterns('# names\nalpha\n\n  beta  \nab\n')).toEqual(['alpha', 'beta']);
  });
});
