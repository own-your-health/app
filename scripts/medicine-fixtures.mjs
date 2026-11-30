// Writes test/fixtures/medicines-0918/: two people's household, indexes and
// the views the app reads, with prescriptions, pharmacy fills and pharmacy
// claims, as medrec 0.9.18 writes them of the invented records below
// (medicines.json among them). No field of them is set here.
//
//   MEDREC=<medrec 0.9.18> node scripts/medicine-fixtures.mjs
//   MEDREC=<medrec 0.9.19> node scripts/medicine-fixtures.mjs 0.9.19
//
// With 0.9.19, test/fixtures/medicines-0919/: the same, but the plan's
// claims name the drug as a pharmacy plan prints it (LISINOPRIL 20MG TAB),
// not as the chart does. From 0.9.19 the same NDC is the same product, so
// medrec makes no product change of it.
//
// Ash's chart (Example Health) serves two prescriptions of lisinopril and
// the pharmacy's fills of them; Ash's pharmacy plan serves the claims:
// - May 1, lisinopril 10 mg, 3 refills, good for a year. Filled May 2 and
//   June 1, 30 days each, $5.00 each as the fills say.
// - July 20, lisinopril 20 mg, 2 refills: another medicine to medrec. Filled
//   July 21, which its claim says Ash paid $7.00 of; filled again Aug 20,
//   which only a claim tells of; and Nov 1, $7.00 as the fill says. The Aug
//   20 supply ran out Sep 19, so a gap of 43 days before Nov 1.
// - Ash marks the Aug 20 claim private, and with it that fill: a shared
//   screen counts $14.00 of two fills and no gap, which would tell of it.
// Bea's chart serves omeprazole, prescribed Oct 1 and filled Oct 2. Bea marks
// the prescription private, and with it the medicine whole.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { holdsOnly } from './cases.mjs';
import { APP_VIEW } from './medrec.mjs';
import { machineWith } from './providers.mjs';
import { claim, fillInfo, line, NDC, resource, rid, RXNORM } from './sample/fhir.mjs';

const RELEASES = { '0.9.18': 'medicines-0918', '0.9.19': 'medicines-0919' };
const RELEASE = process.argv[2] ?? '0.9.18';
const CASE = RELEASES[RELEASE];
if (!CASE) throw new Error(`no medicine case for medrec ${RELEASE}`);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', CASE);
const DAY = 24 * 60 * 60;

const PEOPLE = { ash: { name: 'Ash Example', born: '1980-02-14', args: ['--adult'] }, bea: { name: 'Bea Example', born: '1982-07-21', args: ['--adult'] } };
const HEALTH = { id: 'example-health', name: 'Example Health', fhir_base: 'https://fhir.example.org/r4', vendor: 'epic' };
const PLAN = { id: 'example-rx-plan', name: 'Example Pharmacy Benefits', fhir_base: 'https://rx.example.org/r4' };
const SOURCES = {
  ashChart: { cli: 'mychart', version: '0.7.1', person: 'ash', login: 'ash', org: HEALTH, patient: rid('pat', 'ash chart'), relationship: 'self' },
  ashPlan: { cli: 'caremark', version: '0.3.0', person: 'ash', login: 'ash', org: PLAN, patient: rid('pat', 'ash plan'), relationship: 'self' },
  beaChart: { cli: 'mychart', version: '0.7.1', person: 'bea', login: 'bea', org: HEALTH, patient: rid('pat', 'bea chart'), relationship: 'self' },
};
const PRESCRIBER = 'Jordan Placeholder, MD';
const PHARMACY = 'Example Pharmacy';
const PAID = 'https://own-your-health.github.io/medrec-cli/fhir/patient-paid';
const ACT = 'http://terminology.hl7.org/CodeSystem/v3-ActCode';

const TEN = { rxnorm: '314076', ndc: '00000-3333-30', text: 'Lisinopril 10 mg tablet', plan: 'LISINOPRIL 10MG TAB' };
const TWENTY = { rxnorm: '314077', ndc: '00000-3334-30', text: 'Lisinopril 20 mg tablet', plan: 'LISINOPRIL 20MG TAB' };
const OMEPRAZOLE = { rxnorm: '402014', ndc: '00000-4444-30', text: 'Omeprazole 20 mg capsule' };
const med = ({ rxnorm, ndc, text }) => ({ coding: [{ system: RXNORM, code: rxnorm }, { system: NDC, code: ndc }], text });

