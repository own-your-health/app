// Writes test/fixtures/cards-0920/: two people's household, indexes and the
// views the app reads, with card charges kept as evidence of what was paid,
// as medrec 0.9.20 writes them of the invented records and card read below.
// No field of them is set here.
//
//   MEDREC=<medrec 0.9.20> node scripts/card-fixtures.mjs
//
// Ash's chart at Example Health serves four visits and Ash's plan their
// claims; Bea's chart serves a visit there and Bea's plan its claim. A read
// of the household's card (Spending's answer, saved as a file) has:
// - Sep 5, $30.00 at Example Health: what Ash owed for the Sep 3 checkup.
// - Sep 12, $45.00 at Example Health: Ash's Sep 3 visit and Bea's Sep 10
//   visit both fit it, so it pays neither and stays off shared screens.
// - Oct 22, $50.00 at Example Health: what Ash owed for the Oct 20 visit.
// - Nov 14, $10.00 at Example Health: what Ash owed for the Nov 12 visit,
//   which the household marks private, and the charge with it.
// - Nov 16, a card payment: no visit's, so medrec keeps none of it.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { holdsOnly } from './cases.mjs';
import { APP_VIEW } from './medrec.mjs';
import { machineWith, put } from './providers.mjs';
import { claim, encounter, line, rid } from './sample/fhir.mjs';

const CASE = 'cards-0920';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', CASE);
const DAY = 24 * 60 * 60;

const PEOPLE = { ash: { name: 'Ash Example', born: '1980-02-14', args: ['--adult'] }, bea: { name: 'Bea Example', born: '1982-07-21', args: ['--adult'] } };
const HEALTH = { id: 'example-health', name: 'Example Health', fhir_base: 'https://fhir.example.org/r4', vendor: 'epic' };
const PLAN = { id: 'example-plan', name: 'Example Plan', fhir_base: 'https://plan.example.org/r4' };
const SOURCES = {
  ashChart: { cli: 'mychart', version: '0.7.1', person: 'ash', login: 'ash', org: HEALTH, patient: rid('pat', 'ash chart'), relationship: 'self' },
  ashPlan: { cli: 'exampleplan', version: '0.3.0', person: 'ash', login: 'ash', org: PLAN, patient: rid('pat', 'ash plan'), relationship: 'self' },
  beaChart: { cli: 'mychart', version: '0.7.1', person: 'bea', login: 'bea', org: HEALTH, patient: rid('pat', 'bea chart'), relationship: 'self' },
  beaPlan: { cli: 'exampleplan', version: '0.3.0', person: 'bea', login: 'bea', org: PLAN, patient: rid('pat', 'bea plan'), relationship: 'self' },
};
const PLACE = 'Example Health';
const CLINICIAN = 'Jordan Placeholder, MD';

const visit = (what, day, reason) => encounter(what, { start: `${day}T14:00:00Z`, end: `${day}T14:40:00Z`, type: 'Office visit', cpt: '99213', place: PLACE, clinician: CLINICIAN, reason });
/** The plan's claim for a visit: what was billed, and the share owed as a copay. */
const claimOf = (what, day, billed, copay) => claim(what, { date: day, provider: PLACE, insurer: PLAN.name, lines: [line('99213', 'Office visit', billed, { copay, paid: billed - copay - 20 })] });

const ASH_VISITS = [visit('ash checkup', '2026-09-03', 'Checkup'), visit('ash cast', '2026-10-20', 'Cast check'), visit('ash cough', '2026-11-12', 'Cough')];
const ASH_CLAIMS = [claimOf('ash checkup claim', '2026-09-03', 150, 30), claimOf('ash cast claim', '2026-10-20', 150, 50), claimOf('ash cough claim', '2026-11-12', 150, 10)];
const BEA_VISITS = [visit('bea checkup', '2026-09-10', 'Checkup')];
const BEA_CLAIMS = [claimOf('bea checkup claim', '2026-09-10', 150, 25)];

/** One transaction as Spending gives it: a card's charge, or its payment. */
const tx = (id, date, merchant, amount, kind = 'charge') => ({ id, date, description: merchant.toUpperCase(), merchant, amount, currency: 'USD', kind, card: 'Example card', last4: '4321', source: 'statement', pending: false, category: 'Medical', counted: true, url: 'https://example.invalid' });
const READ = {
  ok: true,
  tool: 'spending_transactions',
  household: 'h_example',
  lang: 'en',
  text: '',
  data: {
    schema: 'huishouden.spending_transactions/1',
    household: 'h_example',
    from: '2026-09-01',
    to: '2026-11-20',
    clipped: false,
    time_zone: 'America/New_York',
    currency: 'USD',
    complete: true,
    next: null,
    day_cut: null,
    transactions: [tx('t_checkup', '2026-09-05', PLACE, 30), tx('t_both', '2026-09-12', PLACE, 45), tx('t_cast', '2026-10-22', PLACE, 50), tx('t_cough', '2026-11-14', PLACE, 10), tx('t_payment', '2026-11-16', 'Example Card Services', -200, 'payment')],
    url: 'https://example.invalid',
  },
};
READ.data.count = READ.data.transactions.length;

const { home, root, at, imports } = machineWith(PEOPLE, SOURCES, '0.9.20');
at(12 * DAY, 'profiles', 'add', 'demo');
at(12 * DAY, 'init', root);
for (const p of Object.values(PEOPLE)) at(12 * DAY, 'people', 'add', p.name, '--birth-date', p.born, ...p.args);
imports(SOURCES.ashChart, 8 * DAY, ASH_VISITS);
imports(SOURCES.ashPlan, 8 * DAY, ASH_CLAIMS);
imports(SOURCES.beaChart, 8 * DAY, BEA_VISITS);
imports(SOURCES.beaPlan, 8 * DAY, BEA_CLAIMS);
const read = join(home, 'spending.json');
put(read, JSON.stringify(READ));
at(7 * DAY, 'bills', 'cards', '--transactions', read, '--since', '2026-09-01', '--write');
const index = () => JSON.parse(readFileSync(join(root, PEOPLE.ash.name, 'index.json'), 'utf8'));
const marked = index().records.find((r) => r.kind === 'encounter' && r.date?.startsWith('2026-11-12'));
if (!marked) throw new Error('no Nov 12 visit to mark private');
at(6 * DAY, 'private', 'mark', marked.id);
at(6 * DAY, 'views', 'write', '--all');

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
