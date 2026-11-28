// The vaccines a payer's claim tells of (medrec 0.9.11 and later), over
// medrec's own fixture for them (test/fixtures/vaccines/medrec/, unmodified),
// as Robin's records, whose views medrec 0.9.11 writes
// (scripts/vaccine-fixtures.mjs): a filed vaccine, and claims for each of the
// contract's rules.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAMES_WAIT_MS, Store } from '../src/data/store';
import { claimVaccineName, claimVaccinePrivate, heldByPart, NAME_NOT_GIVEN, parseClaimVaccines } from '../src/model/claimVaccines';
import { cvxKey, parseCvx } from '../src/model/cvx';
import { vaccineList } from '../src/model/lists';
import type { Part } from '../src/model/parts';
import { HELD } from '../src/model/private';
import type { MedRecord, PersonIndex } from '../src/model/types';
import { doctorSheet } from '../src/next/health';
import { demoFolderWith, demoJson, FIXTURES, ROOT, vaccineCase, type Overlay } from './helpers';

const TODAY = '2026-11-22';
const ROBIN = demoJson<{ people: { id: string; name: string }[] }>('household.json').people.find((p) => p.name === 'Robin Example')!.id;
const id = (name: string) => `r_${name}`.padEnd(22, 'a');

/** medrec's invented table, in the layout of CDC's file, for its fixture's invented codes. */
const MEDREC_NAMES = parseCvx(readFileSync(join(FIXTURES, 'vaccines', 'medrec', 'cvx.txt'), 'utf8'));
/** CDC's own, as the app carries it, which has none of those codes. */
const CDC_NAMES = parseCvx(readFileSync(join(ROOT, 'public', 'tables', 'cvx.txt'), 'utf8'));

