import {
  adventureStepSchema,
  type AdventureCommand,
  type AdventureStep,
} from '@adventure-buddy/contracts';
import { describe, expect, it } from 'vitest';
import {
  createEngine,
  EngineIntegrityError,
  engineStateSchema,
  type EngineSession,
} from './engine.ts';
import type { Pack } from './pack-schema.ts';
import { demoPackJson } from './test-pack.ts';
import { progressCommands, validatePack } from './validate.ts';

function demoPack(): Pack {
  const result = validatePack(demoPackJson());
  if (!result.ok) throw new Error(result.issues.join('\n'));
  return result.pack;
}

const pack = demoPack();
const engine = createEngine(pack);
const render = (session: EngineSession): AdventureStep =>
  engine.currentStep(session, { resolveAssetUrl: ({ key }) => `/media/${key}` });

/** Applies commands in order, failing the test if any is rejected. */
function play(...commands: AdventureCommand[]): EngineSession {
  let session = engine.initialize().session;
  for (const command of commands) {
    const result = engine.applyCommand(session, command);
    if (!result.ok) throw new Error(`${command.command} rejected: ${result.error}`);
    session = result.session;
  }
  return session;
}

const toRed: AdventureCommand[] = [
  { command: 'continue' },
  { command: 'choice_selected', choiceKey: 'red' },
];

describe('adventure engine', () => {
  it('starts at the welcome dialogue', () => {
    const { session, event } = engine.initialize();
    expect(event).toEqual({ type: 'session.started', metadata: {} });
    expect(render(session)).toEqual({
      status: 'active',
      interaction: {
        type: 'dialogue',
        character: { displayName: 'Your Guide', expression: 'happy' },
        text: 'Hello, explorer! Today we are going on a colour hunt in this room. Ask your grown-up to stay close by.',
        continueLabel: "Let's go!",
      },
    });
  });

  it('plays a full adventure and records the reward', () => {
    const session = play(
      ...toRed,
      { command: 'activity_completed', activityKey: 'find-red' },
      { command: 'observation_done' },
      { command: 'answer_selected', answerKey: 'green' },
    );
    expect(session.state.rewards).toEqual(['colour-explorer']);
    expect(render(session).interaction).toMatchObject({ type: 'reward' });

    const result = engine.applyCommand(session, { command: 'continue' });
    expect(result).toMatchObject({ ok: true, event: { metadata: { completed: true } } });
    if (!result.ok) return;
    expect(result.session.state.status).toBe('completed');
    expect(render(result.session)).toMatchObject({
      status: 'completed',
      interaction: { type: 'completion' },
    });
  });

  it('branches on whether an activity was completed', () => {
    const skipped = play(
      ...toRed,
      { command: 'activity_skipped', activityKey: 'find-red' },
      { command: 'activity_skipped', activityKey: 'look-soft' },
      { command: 'answer_selected', answerKey: 'green' },
    );
    expect(skipped.state.rewards).toEqual(['super-helper']);
    expect(skipped.state.activities).toEqual({ 'find-red': 'skipped', 'look-soft': 'skipped' });
  });

  it('is forgiving: a wrong answer encourages, then the adventure moves on', () => {
    const before = play(
      ...toRed,
      { command: 'activity_completed', activityKey: 'find-red' },
      {
        command: 'observation_done',
      },
    );
    const retry = engine.applyCommand(before, { command: 'answer_selected', answerKey: 'red' });
    if (!retry.ok) throw new Error('rejected');
    expect(retry.event.type).toBe('answer.retry');
    expect(render(retry.session).interaction).toMatchObject({
      type: 'question',
      retryMessage: 'Good thinking! Here is a clue: it is the colour of grass and leaves.',
    });

    const moved = engine.applyCommand(retry.session, {
      command: 'answer_selected',
      answerKey: 'purple',
    });
    if (!moved.ok) throw new Error('rejected');
    expect(render(moved.session).interaction.type).toBe('reward');
  });

  it.each<[string, AdventureCommand[], AdventureCommand]>([
    ['a choice on a dialogue', [], { command: 'choice_selected', choiceKey: 'red' }],
    [
      'an option the step does not offer',
      [{ command: 'continue' }],
      { command: 'choice_selected', choiceKey: 'green' },
    ],
    ['continue on a choice', [{ command: 'continue' }], { command: 'continue' }],
    [
      'completing a different activity',
      toRed,
      { command: 'activity_completed', activityKey: 'find-blue' },
    ],
    ['observation_done on an activity', toRed, { command: 'observation_done' }],
    ['resume when not paused', [], { command: 'resume' }],
  ])('rejects %s and leaves the session unchanged', (_label, setup, command) => {
    const session = play(...setup);
    const snapshot = structuredClone(session);
    expect(engine.applyCommand(session, command)).toEqual({ ok: false, error: 'invalid_command' });
    expect(session).toEqual(snapshot);
  });

  it('can always pause, resume and stop', () => {
    const paused = engine.applyCommand(play(...toRed), { command: 'pause' });
    if (!paused.ok) throw new Error('rejected');
    expect(render(paused.session).status).toBe('paused');
    expect(
      engine.applyCommand(paused.session, {
        command: 'activity_completed',
        activityKey: 'find-red',
      }),
    ).toEqual({ ok: false, error: 'session_paused' });

    const resumed = engine.applyCommand(paused.session, { command: 'resume' });
    if (!resumed.ok) throw new Error('rejected');
    expect(resumed.session.currentNodeKey).toBe(paused.session.currentNodeKey);

    const stopped = engine.applyCommand(resumed.session, { command: 'stop' });
    if (!stopped.ok) throw new Error('rejected');
    expect(stopped.session.state.status).toBe('stopped');
    expect(engine.applyCommand(stopped.session, { command: 'resume' })).toEqual({
      ok: false,
      error: 'session_ended',
    });
  });

  it('never sends node keys, correct answers or unreached text to the browser', () => {
    const unreached = [
      'star-explorer.text',
      'star-helper.text',
      'finish.text',
      'find-blue.instructions',
    ];
    const step = JSON.stringify(render(play(...toRed)));
    for (const key of Object.keys(pack.nodes).filter((key) => key !== 'find-red')) {
      expect(step).not.toContain(`"${key}"`);
    }
    for (const key of unreached) expect(step).not.toContain(pack.strings.en?.[key]);

    const question = JSON.stringify(
      render(
        play(
          ...toRed,
          { command: 'activity_completed', activityKey: 'find-red' },
          {
            command: 'observation_done',
          },
        ),
      ),
    );
    expect(question).not.toContain('correct');
  });

  it('rejects stored state that does not match the pack', () => {
    const session = play();
    expect(() =>
      engine.applyCommand({ ...session, currentNodeKey: 'gone' }, { command: 'continue' }),
    ).toThrow(EngineIntegrityError);
    expect(() =>
      engine.applyCommand(
        { ...session, state: { ...session.state, extra: 1 } as never },
        { command: 'continue' },
      ),
    ).toThrow(EngineIntegrityError);
  });

  it('is deterministic', () => {
    const commands: AdventureCommand[] = [
      ...toRed,
      { command: 'activity_skipped', activityKey: 'find-red' },
    ];
    expect(play(...commands)).toEqual(play(...commands));
  });
});