/** A prescription: how many refills it allows and how long it may be filled. */
const request = (what, { date, drug, dosage, refills, until }) =>
  resource('MedicationRequest', what, date, {
    status: 'active',
    intent: 'order',
    medicationCodeableConcept: med(drug),
    authoredOn: date,
    requester: { display: PRESCRIBER },
    dosageInstruction: [{ text: dosage }],
    dispenseRequest: { numberOfRepeatsAllowed: refills, validityPeriod: { start: date, end: until } },
  });

/** A pharmacy's fill of a prescription: a first fill or a refill, and what the person paid where the fill says. */
const dispense = (what, { date, drug, of, first, paid }) =>
  resource('MedicationDispense', what, date, {
    status: 'completed',
    type: { coding: [{ system: ACT, code: first ? 'FF' : 'RF' }] },
    medicationCodeableConcept: med(drug),
    performer: [{ actor: { display: PHARMACY } }],
    authorizingPrescription: [{ reference: `MedicationRequest/${of.id}` }],
    quantity: { value: 30, unit: 'TAB' },
    daysSupply: { value: 30, unit: 'days' },
    whenHandedOver: date,
    ...(paid ? { extension: [{ url: PAID, valueMoney: { value: paid, currency: 'USD' } }] } : {}),
  });

/** The plan's claim for a fill: what Ash paid of it as a copay. */
const rxClaim = (what, { date, drug, refill, copay }) =>
  claim(what, {
    date,
    type: 'pharmacy',
    provider: PHARMACY,
    insurer: PLAN.name,
    prints: ['submitted', 'discount', 'eligible', 'benefit', 'deductible', 'copay', 'coinsurance', 'owed'],
    lines: [line(drug.ndc, RELEASE === '0.9.18' ? drug.text : drug.plan, '40.00', { system: NDC, quantity: 30, copay, paid: '10.00' })],
    info: fillInfo({ days: 30, refill, refills: 2, brand: 'Generic' }),
  });

const ten = request('ash lisinopril 10', { date: '2026-05-01', drug: TEN, dosage: 'Take 1 tablet by mouth daily', refills: 3, until: '2027-05-01' });
const twenty = request('ash lisinopril 20', { date: '2026-07-20', drug: TWENTY, dosage: 'Take 1 tablet by mouth daily', refills: 2, until: '2027-07-20' });
const ASH_CHART = [
  ten,
  dispense('ash lisinopril 10 may', { date: '2026-05-02', drug: TEN, of: ten, first: true, paid: 5 }),
  dispense('ash lisinopril 10 june', { date: '2026-06-01', drug: TEN, of: ten, paid: 5 }),
  twenty,
  dispense('ash lisinopril 20 july', { date: '2026-07-21', drug: TWENTY, of: twenty, first: true }),
  dispense('ash lisinopril 20 november', { date: '2026-11-01', drug: TWENTY, of: twenty, paid: 7 }),
];
const ASH_PLAN = [rxClaim('ash lisinopril claim july', { date: '2026-07-21', drug: TWENTY, refill: 0, copay: '7.00' }), rxClaim('ash lisinopril claim august', { date: '2026-08-20', drug: TWENTY, refill: 1, copay: '7.00' })];
const omeprazole = request('bea omeprazole', { date: '2026-10-01', drug: OMEPRAZOLE, dosage: 'Take 1 capsule by mouth before breakfast', refills: 1, until: '2027-10-01' });
const BEA_CHART = [omeprazole, dispense('bea omeprazole october', { date: '2026-10-02', drug: OMEPRAZOLE, of: omeprazole, first: true, paid: 4 })];

const { root, at, imports } = machineWith(PEOPLE, SOURCES, RELEASE);
at(12 * DAY, 'profiles', 'add', 'demo');
at(12 * DAY, 'init', root);
for (const p of Object.values(PEOPLE)) at(12 * DAY, 'people', 'add', p.name, '--birth-date', p.born, ...p.args);
imports(SOURCES.ashChart, 8 * DAY, ASH_CHART);
imports(SOURCES.ashPlan, 8 * DAY, ASH_PLAN);
imports(SOURCES.beaChart, 8 * DAY, BEA_CHART);
const index = (who) => JSON.parse(readFileSync(join(root, PEOPLE[who].name, 'index.json'), 'utf8'));
const august = index('ash').records.find((r) => r.kind === 'claim' && r.date?.startsWith('2026-08-20'));
if (!august) throw new Error('no Aug 20 claim to mark private');
at(7 * DAY, 'private', 'mark', august.id);
const bea = index('bea').records.find((r) => r.kind === 'medication' && r.date?.startsWith('2026-10-01'));
if (!bea) throw new Error('no Oct 1 prescription to mark private');
at(7 * DAY, 'private', 'mark', bea.id);
at(7 * DAY, 'views', 'write', '--all');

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
