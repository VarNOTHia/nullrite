import type { AppendSessionEventInput, RuntimeEvent } from "./types.js";

export function createRuntimeEvent(sessionId: string, input: AppendSessionEventInput): RuntimeEvent {
  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    sessionId,
    ...input
  };
}
