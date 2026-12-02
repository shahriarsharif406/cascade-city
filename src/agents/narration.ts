/** Optional narration (spec: agent-planner R6). Default is disabled and never touches the network. */
import type { NarrationProvider } from '../contracts';

export const nullNarration: NarrationProvider = {
  id: 'none',
  enabled: false,
  narrate: async () => null,
};

/**
 * Bring-your-own-key narration stub. The caller supplies `complete`; this module never imports fetch,
 * never stores the key, and only rephrases text it is given (decisions are never affected).
 */
export function createByoNarration(complete: (prompt: string) => Promise<string | null>, enabled: boolean): NarrationProvider {
  return {
    id: 'byo',
    enabled,
    narrate: async (message) => {
      if (!enabled) return null;
      const text = 'text' in message.payload ? message.payload.text : null;
      if (text === null) return null;
      return complete(`Rephrase in one friendly sentence, keep every number unchanged: ${text}`);
    },
  };
}
