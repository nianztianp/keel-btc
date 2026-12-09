import { BackendError, type Backend, type OutputInfo } from './backend.ts';
import type { Evidence, ScriptHistory, Utxo } from './types.ts';

/**
 * A backend over a fixed in-memory dataset. Used for tests and fixture replay, and for
 * anyone who wants to feed Keel data from their own indexer without a network.
 */
export interface FixtureScript {
  history: ScriptHistory;
  utxos?: Utxo[];
  evidence?: Evidence;
  /** make getUtxos fail like a backend that refuses to list a huge script */
  tooManyUtxos?: boolean;
}
export interface FixtureData {
  scripts: Record<string, FixtureScript>;
  outputs?: Record<string, OutputInfo>;
}

export function createFixtureBackend(data: FixtureData, label = 'fixture'): Backend & { calls: number } {
  const empty: FixtureScript = { history: { txCount: 0, spentCount: 0, mempoolSpentCount: 0 } };
  const b = {
    label,
    calls: 0,
    async getHistory(s: string) {
      b.calls++;
      return (data.scripts[s] ?? empty).history;
    },
    async getUtxos(s: string) {
      b.calls++;
      if (data.scripts[s]?.tooManyUtxos) throw new BackendError('too-many-utxos', 400, 'fixture');
      return data.scripts[s]?.utxos ?? [];
    },
    async findRevealingSpend(s: string) {
      b.calls++;
      return data.scripts[s]?.evidence;
    },
    async getOutput(txid: string, vout: number) {
      b.calls++;
      return data.outputs?.[`${txid}:${vout}`];
    },
  };
  return b;
}
