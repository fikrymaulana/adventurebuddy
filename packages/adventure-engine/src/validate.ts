/**
 * Pre-publication checks a machine can make (ADR 0006 §7). Editorial and safety approval remain
 * human steps. Asset file presence and checksums are checked by the caller that can read files.
 */
import type { AdventureCommand } from '@adventure-buddy/contracts';
import { createEngine, type EngineSession } from './engine.ts';
import {
  MAX_CONDITION_DEPTH,
  MAX_NODES,
  packSchema,
  type Condition,
  type Pack,
  type PackNode,
  type Transition,
} from './pack-schema.ts';

export type ValidationResult = { ok: true; pack: Pack } | { ok: false; issues: string[] };

/** Explored states beyond this mean a pack is too large to check exhaustively. */
const MAX_SIMULATED_STATES = 20_000;

function transitionTargets(transition: Transition): string[] {
  return typeof transition === 'string'
    ? [transition]
    : [...transition.branches.map(({ to }) => to), transition.otherwise];
}

function transitionsOf(node: PackNode): Transition[] {
  switch (node.type) {
    case 'choice':
      return node.options.map(({ next }) => next);
    case 'physical_activity':
    case 'observation':
      return [node.next, node.skipTo];
    case 'completion':
      return [];
    default:
      return [node.next];
  }
}

function conditionsOf(transition: Transition): Condition[] {
  return typeof transition === 'string' ? [] : transition.branches.map(({ when }) => when);
}

function depth(condition: Condition): number {
  if ('all' in condition) return 1 + Math.max(...condition.all.map(depth));
  if ('any' in condition) return 1 + Math.max(...condition.any.map(depth));
  if ('not' in condition) return 1 + depth(condition.not);
  return 1;
}

function leafConditions(condition: Condition): Condition[] {
  if ('all' in condition) return condition.all.flatMap(leafConditions);
  if ('any' in condition) return condition.any.flatMap(leafConditions);
  if ('not' in condition) return leafConditions(condition.not);
  return [condition];
}

/** The commands a child could validly send at a node (pause/resume/stop are tested separately). */
export function progressCommands(node: PackNode): AdventureCommand[] {
  switch (node.type) {
    case 'dialogue':
    case 'reward':
      return [{ command: 'continue' }];
    case 'choice':
      return node.options.map(({ key }) => ({ command: 'choice_selected', choiceKey: key }));
    case 'physical_activity':
      return [
        { command: 'activity_completed', activityKey: node.activityKey },
        { command: 'activity_skipped', activityKey: node.activityKey },
      ];
    case 'observation':
      return [
        { command: 'observation_done' },
        { command: 'activity_skipped', activityKey: node.activityKey },
      ];
    case 'question':
      return node.answers.map(({ key }) => ({ command: 'answer_selected', answerKey: key }));
    case 'completion':
      return [];
  }
}