describe('random command sequences', () => {
  /** Small seeded generator so failures reproduce. */
  function random(seed: number) {
    let value = seed;
    return () => {
      value = (value * 1_103_515_245 + 12_345) % 2_147_483_648;
      return value / 2_147_483_648;
    };
  }

  const noise: AdventureCommand[] = [
    { command: 'continue' },
    { command: 'choice_selected', choiceKey: 'green' },
    { command: 'answer_selected', answerKey: 'blue' },
    { command: 'activity_completed', activityKey: 'not-here' },
    { command: 'activity_skipped', activityKey: 'not-here' },
    { command: 'observation_done' },
    { command: 'pause' },
    { command: 'resume' },
    { command: 'stop' },
  ];

  it('keeps every invariant over 500 random runs', () => {
    for (let run = 0; run < 500; run++) {
      const next = random(run + 1);
      let session = engine.initialize().session;
      for (let step = 0; step < 40; step++) {
        const node = pack.nodes[session.currentNodeKey];
        if (!node) throw new Error('left the graph');
        const valid = progressCommands(node);
        const pool = next() < 0.6 && valid.length > 0 ? valid : noise;
        const command = pool[Math.floor(next() * pool.length)];
        if (!command) continue;
        const before = JSON.stringify(session);
        const result = engine.applyCommand(session, command);

        expect(JSON.stringify(session)).toBe(before);
        if (!result.ok) continue;
        session = result.session;
        expect(engineStateSchema.safeParse(session.state).success).toBe(true);
        expect(adventureStepSchema.safeParse(render(session)).success).toBe(true);
        expect(session.state.rewards.length).toBeLessThanOrEqual(1);
        if (session.state.status === 'completed') {
          expect(pack.nodes[session.currentNodeKey]?.type).toBe('completion');
        }
      }
    }
  });
});
