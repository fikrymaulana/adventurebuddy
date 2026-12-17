/**
 * The deterministic adventure engine (CONTENT-AND-ADVENTURE-ENGINE §5). Pure functions over a
 * validated pack and a session: no I/O, clock, randomness, HTTP or database. The same pack,
 * session and command always give the same result, and inputs are never mutated.
 */
import {
  ADVENTURE_STATUSES,
  type AdventureCommand,
  type AdventureStep,
  type Interaction,
} from '@adventure-buddy/contracts';
import { z } from 'zod';
import {
  keySchema,
  MAX_QUESTION_ATTEMPTS,
  type Condition,
  type Pack,
  type PackAsset,
  type PackNode,
  type Safety,
  type Transition,
} from './pack-schema.ts';

/** Server-side session state, stored as JSON and never sent to the browser. */
export const engineStateSchema = z
  .object({
    status: z.enum(ADVENTURE_STATUSES),
    choices: z.record(keySchema, keySchema),
    activities: z.record(keySchema, z.enum(['completed', 'skipped'])),
    attempts: z.record(keySchema, z.number().int().min(0).max(MAX_QUESTION_ATTEMPTS)),
    variables: z.record(keySchema, keySchema),
    flags: z.array(keySchema),
    rewards: z.array(keySchema),
  })
  .strict();
export type EngineState = z.infer<typeof engineStateSchema>;

export interface EngineSession {
  currentNodeKey: string;
  state: EngineState;
}

/** One small, structured event per accepted command (stored with the session version). */
export interface EngineEvent {
  type: string;
  metadata: Record<string, string | boolean>;
}

export type EngineError =
  /** The session has completed or stopped. */
  | 'session_ended'
  /** Paused sessions accept only `resume` and `stop`. */
  | 'session_paused'
  /** The command does not fit the current step, or names a key the step does not offer. */
  | 'invalid_command';

export type EngineResult =
  { ok: true; session: EngineSession; event: EngineEvent } | { ok: false; error: EngineError };

/** Raised when stored session data does not match the pack: a server bug, never user input. */
export class EngineIntegrityError extends Error {
  override readonly name = 'EngineIntegrityError';
}

export interface RenderOptions {
  /** Turns an asset into a short-lived URL for this step. The engine never builds URLs itself. */
  resolveAssetUrl: (asset: PackAsset & { key: string }) => string;
}

export interface AdventureEngine {
  initialize(): { session: EngineSession; event: EngineEvent };
  applyCommand(session: EngineSession, command: AdventureCommand): EngineResult;
  currentStep(session: EngineSession, options: RenderOptions): AdventureStep;
}

export function evaluateCondition(condition: Condition, state: EngineState): boolean {
  if ('choiceEquals' in condition) {
    return state.choices[condition.choiceEquals.node] === condition.choiceEquals.choice;
  }
  if ('activityCompleted' in condition) {
    return state.activities[condition.activityCompleted] === 'completed';
  }
  if ('variableEquals' in condition) {
    return state.variables[condition.variableEquals.name] === condition.variableEquals.value;
  }
  if ('attemptsAtLeast' in condition) {
    return (state.attempts[condition.attemptsAtLeast.node] ?? 0) >= condition.attemptsAtLeast.count;
  }
  if ('flagSet' in condition) return state.flags.includes(condition.flagSet);
  if ('all' in condition) return condition.all.every((inner) => evaluateCondition(inner, state));
  if ('any' in condition) return condition.any.some((inner) => evaluateCondition(inner, state));
  return !evaluateCondition(condition.not, state);
}

export function resolveTransition(transition: Transition, state: EngineState): string {
  if (typeof transition === 'string') return transition;
  const branch = transition.branches.find(({ when }) => evaluateCondition(when, state));
  return branch?.to ?? transition.otherwise;
}

function cloneState(state: EngineState): EngineState {
  return {
    status: state.status,
    choices: { ...state.choices },
    activities: { ...state.activities },
    attempts: { ...state.attempts },
    variables: { ...state.variables },
    flags: [...state.flags],
    rewards: [...state.rewards],
  };
}

