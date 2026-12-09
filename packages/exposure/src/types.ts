/** Bitcoin networks Keel understands. */
export type Network = 'mainnet' | 'testnet' | 'signet' | 'regtest';

/**
 * What kind of output a scriptPubKey is. `p2sh-p2wpkh` and `p2sh-p2wsh` are only
 * known when we derived the script ourselves (from a descriptor or ypub); from an
 * address alone they read as plain `p2sh`.
 */
export type ScriptKind =
  | 'p2pk'
  | 'p2ms'
  | 'p2pkh'
  | 'p2sh'
  | 'p2sh-p2wpkh'
  | 'p2sh-p2wsh'
  | 'p2wpkh'
  | 'p2wsh'
  | 'p2tr'
  | 'p2a'
  | 'op_return'
  | 'unknown';

export type ExposureStatus = 'exposed' | 'hidden' | 'unknown';

/** How we know: seen on chain, declared by the user, or history not checked. */
export type Confidence = 'onchain' | 'declared' | 'none';

export type RuleId =
  | 'P2PK'
  | 'P2TR_KEYPATH'
  | 'REUSE_SPENT'
  | 'SCRIPT_REVEALED'
  | 'KEY_SPENT_ELSEWHERE'
  | 'XPUB_SHARED'
  | 'UNCHECKED'
  | 'NONSTANDARD'
  | 'HIDDEN';

export type NoteCode =
  /** The key was revealed only by a spend that is still unconfirmed. */
  | 'UNCONFIRMED_REVEAL'
  /** Taproot: exposure applies even if the coins are meant for script-path spending. */
  | 'TR_SCRIPT_PATH'
  /** The user also declared the xpub as shared. */
  | 'ALSO_DECLARED'
  /** Spent before, but the revealing transaction was not in the pages we fetched. */
  | 'EVIDENCE_NOT_FOUND'
  /** The UTXO itself is unconfirmed. */
  | 'UTXO_UNCONFIRMED'
  /** One row standing in for many UTXOs: the backend refused to list them, so this is funded minus spent. */
  | 'AGGREGATED'
  /** Only the hashed forms of this key could be checked; the bare-pubkey (P2PK) form was not. */
  | 'SIBLING_CHECK_LIMITED';

/** A script we will check: where it came from and what it is. */
export interface ScriptTarget {
  scriptHex: string;
  kind: ScriptKind;
  address?: string;
  /** e.g. "0/5" for receive index 5 */
  path?: string;
  /** descriptor chain label: 0 = receive, 1 = change, or the multipath index */
  chain?: number;
  index?: number;
  /**
   * Public key (hex) for single-key scripts, when we derived it ourselves from an
   * xpub/descriptor. Absent for plain address input.
   */
  pubkeyHex?: string;
}

export interface ScriptHistory {
  txCount: number;
  /** confirmed spends from this script */
  spentCount: number;
  /** unconfirmed spends from this script */
  mempoolSpentCount: number;
  /** outputs ever paid to this script (confirmed + unconfirmed), if the backend knows */
  fundedCount?: number;
  /** satoshis ever paid to this script (confirmed + unconfirmed), if the backend knows */
  fundedSum?: number;
  /** satoshis ever spent from this script (confirmed + unconfirmed), if the backend knows */
  spentSum?: number;
}

export interface Utxo {
  txid: string;
  vout: number;
  /** satoshis */
  value: number;
  confirmed: boolean;
}

export interface Evidence {
  txid: string;
  confirmed: boolean;
}

export interface UtxoResult extends Utxo {
  /** true for the aggregate row: txid '' and vout -1 stand for every UTXO of the script the backend would not list */
  aggregated?: boolean;
  scriptHex: string;
  kind: ScriptKind;
  address?: string;
  path?: string;
  status: ExposureStatus;
  ruleId: RuleId;
  confidence: Confidence;
  evidence?: Evidence;
  notes: NoteCode[];
}

/** A script that had its key revealed but holds nothing now; useful as a warning against reuse. */
export interface RevealedEmpty {
  scriptHex: string;
  kind: ScriptKind;
  address?: string;
  path?: string;
}

export interface RuleTotal {
  sats: number;
  count: number;
}

export interface Report {
  network: Network;
  backend: string;
  rulesVersion: number;
  scannedAt: string;
  scriptsChecked: number;
  utxos: UtxoResult[];
  revealedEmpty: RevealedEmpty[];
  totals: {
    sats: number;
    exposedSats: number;
    hiddenSats: number;
    unknownSats: number;
    byRule: Partial<Record<RuleId, RuleTotal>>;
  };
  /** Script types the scan used for an xpub (after auto-detection). */
  derivedKinds?: ScriptKind[];
  warnings: string[];
  /** true when the result is incomplete: an aggregated row was used, or a limit stopped the scan */
  partial: boolean;
}
