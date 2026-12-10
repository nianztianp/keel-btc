import { hex } from '@scure/base';
import { BackendError, type Backend } from './backend.ts';
import { classify, RULES_VERSION } from './classify.ts';
import { chainLabelName, deriveScript, parseDescriptor, type Descriptor } from './descriptor.ts';
import type { OfflineUtxo, ParsedInput } from './parse.ts';
import { isSiblingKind, siblingScripts } from './siblings.ts';
import { addressToScript, kindOfScript, scriptToAddress } from './script.ts';
import type {
  Evidence,
  NoteCode,
  Network,
  Report,
  RevealedEmpty,
  ScriptHistory,
  ScriptKind,
  ScriptTarget,
  Utxo,
  UtxoResult,
} from './types.ts';
import type { ExtendedKey } from './xpub.ts';

export interface ScanProgress {
  phase: 'detect' | 'scan' | 'details';
  /** scripts whose history has been checked */
  checked: number;
  /** scripts with any history so far */
  used: number;
  /** current descriptor/chain being walked, e.g. "wpkh receive" */
  label?: string;
}

export interface ScanOptions {
  backend?: Backend;
  /** Override the network the input implies (e.g. signet vs testnet). */
  network?: Network;
  /** Consecutive unused addresses before a chain is considered done. Default 20. */
  gapLimit?: number;
  /** User says the xpub/descriptor was shared with a third party. */
  xpubShared?: boolean;
  /** For a plain xpub/tpub: script types to derive. Default: auto-detect. */
  xpubKinds?: XpubKind[];
  /** Hard cap on scripts checked, to protect public backends. Default 5000. The scan stops and returns what it found. */
  maxScripts?: number;
  onProgress?: (p: ScanProgress) => void;
}

export type XpubKind = 'p2pkh' | 'p2sh-p2wpkh' | 'p2wpkh' | 'p2tr';

const XPUB_TEMPLATES: Record<XpubKind, (k: string) => string> = {
  p2pkh: (k) => `pkh(${k}/<0;1>/*)`,
  'p2sh-p2wpkh': (k) => `sh(wpkh(${k}/<0;1>/*))`,
  p2wpkh: (k) => `wpkh(${k}/<0;1>/*)`,
  p2tr: (k) => `tr(${k}/<0;1>/*)`,
};

export type ScanErrorCode = 'no-backend' | 'limit' | 'backend' | 'xpub-type-unknown';

export class ScanError extends Error {
  /** `xpub-type-unknown`: a plain xpub/tpub showed no activity in any script type, so the type must be chosen by the user. */
  readonly code: ScanErrorCode;
  constructor(code: ScanErrorCode, cause?: unknown) {
    super(code, { cause });
    this.name = 'ScanError';
    this.code = code;
  }
}

interface Checked {
  target: ScriptTarget;
  history?: ScriptHistory;
}

/** Build the descriptors a plain extended key stands for. */
export function descriptorsForXpub(key: ExtendedKey, kinds: XpubKind[]): Descriptor[] {
  return kinds.map((k) => parseDescriptor(XPUB_TEMPLATES[k](key.normalized)));
}

