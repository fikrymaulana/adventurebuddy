import type { Pack } from '@adventure-buddy/adventure-engine';

export type NarrationLocale = keyof Pack['strings'];

/** Assets this package creates and owns. Any other audio asset was added by hand and is kept. */
export const NARRATION_ASSET_PREFIX = 'narration-';

export interface NarrationLine {
  nodeKey: string;
  /** Exactly what the child app reads with the device voice when there is no recording. */
  text: string;
  character: string | undefined;
}

/**
 * One line per node, in the same words as the web app's `spokenText`, so a recording says
 * what the device voice would have said. Nodes with a hand-made recording are left out.
 */
export function extractLines(pack: Pack, locale: NarrationLocale): NarrationLine[] {
  const strings = pack.strings[locale];
  if (!strings) throw new Error(`the pack has no "${locale}" strings`);
  const text = (key: string) => {
    const value = strings[key];
    if (value === undefined) throw new Error(`missing string "${key}" for "${locale}"`);
    return value;
  };
  const listed = (options: readonly { labelKey: string }[]) =>
    `${options.map((option) => text(option.labelKey)).join(', or ')}?`;

  const lines: NarrationLine[] = [];
  for (const [nodeKey, node] of Object.entries(pack.nodes)) {
    if (node.audio !== undefined && !node.audio.startsWith(NARRATION_ASSET_PREFIX)) continue;
    let spoken: string;
    switch (node.type) {
      case 'dialogue':
      case 'reward':
      case 'completion':
        spoken = text(node.textKey);
        break;
      case 'physical_activity':
        spoken = text(node.instructionKey);
        break;
      case 'observation':
        spoken = text(node.promptKey);
        break;
      case 'choice':
        spoken = `${text(node.promptKey)} ${listed(node.options)}`;
        break;
      case 'question':
        // One recording per node: the first ask. A retry shows its message on screen.
        spoken = `${text(node.promptKey)} ${listed(node.answers)}`;
        break;
    }
    lines.push({ nodeKey, text: spoken, character: node.character?.key });
  }
  return lines;
}
