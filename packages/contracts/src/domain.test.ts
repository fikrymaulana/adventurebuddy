import { describe, expect, it } from 'vitest';
import { adventureDetailSchema, adventureSummarySchema } from './adventures.ts';
import {
  childPreferencesSchema,
  createChildProfileRequestSchema,
  updateChildProfileRequestSchema,
} from './children.ts';
import { paginatedSchema, paginationQuerySchema, slugSchema } from './common.ts';
import {
  sessionConflictResponseSchema,
  sessionSummarySchema,
  sessionViewSchema,
} from './sessions.ts';

const id = '01930000-0000-7000-8000-000000000001';
const now = '2026-12-17T10:00:00.000Z';

describe('child profile contracts', () => {
  it('trims the nickname and defaults preferences', () => {
    expect(createChildProfileRequestSchema.parse({ nickname: '  Sky ', ageBand: '4-5' })).toEqual({
      nickname: 'Sky',
      ageBand: '4-5',
      preferences: {},
    });
  });

  it.each([
    ['empty', '   '],
    ['too long', 'x'.repeat(31)],
    ['control characters', 'Sky\nline'],
    ['invisible format characters', 'Sk\u200By'],
  ])('rejects a %s nickname', (_label, nickname) => {
    expect(createChildProfileRequestSchema.safeParse({ nickname, ageBand: '4-5' }).success).toBe(
      false,
    );
  });

  it('rejects a birth date or any unknown field', () => {
    const body = { nickname: 'Sky', ageBand: '4-5', birthDate: '2020-01-01' };
    expect(createChildProfileRequestSchema.safeParse(body).success).toBe(false);
  });

  it('rejects unknown age bands', () => {
    expect(
      createChildProfileRequestSchema.safeParse({ nickname: 'Sky', ageBand: '9' }).success,
    ).toBe(false);
  });

  it('only accepts known preference keys', () => {
    expect(childPreferencesSchema.safeParse({ reducedMotion: true }).success).toBe(true);
    expect(childPreferencesSchema.safeParse({ favouriteColour: 'blue' }).success).toBe(false);
  });

  it('requires at least one field in an update', () => {
    expect(updateChildProfileRequestSchema.safeParse({}).success).toBe(false);
    expect(updateChildProfileRequestSchema.safeParse({ ageBand: '6-8' }).success).toBe(true);
  });
});

describe('catalogue contracts', () => {
  const summary = {
    id,
    title: 'Garden Explorer',
    summary: 'Look for shapes and colours in the garden.',
    ageBands: ['4-5'],
    estimatedMinutes: 15,
    activityCategories: ['observation'],
    supervisionLevel: 'adult_nearby',
    setting: 'outdoor',
  };

  it('accepts display metadata', () => {
    expect(adventureSummarySchema.parse(summary)).toEqual(summary);
  });

  it.each(['startNodeKey', 'nodes', 'graph', 'assets'])(
    'rejects a catalogue entry carrying %s',
    (field) => {
      expect(adventureSummarySchema.safeParse({ ...summary, [field]: 'x' }).success).toBe(false);
      expect(
        adventureDetailSchema.safeParse({
          ...summary,
          parentPreview: 'Preview',
          requiredMaterials: [],
          [field]: 'x',
        }).success,
      ).toBe(false);
    },
  );
});

describe('session summary contract', () => {
  const session = {
    id,
    childProfileId: id,
    adventureId: id,
    status: 'active',
    sessionVersion: 1,
    startedAt: now,
    lastActivityAt: now,
    completedAt: null,
    expiresAt: now,
  };

  it('accepts client-safe session metadata', () => {
    expect(sessionSummarySchema.parse(session)).toEqual(session);
  });

  it.each(['currentNodeKey', 'state', 'contentVersion'])(
    'rejects server-only field %s',
    (field) => {
      expect(sessionSummarySchema.safeParse({ ...session, [field]: 'x' }).success).toBe(false);
    },
  );
});

describe('common contracts', () => {
  it('applies the default page size and caps the limit', () => {
    expect(paginationQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(paginationQuerySchema.parse({ limit: '5' })).toEqual({ limit: 5 });
    expect(paginationQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
  });

  it('wraps items in a list envelope', () => {
    const schema = paginatedSchema(slugSchema);
    expect(schema.parse({ items: ['a'], nextCursor: null })).toEqual({
      items: ['a'],
      nextCursor: null,
    });
  });

  it.each(['Upper', 'has space', '-leading', 'trailing_', ''])('rejects slug %j', (value) => {
    expect(slugSchema.safeParse(value).success).toBe(false);
  });
});

describe('session view contract', () => {
  const view = {
    session: {
      id: '0196a8b0-0000-7000-8000-000000000001',
      childProfileId: '0196a8b0-0000-7000-8000-000000000002',
      adventureId: '0196a8b0-0000-7000-8000-000000000003',
      status: 'active',
      sessionVersion: 1,
      startedAt: '2026-01-01T00:00:00.000Z',
      lastActivityAt: '2026-01-01T00:00:00.000Z',
      completedAt: null,
      expiresAt: '2026-01-02T00:00:00.000Z',
    },
    step: {
      status: 'active',
      interaction: { type: 'completion', text: 'All done!' },
    },
  };

  it('accepts the current step with session metadata', () => {
    expect(sessionViewSchema.parse(view)).toEqual(view);
    expect(sessionViewSchema.parse({ ...view, step: null }).step).toBeNull();
  });

  it.each(['currentNodeKey', 'state', 'graph', 'nodes'])('rejects a %s field', (field) => {
    expect(sessionViewSchema.safeParse({ ...view, [field]: {} }).success).toBe(false);
    expect(
      sessionViewSchema.safeParse({ ...view, step: { ...view.step, [field]: {} } }).success,
    ).toBe(false);
  });

  it('attaches the current view to a version conflict', () => {
    const conflict = {
      error: { code: 'session_conflict', message: 'Out of date.' },
      current: view,
    };
    expect(sessionConflictResponseSchema.parse(conflict)).toEqual(conflict);
  });
});