export async function scan(input: ParsedInput, opts: ScanOptions = {}): Promise<Report> {
  if (input.type === 'empty' || input.type === 'secret' || input.type === 'error')
    throw new Error(`cannot scan input of type ${input.type}`);
  const network = opts.network ?? input.network;
  const warnings: string[] = [];
  const declared = !!opts.xpubShared && (input.type === 'xpub' || input.type === 'descriptors');

  if (input.type === 'listunspent' && !opts.backend) return offlineReport(input.utxos, network, declared, warnings);

  const backend = opts.backend;
  if (!backend) throw new ScanError('no-backend');
  const gap = Math.max(1, Math.min(opts.gapLimit ?? 20, 1000));
  const maxScripts = opts.maxScripts ?? 5000;
  let checkedCount = 0;
  let partial = false;
  let usedCount = 0;
  const progress = (phase: ScanProgress['phase'], label?: string) =>
    opts.onProgress?.({ phase, checked: checkedCount, used: usedCount, label });

  let limitHit = false;
  const histCache = new Map<string, Promise<ScriptHistory>>();
  /** Cached history lookup. Counts toward scriptsChecked the first time a script is asked for. */
  const lookup = (scriptHex: string): Promise<ScriptHistory> => {
    let p = histCache.get(scriptHex);
    if (!p) {
      checkedCount++;
      p = wrap(backend.getHistory(scriptHex));
      histCache.set(scriptHex, p);
    }
    return p;
  };
  /** Like lookup, but honours maxScripts: undefined once the cap is reached (sibling checks then stop). */
  const siblingLookup = (scriptHex: string): Promise<ScriptHistory> | undefined => {
    if (!histCache.has(scriptHex) && checkedCount >= maxScripts) {
      limitHit = true;
      return undefined;
    }
    return lookup(scriptHex);
  };
  /** History for a walked script, or undefined once maxScripts is reached (the scan then winds down). */
  const history = async (t: ScriptTarget): Promise<Checked | undefined> => {
    if (!histCache.has(t.scriptHex) && checkedCount >= maxScripts) {
      limitHit = true;
      return undefined;
    }
    const h = await lookup(t.scriptHex);
    if (h.txCount > 0) usedCount++;
    return { target: t, history: h };
  };
  const histories = async (targets: ScriptTarget[]): Promise<Checked[]> =>
    (await Promise.all(targets.map(history))).filter((x): x is Checked => !!x);

  const checked: Checked[] = [];
  const presetUtxos = new Map<string, UtxoResult[]>(); // for outpoint inputs
  let derivedKinds: ScriptKind[] | undefined;
  /** scripts that came from an address in the input (their UTXOs are all fetched, outpoints or not) */
  let addressScripts = new Set<string>();

  const targetOf = (s: { script: Uint8Array; kind: ScriptKind; address?: string; pubkey?: Uint8Array }): ScriptTarget => ({
    scriptHex: hex.encode(s.script),
    kind: s.kind,
    address: s.address,
    pubkeyHex: s.pubkey ? hex.encode(s.pubkey) : undefined,
  });

  const walk = async (d: Descriptor, kindLabel: string) => {
    for (let c = 0; c < d.chains; c++) {
      const label = `${kindLabel} ${chainLabelName(d, c)}`;
      if (!d.ranged) {
        const s = deriveScript(d, c, 0, network);
        const r = await history(targetOf(s));
        if (r) checked.push(r);
        progress('scan', label);
        continue;
      }
      let lastUsed = -1;
      let next = 0;
      while (next - lastUsed - 1 < gap && !limitHit) {
        const batch = Math.min(gap - (next - lastUsed - 1), 10);
        const targets: ScriptTarget[] = [];
        for (let i = next; i < next + batch; i++) {
          const s = deriveScript(d, c, i, network);
          targets.push({
            ...targetOf(s),
            chain: d.chainLabels[c],
            index: i,
            path: `${d.chainLabels[c]}/${i}`,
          });
        }
        const res = await histories(targets);
        for (const r of res) {
          checked.push(r);
          if (r.history!.txCount > 0) lastUsed = Math.max(lastUsed, r.target.index!);
        }
        next += batch;
        progress('scan', label);
      }
    }
  };

  if (input.type === 'items') {
    const targets: ScriptTarget[] = input.addresses.map((a) => {
      const script = addressToScript(a, network);
      return { scriptHex: hex.encode(script), kind: kindOfScript(script), address: a };
    });
    const fromAddress = new Set(targets.map((x) => x.scriptHex));
    for (const op of input.outpoints) {
      const out = await wrap(backend.getOutput(op.txid, op.vout));
      if (!out) {
        warnings.push(`outpoint-not-found:${op.txid}:${op.vout}`);
        continue;
      }
      if (out.spent) {
        warnings.push(`outpoint-spent:${op.txid}:${op.vout}`);
        continue;
      }
      const script = hex.decode(out.scriptHex);
      const t: ScriptTarget = {
        scriptHex: out.scriptHex,
        kind: kindOfScript(script),
        address: scriptToAddress(script, network),
      };
      const list = presetUtxos.get(t.scriptHex) ?? [];
      list.push({
        txid: op.txid,
        vout: op.vout,
        value: out.value,
        confirmed: out.confirmed,
        ...t,
        status: 'unknown',
        ruleId: 'HIDDEN',
        confidence: 'none',
        notes: [],
      });
      presetUtxos.set(t.scriptHex, list);
      if (!targets.some((x) => x.scriptHex === t.scriptHex)) targets.push(t);
    }
    for (let i = 0; i < targets.length && !limitHit; i += 10) {
      checked.push(...(await histories(targets.slice(i, i + 10))));
      progress('scan');
    }
    addressScripts = fromAddress;
  } else if (input.type === 'listunspent') {
    const targets = new Map<string, ScriptTarget>();
    for (const u of input.utxos) targets.set(u.scriptHex, { scriptHex: u.scriptHex, kind: u.kind, address: u.address });
    const list = [...targets.values()];
    for (let i = 0; i < list.length && !limitHit; i += 10) {
      checked.push(...(await histories(list.slice(i, i + 10))));
      progress('scan');
    }
  } else if (input.type === 'xpub') {
    let kinds: XpubKind[];
    if (opts.xpubKinds?.length) kinds = opts.xpubKinds;
    else if (input.key.implies === 'p2wpkh' || input.key.implies === 'p2sh-p2wpkh') kinds = [input.key.implies];
    else {
      // xpub/tpub do not say which script type they are for: probe the first receive and change addresses.
      progress('detect');
      const candidates: XpubKind[] = ['p2wpkh', 'p2tr', 'p2pkh', 'p2sh-p2wpkh'];
      kinds = [];
      for (const k of candidates) {
        const d = descriptorsForXpub(input.key, [k])[0]!;
        const probes: ScriptTarget[] = [
          ...[0, 1, 2, 3, 4].map((i) => targetOf(deriveScript(d, 0, i, network))),
          ...[0, 1].map((i) => targetOf(deriveScript(d, 1, i, network))),
        ];
        const res = await histories(probes);
        if (res.some((r) => r.history!.txCount > 0)) kinds.push(k);
        if (limitHit) break;
      }
      // Never guess: reporting "nothing exposed" for a type we did not actually find would be false comfort.
      if (!kinds.length) throw new ScanError(limitHit ? 'limit' : 'xpub-type-unknown');
    }
    derivedKinds = kinds;
    for (const [i, d] of descriptorsForXpub(input.key, kinds).entries()) if (!limitHit) await walk(d, kinds[i]!);
  } else {
    for (const d of input.descriptors) if (!limitHit) await walk(d, d.source.split('(')[0]!);
  }
  if (limitHit) {
    warnings.push(`script-limit:${maxScripts}`);
    partial = true;
  }

  // Phase 2: UTXOs, sibling forms of the same key, and evidence for scripts with history.
  progress('details');
  const utxos: UtxoResult[] = [];
  const revealedEmpty: RevealedEmpty[] = [];
  const seen = new Set<string>();
  const used = checked.filter((c) => {
    if (seen.has(c.target.scriptHex)) return false;
    seen.add(c.target.scriptHex);
    return (c.history?.txCount ?? 0) > 0 || presetUtxos.has(c.target.scriptHex);
  });
  let evidenceFailures = 0;
  /** The revealing spend, undefined when there is none, or 'failed' when the lookup itself failed (then the result is partial). */
  const evidenceOf = async (scriptHex: string): Promise<Evidence | undefined | 'failed'> => {
    try {
      return await wrap(backend.findRevealingSpend(scriptHex));
    } catch (e) {
      if (e instanceof ScanError && e.cause instanceof BackendError && e.cause.code === 'aborted') throw e;
      evidenceFailures++;
      return 'failed';
    }
  };

  await Promise.all(
    used.map(async ({ target, history: h }) => {
      const preset = addressScripts.has(target.scriptHex) ? undefined : presetUtxos.get(target.scriptHex);
      const spent = h ? h.spentCount + h.mempoolSpentCount : 0;
      // Everything ever received has been spent: no need to ask for UTXOs.
      const emptyForSure = !preset && h?.fundedCount !== undefined && h.fundedCount <= spent;
      let list: Utxo[] = [];
      let aggregated = false;
      if (!emptyForSure) {
        if (preset) list = preset;
        else {
          try {
            list = await wrap(backend.getUtxos(target.scriptHex));
          } catch (e) {
            if (!(e instanceof BackendError && e.code === 'too-many-utxos')) throw e;
            warnings.push(`too-many-utxos:${target.address ?? target.scriptHex}`);
            partial = true;
            // Fall back to the script's totals: one row for everything it still holds.
            if (h?.fundedSum !== undefined && h.spentSum !== undefined && h.fundedSum > h.spentSum) {
              list = [{ txid: '', vout: -1, value: h.fundedSum - h.spentSum, confirmed: true }];
              aggregated = true;
            }
          }
        }
      }

      // Does the same key show up, already revealed, in another script form?
      let siblingEvidence: Evidence | undefined;
      let siblingRevealed = false;
      let siblingNote: NoteCode | undefined;
      let siblingEvidenceFailed = false;
      if (list.length && spent === 0 && isSiblingKind(target.kind)) {
        const sib = siblingScripts(target);
        let capped = false;
        if (sib) {
          const pending = sib.hashed.map((x) => siblingLookup(x.scriptHex));
          if (pending.some((x) => !x)) {
            capped = true;
            for (const x of pending) x?.catch(() => undefined); // already issued; their result is not used
          } else {
            const hist = await Promise.all(pending as Promise<ScriptHistory>[]);
            const revealedHashed = sib.hashed.filter((_, i) => hist[i]!.spentCount + hist[i]!.mempoolSpentCount > 0);
            let revealedScript = revealedHashed[0]?.scriptHex;
            if (!revealedScript && sib.p2pk) {
              const pp = siblingLookup(sib.p2pk.scriptHex);
              if (!pp) capped = true;
              else if ((await pp).txCount > 0) revealedScript = sib.p2pk.scriptHex;
            }
            if (revealedScript) {
              siblingRevealed = true;
              const ev = await evidenceOf(revealedScript);
              siblingEvidence = ev === 'failed' ? undefined : ev;
              siblingEvidenceFailed = ev === 'failed';
            }
          }
        }
        if (capped || !sib?.p2pk) siblingNote = 'SIBLING_CHECK_LIMITED';
      }

      const cls = classify(target.kind, h, declared, siblingRevealed);
      if (!list.length) {
        if (cls.status === 'exposed' && cls.confidence === 'onchain' && spent > 0)
          revealedEmpty.push({ scriptHex: target.scriptHex, kind: target.kind, address: target.address, path: target.path });
        return;
      }
      let evidence: Evidence | undefined;
      const notes: NoteCode[] = [...cls.notes];
      if (cls.ruleId === 'KEY_SPENT_ELSEWHERE') {
        evidence = siblingEvidence;
        if (!evidence && !siblingEvidenceFailed) notes.push('EVIDENCE_NOT_FOUND');
      } else if (cls.ruleId === 'REUSE_SPENT' || cls.ruleId === 'SCRIPT_REVEALED' || (notes.includes('ALSO_DECLARED') && spent > 0)) {
        const ev = await evidenceOf(target.scriptHex);
        evidence = ev === 'failed' ? undefined : ev;
        if (!evidence && ev !== 'failed') notes.push('EVIDENCE_NOT_FOUND');
      }
      if (cls.ruleId === 'HIDDEN' && siblingNote) notes.push(siblingNote);
      if (aggregated) notes.push('AGGREGATED');
      for (const u of list) {
        utxos.push({
          txid: u.txid,
          vout: u.vout,
          value: u.value,
          confirmed: u.confirmed,
          ...(aggregated ? { aggregated: true } : {}),
          scriptHex: target.scriptHex,
          kind: target.kind,
          address: target.address,
          path: target.path,
          status: cls.status,
          ruleId: cls.ruleId,
          confidence: cls.confidence,
          evidence,
          notes: u.confirmed ? notes : [...notes, 'UTXO_UNCONFIRMED'],
        });
      }
    }),
  );

  if (evidenceFailures) {
    warnings.push(`evidence-lookup-failed:${evidenceFailures}`);
    partial = true;
  }
  if (limitHit && !warnings.includes(`script-limit:${maxScripts}`)) {
    warnings.push(`script-limit:${maxScripts}`);
    partial = true;
  }
  for (const w of new Set(input.type === 'items' && input.ignored.length ? ['ignored-tokens'] : [])) warnings.push(w);
  return buildReport({
    network,
    backend: backend.label,
    scriptsChecked: checkedCount,
    utxos,
    revealedEmpty,
    warnings,
    derivedKinds,
    partial,
  });
}

