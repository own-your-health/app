// Writes test/fixtures/changes-0919/: two people's household, indexes and
// the views the app reads, with the history of their data updates
// (changes.json and changes-YYYY-MM.json), as medrec 0.9.19 writes them of
// the invented records and steps below. No field of them is set here.
//
//   MEDREC=<medrec 0.9.19> node scripts/change-fixtures.mjs
//
// The steps, and what medrec 0.9.19 makes of them:
// - Nov 10, Ash's and Bea's charts serve their first records: an entry each,
//   the sprain now current.
// - Nov 13, Ash's chart serves again: a new A1c the lab flags high, the
//   glucose of Nov 1 again with another value and flagged high, the sprain
//   resolved, and the cholesterol no longer (medrec keeps it, so nothing is
//   removed). Bea's chart serves a new glucose.
// - Nov 15, a letter is filed for Ash: an intake entry.
// - Nov 17, Ash marks the A1c private: no entry, and the views' `open` now
//   leaves it out of Nov 13's.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { holdsOnly } from './cases.mjs';
import { APP_VIEW } from './medrec.mjs';
import { machineWith } from './providers.mjs';
import { condition, result, rid } from './sample/fhir.mjs';
import { pdf } from './sample/papers.mjs';

const CASE = 'changes-0919';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', CASE);
const DAY = 24 * 60 * 60;

const PEOPLE = { ash: { name: 'Ash Example', born: '1980-02-14', args: ['--adult'] }, bea: { name: 'Bea Example', born: '1982-07-21', args: ['--adult'] } };
const HEALTH = { id: 'example-health', name: 'Example Health', fhir_base: 'https://fhir.example.org/r4', vendor: 'epic' };
const SOURCES = {
  ashChart: { cli: 'mychart', version: '0.7.1', person: 'ash', login: 'ash', org: HEALTH, patient: rid('pat', 'ash chart'), relationship: 'self' },
  beaChart: { cli: 'mychart', version: '0.7.1', person: 'bea', login: 'bea', org: HEALTH, patient: rid('pat', 'bea chart'), relationship: 'self' },
};

const GLUCOSE = ['2345-7', 'Glucose', 92, 'mg/dL', '70-99 mg/dL'];
const sprain = (until) => condition('ash sprain', { since: '2026-10-08', ...(until ? { until, updated: until } : {}), code: 'S93.401A', text: 'Sprain of ankle' });
const ASH_FIRST = [result('ash', '2026-11-01', GLUCOSE), result('ash', '2026-11-01', ['2093-3', 'Cholesterol', 180, 'mg/dL', '<200 mg/dL']), sprain()];
const ASH_AGAIN = [
  result('ash', '2026-11-01', ['2345-7', 'Glucose', 104, 'mg/dL', '70-99 mg/dL', 'High'], { updated: '2026-11-12' }),
  result('ash', '2026-11-12', ['4548-4', 'Hemoglobin A1c', 6.9, '%', '4.0-5.6 %', 'High']),
  sprain('2026-11-12'),
];
const BEA_FIRST = [result('bea', '2026-11-02', GLUCOSE)];
const BEA_AGAIN = [...BEA_FIRST, result('bea', '2026-11-12', ['2345-7', 'Glucose', 88, 'mg/dL', '70-99 mg/dL'])];
const LETTER = { file: 'Letter from Example Health.pdf', type: 'letter', date: '2026-11-14', org: 'Example Health', bytes: pdf(['Example Health', 'Your results are ready to view.']) };

const { root, at, imports, files } = machineWith(PEOPLE, SOURCES, '0.9.19');
const views = (before) => at(before, 'views', 'write', '--all');
at(14 * DAY, 'profiles', 'add', 'demo');
at(14 * DAY, 'init', root);
for (const p of Object.values(PEOPLE)) at(14 * DAY, 'people', 'add', p.name, '--birth-date', p.born, ...p.args);
imports(SOURCES.ashChart, 12 * DAY, ASH_FIRST);
imports(SOURCES.beaChart, 12 * DAY, BEA_FIRST);
views(12 * DAY);
imports(SOURCES.ashChart, 9 * DAY, ASH_AGAIN);
views(9 * DAY);
imports(SOURCES.beaChart, 9 * DAY, BEA_AGAIN);
views(9 * DAY);
files('ash', 7 * DAY, [LETTER]);
views(7 * DAY);
const index = JSON.parse(readFileSync(join(root, PEOPLE.ash.name, 'index.json'), 'utf8'));
const a1c = index.records.find((r) => r.kind === 'result' && r.date?.startsWith('2026-11-12'));
if (!a1c) throw new Error('no Nov 12 A1c to mark private');
at(5 * DAY, 'private', 'mark', a1c.id);
views(5 * DAY);

const household = JSON.parse(readFileSync(join(root, 'household.json'), 'utf8'));
const keep = [
  'household.json',
  join('views', 'views.json'),
  ...household.people.flatMap((person) => [
    ...['index.json', 'text.json', 'marks.json', 'documents.json'].filter((f) => existsSync(join(root, person.folder, f))).map((f) => join(person.folder, f)),
    ...readdirSync(join(root, 'views', person.id))
      .filter((f) => APP_VIEW.test(f))
      .map((f) => join('views', person.id, f)),
  ]),
];
for (const file of keep) {
  mkdirSync(join(OUT, dirname(file)), { recursive: true });
  cpSync(join(root, file), join(OUT, file));
}
console.log(`wrote ${keep.length} files under test/fixtures/${CASE}/`);
holdsOnly(CASE, keep);
