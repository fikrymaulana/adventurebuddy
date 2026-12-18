import { z } from 'zod';

const KEY = 'ab-child-device';

/** Opaque ids only: no nicknames, text or answers are kept on the device. */
const memorySchema = z.object({
  childId: z.string(),
  previousAdventureId: z.string().optional(),
  session: z
    .object({ id: z.string(), adventureId: z.string(), missions: z.array(z.string()) })
    .optional(),
});
export type DeviceMemory = z.infer<typeof memorySchema>;

/** What this device remembers, or undefined. Storage can be blocked or hold anything. */
export function readMemory(): DeviceMemory | undefined {
  try {
    const parsed = memorySchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

function write(memory: DeviceMemory) {
  try {
    localStorage.setItem(KEY, JSON.stringify(memory));
  } catch {
    // Without storage, only resuming after a refresh is lost.
  }
}

/** Records who is playing. Another child's adventure is forgotten here, not on the server. */
export function rememberChild(childId: string) {
  if (readMemory()?.childId !== childId) write({ childId });
}

export function rememberSession(childId: string, session: { id: string; adventureId: string }) {
  write({
    childId,
    previousAdventureId: session.adventureId,
    session: { ...session, missions: [] },
  });
}

export function rememberMissions(sessionId: string, missions: string[]) {
  const memory = readMemory();
  if (memory?.session?.id !== sessionId) return;
  write({ ...memory, session: { ...memory.session, missions } });
}

/** Forgets the open session but keeps who is playing and what they played last. */
export function forgetSession() {
  const memory = readMemory();
  if (memory) write({ ...memory, session: undefined });
}

export function forgetDevice() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}