async function load(overlay: Overlay = {}, names: () => Promise<ReadonlyMap<string, string>> = () => Promise.resolve(MEDREC_NAMES)): Promise<Store> {
  const store = new Store(demoFolderWith(overlay));
  store.vaccineNames = names;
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
      ['Sample A', '2025-10-02', 1, true],
      ['Sample A', '2025-09-09', 1, true],
      ['Sample A and Sample B', '2025-06-06', 1, true],
      ['Sample B', '2025-04-04', 1, true],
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
    expect(names(MARKED, false)).not.toContain('Sample A and Sample B');
    expect(names(MARKED, true)).toContain('Sample A and Sample B');
    expect([doctorSheet(MARKED, TODAY, false).privateLeft - doctorSheet(CLAIMS, TODAY, false).privateLeft, doctorSheet(MARKED, TODAY, false).leftFrom.has('vaccines')]).toEqual([1, true]);
    expect(names(CLAIMS, false)).toEqual(['Sample A', 'Sample A', 'Sample A and Sample B', 'Sample B', 'Sample flu vaccine']);
  });

  describe('of a claim with a private part', () => {
    it('stands where its line is one the part leaves in: the counseling claim’s vaccine, by its line’s own CVX code', () => {
      expect([heldByPart(CLAIMS, vaccine(CLAIMS, 'untitled')), claimVaccinePrivate(CLAIMS, vaccine(CLAIMS, 'untitled'))]).toEqual([false, undefined]);
    });

    it('is held back where its line is one the part leaves out', () => {
      const idx = withPart(CLAIMS, 'untitled', { lines: [0, 1] });
      expect([heldByPart(idx, vaccine(idx, 'untitled')), claimVaccinePrivate(idx, vaccine(idx, 'untitled'))]).toEqual([true, HELD]);
      expect(doctorSheet(idx, TODAY, false).vaccines.map((v) => v.latest.date)).not.toContain('2025-09-09');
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

describe('a vaccine from a claim is named', () => {
  const named = (idx: PersonIndex, names: ReadonlyMap<string, string>) => Object.fromEntries(['pharmacyflu', 'untitled', 'twovaccines', 'cvxline'].map((n) => [n, claimVaccineName(idx, vaccine(idx, n), names)]));
  /** One of the fixture's vaccines with these CVX codes in place of its own, and these words. */
  const coded = (cvx: string[], display = 'SAMPLE VACCINE A') => ({ ...vaccine(CLAIMS, 'pharmacyflu'), display, code: undefined, fields: { from_claim: true, cvx } });

  it('by CDC’s short description of each of its CVX codes, with the claim’s words as printed beside', async () => {
    expect(named(CLAIMS, MEDREC_NAMES)).toEqual({
      pharmacyflu: { title: 'Sample A', printed: 'SAMPLE VACCINE A' },
      // The counseling claim's vaccine line has no words; the claim's, without its private line, are the clinic.
      untitled: { title: 'Sample A', printed: 'Example Clinic' },
      twovaccines: { title: 'Sample A and Sample B', printed: 'Sample vaccines A and B' },
      cvxline: { title: 'Sample B', printed: 'Sample vaccine B' },
    });
    // As the store names them.
    expect(CLAIMS.claimVaccines!.map((v) => v.named)).toEqual(['pharmacyflu', 'untitled', 'twovaccines', 'cvxline'].map((n) => named(CLAIMS, MEDREC_NAMES)[n]));
  });

  it('by its line’s own words where CDC’s table has not every code, and else as no name given, with the claim’s words beside', () => {
    const lineWords = {
      pharmacyflu: { title: 'SAMPLE VACCINE A' },
      untitled: { title: NAME_NOT_GIVEN, printed: 'Example Clinic' },
      twovaccines: { title: 'Sample vaccines A and B' },
      cvxline: { title: 'Sample vaccine B' },
    };
    expect(named(CLAIMS, new Map())).toEqual(lineWords);
    // CDC's own table has none of medrec's invented codes.
    expect(named(CLAIMS, CDC_NAMES)).toEqual(lineWords);
    // One of two codes named is not the vaccine named.
    expect(named(CLAIMS, new Map([['900', 'Sample A']])).twovaccines).toEqual({ title: 'Sample vaccines A and B' });
  });

  it('by its line’s words only where one line of its claim is its', () => {
    const claim = CLAIMS.records.find((r) => r.id === id('pharmacyflu'))!;
    const line = (claim.fields.items as object[])[0]!;
    const twice = { ...CLAIMS, records: CLAIMS.records.map((r) => (r === claim ? ({ ...r, fields: { ...r.fields, items: [line, { ...line, sequence: 2 }] } } as MedRecord) : r)) };
    expect(claimVaccineName(twice, vaccine(CLAIMS, 'pharmacyflu'), new Map())).toEqual({ title: NAME_NOT_GIVEN, printed: 'SAMPLE VACCINE A' });
  });

  it('with CDC’s words begun in capitals, its codes with or without leading zeros, and two or more names joined', () => {
    expect(claimVaccineName(CLAIMS, coded(['3']), CDC_NAMES)).toEqual({ title: 'MMR', printed: 'SAMPLE VACCINE A' });
    expect(claimVaccineName(CLAIMS, coded(['054']), CDC_NAMES).title).toBe('Adenovirus, type 4');
    expect(claimVaccineName(CLAIMS, coded(['03', '08']), CDC_NAMES).title).toBe('MMR and Hep B, adolescent or pediatric');
    expect(claimVaccineName(CLAIMS, coded(['03', '08', '54']), CDC_NAMES).title).toBe('MMR; Hep B, adolescent or pediatric; and adenovirus, type 4');
    // Words that are the name, in any case, are not said twice.
    expect(claimVaccineName(CLAIMS, coded(['03'], 'mmr'), CDC_NAMES)).toEqual({ title: 'MMR' });
  });
});

describe('CDC’s CVX table', () => {
  it('is read as each vaccine code’s short description, by its code without leading zeros', () => {
    // 290 rows, 30 of them no vaccine.
    expect(CDC_NAMES.size).toBe(260);
    expect([CDC_NAMES.get('3'), CDC_NAMES.get('150')]).toEqual(['MMR', 'Influenza, split virus, quadrivalent, PF']);
    // An immune globulin, "no vaccine administered" and "unknown" name no vaccine.
    expect([CDC_NAMES.has('998'), CDC_NAMES.has('999'), MEDREC_NAMES.has('901')]).toEqual([false, false, false]);
    expect([...MEDREC_NAMES]).toEqual([['900', 'Sample A'], ['902', 'Sample B']]);
    expect([cvxKey(' 03 '), cvxKey('0'), cvxKey('100')]).toEqual(['3', '0', '100']);
    // A row that does not read is left out, and so is 998 or 999 however it is marked.
    const rows = ['\uFEFF12 |Sample|x|||False|', 'abc|Not a code|x|||False|', '13||x|||False|', '', '14|Another|x|||False|2025/01/02', '15|Globulin|x|||True|', '16|Unmarked', '0999|Unknown|x|||False|'];
    expect([...parseCvx(rows.join('\r\n'))]).toEqual([['12', 'Sample'], ['14', 'Another']]);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  const fresh = async () => (await import('../src/data/cvxTable')).cvxTable;

  it('is the app’s own copy, read once a page load, and refused, to be read again, after a read that fails', async () => {
    const text = readFileSync(join(ROOT, 'public', 'tables', 'cvx.txt'), 'utf8');
    const fetched: string[] = [];
    let ok = false;
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url);
      return new Response(ok ? text : 'not found', { status: ok ? 200 : 404 });
    });
    const cvxTable = await fresh();
    await expect(cvxTable()).rejects.toThrow('HTTP 404');
    ok = true;
    expect((await cvxTable()).size).toBe(260);
    expect((await cvxTable()).get('3')).toBe('MMR');
    expect(fetched).toEqual(['/tables/cvx.txt', '/tables/cvx.txt']);
  });

  it('is given up when it stalls, and read anew the next time', async () => {
    vi.useFakeTimers();
    const { TABLE_MS } = await import('../src/data/cvxTable');
    let calls = 0;
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
      calls += 1;
      // A request that never answers, until it is stopped.
      return new Promise<Response>((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason as Error)));
    });
    const cvxTable = await fresh();
    const first = cvxTable();
    const settled = expect(first).rejects.toThrow('no answer in 10 seconds');
    // Still waited for, as one read.
    expect(cvxTable()).toBe(first);
    await vi.advanceTimersByTimeAsync(TABLE_MS);
    await settled;
    void cvxTable().catch(() => undefined);
    expect(calls).toBe(2);
  });

  it('is read only for someone with a vaccine to name, and without it the vaccines are named by their lines', async () => {
    let asked = 0;
    const counted = (names: ReadonlyMap<string, string>) => () => ((asked += 1), Promise.resolve(names));
    await load({}, counted(MEDREC_NAMES));
    expect(asked).toBe(0);
    await load(vaccineCase(), counted(MEDREC_NAMES));
    expect(asked).toBe(1);
    // A table that cannot be had names nothing: the claims' words do, Technical details says why, and it is read for again.
    const failed = await load(vaccineCase(), () => Promise.reject(new Error('no table')));
    const idx = failed.index(ROBIN)!;
    expect([idx.claimVaccines!.map((v) => v.named.title), idx.claimVaccinesUnread, idx.vaccineNamesUnread, failed.mayBring()]).toEqual([
      ['SAMPLE VACCINE A', NAME_NOT_GIVEN, 'Sample vaccines A and B', 'Sample vaccine B'],
      undefined,
      'CDC’s table of vaccine codes, tables/cvx.txt on this app’s site, could not be read, so vaccines from claims are named by their claims’ words: no table',
      true,
    ]);
    // Named, nothing more is read for.
    const named = await load(vaccineCase());
    expect([named.index(ROBIN)!.vaccineNamesUnread, named.mayBring()]).toEqual([undefined, false]);
  });

  it('that is slow does not hold the folder back: its vaccines are named by their claims’ words, and it is read for again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const store = new Store(demoFolderWith(vaccineCase()));
    store.vaccineNames = () => new Promise(() => undefined);
    let opened = false;
    const loading = store.load().then(() => (opened = true));
    await vi.advanceTimersByTimeAsync(NAMES_WAIT_MS - 1);
    expect(opened).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await loading;
    const idx = store.index(ROBIN)!;
    expect([idx.claimVaccines!.map((v) => v.named.title)[0], idx.vaccineNamesUnread, store.mayBring()]).toEqual([
      'SAMPLE VACCINE A',
      'CDC’s table of vaccine codes, tables/cvx.txt on this app’s site, has not arrived yet, so vaccines from claims are named by their claims’ words.',
      true,
    ]);
  });

  it('read on a later load changes what the app draws', async () => {
    const folder = demoFolderWith(vaccineCase());
    const store = new Store(folder);
    let names: ReadonlyMap<string, string> = new Map();
    store.vaccineNames = () => Promise.resolve(names);
    await store.load();
    const before = store.snapshot;
    names = MEDREC_NAMES;
    await store.reload();
    expect([store.index(ROBIN)!.claimVaccines![0]!.named.title, store.snapshot !== before]).toEqual(['Sample A', true]);
    // So does another reason it could not be read, which Technical details says.
    let why = 'one reason';
    store.vaccineNames = () => Promise.reject(new Error(why));
    await store.reload();
    const once = store.snapshot;
    why = 'another';
    await store.reload();
    expect([store.index(ROBIN)!.vaccineNamesUnread?.endsWith('another'), store.snapshot !== once]).toEqual([true, true]);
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
