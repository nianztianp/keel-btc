import rulesJson from '../../../rules/v1.json' with { type: 'json' };
import type { Confidence, ExposureStatus, NoteCode, RuleId, ScriptHistory, ScriptKind } from './types.ts';

export interface Rule {
  id: RuleId;
  status: ExposureStatus;
  confidence: Confidence;
  when: 'always' | 'spentBefore' | 'declared' | 'siblingRevealed' | 'historyUnavailable' | 'otherwise';
  scriptTypes: (ScriptKind | '*')[];
  why: string;
}

export const RULES_VERSION: number = rulesJson.version;
export const RULES: readonly Rule[] = rulesJson.rules as Rule[];

export interface Classification {
  status: ExposureStatus;
  ruleId: RuleId;
  confidence: Confidence;
  notes: NoteCode[];
}

/**
 * Classify one script.
 * @param history spend history, or undefined when it could not be checked (offline)
 * @param declaredShared the user says the xpub this came from was shared with a service
 * @param siblingRevealed the same key was spent from (or paid to as bare P2PK) in another script form
 */
export function classify(
  kind: ScriptKind,
  history: ScriptHistory | undefined,
  declaredShared = false,
  siblingRevealed = false,
): Classification {
  const spent = history ? history.spentCount + history.mempoolSpentCount : 0;
  for (const r of RULES) {
    const typeOk = r.scriptTypes.includes('*') || r.scriptTypes.includes(kind);
    if (!typeOk) continue;
    const hit =
      r.when === 'always' ||
      (r.when === 'spentBefore' && spent > 0) ||
      (r.when === 'declared' && declaredShared) ||
      (r.when === 'siblingRevealed' && siblingRevealed) ||
      (r.when === 'historyUnavailable' && !history) ||
      r.when === 'otherwise';
    if (!hit) continue;
    const notes: NoteCode[] = [];
    if (kind === 'p2tr') notes.push('TR_SCRIPT_PATH');
    if (r.when === 'spentBefore' && history && history.spentCount === 0) notes.push('UNCONFIRMED_REVEAL');
    if (declaredShared && r.status === 'exposed' && r.when !== 'declared') notes.push('ALSO_DECLARED');
    return { status: r.status, ruleId: r.id, confidence: r.confidence, notes };
  }
  /* c8 ignore next */
  throw new Error('rules/v1.json must end with an "otherwise" rule');
}
