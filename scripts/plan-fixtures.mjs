// Writes test/fixtures/plans-0120/: two people's household, indexes and the
// views the app reads, with payment plans on their bills, as medrec 0.12.0
// writes them of the invented visits, papers and card read below. No field of
// them is set here.
//
//   MEDREC=<medrec 0.12.0> node scripts/plan-fixtures.mjs
//
// Ash:
// - a bill of Example Hospital for $130.00, what the claim of a Jun 10 visit
//   says is owed, on a plan of four payments of
//   $30.00 and a last of $10.00 from Aug 15, with its agreement. The card and
//   a receipt both tell of August's payment, the card of September's. The card
//   was read to Oct 20, so nothing says yet whether October's was paid.
// - a later statement of the same account, for $70.00, which the plan pays.
// - a bill of the same hospital for another visit and account, for $45.00,
//   which neither of those stands for.
// - a bill of Example Dental on a plan, which the household marks private.
// Bea: a bill of Example Health for $60.00 on a plan of three payments from
// Sep 10. The card was read past October's day with no charge, so it was
// missed; November's charge is pending.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { holdsOnly } from './cases.mjs';
import { APP_VIEW } from './medrec.mjs';
import { machineWith, put } from './providers.mjs';
import { claim, encounter, line, rid } from './sample/fhir.mjs';
import { pdf } from './sample/papers.mjs';

const CASE = 'plans-0120';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', CASE);
const DAY = 24 * 60 * 60;

const PEOPLE = { ash: { name: 'Ash Example', born: '1980-02-14', args: ['--adult'] }, bea: { name: 'Bea Example', born: '1982-07-21', args: ['--adult'] } };
const HEALTH = { id: 'example-health', name: 'Example Health', fhir_base: 'https://fhir.example.org/r4', vendor: 'epic' };
const SOURCES = {
  ash: { cli: 'mychart', version: '0.7.1', person: 'ash', login: 'ash', org: HEALTH, patient: rid('pat', 'ash chart'), relationship: 'self' },
  ashPlan: { cli: 'exampleplan', version: '0.3.0', person: 'ash', login: 'ash', org: { id: 'example-plan', name: 'Example Plan', fhir_base: 'https://plan.example.org/r4' }, patient: rid('pat', 'ash plan'), relationship: 'self' },
  bea: { cli: 'mychart', version: '0.7.1', person: 'bea', login: 'bea', org: HEALTH, patient: rid('pat', 'bea chart'), relationship: 'self' },
};
const visit = (what, day, place, reason) => encounter(what, { start: `${day}T14:00:00Z`, end: `${day}T14:40:00Z`, type: 'Office visit', cpt: '99213', place, clinician: 'Jordan Placeholder, MD', reason });

const HOSPITAL = 'Example Hospital';
const DENTAL = 'Example Dental';
const us = (day) => `${day.slice(5, 7)}/${day.slice(8)}/${day.slice(0, 4)}`;
const bill = (org, date, account, due, amount, service) => ({
  file: `Statement from ${org}, ${date}.pdf`,
  type: 'bill',
  date,
  org,
  bytes: pdf([`Statement from ${org}`, ...(service ? [`Service date: ${us(service)}`] : []), `Statement date: ${us(date)}`, `Account number: ${account}`, `Amount due: $${amount}`, `Please pay by: ${us(due)}`, 'Questions? Call 555-010-0155']),
});
const ASH_PAPERS = [
  bill(HOSPITAL, '2026-07-01', '****0001', '2026-07-31', '130.00', '2026-06-10'),
  { file: 'Payment plan agreement.pdf', type: 'other', date: '2026-07-20', org: HOSPITAL, bytes: pdf(['Payment plan agreement', HOSPITAL, 'Four monthly payments of $30.00 and a last one of $10.00, the first on 08/15/2026.']) },
  { file: 'Payment receipt.pdf', type: 'receipt', date: '2026-08-15', org: HOSPITAL, bytes: pdf(['Payment receipt', HOSPITAL, 'Payment date: 08/15/2026', 'Account number: ****0001', 'Amount paid: $30.00', 'Thank you.']) },
  bill(HOSPITAL, '2026-10-01', '****0001', '2026-10-31', '70.00'),
  bill(HOSPITAL, '2026-10-05', '****0002', '2026-11-04', '45.00', '2026-09-22'),
  bill(DENTAL, '2026-08-01', '****0003', '2026-08-31', '80.00', '2026-07-08'),
];
const BEA_PAPERS = [bill(HEALTH.name, '2026-08-20', '****0004', '2026-09-19', '60.00', '2026-08-05')];