async function wrap<T>(p: Promise<T>): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ScanError) throw e;
    if (e instanceof BackendError && e.code === 'too-many-utxos') throw e;
    throw new ScanError('backend', e);
  }
}

function offlineReport(list: OfflineUtxo[], network: Network, declared: boolean, warnings: string[]): Report {
  const utxos: UtxoResult[] = list.map((u) => {
    const cls = classify(u.kind, undefined, declared);
    return { ...u, confirmed: true, status: cls.status, ruleId: cls.ruleId, confidence: cls.confidence, notes: cls.notes };
  });
  warnings.push('offline-no-history');
  return buildReport({ network, backend: 'offline', scriptsChecked: 0, utxos, revealedEmpty: [], warnings });
}

export function buildReport(r: {
  network: Network;
  backend: string;
  scriptsChecked: number;
  utxos: UtxoResult[];
  revealedEmpty: RevealedEmpty[];
  warnings: string[];
  derivedKinds?: ScriptKind[];
  partial?: boolean;
}): Report {
  const utxos = [...r.utxos].sort(
    (a, b) =>
      (a.status === 'exposed' ? 0 : a.status === 'unknown' ? 1 : 2) - (b.status === 'exposed' ? 0 : b.status === 'unknown' ? 1 : 2) ||
      b.value - a.value,
  );
  const totals: Report['totals'] = { sats: 0, exposedSats: 0, hiddenSats: 0, unknownSats: 0, byRule: {} };
  for (const u of utxos) {
    totals.sats += u.value;
    if (u.status === 'exposed') totals.exposedSats += u.value;
    else if (u.status === 'hidden') totals.hiddenSats += u.value;
    else totals.unknownSats += u.value;
    const t = (totals.byRule[u.ruleId] ??= { sats: 0, count: 0 });
    t.sats += u.value;
    t.count++;
  }
  return {
    network: r.network,
    backend: r.backend,
    rulesVersion: RULES_VERSION,
    scannedAt: new Date().toISOString(),
    scriptsChecked: r.scriptsChecked,
    utxos,
    revealedEmpty: r.revealedEmpty,
    totals,
    derivedKinds: r.derivedKinds,
    warnings: [...new Set(r.warnings)],
    partial: r.partial ?? false,
  };
}