export function createEngine(pack: Pack): AdventureEngine {
  function node(key: string): PackNode {
    const found = pack.nodes[key];
    if (!found) throw new EngineIntegrityError('Session refers to a node the pack does not have.');
    return found;
  }

  /** Moves to `key`, applying its entry effects, rewards and completion. Mutates `state`. */
  function enter(key: string, state: EngineState, metadata: EngineEvent['metadata']): string {
    const target = node(key);
    for (const effect of target.onEnter ?? []) {
      if ('setVariable' in effect)
        state.variables[effect.setVariable.name] = effect.setVariable.value;
      else if (!state.flags.includes(effect.setFlag)) state.flags.push(effect.setFlag);
    }
    if (target.type === 'reward' && !state.rewards.includes(target.rewardKey)) {
      state.rewards.push(target.rewardKey);
      metadata.rewardKey = target.rewardKey;
    }
    if (target.type === 'completion') {
      state.status = 'completed';
      metadata.completed = true;
    }
    return key;
  }

  function checkedSession(session: EngineSession): EngineSession {
    const parsed = engineStateSchema.safeParse(session.state);
    if (!parsed.success) throw new EngineIntegrityError('Stored session state is malformed.');
    node(session.currentNodeKey);
    return { currentNodeKey: session.currentNodeKey, state: parsed.data };
  }

  function advance(
    session: EngineSession,
    type: string,
    metadata: EngineEvent['metadata'],
    update: (state: EngineState) => Transition,
  ): EngineResult {
    const state = cloneState(session.state);
    const transition = update(state);
    const currentNodeKey = enter(resolveTransition(transition, state), state, metadata);
    return { ok: true, session: { currentNodeKey, state }, event: { type, metadata } };
  }

  const invalid: EngineResult = { ok: false, error: 'invalid_command' };

  function applyCommand(input: EngineSession, command: AdventureCommand): EngineResult {
    const session = checkedSession(input);
    const { state } = session;
    if (state.status === 'completed' || state.status === 'stopped') {
      return { ok: false, error: 'session_ended' };
    }

    // Leaving and pausing are always possible, whatever the content says.
    if (command.command === 'stop') {
      const next = cloneState(state);
      next.status = 'stopped';
      return {
        ok: true,
        session: { currentNodeKey: session.currentNodeKey, state: next },
        event: { type: 'session.stopped', metadata: {} },
      };
    }
    if (state.status === 'paused') {
      if (command.command !== 'resume') return { ok: false, error: 'session_paused' };
      const next = cloneState(state);
      next.status = 'active';
      return {
        ok: true,
        session: { currentNodeKey: session.currentNodeKey, state: next },
        event: { type: 'session.resumed', metadata: {} },
      };
    }
    if (command.command === 'pause') {
      const next = cloneState(state);
      next.status = 'paused';
      return {
        ok: true,
        session: { currentNodeKey: session.currentNodeKey, state: next },
        event: { type: 'session.paused', metadata: {} },
      };
    }
    if (command.command === 'resume') return invalid;

    const current = node(session.currentNodeKey);
    switch (current.type) {
      case 'dialogue':
      case 'reward':
        if (command.command !== 'continue') return invalid;
        return advance(session, 'step.continued', {}, () => current.next);

      case 'choice': {
        if (command.command !== 'choice_selected') return invalid;
        const option = current.options.find(({ key }) => key === command.choiceKey);
        if (!option) return invalid;
        return advance(session, 'choice.selected', { choiceKey: option.key }, (next) => {
          next.choices[session.currentNodeKey] = option.key;
          return option.next;
        });
      }

      case 'physical_activity':
      case 'observation': {
        const completes =
          (current.type === 'physical_activity' &&
            command.command === 'activity_completed' &&
            command.activityKey === current.activityKey) ||
          (current.type === 'observation' && command.command === 'observation_done');
        if (completes) {
          return advance(
            session,
            'activity.completed',
            { activityKey: current.activityKey },
            (next) => {
              next.activities[current.activityKey] = 'completed';
              return current.next;
            },
          );
        }
        if (command.command === 'activity_skipped' && command.activityKey === current.activityKey) {
          return advance(
            session,
            'activity.skipped',
            { activityKey: current.activityKey },
            (next) => {
              next.activities[current.activityKey] = 'skipped';
              return current.skipTo;
            },
          );
        }
        return invalid;
      }

      case 'question': {
        if (command.command !== 'answer_selected') return invalid;
        const answer = current.answers.find(({ key }) => key === command.answerKey);
        if (!answer) return invalid;
        const attempts = (state.attempts[session.currentNodeKey] ?? 0) + 1;
        if (!answer.correct && attempts < current.maxAttempts) {
          // Stay on the question and show encouragement; nothing is scored.
          const next = cloneState(state);
          next.attempts[session.currentNodeKey] = attempts;
          return {
            ok: true,
            session: { currentNodeKey: session.currentNodeKey, state: next },
            event: { type: 'answer.retry', metadata: { answerKey: answer.key } },
          };
        }
        return advance(session, 'answer.selected', { answerKey: answer.key }, (next) => {
          next.attempts[session.currentNodeKey] = attempts;
          return current.next;
        });
      }

      case 'completion':
        // Unreachable: entering a completion node ends the session.
        return { ok: false, error: 'session_ended' };
    }
  }

  function currentStep(input: EngineSession, options: RenderOptions): AdventureStep {
    const session = checkedSession(input);
    const current = node(session.currentNodeKey);
    const strings = pack.strings[pack.defaultLocale] ?? {};

    function text(key: string): string {
      const value = strings[key];
      if (value === undefined) throw new EngineIntegrityError('Pack is missing a string.');
      return value;
    }
    function asset(key: string) {
      const found = pack.assets[key];
      if (!found) throw new EngineIntegrityError('Pack is missing an asset.');
      return { url: options.resolveAssetUrl({ ...found, key }), found };
    }
    function image(key: string) {
      const { url, found } = asset(key);
      return { url, alt: text(found.altKey ?? '') };
    }
    function safety(details: Safety) {
      return {
        ageBands: details.ageBands,
        supervisionLevel: details.supervisionLevel,
        setting: details.setting,
        intensity: details.intensity,
        materials: details.materialKeys.map(text),
        parentNote: text(details.parentNoteKey),
        stopInstruction: text(details.stopInstructionKey),
        ...(details.accessibilityKey === undefined
          ? {}
          : { accessibilityAlternative: text(details.accessibilityKey) }),
      };
    }

    const base: Partial<Pick<Interaction, 'character' | 'audio' | 'image'>> = {};
    if (current.character) {
      const character = pack.characters[current.character.key];
      if (!character) throw new EngineIntegrityError('Pack is missing a character.');
      const portrait = character.portraits?.[current.character.expression];
      base.character = {
        displayName: text(character.nameKey),
        expression: current.character.expression,
        ...(portrait === undefined ? {} : { portrait: image(portrait) }),
      };
    }
    if (current.audio !== undefined) base.audio = { url: asset(current.audio).url };
    if (current.image !== undefined) base.image = image(current.image);

    const option = ({
      key,
      labelKey,
      image: optionImage,
    }: {
      key: string;
      labelKey: string;
      image?: string | undefined;
    }) => ({
      key,
      label: text(labelKey),
      ...(optionImage === undefined ? {} : { image: image(optionImage) }),
    });

    let interaction: Interaction;
    switch (current.type) {
      case 'dialogue':
        interaction = {
          type: 'dialogue',
          ...base,
          text: text(current.textKey),
          continueLabel: text(current.continueLabelKey),
        };
        break;
      case 'choice':
        interaction = {
          type: 'choice',
          ...base,
          prompt: text(current.promptKey),
          options: current.options.map(option),
        };
        break;
      case 'physical_activity':
        interaction = {
          type: 'physical_activity',
          ...base,
          activityKey: current.activityKey,
          instructions: text(current.instructionKey),
          doneLabel: text(current.doneLabelKey),
          skipLabel: text(current.skipLabelKey),
          safety: safety(current.safety),
        };
        break;
      case 'observation':
        interaction = {
          type: 'observation',
          ...base,
          activityKey: current.activityKey,
          prompt: text(current.promptKey),
          doneLabel: text(current.doneLabelKey),
          skipLabel: text(current.skipLabelKey),
          safety: safety(current.safety),
        };
        break;
      case 'question':
        interaction = {
          type: 'question',
          ...base,
          prompt: text(current.promptKey),
          // `correct` is deliberately dropped: the browser never learns the expected answer.
          answers: current.answers.map(option),
          ...((session.state.attempts[session.currentNodeKey] ?? 0) > 0
            ? { retryMessage: text(current.retryKey) }
            : {}),
        };
        break;
      case 'reward':
        interaction = {
          type: 'reward',
          ...base,
          text: text(current.textKey),
          continueLabel: text(current.continueLabelKey),
        };
        break;
      case 'completion':
        interaction = { type: 'completion', ...base, text: text(current.textKey) };
        break;
    }
    return { status: session.state.status, interaction };
  }

  return {
    initialize() {
      const state: EngineState = {
        status: 'active',
        choices: {},
        activities: {},
        attempts: {},
        variables: {},
        flags: [],
        rewards: [],
      };
      const metadata: EngineEvent['metadata'] = {};
      const currentNodeKey = enter(pack.startNode, state, metadata);
      return { session: { currentNodeKey, state }, event: { type: 'session.started', metadata } };
    },
    applyCommand,
    currentStep,
  };
}
