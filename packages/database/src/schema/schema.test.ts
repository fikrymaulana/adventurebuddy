import {
  ADVENTURE_SETTINGS as CONTRACT_ADVENTURE_SETTINGS,
  AGE_BANDS as CONTRACT_AGE_BANDS,
  NICKNAME_MAX_LENGTH as CONTRACT_NICKNAME_MAX_LENGTH,
  SESSION_STATUSES as CONTRACT_SESSION_STATUSES,
  SUPERVISION_LEVELS as CONTRACT_SUPERVISION_LEVELS,
} from '@adventure-buddy/contracts';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { NICKNAME_MAX_LENGTH } from './accounts.ts';
import { ADVENTURE_SETTINGS, AGE_BANDS, SESSION_STATUSES, SUPERVISION_LEVELS } from './enums.ts';
import { adventureCatalogue, contentPublications } from './content.ts';

describe('schema boundaries', () => {
  it.each([
    ['adventure_catalogue', adventureCatalogue],
    ['content_publications', contentPublications],
  ] as const)('%s holds no scenario graph, node, dialogue or state columns', (_name, table) => {
    const columns = getTableConfig(table).columns.map((column) => column.name);
    const forbidden = /graph|node|state|dialogue|script|transition|asset|manifest|media/;
    expect(columns.filter((name) => forbidden.test(name))).toEqual([]);
  });
});

describe('database constraints match API contracts', () => {
  it.each([
    ['age bands', AGE_BANDS, CONTRACT_AGE_BANDS],
    ['supervision levels', SUPERVISION_LEVELS, CONTRACT_SUPERVISION_LEVELS],
    ['adventure settings', ADVENTURE_SETTINGS, CONTRACT_ADVENTURE_SETTINGS],
    ['session statuses', SESSION_STATUSES, CONTRACT_SESSION_STATUSES],
  ])('%s', (_name, database, contract) => {
    expect([...database]).toEqual([...contract]);
  });

  it('nickname length', () => {
    expect(NICKNAME_MAX_LENGTH).toBe(CONTRACT_NICKNAME_MAX_LENGTH);
  });
});
