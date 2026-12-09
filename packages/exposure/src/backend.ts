import type { Evidence, ScriptHistory, Utxo } from './types.ts';

export interface OutputInfo {
  scriptHex: string;
  value: number;
  spent: boolean;
  confirmed: boolean;
}

/** Where chain data comes from. The core never talks to the network itself. */
export interface Backend {
  /** Human-readable label, shown in reports (e.g. "Esplora http://umbrel.local:3006/api"). */
  readonly label: string;
  getHistory(scriptHex: string): Promise<ScriptHistory>;
  getUtxos(scriptHex: string): Promise<Utxo[]>;
  /** The transaction that first revealed the key, if we can find it. */
  findRevealingSpend(scriptHex: string): Promise<Evidence | undefined>;
  getOutput(txid: string, vout: number): Promise<OutputInfo | undefined>;
}

export type BackendErrorCode = 'network' | 'http' | 'rate-limited' | 'too-many-utxos' | 'aborted' | 'bad-response';

export class BackendError extends Error {
  readonly code: BackendErrorCode;
  readonly status?: number;
  constructor(code: BackendErrorCode, status?: number, detail?: string) {
    super(`${code}${status ? ` ${status}` : ''}${detail ? `: ${detail}` : ''}`);
    this.name = 'BackendError';
    this.code = code;
    this.status = status;
  }
}
