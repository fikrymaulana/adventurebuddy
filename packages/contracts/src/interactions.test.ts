import { describe, expect, it } from 'vitest';
import {
  adventureCommandSchema,
  interactionSchema,
  sessionCommandRequestSchema,
} from './interactions.ts';

describe('interaction contract', () => {
  it('accepts a dialogue step', () => {
    const step = { type: 'dialogue', text: 'Hello, explorer!', continueLabel: 'Next' };
    expect(interactionSchema.parse(step)).toEqual(step);
  });

  it.each(['nodeKey', 'next', 'transitions', 'correct'])('rejects a step carrying %s', (field) => {
    const step = { type: 'dialogue', text: 'Hi', continueLabel: 'Next', [field]: 'x' };
    expect(interactionSchema.safeParse(step).success).toBe(false);
  });

  it('never lets an answer reveal whether it is correct', () => {
    const question = {
      type: 'question',
      prompt: 'Which colour?',
      answers: [
        { key: 'green', label: 'Green', correct: true },
        { key: 'red', label: 'Red' },
      ],
    };
    expect(interactionSchema.safeParse(question).success).toBe(false);
  });

  it('requires safety details on a physical activity', () => {
    const activity = {
      type: 'physical_activity',
      activityKey: 'find-red',
      instructions: 'Find something red.',
      doneLabel: 'Done',
      skipLabel: 'Skip',
    };
    expect(interactionSchema.safeParse(activity).success).toBe(false);
  });
});

describe('command contracts', () => {
  it('accepts a flat command request', () => {
    const body = {
      command: 'choice_selected',
      choiceKey: 'red',
      expectedSessionVersion: 3,
      idempotencyKey: 'a1b2c3d4e5f6g7h8',
    };
    expect(sessionCommandRequestSchema.parse(body)).toEqual(body);
  });

  it.each([
    ['a node key', { command: 'continue', nextNodeKey: 'finish' }],
    ['a reward', { command: 'continue', rewardKey: 'gold' }],
    ['a score', { command: 'answer_selected', answerKey: 'green', score: 10 }],
    ['a missing key', { command: 'choice_selected' }],
    ['an unknown command', { command: 'jump_to' }],
  ])('rejects a command with %s', (_label, body) => {
    expect(adventureCommandSchema.safeParse(body).success).toBe(false);
  });

  it('requires a version and retry key on the request', () => {
    expect(sessionCommandRequestSchema.safeParse({ command: 'continue' }).success).toBe(false);
  });
});
