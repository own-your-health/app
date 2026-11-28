// The vaccines a payer's claim tells of (medrec 0.9.11 and later), over
// medrec's own fixture for them (test/fixtures/vaccines/medrec/, unmodified),
// as Robin's records, whose views medrec 0.9.11 writes
// (scripts/vaccine-fixtures.mjs): a filed vaccine, and claims for each of the
// contract's rules.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { claimVaccinePrivate, heldByPart, parseClaimVaccines } from '../src/model/claimVaccines';
import { vaccineList } from '../src/model/lists';
import type { Part } from '../src/model/parts';
import { HELD } from '../src/model/private';
import type { MedRecord, PersonIndex } from '../src/model/types';
import { doctorSheet } from '../src/next/health';
import { demoFolderWith, demoJson, vaccineCase, type Overlay } from './helpers';

const TODAY = '2026-11-22';
const ROBIN = demoJson<{ people: { id: string; name: string }[] }>('household.json').people.find((p) => p.name === 'Robin Example')!.id;
const id = (name: string) => `r_${name}`.padEnd(22, 'a');

async function load(overlay: Overlay = {}): Promise<Store> {
  const store = new Store(demoFolderWith(overlay));
  await store.load();
  return store;
}

const CLAIMS = (await load(vaccineCase())).index(ROBIN)!;
const MARKED = (await load(vaccineCase('marked'))).index(ROBIN)!;
const vaccine = (idx: PersonIndex, name: string) => idx.claimVaccines!.find((v) => v.id === id(name))!;
const given = (idx: PersonIndex) => vaccineList(idx).given.map((v) => [v.name, v.latest.date, v.doses.length, v.fromClaim ?? false]);

/** The index with this part of a claim, as private.json would have it. */
function withPart(idx: PersonIndex, claim: string, part: Partial<Part>): PersonIndex {
  if (idx.privacy?.kind !== 'known') throw new Error('no list');
  const parts = new Map(idx.privacy.parts);
  parts.set(id(claim), { lines: [], diagnoses: [], payerNotes: [], text: [], event: {}, ...part });
  return { ...idx, privacy: { ...idx.privacy, parts } };
}