/** One charge as Spending gives it. */
const tx = (id, date, merchant, amount, pending = false) => ({ id, date, description: merchant.toUpperCase(), merchant, amount, currency: 'USD', kind: 'charge', card: 'Example card', last4: '4321', source: pending ? 'alert' : 'statement', pending, category: 'Medical', counted: true, url: 'https://example.invalid' });
const read = (to, transactions) => ({
  ok: true,
  tool: 'spending_transactions',
  household: 'h_example',
  lang: 'en',
  text: '',
  data: { schema: 'huishouden.spending_transactions/1', household: 'h_example', from: '2026-08-01', to, clipped: false, time_zone: 'America/New_York', currency: 'USD', complete: true, next: null, day_cut: null, count: transactions.length, transactions, url: 'https://example.invalid' },
});

const { home, root, at, imports, files } = machineWith(PEOPLE, SOURCES, '0.12.0');
at(12 * DAY, 'profiles', 'add', 'demo');
at(12 * DAY, 'init', root);
for (const p of Object.values(PEOPLE)) at(12 * DAY, 'people', 'add', p.name, '--birth-date', p.born, ...p.args);
imports(SOURCES.ash, 8 * DAY, [visit('ash stitches', '2026-06-10', HOSPITAL, 'Stitches'), visit('ash dental', '2026-07-08', DENTAL, 'Tooth repair'), visit('ash x-ray', '2026-09-22', HOSPITAL, 'Wrist X-ray')]);
imports(SOURCES.ashPlan, 8 * DAY, [claim('ash stitches claim', { date: '2026-06-10', provider: HOSPITAL, insurer: 'Example Plan', lines: [line('99213', 'Office visit', 300, { copay: 130, paid: 150 })] })]);
imports(SOURCES.bea, 8 * DAY, [visit('bea checkup', '2026-08-05', HEALTH.name, 'Checkup')]);
files('ash', 7 * DAY, ASH_PAPERS);
files('bea', 7 * DAY, BEA_PAPERS);

/** The id medrec gave a person's one paper that fits. */
const paper = (who, fits) => {
  const found = JSON.parse(readFileSync(join(root, PEOPLE[who].name, 'index.json'), 'utf8')).documents.filter(fits);
  if (found.length !== 1) throw new Error(`${found.length} of ${who}'s papers fit, not 1`);
  return found[0].id;
};
const asks = (amount) => (d) => d.doc_type === 'bill' && d.statement?.amount_due?.amount === amount;
const plan = (id, ...terms) => at(6 * DAY, 'bills', 'plan', id, ...terms, '--card-last4', '4321', '--write');
const dental = paper('ash', asks('80.00'));
plan(paper('ash', asks('130.00')), '--amount', '30.00', '--payments', '5', '--first', '2026-08-15', '--last-amount', '10.00', '--agreement', paper('ash', (d) => d.doc_type === 'other'));
plan(dental, '--amount', '20.00', '--payments', '4', '--first', '2026-09-01');
plan(paper('bea', asks('60.00')), '--amount', '20.00', '--payments', '3', '--first', '2026-09-10');
const cards = (who, to, ...charges) => {
  const path = join(home, `spending-${who}.json`);
  put(path, JSON.stringify(read(to, charges)));
  at(5 * DAY, 'bills', 'cards', '--person', PEOPLE[who].name, '--transactions', path, '--since', '2026-08-01', '--write');
};
cards('ash', '2026-10-20', tx('t_aug', '2026-08-15', HOSPITAL, 30), tx('t_sep', '2026-09-16', HOSPITAL, 30), tx('t_dental', '2026-09-01', DENTAL, 20));
cards('bea', '2026-11-17', tx('t_bea_sep', '2026-09-10', HEALTH.name, 20), tx('t_bea_nov', '2026-11-11', HEALTH.name, 20, true));
at(4 * DAY, 'private', 'mark', dental);
at(4 * DAY, 'views', 'write', '--all');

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
