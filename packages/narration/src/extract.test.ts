import { describe, expect, it } from 'vitest';
import { extractLines } from './extract.ts';
import { demoPack } from './test-helpers.ts';

describe('extractLines', () => {
  it('gives one line per node of the demo pack', () => {
    const pack = demoPack();
    const lines = extractLines(pack, 'en');
    expect(lines.map((line) => line.nodeKey)).toEqual(Object.keys(pack.nodes));
    expect(lines.every((line) => line.character === 'guide')).toBe(true);
  });

  it('reads choices with their options, as the device voice does', () => {
    const pack = demoPack();
    const strings = pack.strings.en ?? {};
    const node = pack.nodes['pick-colour'];
    if (node?.type !== 'choice') throw new Error('expected a choice');
    const options = node.options.map((option) => strings[option.labelKey]).join(', or ');
    const line = extractLines(pack, 'en').find((entry) => entry.nodeKey === 'pick-colour');
    expect(line?.text).toBe(`${String(strings[node.promptKey])} ${options}?`);
  });

  it('leaves out nodes with a hand-made recording', () => {
    const pack = demoPack();
    const welcome = pack.nodes.welcome;
    if (!welcome) throw new Error('expected a welcome node');
    welcome.audio = 'studio-welcome';
    expect(extractLines(pack, 'en').map((line) => line.nodeKey)).not.toContain('welcome');
  });
});
