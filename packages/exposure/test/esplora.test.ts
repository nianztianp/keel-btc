import { describe, expect, it, vi } from 'vitest';
import { BackendError, createEsploraBackend } from '../src/index.ts';
import { scriptHash } from '../src/script.ts';

const SCRIPT = '0014c0cebcd6c3d3ca8c75dc5ec62ebe55330ef910e2';
const SH = scriptHash(SCRIPT);
const BASE = 'http://node.test/api';

type Handler = (url: string, init: RequestInit | undefined, n: number) => Response | Promise<Response>;
function fakeFetch(handler: Handler) {
  const urls: string[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input).replace(BASE, '');
    urls.push(url);
    return handler(url, init, urls.length);
  }) as typeof fetch;
  return { f, urls };
}
const json = (v: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json', ...headers } });
const text = (s: string, status: number) => new Response(s, { status });

const stats = (chain: object, mempool: object = {}) => ({
  chain_stats: { tx_count: 0, spent_txo_count: 0, funded_txo_count: 0, funded_txo_sum: 0, spent_txo_sum: 0, ...chain },
  mempool_stats: { tx_count: 0, spent_txo_count: 0, funded_txo_count: 0, funded_txo_sum: 0, spent_txo_sum: 0, ...mempool },
});
const mk = (f: typeof fetch, extra = {}) => createEsploraBackend({ baseUrl: BASE, fetch: f, backoffMs: 1, ...extra });

describe('esplora backend', () => {
  it('reads script stats, including satoshi sums', async () => {
    const { f, urls } = fakeFetch(() =>
      json(stats({ tx_count: 5, spent_txo_count: 2, funded_txo_count: 3, funded_txo_sum: 900, spent_txo_sum: 400 }, { tx_count: 1, funded_txo_count: 1, funded_txo_sum: 50, spent_txo_count: 1, spent_txo_sum: 25 })),
    );
    const h = await mk(f).getHistory(SCRIPT);
    expect(urls[0]).toBe(`/scripthash/${SH}`);
    expect(h).toEqual({ txCount: 6, spentCount: 2, mempoolSpentCount: 1, fundedCount: 4, fundedSum: 950, spentSum: 425 });
  });

  it('omits sums when the server does not send them', async () => {
    const { f } = fakeFetch(() =>
      json({ chain_stats: { tx_count: 1, spent_txo_count: 0, funded_txo_count: 1 }, mempool_stats: { tx_count: 0, spent_txo_count: 0, funded_txo_count: 0 } }),
    );
    const h = await mk(f).getHistory(SCRIPT);
    expect(h.fundedSum).toBeUndefined();
    expect(h.spentSum).toBeUndefined();
  });

  it('retries on 429 and honours Retry-After', async () => {
    const t0 = Date.now();
    const { f, urls } = fakeFetch((_u, _i, n) => (n === 1 ? text('slow down', 429) : json(stats({ tx_count: 1 }))));
    // Retry-After is in whole seconds, so wait for a real second here.
    const slow = fakeFetch((_u, _i, n) => (n === 1 ? new Response('slow', { status: 429, headers: { 'retry-after': '1' } }) : json(stats({ tx_count: 1 }))));
    const h = await mk(slow.f).getHistory(SCRIPT);
    expect(h.txCount).toBe(1);
    expect(slow.urls).toHaveLength(2);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);
    // without the header it falls back to the backoff
    expect((await mk(f).getHistory(SCRIPT)).txCount).toBe(1);
    expect(urls).toHaveLength(2);
  });

  it('gives up with rate-limited after the retries', async () => {
    const { f, urls } = fakeFetch(() => text('no', 429));
    await expect(mk(f, { retries: 2 }).getHistory(SCRIPT)).rejects.toMatchObject({ code: 'rate-limited', status: 429 });
    expect(urls).toHaveLength(3);
  });

  it('retries on 5xx, then reports an http error', async () => {
    const ok = fakeFetch((_u, _i, n) => (n < 3 ? text('boom', 503) : json(stats({ tx_count: 2 }))));
    expect((await mk(ok.f).getHistory(SCRIPT)).txCount).toBe(2);
    expect(ok.urls).toHaveLength(3);
    const bad = fakeFetch(() => text('boom', 502));
    await expect(mk(bad.f, { retries: 1 }).getHistory(SCRIPT)).rejects.toMatchObject({ code: 'http', status: 502 });
  });

  it('does not retry client errors', async () => {
    const { f, urls } = fakeFetch(() => text('Bad request', 400));
    await expect(mk(f).getHistory(SCRIPT)).rejects.toMatchObject({ code: 'http', status: 400 });
    expect(urls).toHaveLength(1);
  });

  it('maps the too-many-UTXOs refusal', async () => {
    const { f } = fakeFetch(() => text('Too many unspent transaction outputs (>500) for this script', 400));
    const err = await mk(f).getUtxos(SCRIPT).catch((e) => e);
    expect(err).toBeInstanceOf(BackendError);
    expect(err.code).toBe('too-many-utxos');
  });

  it('lists UTXOs', async () => {
    const { f, urls } = fakeFetch(() => json([{ txid: 'aa', vout: 1, value: 10, status: { confirmed: true } }, { txid: 'bb', vout: 0, value: 5, status: { confirmed: false } }]));
    expect(await mk(f).getUtxos(SCRIPT)).toEqual([
      { txid: 'aa', vout: 1, value: 10, confirmed: true },
      { txid: 'bb', vout: 0, value: 5, confirmed: false },
    ]);
    expect(urls[0]).toBe(`/scripthash/${SH}/utxo`);
  });

  it('getOutput: 404 and 400 mean "no such output"; other errors surface', async () => {
    expect(await mk(fakeFetch(() => text('Transaction not found', 404)).f).getOutput('aa'.repeat(32), 0)).toBeUndefined();
    expect(await mk(fakeFetch(() => text('Invalid hex string', 400)).f).getOutput('zz', 0)).toBeUndefined();
    const tx = { txid: 'aa', status: { confirmed: true }, vin: [], vout: [{ scriptpubkey: SCRIPT, value: 77 }] };
    expect(await mk(fakeFetch(() => json(tx)).f).getOutput('aa'.repeat(32), 5)).toBeUndefined(); // no such vout
    const ok = fakeFetch((u) => (u.includes('outspend') ? json({ spent: false }) : json(tx)));
    expect(await mk(ok.f).getOutput('aa'.repeat(32), 0)).toEqual({ scriptHex: SCRIPT, value: 77, spent: false, confirmed: true });
    await expect(mk(fakeFetch(() => text('nope', 403)).f).getOutput('aa'.repeat(32), 0)).rejects.toMatchObject({ code: 'http', status: 403 });
  });

  describe('findRevealingSpend paging', () => {
    const tx = (id: string, confirmed: boolean, spends = false) => ({
      txid: id,
      status: { confirmed },
      vin: [{ prevout: { scriptpubkey: spends ? SCRIPT : 'ffff' } }],
      vout: [],
    });
    const page = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => tx(`${prefix}${String(i).padStart(2, '0')}`, true));

    it('pages with /txs/chain after the first request and stops on a short page', async () => {
      const first = [tx('mem', false), ...page('a', 25)];
      const { f, urls } = fakeFetch((u) => {
        if (u === `/scripthash/${SH}/txs`) return json(first);
        if (u === `/scripthash/${SH}/txs/chain/a24`) return json([...page('b', 24), tx('reveal', true, true)]); // full page of 25
        if (u === `/scripthash/${SH}/txs/chain/reveal`) return json(page('c', 3));
        return text('unexpected ' + u, 404);
      });
      const ev = await mk(f).findRevealingSpend(SCRIPT);
      expect(ev).toEqual({ txid: 'reveal', confirmed: true });
      expect(urls).toHaveLength(3);
    });

    it('does not stop early just because the first page also holds mempool transactions', async () => {
      const first = [...Array.from({ length: 30 }, (_, i) => tx(`m${i}`, false)), ...page('a', 25)];
      const { f, urls } = fakeFetch((u) => (u.endsWith('/txs') ? json(first) : json([tx('old', true, true)])));
      expect(await mk(f).findRevealingSpend(SCRIPT)).toEqual({ txid: 'old', confirmed: true });
      expect(urls).toHaveLength(2);
    });

    it('prefers the oldest confirmed reveal and respects evidencePages', async () => {
      const { f, urls } = fakeFetch((u) => json(u.endsWith('/txs') ? [tx('new', true, true), ...page('a', 24)] : [tx('older', true, true), ...page('b', 24)]));
      expect(await mk(f, { evidencePages: 2 }).findRevealingSpend(SCRIPT)).toEqual({ txid: 'older', confirmed: true });
      expect(urls).toHaveLength(2);
    });

    it('returns undefined when nothing spends from the script', async () => {
      const { f } = fakeFetch(() => json(page('a', 3)));
      expect(await mk(f).findRevealingSpend(SCRIPT)).toBeUndefined();
    });
  });

  describe('timeouts and aborts', () => {
    // a fetch that never answers until its signal fires
    const hang: Handler = (_u, init) =>
      new Promise<Response>((_res, rej) => init!.signal!.addEventListener('abort', () => rej(init!.signal!.reason), { once: true }));

    it('times out each request and reports a network error', async () => {
      const { f, urls } = fakeFetch(hang);
      const err = await mk(f, { timeoutMs: 20 }).getHistory(SCRIPT).catch((e) => e);
      expect(err).toBeInstanceOf(BackendError);
      expect(err).toMatchObject({ code: 'network' });
      expect(err.message).toMatch(/timeout/);
      expect(urls.length).toBe(3); // first try + 2 retries
    });

    it('a retry after a timeout can succeed', async () => {
      const { f } = fakeFetch((u, i, n) => (n === 1 ? hang(u, i, n) : json(stats({ tx_count: 4 }))));
      expect((await mk(f, { timeoutMs: 20 }).getHistory(SCRIPT)).txCount).toBe(4);
    });

    it('the user signal wins over the timeout and is reported as aborted', async () => {
      const ctl = new AbortController();
      const { f } = fakeFetch(hang);
      const p = mk(f, { signal: ctl.signal, timeoutMs: 10_000 }).getHistory(SCRIPT);
      setTimeout(() => ctl.abort(), 10);
      await expect(p).rejects.toMatchObject({ code: 'aborted' });
      await expect(mk(f, { signal: ctl.signal }).getHistory(SCRIPT)).rejects.toMatchObject({ code: 'aborted' });
    });

    it('does not leak abort listeners while backing off', async () => {
      const ctl = new AbortController();
      const add = vi.spyOn(ctl.signal, 'addEventListener');
      const remove = vi.spyOn(ctl.signal, 'removeEventListener');
      const { f } = fakeFetch((_u, _i, n) => (n < 3 ? text('x', 503) : json(stats({ tx_count: 1 }))));
      await mk(f, { signal: ctl.signal }).getHistory(SCRIPT);
      const sleepsAdded = add.mock.calls.filter((c) => c[0] === 'abort').length;
      const sleepsRemoved = remove.mock.calls.filter((c) => c[0] === 'abort').length;
      expect(sleepsRemoved).toBeGreaterThanOrEqual(2);
      expect(sleepsAdded).toBeGreaterThanOrEqual(sleepsRemoved);
    });
  });
});
