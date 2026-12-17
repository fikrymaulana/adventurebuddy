import {
  createEngine,
  progressCommands,
  type EngineSession,
  type Pack,
} from '@adventure-buddy/adventure-engine';
import { readPackDirectory } from '@adventure-buddy/content-provider';
import { sessionViewSchema, type AdventureCommand } from '@adventure-buddy/contracts';
import { publishContentVersion } from '@adventure-buddy/database';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogueMetadata } from '../src/content/catalogue-metadata.ts';
import { mediaUrl } from '../src/sessions/service.ts';
import { useApi } from './integration.ts';
import { DEMO_CONTENT_ROOT } from './support.ts';

const { send, register, db } = useApi();

/** Every command sequence from the start to a completion, found with the engine itself. */
function allPaths(pack: Pack): AdventureCommand[][] {
  const engine = createEngine(pack);
  const paths: AdventureCommand[][] = [];
  const walk = (session: EngineSession, trail: AdventureCommand[]) => {
    if (session.state.status === 'completed') {
      paths.push(trail);
      return;
    }
    const node = pack.nodes[session.currentNodeKey];
    if (!node) throw new Error('left the graph');
    for (const command of progressCommands(node)) {
      const result = engine.applyCommand(session, command);
      if (result.ok) walk(result.session, [...trail, command]);
    }
  };
  walk(engine.initialize().session, []);
  return paths;
}

describe('what the browser can learn', () => {
  it('on every path, each response holds only its own step', async () => {
    const { pack, checksum } = await readPackDirectory(join(DEMO_CONTENT_ROOT, 'colour-hunt'));
    const { adventureId } = await publishContentVersion(db, {
      contentKey: pack.contentKey,
      version: pack.version,
      checksum,
      createdBy: 'test',
      catalogue: catalogueMetadata(pack),
    });
    const token = await register('parent@example.test');
    const child = await send({
      method: 'POST',
      url: '/api/v1/children',
      token,
      payload: { nickname: 'Sky', ageBand: '4-5' },
    });
    const childProfileId = child.json<{ id: string }>().id;

    const engine = createEngine(pack);
    const nodeKeys = Object.keys(pack.nodes);
    // Sentences only: short labels such as "Red" legitimately recur.
    const sentences = Object.values(pack.strings.en ?? {}).filter((text) => text.length >= 20);
    const paths = allPaths(pack);
    expect(paths.length).toBeGreaterThan(4);
    let checked = 0;

    for (const path of paths) {
      const started = await send({
        method: 'POST',
        url: '/api/v1/adventure-sessions',
        token,
        payload: { childProfileId, adventureId },
      });
      expect(started.statusCode).toBe(201);
      let view = sessionViewSchema.parse(started.json());
      let local = engine.initialize().session;
      let body = started.body;

      for (let index = 0; ; index++) {
        // The response is exactly the engine's rendering of this step...
        const expected = engine.currentStep(local, {
          resolveAssetUrl: ({ path: file }) => mediaUrl(view.session.id, file),
        });
        expect(view.step).toEqual(expected);
        const ownText = JSON.stringify(expected);
        // ...and nothing else: no node keys, answers or text from any other step.
        // (A step's own activityKey is part of its contract and may equal its node key.)
        for (const key of nodeKeys) {
          if (!ownText.includes(`"${key}"`)) expect(body).not.toContain(`"${key}"`);
        }
        expect(body).not.toMatch(/"(correct|currentNodeKey|state|nodes|next|skipTo)"/);
        for (const text of sentences) {
          if (!ownText.includes(text)) expect(body).not.toContain(text);
        }
        checked += 1;

        const command = path[index];
        if (!command) break;
        const result = engine.applyCommand(local, command);
        if (!result.ok) throw new Error('engine rejected its own path');
        local = result.session;
        const response = await send({
          method: 'POST',
          url: `/api/v1/adventure-sessions/${view.session.id}/commands`,
          token,
          payload: {
            ...command,
            expectedSessionVersion: view.session.sessionVersion,
            idempotencyKey: crypto.randomUUID(),
          },
        });
        expect(response.statusCode).toBe(200);
        body = response.body;
        view = sessionViewSchema.parse(response.json());
      }
      expect(view.session.status).toBe('completed');
    }
    expect(checked).toBeGreaterThan(paths.length * 5);
  });

  it('never returns the graph, strings table or manifest from any endpoint', async () => {
    const token = await register('parent@example.test');
    const { pack, checksum } = await readPackDirectory(join(DEMO_CONTENT_ROOT, 'colour-hunt'));
    const { adventureId } = await publishContentVersion(db, {
      contentKey: pack.contentKey,
      version: pack.version,
      checksum,
      createdBy: 'test',
      catalogue: catalogueMetadata(pack),
    });
    for (const url of ['/api/v1/adventures', `/api/v1/adventures/${adventureId}`]) {
      const response = await send({ method: 'GET', url, token });
      expect(response.statusCode).toBe(200);
      for (const marker of [
        '"nodes"',
        '"strings"',
        '"startNode"',
        '"schemaVersion"',
        'pack.json',
      ]) {
        expect(response.body).not.toContain(marker);
      }
    }
  });
});
