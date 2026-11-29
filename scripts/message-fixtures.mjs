// Writes test/fixtures/messages/: one person's household, index and the views
// the app reads, with a portal's messages (FHIR Communication),
// as medrec 0.9.14 writes them of the invented records below. No field of
// them is set here.
//
//   MEDREC=<medrec 0.9.14> node scripts/message-fixtures.mjs
//
// Two people, so a search is everyone's; Ash's portal:
// - a visit, and a message about it with words and an attachment;
// - a message that names no visit;
// - a second visit the household marks private, and a message about it,
//   which is private by its visit.
//
// The same sources give the same bytes (medrec.mjs). It writes over its own
// files alone and deletes nothing: a file there it no longer writes stops the
// run, named, for a person to remove.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { holdsOnly } from './cases.mjs';
import { APP_VIEW } from './medrec.mjs';
import { machineWith } from './providers.mjs';
import { encounter, resource, rid } from './sample/fhir.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'messages');
const DAY = 24 * 60 * 60;

const PEOPLE = { ash: { name: 'Ash Example', born: '1980-02-14', args: ['--adult'] }, bea: { name: 'Bea Example', born: '1982-07-21', args: ['--adult'] } };
const HEALTH = { id: 'example-health', name: 'Example Health', fhir_base: 'https://fhir.example.org/r4', vendor: 'epic' };
const SOURCES = { ashChart: { cli: 'mychart', version: '0.7.1', person: 'ash', login: 'ash', org: HEALTH, patient: rid('pat', 'ash chart'), relationship: 'self' } };

const checkup = encounter('ash checkup', { start: '2026-09-03T14:00:00Z', end: '2026-09-03T14:40:00Z', type: 'Office visit', cpt: '99213', place: 'Example Health Clinic', clinician: 'Jordan Placeholder, MD', reason: 'Checkup' });
const followUp = encounter('ash follow-up', { start: '2026-10-08T15:00:00Z', end: '2026-10-08T15:30:00Z', type: 'Office visit', cpt: '99213', place: 'Example Health Clinic', clinician: 'Jordan Placeholder, MD', reason: 'Follow-up' });

/** A portal message: from, to, its topic, its words and attachments, and the visit it names. */
const message = (what, { sent, received, from, to, topic, category, words = [], attachments = [], visit }) =>
  resource('Communication', what, sent.slice(0, 10), {
    status: 'completed',
    ...(category ? { category: [{ text: category }] } : {}),
    subject: { reference: `Patient/${SOURCES.ashChart.patient}` },
    ...(visit ? { encounter: { reference: `Encounter/${visit.id}` } } : {}),
    sent,
    ...(received ? { received } : {}),
    sender: { display: from },
    recipient: to.map((display) => ({ display })),
    ...(topic ? { topic: { text: topic } } : {}),
    payload: [...words.map((contentString) => ({ contentString })), ...attachments.map((title) => ({ contentAttachment: { title, contentType: 'application/pdf' } }))],
  });

const RECORDS = [
  checkup,
  followUp,
  message('ash about checkup', {
    sent: '2026-09-04T13:05:00Z',
    received: '2026-09-04T13:06:00Z',
    from: 'Jordan Placeholder, MD',
    to: ['Ash Example'],
    topic: 'Your visit on Sep 3',
    category: 'Patient message',
    words: ['Thank you for coming in yesterday.', 'Your blood pressure looked fine. See you next year.'],
    attachments: ['Visit summary'],
    visit: checkup,
  }),
  message('ash question', { sent: '2026-09-20T09:30:00Z', from: 'Ash Example', to: ['Example Health Clinic'], topic: 'Refill question', words: ['Can the clinic send the refill to the usual pharmacy?'] }),
  message('ash about follow-up', { sent: '2026-10-09T12:00:00Z', from: 'Jordan Placeholder, MD', to: ['Ash Example'], topic: 'Follow-up notes', words: ['Notes from the follow-up are attached.'], visit: followUp }),
];

const { root, at, imports } = machineWith(PEOPLE, SOURCES, '0.9.14');
at(10 * DAY, 'profiles', 'add', 'demo');
at(10 * DAY, 'init', root);
for (const p of Object.values(PEOPLE)) at(10 * DAY, 'people', 'add', p.name, '--birth-date', p.born, ...p.args);
imports(SOURCES.ashChart, 8 * DAY, RECORDS);
const index = () => JSON.parse(readFileSync(join(root, PEOPLE.ash.name, 'index.json'), 'utf8'));
const marked = index().records.find((r) => r.kind === 'encounter' && r.date?.startsWith('2026-10-08'));
if (!marked) throw new Error('no follow-up visit to mark private');
at(7 * DAY, 'private', 'mark', marked.id);
at(7 * DAY, 'views', 'write', '--all');

const household = JSON.parse(readFileSync(join(root, 'household.json'), 'utf8'));
const keep = [
  'household.json',
  join('views', 'views.json'),
  ...household.people.flatMap((person) => [
    ...['index.json', 'text.json', 'marks.json'].filter((f) => existsSync(join(root, person.folder, f))).map((f) => join(person.folder, f)),
    ...readdirSync(join(root, 'views', person.id))
      .filter((f) => APP_VIEW.test(f))
      .map((f) => join('views', person.id, f)),
  ]),
];
for (const file of keep) {
  mkdirSync(join(OUT, dirname(file)), { recursive: true });
  cpSync(join(root, file), join(OUT, file));
}
console.log(`wrote ${keep.length} files under test/fixtures/messages/`);
holdsOnly('messages', keep);
