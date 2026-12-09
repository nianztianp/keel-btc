import { BackendError, type Backend, type OutputInfo } from './backend.ts';
import { scriptHash } from './script.ts';
import type { Evidence, ScriptHistory, Utxo } from './types.ts';

export interface EsploraOptions {
  /** e.g. https://mempool.space/api, http://umbrel.local:3006/api, http://…onion/api */
  baseUrl: string;
  /** Parallel requests. Keep low for public instances. Default 4. */
  concurrency?: number;
  /** Max pages of history to search for the revealing spend. Default 4 (≈100 txs). */
  evidencePages?: number;
  signal?: AbortSignal;
  fetch?: typeof fetch;
  /** Retries for 429/5xx. Default 5. */
  retries?: number;
  /** Per-request timeout in milliseconds. Default 20000. */
  timeoutMs?: number;
  /** Base delay between retries in milliseconds (doubles for 429/5xx). Default 1000. */
  backoffMs?: number;
}

interface EsploraSide {
  tx_count: number;
  spent_txo_count: number;
  funded_txo_count: number;
  funded_txo_sum?: number;
  spent_txo_sum?: number;
}
interface EsploraStats {
  chain_stats: EsploraSide;
  mempool_stats: EsploraSide;
}
interface EsploraTx {
  txid: string;
  status: { confirmed: boolean };
  vin: { prevout: { scriptpubkey: string } | null }[];
  vout: { scriptpubkey: string; value: number }[];
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((res, rej) => {
    if (signal?.aborted) return rej(new BackendError('aborted'));
    const onAbort = () => {
      clearTimeout(t);
      rej(new BackendError('aborted'));
    };
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      res();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });

const PAGE = 25; // confirmed transactions per page

export function normalizeBaseUrl(url: string): string {
  let u = url.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(u)) u = `http${u.endsWith('.onion') || u.includes('.onion/') ? '' : 's'}://${u}`;
  return u;
}

function sums(s: EsploraStats): { fundedSum: number; spentSum: number } | undefined {
  const c = s.chain_stats;
  const m = s.mempool_stats;
  if (c.funded_txo_sum === undefined || c.spent_txo_sum === undefined) return undefined;
  return {
    fundedSum: c.funded_txo_sum + (m.funded_txo_sum ?? 0),
    spentSum: c.spent_txo_sum + (m.spent_txo_sum ?? 0),
  };
}

export function createEsploraBackend(opts: EsploraOptions): Backend {
  const base = normalizeBaseUrl(opts.baseUrl);
  const f = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const limit = Math.max(1, opts.concurrency ?? 4);
  const retries = opts.retries ?? 5;
  let active = 0;
  const queue: (() => void)[] = [];
  const acquire = () =>
    new Promise<void>((res) => {
      if (active < limit) {
        active++;
        res();
      } else queue.push(() => (active++, res()));
    });
  const release = () => {
    active--;
    queue.shift()?.();
  };

  const timeoutMs = opts.timeoutMs ?? 20_000;
  const backoff = opts.backoffMs ?? 1000;

  async function get<T>(path: string, attempt = 0): Promise<T> {
    if (opts.signal?.aborted) throw new BackendError('aborted');
    await acquire();
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    let res: Response;
    let body: string;
    try {
      res = await f(base + path, { signal, headers: { accept: 'application/json' } });
      body = await res.text(); // inside the timeout too
    } catch (e) {
      release();
      if (opts.signal?.aborted) throw new BackendError('aborted');
      if (attempt < 2) {
        await sleep(backoff * (attempt + 1), opts.signal);
        return get(path, attempt + 1);
      }
      throw new BackendError('network', undefined, timeout.aborted ? 'timeout' : (e as Error).message);
    }
    release();
    if (res.status === 429 || res.status >= 500) {
      if (attempt >= retries) throw new BackendError(res.status === 429 ? 'rate-limited' : 'http', res.status);
      const ra = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(ra) && ra > 0 ? ra * 1000 : backoff * 2 ** attempt, opts.signal);
      return get(path, attempt + 1);
    }
    if (!res.ok) {
      if (/too many/i.test(body)) throw new BackendError('too-many-utxos', res.status, body.slice(0, 120));
      throw new BackendError('http', res.status, body.slice(0, 120));
    }
    try {
      return JSON.parse(body) as T;
    } catch {
      throw new BackendError('bad-response', res.status);
    }
  }

  return {
    label: `Esplora ${base}`,
    async getHistory(scriptHex): Promise<ScriptHistory> {
      const s = await get<EsploraStats>(`/scripthash/${scriptHash(scriptHex)}`);
      return {
        txCount: s.chain_stats.tx_count + s.mempool_stats.tx_count,
        spentCount: s.chain_stats.spent_txo_count,
        mempoolSpentCount: s.mempool_stats.spent_txo_count,
        fundedCount: s.chain_stats.funded_txo_count + s.mempool_stats.funded_txo_count,
        ...(sums(s) ?? {}),
      };
    },
    async getUtxos(scriptHex): Promise<Utxo[]> {
      const list = await get<{ txid: string; vout: number; value: number; status: { confirmed: boolean } }[]>(
        `/scripthash/${scriptHash(scriptHex)}/utxo`,
      );
      return list.map((u) => ({ txid: u.txid, vout: u.vout, value: u.value, confirmed: u.status.confirmed }));
    },
    async findRevealingSpend(scriptHex): Promise<Evidence | undefined> {
      const h = scriptHash(scriptHex);
      const pages = opts.evidencePages ?? 4;
      // First request: mempool plus the first page of confirmed transactions. Later pages come
      // from /txs/chain, which only returns confirmed transactions, PAGE at a time.
      let path = `/scripthash/${h}/txs`;
      let found: Evidence | undefined;
      for (let p = 0; p < pages; p++) {
        const txs = await get<EsploraTx[]>(path);
        // newest first: keep the oldest confirmed reveal we see
        for (const tx of txs) {
          if (tx.vin.some((v) => v.prevout?.scriptpubkey === scriptHex)) {
            if (!found || tx.status.confirmed || !found.confirmed) found = { txid: tx.txid, confirmed: tx.status.confirmed };
          }
        }
        const confirmed = txs.filter((t) => t.status.confirmed);
        if (confirmed.length < PAGE) break;
        path = `/scripthash/${h}/txs/chain/${confirmed[confirmed.length - 1]!.txid}`;
      }
      return found;
    },
    async getOutput(txid, vout): Promise<OutputInfo | undefined> {
      let tx: EsploraTx & { status: { confirmed: boolean } };
      try {
        tx = await get(`/tx/${txid}`);
      } catch (e) {
        if (e instanceof BackendError && (e.status === 404 || e.status === 400)) return undefined;
        throw e;
      }
      const out = tx.vout[vout];
      if (!out) return undefined;
      const os = await get<{ spent: boolean }>(`/tx/${txid}/outspend/${vout}`);
      return { scriptHex: out.scriptpubkey, value: out.value, spent: os.spent, confirmed: tx.status.confirmed };
    },
  };
}

/** Known public instances. Users should prefer their own node. */
export const PUBLIC_ESPLORA = {
  mainnet: {
    clearnet: 'https://mempool.space/api',
    onion: 'http://mempoolhqx4isw62xs7abwphsq7ldayuidyx2v2oethdhhj6mlo2r6ad.onion/api',
  },
  testnet: { clearnet: 'https://mempool.space/testnet4/api' },
  signet: { clearnet: 'https://mempool.space/signet/api' },
} as const;
