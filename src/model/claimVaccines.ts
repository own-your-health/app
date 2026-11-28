// The vaccines a payer's claim tells of (medrec 0.9.11 and later), as medrec
// lists them with a person's immunizations in records-immunization-<n>.json:
// one for each vaccine and day that no filed immunization has, with its
// claim's id, `fields.from_claim` and `fields.cvx`. None is a record. The app
// lists each by itself among the person's vaccines, said to be from a claim:
// it never joins one to a filed record's doses, takes a record's place, or
// gives one a date, and where a filed record has the same vaccine on the same
// day it lists that record alone.
//
// A claim's vaccine is private when its claim is. The contract applies none of
// the claim's private part to it; this app holds more back. Where the claim
// has a part, the vaccine is held back too when its line is one the part
// leaves out, when no one line of the claim can be told to be its line, or
// when it carries the name the claim has with its private lines.
//
// Its name is CDC's short description of each of its CVX codes (src/model/
// cvx.ts), else its line's own words, else "Vaccine, name not given"; the
// claim's words, as printed, go beside a name that is not them.

import { cvxKey } from './cvx';
import { partOf } from './parts';
import { FolderError, isObject } from './parse';
import { HELD, recordPrivate } from './private';
import { isDoseGiven } from './records';
import type { Code, MedRecord, PersonIndex, VaccineName } from './types';

const CVX = 'http://hl7.org/fhir/sid/cvx';

const bad = (): FolderError => new FolderError('malformed', 'a vaccine in it does not read.');
const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** A line's or a record's codes that are CVX's. */
function cvxOf(codes: unknown[]): string[] {
  return codes.flatMap((c) => (isObject(c) && c.system === CVX && typeof c.code === 'string' ? [c.code] : []));
}

/** A vaccine's CVX codes: those it names, its own code among them. */
export const vaccineCodes = (v: MedRecord): string[] => [...new Set([...(v.code?.code ? [v.code.code] : []), ...(Array.isArray(v.fields.cvx) ? v.fields.cvx.filter((c): c is string => typeof c === 'string') : [])])];

/**
 * The vaccines from claims in one of a person's immunization views, each with
 * its claim's provenance. One whose claim the index has not is left out, and
 * so is one of a vaccine and day a filed immunization has. A view that is not
 * a list, or an item of it that does not read, is refused.
 */
export function parseClaimVaccines(raw: unknown, index: PersonIndex): MedRecord[] {
  if (!Array.isArray(raw)) throw bad();
  const claims = new Map(index.records.filter((r) => r.kind === 'claim').map((r) => [r.id, r]));
  // An immunization not given, or entered in error, has no vaccine.
  const filed = index.records.filter((r) => r.kind === 'immunization' && isDoseGiven(r));
  return raw.flatMap((x): MedRecord[] => {
    if (!isObject(x)) throw bad();
    // A filed record, whose fields the view keeps where it has them, is read from index.json.
    if (!isObject(x.fields) || x.fields.from_claim !== true) return [];
    if (typeof x.id !== 'string' || x.kind !== 'immunization' || (x.date !== undefined && typeof x.date !== 'string') || typeof x.display !== 'string') throw bad();
    const cvx = Array.isArray(x.fields.cvx) ? x.fields.cvx : [];
    if (!cvx.every((c) => typeof c === 'string')) throw bad();
    const claim = claims.get(x.id);
    if (!claim) return [];
    const code: Code | undefined = isObject(x.code) && typeof x.code.code === 'string' ? { system: text(x.code.system) ?? CVX, code: x.code.code, ...(text(x.code.display) ? { display: text(x.code.display)! } : {}) } : undefined;
    const v: MedRecord = {
      id: x.id,
      kind: 'immunization',
      key: `claim-vaccine|${x.id}|${x.date ?? ''}|${cvx.join(',')}`,
      ...(x.date ? { date: x.date } : {}),
      ...(code ? { code } : {}),
      display: x.display,
      status: 'completed',
      fields: { from_claim: true, cvx },
      documents: [],
      provenance: claim.provenance,
    };
    // The filed record of that vaccine and day is the one listed.
    const codes = vaccineCodes(v);
    if (filed.some((r) => r.date?.slice(0, 10) === v.date && r.code?.system === CVX && codes.includes(r.code.code ?? ''))) return [];
    return [v];
  });
}