describe('a vaccine a claim tells of', () => {
  it('is an entry of its own among the person’s vaccines, said to be from a claim, newest first', () => {
    expect(given(CLAIMS)).toEqual([
      ['SAMPLE VACCINE A', '2025-10-02', 1, true],
      // Named as its claim is shown without its private line.
      ['Example Clinic', '2025-09-09', 1, true],
      ['Sample vaccines A and B', '2025-06-06', 1, true],
      ['Sample vaccine B', '2025-04-04', 1, true],
      // The filed record of the same vaccine keeps its one dose and its date.
      ['Sample flu vaccine', '2024-10-01', 1, false],
    ]);
    expect(vaccine(CLAIMS, 'twovaccines')).toMatchObject({ fields: { from_claim: true, cvx: ['900', '902'] }, provenance: CLAIMS.records.find((r) => r.id === id('twovaccines'))!.provenance });
    expect(vaccine(CLAIMS, 'twovaccines').code).toBeUndefined();
  });

  it('is none where a filed record given has that vaccine on that day, and the record alone is listed', () => {
    const filed = (status: string): MedRecord => ({ ...CLAIMS.records.find((r) => r.id === id('flushot'))!, id: 'r_filedtoo', date: '2025-10-02', status });
    const view = (records: MedRecord[]) => parseClaimVaccines(JSON.parse(vaccineCase()[viewPath()]!) as unknown, { ...CLAIMS, records: [...CLAIMS.records, ...records] }).map((v) => v.id);
    expect(view([])).toContain(id('pharmacyflu'));
    expect(view([filed('completed')])).not.toContain(id('pharmacyflu'));
    // One not given, or entered in error, has no vaccine.
    expect([view([filed('not-done')]), view([filed('entered-in-error')])].map((ids) => ids.includes(id('pharmacyflu')))).toEqual([true, true]);
  });

  it('is left out where the index has not its claim', () => {
    const raw = JSON.parse(vaccineCase()[viewPath()]!) as unknown;
    expect(parseClaimVaccines(raw, { ...CLAIMS, records: CLAIMS.records.filter((r) => r.id !== id('cvxline')) }).map((v) => v.id)).not.toContain(id('cvxline'));
  });

  it('is private as its claim is, and left off the doctor’s sheet until included', () => {
    expect([claimVaccinePrivate(CLAIMS, vaccine(CLAIMS, 'twovaccines')), claimVaccinePrivate(MARKED, vaccine(MARKED, 'twovaccines'))]).toEqual([undefined, 'household']);
    const names = (idx: PersonIndex, all: boolean) => doctorSheet(idx, TODAY, all).vaccines.map((v) => v.name);
    expect(names(MARKED, false)).not.toContain('Sample vaccines A and B');
    expect(names(MARKED, true)).toContain('Sample vaccines A and B');
    expect([doctorSheet(MARKED, TODAY, false).privateLeft - doctorSheet(CLAIMS, TODAY, false).privateLeft, doctorSheet(MARKED, TODAY, false).leftFrom.has('vaccines')]).toEqual([1, true]);
    expect(names(CLAIMS, false)).toEqual(['SAMPLE VACCINE A', 'Example Clinic', 'Sample vaccines A and B', 'Sample vaccine B', 'Sample flu vaccine']);
  });

  describe('of a claim with a private part', () => {
    it('stands where its line is one the part leaves in: the counseling claim’s vaccine, by its line’s own CVX code', () => {
      expect([heldByPart(CLAIMS, vaccine(CLAIMS, 'untitled')), claimVaccinePrivate(CLAIMS, vaccine(CLAIMS, 'untitled'))]).toEqual([false, undefined]);
    });

    it('is held back where its line is one the part leaves out', () => {
      const idx = withPart(CLAIMS, 'untitled', { lines: [0, 1] });
      expect([heldByPart(idx, vaccine(idx, 'untitled')), claimVaccinePrivate(idx, vaccine(idx, 'untitled'))]).toEqual([true, HELD]);
      expect(doctorSheet(idx, TODAY, false).vaccines.map((v) => v.name)).not.toContain('Example Clinic');
    });

    it('finds a line with no CVX code by its service’s words, and holds it back only where the part leaves it out', () => {
      // The pharmacy's claim has one line, by a CPT code.
      expect(heldByPart(withPart(CLAIMS, 'pharmacyflu', { diagnoses: [0] }), vaccine(CLAIMS, 'pharmacyflu'))).toBe(false);
      expect(heldByPart(withPart(CLAIMS, 'pharmacyflu', { lines: [0] }), vaccine(CLAIMS, 'pharmacyflu'))).toBe(true);
    });

    it('is held back where no one line of the claim is its line', () => {
      const claim = CLAIMS.records.find((r) => r.id === id('pharmacyflu'))!;
      const line = (claim.fields.items as object[])[0]!;
      const twice = { ...withPart(CLAIMS, 'pharmacyflu', { diagnoses: [0] }), records: CLAIMS.records.map((r) => (r === claim ? ({ ...r, fields: { ...r.fields, items: [line, { ...line, sequence: 2 }] } } as MedRecord) : r)) };
      expect(heldByPart(twice, vaccine(CLAIMS, 'pharmacyflu'))).toBe(true);
      // Nor of another day.
      const later = { ...withPart(CLAIMS, 'pharmacyflu', { diagnoses: [0] }), records: CLAIMS.records.map((r) => (r === claim ? ({ ...r, fields: { ...r.fields, items: [{ ...line, serviced: { start: '2025-10-03', end: '2025-10-03' } }] } } as MedRecord) : r)) };
      expect(heldByPart(later, vaccine(CLAIMS, 'pharmacyflu'))).toBe(true);
    });

    it('is held back where it carries the claim’s whole name, which can be a private line’s', () => {
      const claim = CLAIMS.records.find((r) => r.id === id('untitled'))!;
      const named = { ...vaccine(CLAIMS, 'untitled'), display: claim.display };
      expect(heldByPart(CLAIMS, named)).toBe(true);
    });
  });
});

/** Robin's immunization view in the case, by its path. */
function viewPath(): string {
  return Object.keys(vaccineCase()).find((f) => f.startsWith(`views/${ROBIN}/records-immunization-`))!;
}

