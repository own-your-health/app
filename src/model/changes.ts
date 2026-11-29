// What medrec says changed in a person's records, pass by pass (medrec 0.9.19
// and later): `changes.json` lists the newest 18 months, and each month's
// `changes-YYYY-MM.json` (`medrec-changes/v1`) its entries, newest first.
// An entry names records and papers by id and fields by name, never a value.
// `open` is the same entry's counts without the private ids, for shared
// screens. A kind is a record kind, "document" or "event".
import { FolderError, isObject } from './parse';

export const CHANGES_SCHEMA = 'medrec-changes/v1';
export const CHANGES_INDEX_SCHEMA = 'medrec-changes-index/v1';

export type ChangeBy = 'import' | 'reindex' | 'upgrade' | 'mark' | 'edit';
export type DerivedWhat = 'bill_settled' | 'no_longer_current' | 'now_current' | 'result_flagged' | 'new_share_owed';

/** Counts by record kind ("result", "encounter", "document"…). */
export type KindCounts = Record<string, number>;

export interface ChangeCounts {
  added: KindCounts;
  changed: KindCounts;
  removed: KindCounts;
  /** What medrec worked out, by what and then by record kind. */
  derived: Partial<Record<DerivedWhat, KindCounts>>;
}

export interface ChangeEntry {
  id: string;
  at: string;
  medrec?: string;
  /** `source` is the household.json source an import came from. */
  by: { kind: ChangeBy; cli?: string; source?: string; from?: string; backfilled?: string };
  added: string[];
  changed: { id: string; fields: string[]; why?: string }[];
  removed: { id: string; why?: string }[];
  derived: { what: DerivedWhat; id: string; why?: string; flag?: string }[];
  counts: ChangeCounts;
  open: ChangeCounts;
}

export interface ChangeMonth {
  month: string;
  at?: string;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const BY: readonly string[] = ['import', 'reindex', 'upgrade', 'mark', 'edit'];
const WHAT: readonly string[] = ['bill_settled', 'no_longer_current', 'now_current', 'result_flagged', 'new_share_owed'];

function kinds(v: unknown): KindCounts {
  const out: KindCounts = {};
  if (isObject(v)) for (const [k, n] of Object.entries(v)) if (typeof n === 'number' && Number.isInteger(n) && n > 0) out[k] = n;
  return out;
}

function counts(v: unknown): ChangeCounts {
  const c = isObject(v) ? v : {};
  const derived: ChangeCounts['derived'] = {};
  if (isObject(c.derived)) for (const [what, by] of Object.entries(c.derived)) if (WHAT.includes(what)) derived[what as DerivedWhat] = typeof by === 'number' ? (by > 0 ? { record: by } : {}) : kinds(by);
  return { added: kinds(c.added), changed: kinds(c.changed), removed: kinds(c.removed), derived };
}

/** Records and papers alike: an entry names both by id. */
function items(v: unknown, d: unknown) {
  const r = isObject(v) ? v : {};
  const docs = isObject(d) ? d : {};
  const added = [...list(r.added), ...list(docs.added)].flatMap((x) => (text(x) ? [x as string] : []));
  const changed = [...list(r.changed), ...list(docs.changed)].flatMap((x) => (isObject(x) && text(x.id) ? [{ id: x.id as string, fields: list(x.fields).flatMap((f) => (text(f) ? [f as string] : [])), ...(text(x.why) ? { why: x.why as string } : {}) }] : []));
  const removed = [...list(r.removed), ...list(docs.removed)].flatMap((x) => (isObject(x) && text(x.id) ? [{ id: x.id as string, ...(text(x.why) ? { why: x.why as string } : {}) }] : []));
  return { added, changed, removed };
}

function entry(v: unknown): ChangeEntry[] {
  if (!isObject(v) || !text(v.id) || !text(v.at) || !isObject(v.by) || !BY.includes(v.by.kind as string)) return [];
  const by = v.by;
  const derived = list(v.derived).flatMap((x) => (isObject(x) && text(x.id) && WHAT.includes(x.what as string) ? [{ what: x.what as DerivedWhat, id: x.id as string, ...(text(x.why) ? { why: x.why as string } : {}), ...(text(x.flag) ? { flag: x.flag as string } : {}) }] : []));
  const all = counts(v.counts);
  return [
    {
      id: v.id as string,
      at: v.at as string,
      ...(text(v.medrec) ? { medrec: v.medrec as string } : {}),
      by: { kind: by.kind as ChangeBy, ...(text(by.cli) ? { cli: by.cli as string } : {}), ...(text(by.source) ? { source: by.source as string } : {}), ...(text(by.from) ? { from: by.from as string } : {}), ...(text(by.backfilled) ? { backfilled: by.backfilled as string } : {}) },
      ...items(v.records, v.documents),
      derived,
      counts: all,
      open: isObject(v.open) ? counts(v.open) : all,
    },
  ];
}

/** changes.json, for this person: the months that have entries, newest first. */
export function parseChangeIndex(raw: unknown, person: string): ChangeMonth[] {
  if (!isObject(raw) || raw.schema !== CHANGES_INDEX_SCHEMA) throw new FolderError('malformed', 'it is not medrec’s list of changes.');
  if (raw.person !== person) throw new FolderError('malformed', 'it is for someone else.');
  return list(raw.months)
    .flatMap((m) => (isObject(m) && typeof m.month === 'string' && /^\d{4}-\d{2}$/.test(m.month) ? [{ month: m.month, ...(text(m.at) ? { at: m.at as string } : {}) }] : []))
    .sort((a, b) => b.month.localeCompare(a.month));
}

/** changes-YYYY-MM.json, for this person: its entries, newest first. */
export function parseChanges(raw: unknown, person: string): ChangeEntry[] {
  if (!isObject(raw) || raw.schema !== CHANGES_SCHEMA) throw new FolderError('malformed', 'it is not medrec’s changes file.');
  if (raw.person !== person) throw new FolderError('malformed', 'it is for someone else.');
  return list(raw.entries)
    .flatMap(entry)
    .sort((a, b) => b.at.localeCompare(a.at));
}