/** A claim line's own words: its service's. */
const wordsOf = (l: Record<string, unknown>): string | undefined => (isObject(l.service) ? text(l.service.display) : undefined);

/**
 * Where in its claim's lines a vaccine can be told to be: each line of its
 * day (its own, a date or the start of a span, else the claim's) with one of
 * its CVX codes, or with no CVX code of its own and the vaccine's words.
 */
function linesOf(claim: MedRecord, v: MedRecord): number[] {
  const lines = Array.isArray(claim.fields.items) ? claim.fields.items : [];
  const codes = vaccineCodes(v);
  const day = (l: Record<string, unknown>) => (text(l.serviced) ?? (isObject(l.serviced) ? text(l.serviced.start) : undefined) ?? claim.date)?.slice(0, 10);
  return lines.flatMap((l, i) => {
    if (!isObject(l) || day(l) !== v.date) return [];
    const own = cvxOf([...(Array.isArray(l.codes) ? l.codes : []), l.service]);
    const named = wordsOf(l);
    return (own.length ? own.some((c) => codes.includes(c)) : named !== undefined && named === v.display) ? [i] : [];
  });
}

const claimOf = (index: PersonIndex, v: MedRecord): MedRecord | undefined => index.records.find((r) => r.id === v.id && r.kind === 'claim');

/** Whether a claim's private part holds its vaccine back: its line is one the part leaves out, no one line is its, or it has the claim's whole name. */
export function heldByPart(index: PersonIndex, v: MedRecord): boolean {
  const part = partOf(index, v.id);
  if (!part) return false;
  const claim = claimOf(index, v);
  if (!claim) return true;
  if (v.display && v.display === claim.display) return true;
  const its = linesOf(claim, v);
  return its.length !== 1 || part.lines.includes(its[0]!);
}

export const NAME_NOT_GIVEN = 'Vaccine, name not given';

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** Names, each of which may hold commas: two by "and", more by semicolons. */
const joined = (xs: string[]): string => (xs.length < 3 ? xs.join(' and ') : `${xs.slice(0, -1).join('; ')}; and ${xs.at(-1)!}`);

/**
 * A vaccine from a claim's name: CDC's short description of each of its CVX
 * codes, where `names` has every one; else its line's own words, where its
 * claim has one line that is its and the words are that line's; else that
 * no name is given. The claim's words go beside any name that is not them.
 */
export function claimVaccineName(index: PersonIndex, v: MedRecord, names: ReadonlyMap<string, string>): VaccineName {
  const printed = v.display || undefined;
  const beside = (title: string): VaccineName => ({ title, ...(printed && printed.toLowerCase() !== title.toLowerCase() ? { printed } : {}) });
  const codes = vaccineCodes(v);
  const cdc = codes.map((c) => names.get(cvxKey(c)));
  if (codes.length && cdc.every((n): n is string => n !== undefined)) return beside(capital(joined(cdc)));
  const claim = claimOf(index, v);
  const its = claim ? linesOf(claim, v) : [];
  const line = its.length === 1 ? (claim!.fields.items as unknown[])[its[0]!] : undefined;
  if (printed && isObject(line) && wordsOf(line) === printed) return { title: printed };
  return beside(NAME_NOT_GIVEN);
}

/** Why a claim's vaccine is private: its claim's area, HELD where its claim's part holds it back, undefined where it is not. */
export function claimVaccinePrivate(index: PersonIndex, v: MedRecord): string | undefined {
  return recordPrivate(index, v.id) ?? (heldByPart(index, v) ? HELD : undefined);
}

/** Whether a record is a vaccine a claim tells of. */
export const fromClaim = (r: MedRecord): boolean => r.kind === 'immunization' && r.fields.from_claim === true;
