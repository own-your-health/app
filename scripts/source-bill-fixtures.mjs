// Writes test/fixtures/source-bills/: two people's household, indexes and the
// views the app reads, with a billing site's own bills (FHIR Invoice) and
// payments (FHIR PaymentReconciliation), as medrec 0.9.15 writes them of the
// invented records below. No field of them is set here.
//
//   MEDREC=<medrec 0.9.15> node scripts/source-bill-fixtures.mjs
//   MEDREC=<medrec 0.9.17> node scripts/source-bill-fixtures.mjs 0.9.17
//
// The first writes test/fixtures/source-bills/, the second
// test/fixtures/source-bills-0917/: the same records as 0.9.17 places them in
// its events (a portal's bills, their statements and payments as members) and
// says how each payment met a bill (`by`).
//
// Two people, so a search is everyone's. Ash's portal at Example Health
// serves the visits, its bills, its payments and a statement; Ash's plan
// serves the claims:
// - Sep 3, an office visit the plan says Ash owes $30.00 of. The portal's
//   bill for it, with the statement that names it, was $30.00, $20.00 of
//   which a payment of the bill paid, so $10.00 is left.
// - Sep 17, a visit whose bill the portal has as balanced: nothing is left.
// - Oct 8, a visit Ash owes $25.00 of, paid $40.00 at the desk: paid more.
// - Oct 20, a visit Ash owes $50.00 of, paid $20.00 toward: $30.00 is not
//   billed yet, with what was paid.
// - Nov 12, a visit Ash owes $10.00 of, in a month a $15.00 subscription
//   paid for: the subscription may cover it. The household marks the visit
//   private, and with it that claim.
// The household also marks the Oct 8 payment private, itself alone.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { holdsOnly } from './cases.mjs';
import { APP_VIEW } from './medrec.mjs';
import { machineWith } from './providers.mjs';
import { claim, encounter, line, resource, rid } from './sample/fhir.mjs';

const RELEASES = { '0.9.15': 'source-bills', '0.9.17': 'source-bills-0917' };
const RELEASE = process.argv[2] ?? '0.9.15';
const CASE = RELEASES[RELEASE];
if (!CASE) throw new Error(`no case for medrec ${RELEASE}: one of ${Object.keys(RELEASES).join(', ')}`);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', CASE);
const DAY = 24 * 60 * 60;

const PEOPLE = { ash: { name: 'Ash Example', born: '1980-02-14', args: ['--adult'] }, bea: { name: 'Bea Example', born: '1982-07-21', args: ['--adult'] } };
const HEALTH = { id: 'example-health', name: 'Example Health', fhir_base: 'https://fhir.example.org/r4', vendor: 'epic' };
const PLAN = { id: 'example-plan', name: 'Example Plan', fhir_base: 'https://plan.example.org/r4' };
const SOURCES = {
  ashChart: { cli: 'mychart', version: '0.7.1', person: 'ash', login: 'ash', org: HEALTH, patient: rid('pat', 'ash chart'), relationship: 'self' },
  ashPlan: { cli: 'exampleplan', version: '0.3.0', person: 'ash', login: 'ash', org: PLAN, patient: rid('pat', 'ash plan'), relationship: 'self' },
};
const PLACE = 'Example Health';
const CLINICIAN = 'Jordan Placeholder, MD';
const patient = { reference: `Patient/${SOURCES.ashChart.patient}` };

const visit = (what, day, reason) => encounter(what, { start: `${day}T14:00:00Z`, end: `${day}T14:40:00Z`, type: 'Office visit', cpt: '99213', place: PLACE, clinician: CLINICIAN, reason });
const visits = { checkup: visit('ash checkup', '2026-09-03', 'Checkup'), recheck: visit('ash recheck', '2026-09-17', 'Recheck'), sprain: visit('ash sprain', '2026-10-08', 'Sprained wrist'), cast: visit('ash cast', '2026-10-20', 'Cast check'), cough: visit('ash cough', '2026-11-12', 'Cough') };

/** The plan's claim for a visit: what was billed, and the share Ash owes as a copay. */
const claimOf = (what, day, billed, copay) => claim(what, { date: day, provider: PLACE, insurer: PLAN.name, lines: [line('99213', 'Office visit', billed, { copay, paid: billed - copay - 20 })] });

const usd = (value) => ({ value, currency: 'USD' });
const component = (type, code, value) => ({ type, code: { coding: [{ system: 'urn:pk-med:bill-component', code }] }, amount: usd(value) });