describe('a person’s immunization views', () => {
  const unread = async (change: (overlay: Overlay, views: { people: Record<string, { files: Record<string, string> }> }) => void) => {
    const overlay = vaccineCase();
    const views = JSON.parse(overlay['views/views.json']!) as { people: Record<string, { files: Record<string, string> }> };
    change(overlay, views);
    overlay['views/views.json'] = JSON.stringify(views);
    const store = await load(overlay);
    const idx = store.index(ROBIN)!;
    return { store, idx, said: idx.claimVaccinesUnread, filed: vaccineList(idx).given.map((v) => v.name) };
  };
  /** Robin's view in place of the one medrec wrote, named and listed by its own MD5, so it is the one views.json names. */
  const instead = (text: string) => (overlay: Overlay, views: { people: Record<string, { files: Record<string, string> }> }) => {
    const md5 = createHash('md5').update(text).digest('hex');
    overlay[viewPath()] = null;
    overlay[`views/${ROBIN}/records-immunization-0.${md5.slice(0, 12)}.json`] = text;
    views.people[ROBIN]!.files['records-immunization-0.json'] = md5;
  };

  it('read in the sample give no vaccine from a claim, and say nothing', async () => {
    const store = await load();
    for (const p of store.household.people) expect([p.name, store.index(p.id)!.claimVaccinesUnread]).toEqual([p.name, undefined]);
    expect(store.index(ROBIN)!.claimVaccines).toEqual([]);
  });

  it('missing, open the folder with the filed vaccines alone, and say why in medrec’s terms', async () => {
    const { idx, said, filed } = await unread((overlay) => (overlay[viewPath()] = null));
    expect([idx.claimVaccines, filed]).toEqual([undefined, ['Sample flu vaccine']]);
    expect(said).toMatch(new RegExp(`^medrec’s immunizations, views/${ROBIN}/records-immunization-0\\.json, .+, so no vaccine a claim tells of is listed\\.$`));
  });

  it('that do not read, or are no list, open the folder with the filed vaccines alone, and say what went wrong', async () => {
    for (const text of ['{', '{}', '[{"id": 1, "kind": "immunization", "fields": {"from_claim": true}}]']) {
      const { idx, said, filed } = await unread(instead(text));
      expect([idx.claimVaccines, filed], text).toEqual([undefined, ['Sample flu vaccine']]);
      expect(said, text).toMatch(new RegExp(`^medrec’s immunizations, views/${ROBIN}/records-immunization-0\\.json, could not be read, so no vaccine a claim tells of is listed: \\S`));
    }
  });

  it('arriving on a read again, or lost on one, change what the app draws', async () => {
    const missing = { ...vaccineCase(), [viewPath()]: null };
    const again = async (first: Overlay, then: Overlay) => {
      const folder = demoFolderWith(first);
      const store = new Store(folder);
      await store.load();
      const before = { snapshot: store.snapshot, listed: store.index(ROBIN)!.claimVaccines?.length };
      folder.fresh = () => demoFolderWith(then);
      await store.reload();
      return [before.listed, store.index(ROBIN)!.claimVaccines?.length, store.index(ROBIN)!.claimVaccinesUnread === undefined, store.snapshot !== before.snapshot];
    };
    expect(await again(missing, vaccineCase())).toEqual([undefined, 4, true, true]);
    expect(await again(vaccineCase(), missing)).toEqual([4, undefined, false, true]);
  });

  it('behind the records, list none until medrec writes them again', async () => {
    const { idx, said, store } = await unread((overlay, views) => {
      // Robin's records changed since the views were made.
      const path = `${demoJson<{ people: { id: string; folder: string }[] }>('household.json').people.find((p) => p.id === ROBIN)!.folder}/index.json`;
      overlay[path] = `${overlay[path]!} `;
      void views;
    });
    expect([idx.claimVaccines, said]).toEqual([undefined, `medrec’s immunizations, views/${ROBIN}/records-immunization-0.json, are behind their records, so no vaccine a claim tells of is listed.`]);
    // Read for again, as medrec may be writing them.
    expect(store.mayBring()).toBe(true);
  });
});