function checkReferences(pack: Pack, issues: string[]): void {
  const nodeKeys = new Set(Object.keys(pack.nodes));
  const strings = pack.strings[pack.defaultLocale];
  if (!strings) issues.push(`strings: missing default locale "${pack.defaultLocale}"`);
  const usedStrings = new Set<string>();
  const usedAssets = new Set<string>();
  const activityKeys = new Map<string, string>();

  const useString = (path: string, key: string | undefined) => {
    if (key === undefined) return;
    usedStrings.add(key);
    for (const [locale, table] of Object.entries(pack.strings)) {
      if (!(key in table)) issues.push(`${path}: string "${key}" missing in locale "${locale}"`);
    }
  };
  const useAsset = (path: string, key: string | undefined, kind: 'image' | 'audio') => {
    if (key === undefined) return;
    usedAssets.add(key);
    const asset = pack.assets[key];
    if (!asset) issues.push(`${path}: unknown asset "${key}"`);
    else if (asset.kind !== kind) issues.push(`${path}: asset "${key}" is not ${kind}`);
    else if (kind === 'image' && asset.altKey === undefined) {
      issues.push(`${path}: image asset "${key}" needs alt text`);
    }
  };
  const useNode = (path: string, key: string) => {
    if (!nodeKeys.has(key)) issues.push(`${path}: unknown node "${key}"`);
  };

  const m = pack.manifest;
  for (const [field, key] of [
    ['titleKey', m.titleKey],
    ['summaryKey', m.summaryKey],
    ['parentPreviewKey', m.parentPreviewKey],
  ] as const) {
    useString(`manifest.${field}`, key);
  }
  m.materialKeys.forEach((key, index) => {
    useString(`manifest.materialKeys.${String(index)}`, key);
  });

  for (const [key, character] of Object.entries(pack.characters)) {
    useString(`characters.${key}.nameKey`, character.nameKey);
    for (const [expression, asset] of Object.entries(character.portraits ?? {})) {
      if (!character.expressions.includes(expression)) {
        issues.push(`characters.${key}.portraits: unknown expression "${expression}"`);
      }
      useAsset(`characters.${key}.portraits.${expression}`, asset, 'image');
    }
  }
  for (const [key, asset] of Object.entries(pack.assets)) {
    useString(`assets.${key}.altKey`, asset.altKey);
  }

  useNode('startNode', pack.startNode);
  for (const [key, node] of Object.entries(pack.nodes)) {
    const path = `nodes.${key}`;
    if (node.character) {
      const character = pack.characters[node.character.key];
      if (!character) issues.push(`${path}.character: unknown character "${node.character.key}"`);
      else if (!character.expressions.includes(node.character.expression)) {
        issues.push(`${path}.character: unknown expression "${node.character.expression}"`);
      }
    }
    useAsset(`${path}.audio`, node.audio, 'audio');
    useAsset(`${path}.image`, node.image, 'image');
    for (const effect of node.onEnter ?? []) {
      if ('setVariable' in effect) {
        const allowed = pack.variables[effect.setVariable.name];
        if (!allowed?.includes(effect.setVariable.value)) {
          issues.push(
            `${path}.onEnter: undeclared variable value ${JSON.stringify(effect.setVariable)}`,
          );
        }
      } else if (!pack.flags.includes(effect.setFlag)) {
        issues.push(`${path}.onEnter: undeclared flag "${effect.setFlag}"`);
      }
    }

    for (const field of [
      'textKey',
      'promptKey',
      'instructionKey',
      'continueLabelKey',
      'doneLabelKey',
      'skipLabelKey',
      'retryKey',
    ] as const) {
      if (field in node)
        useString(`${path}.${field}`, (node as Record<string, unknown>)[field] as string);
    }
    if (node.type === 'choice' || node.type === 'question') {
      const options = node.type === 'choice' ? node.options : node.answers;
      const keys = new Set<string>();
      options.forEach((option, index) => {
        if (keys.has(option.key)) issues.push(`${path}: duplicate option key "${option.key}"`);
        keys.add(option.key);
        useString(`${path}.options.${String(index)}.labelKey`, option.labelKey);
        useAsset(`${path}.options.${String(index)}.image`, option.image, 'image');
      });
    }
    if (node.type === 'question' && !node.answers.some(({ correct }) => correct)) {
      issues.push(`${path}: a question needs at least one expected answer`);
    }
    if (node.type === 'physical_activity' || node.type === 'observation') {
      const other = activityKeys.get(node.activityKey);
      if (other) issues.push(`${path}: activityKey "${node.activityKey}" also used by "${other}"`);
      activityKeys.set(node.activityKey, key);
      const s = node.safety;
      useString(`${path}.safety.parentNoteKey`, s.parentNoteKey);
      useString(`${path}.safety.stopInstructionKey`, s.stopInstructionKey);
      useString(`${path}.safety.accessibilityKey`, s.accessibilityKey);
      s.materialKeys.forEach((material, index) => {
        useString(`${path}.safety.materialKeys.${String(index)}`, material);
      });
      if (node.skipTo === key) issues.push(`${path}.skipTo: must lead away from the activity`);
    }

    for (const transition of transitionsOf(node)) {
      for (const target of transitionTargets(transition)) useNode(`${path} transition`, target);
      for (const condition of conditionsOf(transition)) {
        if (depth(condition) > MAX_CONDITION_DEPTH) {
          issues.push(`${path}: condition nested deeper than ${String(MAX_CONDITION_DEPTH)}`);
        }
        for (const leaf of leafConditions(condition))
          checkCondition(pack, `${path} condition`, leaf, issues);
      }
    }
  }

  for (const key of Object.keys(pack.assets)) {
    if (!usedAssets.has(key)) issues.push(`assets.${key}: never used`);
  }
  for (const [locale, table] of Object.entries(pack.strings)) {
    for (const key of Object.keys(table)) {
      if (!usedStrings.has(key)) issues.push(`strings.${locale}.${key}: never used`);
    }
  }
}

