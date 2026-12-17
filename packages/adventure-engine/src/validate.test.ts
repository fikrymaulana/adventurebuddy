/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access,
   @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call,
   @typescript-eslint/no-unsafe-return --
   These tests deliberately corrupt raw pack JSON, which has no type until it is validated. */
import { describe, expect, it } from 'vitest';
import { demoPackJson } from './test-pack.ts';
import { simulatePack, validatePack } from './validate.ts';

/** Applies `change` to a copy of the demo pack and returns the validation issues. */
function issuesAfter(change: (pack: Record<string, any>) => void): string[] {
  const pack = demoPackJson() as Record<string, any>;
  change(pack);
  const result = validatePack(pack);
  return result.ok ? [] : result.issues;
}

describe('validatePack', () => {
  it('accepts the public demo pack', () => {
    const result = validatePack(demoPackJson());
    expect(result.ok ? [] : result.issues).toEqual([]);
  });

  it('plays every path of the demo pack to a completion', () => {
    const result = validatePack(demoPackJson());
    if (!result.ok) throw new Error('demo pack invalid');
    const simulation = simulatePack(result.pack);
    expect(simulation.issues).toEqual([]);
    expect(simulation.completions).toBeGreaterThan(4);
  });

  it.each([
    ['a script field', (p: any) => (p.nodes.welcome.script = 'alert(1)'), /Unrecognized key/],
    ['an unknown node type', (p: any) => (p.nodes.welcome.type = 'web_link'), /type/],
    ['a newer schema version', (p: any) => (p.schemaVersion = 2), /schemaVersion/],
    ['an uppercase key', (p: any) => (p.startNode = 'Welcome'), /startNode/],
    [
      'inline text instead of a key',
      (p: any) => (p.nodes.welcome.textKey = 'Hello there!'),
      /textKey/,
    ],
    [
      'five choice options',
      (p: any) => {
        const options = p.nodes['pick-colour'].options;
        for (const key of ['a', 'b', 'c']) options.push({ ...options[0], key });
      },
      /options/,
    ],
    [
      'an SVG asset',
      (p: any) =>
        (p.assets.logo = {
          kind: 'image',
          path: `media/${'a'.repeat(16)}.svg`,
          sha256: 'b'.repeat(64),
          bytes: 10,
          altKey: 'manifest.title',
        }),
      /assets\.logo\.path/,
    ],
    [
      'audio declared as an image',
      (p: any) =>
        (p.assets.chime = {
          kind: 'image',
          path: `media/${'a'.repeat(16)}.mp3`,
          sha256: 'b'.repeat(64),
          bytes: 10,
          altKey: 'manifest.title',
        }),
      /does not match the asset kind/,
    ],
    [
      'a question with four retries',
      (p: any) => (p.nodes['colour-mix'].maxAttempts = 4),
      /maxAttempts/,
    ],
  ])('rejects %s at the schema', (_label, change, pattern) => {
    expect(issuesAfter(change).join('\n')).toMatch(pattern);
  });

  it.each([
    ['missing safety', (p: any) => delete p.nodes['find-red'].safety],
    ['a missing skip path', (p: any) => delete p.nodes['find-red'].skipTo],
    [
      'a hazard outside the allowed list',
      (p: any) => p.nodes['find-red'].safety.hazards.push('roads'),
    ],
    [
      'an unsupervised activity',
      (p: any) => (p.nodes['find-red'].safety.supervisionLevel = 'none'),
    ],
  ])('rejects an activity with %s', (_label, change) => {
    expect(issuesAfter(change).length).toBeGreaterThan(0);
  });

  it('reports references to nodes that do not exist', () => {
    const issues = issuesAfter((p) => (p.nodes.welcome.next = 'nowhere'));
    expect(issues).toContain('nodes.welcome transition: unknown node "nowhere"');
  });

  it('reports unreachable nodes', () => {
    const issues = issuesAfter((p) => (p.nodes.orphan = { ...p.nodes.finish }));
    expect(issues).toContain('nodes.orphan: unreachable from the start node');
  });

  it('rejects any loop between nodes', () => {
    const issues = issuesAfter((p) => (p.nodes['star-helper'].next = 'welcome'));
    expect(issues.some((issue) => issue.startsWith('nodes: loop'))).toBe(true);
  });

  it('requires every string in every locale and no unused strings', () => {
    expect(issuesAfter((p) => delete p.strings.en['finish.text'])).toContain(
      'nodes.finish.textKey: string "finish.text" missing in locale "en"',
    );
    expect(issuesAfter((p) => (p.strings.en.leftover = 'Old text'))).toContain(
      'strings.en.leftover: never used',
    );
  });

  it('checks conditions refer to real choices, activities and questions', () => {
    const issues = issuesAfter((p) => {
      p.nodes['colour-mix'].next.branches = [
        { when: { choiceEquals: { node: 'pick-colour', choice: 'green' } }, to: 'finish' },
        { when: { activityCompleted: 'find-green' }, to: 'finish' },
        { when: { attemptsAtLeast: { node: 'welcome', count: 1 } }, to: 'finish' },
        { when: { flagSet: 'secret' }, to: 'finish' },
      ];
    });
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.stringContaining('choice "green" is not an option'),
        expect.stringContaining('unknown activity "find-green"'),
        expect.stringContaining('not a question'),
        expect.stringContaining('undeclared flag "secret"'),
      ]),
    );
  });

  it('limits condition nesting', () => {
    const deep = { not: { not: { not: { activityCompleted: 'find-red' } } } };
    const issues = issuesAfter((p) => (p.nodes['colour-mix'].next.branches[0].when = deep));
    expect(issues.join('\n')).toMatch(/nested deeper than 3/);
  });

  it('requires a question to have an expected answer', () => {
    const issues = issuesAfter((p) => (p.nodes['colour-mix'].answers[0].correct = false));
    expect(issues.join('\n')).toMatch(/expected answer/);
  });

  it('rejects activity keys used twice', () => {
    const issues = issuesAfter((p) => (p.nodes['find-blue'].activityKey = 'find-red'));
    expect(issues.join('\n')).toMatch(/activityKey "find-red" also used/);
  });

  it('rejects unknown assets and requires alt text on images', () => {
    expect(issuesAfter((p) => (p.nodes.welcome.audio = 'missing'))).toContain(
      'nodes.welcome.audio: unknown asset "missing"',
    );
    const issues = issuesAfter((p) => {
      p.assets.picture = {
        kind: 'image',
        path: `media/${'a'.repeat(16)}.png`,
        sha256: 'b'.repeat(64),
        bytes: 10,
      };
      p.nodes.welcome.image = 'picture';
    });
    expect(issues).toContain('nodes.welcome.image: image asset "picture" needs alt text');
  });
});