/** The portal's bill for a visit: one line, what it was billed, what the plan and Ash paid, and what is owed now. */
function invoice(what, { date, day, status = 'issued', billed, plan, adjusted, paid = 0, owed, number }) {
  const parts = [component('base', 'billed', billed), component('deduction', 'insurance-payment', plan), component('discount', 'insurance-adjustment', adjusted), ...(paid ? [component('deduction', 'patient-payment', paid)] : []), component('informational', 'patient-responsibility', billed - plan - adjusted)];
  return resource('Invoice', what, date, {
    contained: [{ resourceType: 'ChargeItem', id: 'charge-1', status: 'billable', code: { text: 'Office visit' }, subject: patient, occurrenceDateTime: day, performer: [{ actor: { display: CLINICIAN } }] }],
    identifier: [{ system: 'urn:example:bill', value: number }],
    status,
    subject: patient,
    date,
    issuer: { display: PLACE },
    lineItem: [{ sequence: 1, chargeItemReference: { reference: '#charge-1' }, priceComponent: parts }],
    totalPriceComponent: parts,
    totalNet: usd(owed),
    totalGross: usd(owed),
  });
}

/** A payment the portal records: of a bill or a visit (`request`), or of a period with neither (a subscription). */
function payment(what, { on, amount, number, request, period }) {
  return resource('PaymentReconciliation', what, on, {
    status: 'active',
    created: on,
    paymentDate: on,
    paymentAmount: usd(amount),
    paymentIdentifier: { system: 'urn:example:payment', value: number },
    ...(period ? { period } : {}),
    detail: [{ type: { coding: [{ code: 'payment' }] }, ...(request ? { request: { reference: request } } : {}), payee: { display: PLACE }, amount: usd(amount) }],
  });
}

const checkupBill = invoice('ash checkup bill', { date: '2026-09-20', day: '2026-09-03', billed: 150, plan: 100, adjusted: 20, paid: 20, owed: 10, number: '1001' });
const recheckBill = invoice('ash recheck bill', { date: '2026-09-28', day: '2026-09-17', status: 'balanced', billed: 150, plan: 100, adjusted: 20, paid: 30, owed: 0, number: '1002' });
const statementText = Buffer.from('Example Health\nStatement date: 09/20/2026\nAccount: 0000777\nAmount due: $10.00\nDue by: 10/15/2026\n');
const statementBinary = resource('Binary', 'ash checkup statement', '2026-09-20', { contentType: 'text/plain', data: statementText.toString('base64') });
const statement = resource('DocumentReference', 'ash checkup statement', '2026-09-20', {
  status: 'current',
  type: { coding: [{ system: 'urn:pk-med:doc-type', code: 'bill' }], text: 'Statement' },
  subject: patient,
  date: '2026-09-20T12:00:00Z',
  description: 'Statement',
  context: { related: [{ reference: `Invoice/${checkupBill.id}` }] },
  content: [{ attachment: { contentType: 'text/plain', url: `Binary/${statementBinary.id}`, title: 'Statement' } }],
});

const CHART = [
  ...Object.values(visits),
  checkupBill,
  recheckBill,
  statement,
  statementBinary,
  payment('ash paid checkup bill', { on: '2026-09-22', amount: 20, number: '2001', request: `Invoice/${checkupBill.id}` }),
  payment('ash paid recheck bill', { on: '2026-09-25', amount: 30, number: '2002', request: `Invoice/${recheckBill.id}` }),
  payment('ash paid at sprain', { on: '2026-10-08', amount: 40, number: '2003', request: `Encounter/${visits.sprain.id}` }),
  payment('ash paid toward cast', { on: '2026-10-20', amount: 20, number: '2004', request: `Encounter/${visits.cast.id}` }),
  payment('ash november plan', { on: '2026-11-01', amount: 15, number: '2005', period: { start: '2026-11-01', end: '2026-11-30' } }),
];
const CLAIMS = [claimOf('ash checkup claim', '2026-09-03', 150, 30), claimOf('ash recheck claim', '2026-09-17', 150, 30), claimOf('ash sprain claim', '2026-10-08', 150, 25), claimOf('ash cast claim', '2026-10-20', 150, 50), claimOf('ash cough claim', '2026-11-12', 150, 10)];

const { root, at, imports } = machineWith(PEOPLE, SOURCES, RELEASE);
at(12 * DAY, 'profiles', 'add', 'demo');
at(12 * DAY, 'init', root);
for (const p of Object.values(PEOPLE)) at(12 * DAY, 'people', 'add', p.name, '--birth-date', p.born, ...p.args);
imports(SOURCES.ashChart, 8 * DAY, CHART);
imports(SOURCES.ashPlan, 8 * DAY, CLAIMS);
const index = () => JSON.parse(readFileSync(join(root, PEOPLE.ash.name, 'index.json'), 'utf8'));
const marked = index().records.find((r) => r.kind === 'encounter' && r.date?.startsWith('2026-11-12'));
if (!marked) throw new Error('no Nov 12 visit to mark private');
at(7 * DAY, 'private', 'mark', marked.id);
const paidMore = index().records.find((r) => r.kind === 'payment' && r.date?.startsWith('2026-10-08'));
if (!paidMore) throw new Error('no Oct 8 payment to mark private');
at(7 * DAY, 'private', 'mark', paidMore.id);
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