function checkCondition(pack: Pack, path: string, condition: Condition, issues: string[]): void {
  if ('choiceEquals' in condition) {
    const target = pack.nodes[condition.choiceEquals.node];
    if (target?.type !== 'choice') {
      issues.push(`${path}: choiceEquals refers to "${condition.choiceEquals.node}", not a choice`);
    } else if (!target.options.some(({ key }) => key === condition.choiceEquals.choice)) {
      issues.push(`${path}: choice "${condition.choiceEquals.choice}" is not an option`);
    }
  } else if ('activityCompleted' in condition) {
    const exists = Object.values(pack.nodes).some(
      (node) =>
        (node.type === 'physical_activity' || node.type === 'observation') &&
        node.activityKey === condition.activityCompleted,
    );
    if (!exists) issues.push(`${path}: unknown activity "${condition.activityCompleted}"`);
  } else if ('variableEquals' in condition) {
    if (!pack.variables[condition.variableEquals.name]?.includes(condition.variableEquals.value)) {
      issues.push(`${path}: undeclared variable value ${JSON.stringify(condition.variableEquals)}`);
    }
  } else if ('attemptsAtLeast' in condition) {
    const target = pack.nodes[condition.attemptsAtLeast.node];
    if (target?.type !== 'question') {
      issues.push(
        `${path}: attemptsAtLeast refers to "${condition.attemptsAtLeast.node}", not a question`,
      );
    } else if (condition.attemptsAtLeast.count > target.maxAttempts) {
      issues.push(
        `${path}: attemptsAtLeast can never reach ${String(condition.attemptsAtLeast.count)}`,
      );
    }
  } else if ('flagSet' in condition && !pack.flags.includes(condition.flagSet)) {
    issues.push(`${path}: undeclared flag "${condition.flagSet}"`);
  }
}

/** Reachability from the start and the no-cycles rule (ADR 0006 §4). */
function checkGraph(pack: Pack, issues: string[]): void {
  const edges = (key: string) => {
    const node = pack.nodes[key];
    return node
      ? transitionsOf(node)
          .flatMap(transitionTargets)
          .filter((t) => t in pack.nodes)
      : [];
  };

  const reached = new Set<string>();
  const queue = [pack.startNode];
  while (queue.length > 0) {
    const key = queue.pop();
    if (key === undefined || reached.has(key) || !(key in pack.nodes)) continue;
    reached.add(key);
    queue.push(...edges(key));
  }
  for (const key of Object.keys(pack.nodes)) {
    if (!reached.has(key)) issues.push(`nodes.${key}: unreachable from the start node`);
  }
  if (![...reached].some((key) => pack.nodes[key]?.type === 'completion')) {
    issues.push('nodes: no completion node is reachable');
  }

  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (key: string, trail: string[]): void => {
    if (state.get(key) === 'done') return;
    if (state.get(key) === 'visiting') {
      issues.push(`nodes: loop ${[...trail.slice(trail.indexOf(key)), key].join(' -> ')}`);
      return;
    }
    state.set(key, 'visiting');
    for (const next of edges(key)) visit(next, [...trail, key]);
    state.set(key, 'done');
  };
  visit(pack.startNode, []);
}

/**
 * Plays every reachable path with the real engine. Every path must end in a completion, and the
 * engine must accept every command a step offers.
 */
export function simulatePack(pack: Pack): {
  completions: number;
  states: number;
  issues: string[];
} {
  const engine = createEngine(pack);
  const issues: string[] = [];
  const seen = new Set<string>();
  const stack: EngineSession[] = [engine.initialize().session];
  let completions = 0;

  while (stack.length > 0) {
    const session = stack.pop();
    if (!session) break;
    const id = JSON.stringify(session);
    if (seen.has(id)) continue;
    seen.add(id);
    if (seen.size > MAX_SIMULATED_STATES) {
      issues.push(
        `simulation: more than ${String(MAX_SIMULATED_STATES)} states; simplify the pack`,
      );
      break;
    }
    // Every step must render with its strings and assets.
    engine.currentStep(session, { resolveAssetUrl: ({ key }) => `asset:${key}` });
    if (session.state.status === 'completed') {
      completions += 1;
      continue;
    }
    const node = pack.nodes[session.currentNodeKey];
    if (!node) break;
    const commands = progressCommands(node);
    if (commands.length === 0) issues.push(`simulation: stuck at "${session.currentNodeKey}"`);
    for (const command of commands) {
      const result = engine.applyCommand(session, command);
      if (result.ok) stack.push(result.session);
      else
        issues.push(`simulation: "${session.currentNodeKey}" rejected ${JSON.stringify(command)}`);
    }
  }
  return { completions, states: seen.size, issues };
}

/** Validates an untrusted pack. Returns every problem found, not just the first. */
export function validatePack(input: unknown): ValidationResult {
  const parsed = packSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
      ),
    };
  }
  const pack = parsed.data;
  const issues: string[] = [];
  if (Object.keys(pack.nodes).length > MAX_NODES) {
    issues.push(`nodes: more than ${String(MAX_NODES)} nodes`);
  }
  checkReferences(pack, issues);
  checkGraph(pack, issues);
  // Simulation needs a structurally sound graph; skip it when references are already broken.
  if (issues.length === 0) issues.push(...simulatePack(pack).issues);
  return issues.length === 0 ? { ok: true, pack } : { ok: false, issues };
}
