import type { Pack } from './pack-schema.ts';

export * from './engine.ts';
export * from './media-types.ts';
export * from './pack-schema.ts';
export { progressCommands, simulatePack, validatePack, type ValidationResult } from './validate.ts';

/** Loads immutable, validated packs. Implementations live outside the engine (ADR 0006). */
export interface ContentProvider {
  /** Resolves a published pack version, or undefined if it does not exist. */
  loadPack(
    contentKey: string,
    version: string,
    expectedChecksum?: string,
  ): Promise<Pack | undefined>;
}
