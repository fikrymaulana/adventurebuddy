import type { Pack } from '@adventure-buddy/adventure-engine';
import type { CatalogueMetadata } from '@adventure-buddy/database';

/**
 * The parent-facing catalogue entry for a validated pack, in its default locale. Only manifest
 * text is copied: never node text, keys or the graph.
 */
export function catalogueMetadata(pack: Pack): CatalogueMetadata {
  const strings = pack.strings[pack.defaultLocale] ?? {};
  const text = (key: string) => {
    const value = strings[key];
    if (value === undefined) throw new Error(`pack has no "${key}" string`);
    return value;
  };
  const { manifest } = pack;
  return {
    title: text(manifest.titleKey),
    summary: text(manifest.summaryKey),
    parentPreview: text(manifest.parentPreviewKey),
    ageBands: manifest.ageBands,
    estimatedMinutes: manifest.estimatedMinutes,
    activityCategories: manifest.activityCategories,
    supervisionLevel: manifest.supervisionLevel,
    setting: manifest.setting,
    requiredMaterials: manifest.materialKeys.map(text),
  };
}
