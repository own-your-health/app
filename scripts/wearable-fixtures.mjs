// Writes test/fixtures/wearables-0923/: two people's household, indexes and
// the views the app reads, with a watch's data (wearables.json), as medrec
// 0.9.23 writes them of the invented records below. No field of them is set
// here.
//
//   MEDREC=<medrec 0.9.23> node scripts/wearable-fixtures.mjs
//
// Ash's watch, through googlehealth, serves 37 days, Oct 13 to Nov 18, 2026:
// - each night's sleep, with its stages, and a nap on Nov 8 beside that
//   night's sleep;
// - each day's resting heart rate, heart-rate variability, blood oxygen
//   (with its lower and upper bound) and steps;
// - weight every fourth day, twice on Nov 14 (morning and evening);
// - two walks, and active zone minutes, which Trends lists by name.
// Ash's chart serves one cholesterol result, so a test can tell that the
// watch's data stays off everything but Trends. Bea's chart serves one result
// and Bea has no watch: her wearables.json is empty.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { holdsOnly } from './cases.mjs';
import { APP_VIEW } from './medrec.mjs';
import { machineWith } from './providers.mjs';
import { result, rid } from './sample/fhir.mjs';

const CASE = 'wearables-0923';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', CASE);
const DAY = 24 * 60 * 60;

const PEOPLE = { ash: { name: 'Ash Example', born: '1980-02-14', args: ['--adult'] }, bea: { name: 'Bea Example', born: '1982-07-21', args: ['--adult'] } };
const HEALTH = { id: 'example-health', name: 'Example Health', fhir_base: 'https://fhir.example.org/r4', vendor: 'epic' };
const WATCH = { id: 'google-health', name: 'Google Health', fhir_base: 'https://health.googleapis.com/v4', vendor: 'google' };
const SOURCES = {
  ashChart: { cli: 'mychart', version: '0.7.1', person: 'ash', login: 'ash', org: HEALTH, patient: rid('pat', 'ash chart'), relationship: 'self' },
  ashWatch: { cli: 'googlehealth', version: '0.1.0', person: 'ash', login: 'ash', org: WATCH, patient: rid('pat', 'ash watch'), relationship: 'self', method: 'device-api' },
  beaChart: { cli: 'mychart', version: '0.7.1', person: 'bea', login: 'bea', org: HEALTH, patient: rid('pat', 'bea chart'), relationship: 'self' },
};

// googlehealth's Observations, in the shape its export gives them.
const GH = 'https://github.com/own-your-health/googlehealth-cli/fhir';
const LOINC = 'http://loinc.org';
const UCUM = 'http://unitsofmeasure.org';
const CATEGORY = 'http://terminology.hl7.org/CodeSystem/observation-category';
const code = (system, c, display, text) => ({ coding: [{ system, code: c, display }], text });
const quantity = (value, unit, ucum = unit) => ({ value, unit, system: UCUM, code: ucum });
const part = (system, c, display, text, value, unit) => ({ code: code(system, c, display, text), valueQuantity: quantity(value, unit) });

function observation(id, type, day, tag, category, body) {
  return {
    resourceType: 'Observation',
    id,
    meta: { lastUpdated: `${day}T12:00:00Z`, tag: [{ system: `${GH}/tag`, code: tag }] },
    extension: [
      { url: `${GH}/data-type`, valueString: type },
      { url: `${GH}/civil-date`, valueDate: day },
    ],
    status: 'final',
    category: [{ coding: [{ system: CATEGORY, code: category, display: category === 'activity' ? 'Activity' : 'Vital Signs' }] }],
    ...body,
  };
}
const daily = (type, day, category, body) => observation(`gh-${type}-${day}`, type, day, 'wearable-daily', category, { effectiveDateTime: day, ...body });

/** Day `i` of the 37, as YYYY-MM-DD. */
const dayOf = (i) => new Date(Date.UTC(2026, 9, 13 + i)).toISOString().slice(0, 10);
const DAYS = 37;
const days = [...Array(DAYS).keys()];
/** A steady number that moves from day to day without a pattern a reader would read into. */
const wobble = (i, spread, step) => ((i * step) % spread) - Math.floor(spread / 2);

const sleepOf = (i) => {
  const day = dayOf(i);
  const night = dayOf(i - 1);
  const asleep = 400 + wobble(i, 61, 17);
  const deep = 70 + wobble(i, 21, 5);
  const rem = 90 + wobble(i, 25, 7);
  return observation(`gh-sleep-${day}`, 'sleep', day, 'wearable-session', 'activity', {
    code: code(LOINC, '93832-4', 'Sleep duration', 'Sleep'),
    effectivePeriod: { start: `${night}T23:${String(10 + (i % 40)).padStart(2, '0')}:00-05:00`, end: `${day}T06:${String(30 + (i % 25)).padStart(2, '0')}:00-05:00` },
    valueQuantity: quantity(asleep, 'min'),
    note: [{ text: 'Main sleep' }],
    component: [
      part(LOINC, '93828-2', 'Nighttime awakening duration', 'Awake', 40, 'min'),
      part(LOINC, '93830-8', 'Light sleep duration', 'Light sleep', asleep - deep - rem, 'min'),
      part(LOINC, '93831-6', 'Deep sleep duration', 'Deep sleep', deep, 'min'),
      part(LOINC, '93829-0', 'REM sleep duration', 'REM sleep', rem, 'min'),
    ],
  });
};

const NAP_DAY = '2026-11-08';
const nap = observation(`gh-sleep-nap-${NAP_DAY}`, 'sleep', NAP_DAY, 'wearable-session', 'activity', {
  code: code(LOINC, '93832-4', 'Sleep duration', 'Sleep'),
  effectivePeriod: { start: `${NAP_DAY}T14:00:00-05:00`, end: `${NAP_DAY}T14:35:00-05:00` },
  valueQuantity: quantity(30, 'min'),
  note: [{ text: 'Nap' }],
});

const walk = (day, minutes, steps) =>
  observation(`gh-exercise-${day}`, 'exercise', day, 'wearable-session', 'activity', {
    code: code(LOINC, '55411-3', 'Exercise duration', 'Walking'),
    effectivePeriod: { start: `${day}T17:00:00-05:00`, end: `${day}T17:${String(minutes + 5).padStart(2, '0')}:00-05:00` },
    valueQuantity: quantity(minutes, 'min'),
    device: { display: 'Example Band 1' },
    component: [part(LOINC, '55423-8', 'Number of steps in unspecified time Pedometer', 'Steps', steps, 'steps')],
  });

const weighing = (day, time, kg) =>
  observation(`gh-weight-${day}-${time.replace(':', '')}`, 'weight', day, 'wearable-daily', 'vital-signs', {
    code: code(LOINC, '29463-7', 'Body weight', 'Weight'),
    effectiveDateTime: `${day}T${time}:00-05:00`,
    valueQuantity: quantity(kg, 'kg'),
  });

const WATCH_DATA = [
  ...days.map(sleepOf),
  nap,
  ...days.map((i) => daily('daily-resting-heart-rate', dayOf(i), 'vital-signs', { code: code(LOINC, '40443-4', 'Heart rate --resting', 'Resting heart rate'), valueQuantity: quantity(60 + wobble(i, 7, 3), '/min') })),
  ...days.map((i) =>
    daily('daily-heart-rate-variability', dayOf(i), 'vital-signs', {
      code: code(`${GH}/code`, 'hrv-rmssd', 'Heart rate variability (RMSSD) during sleep', 'Heart rate variability (RMSSD) during sleep'),
      valueQuantity: quantity(42 + wobble(i, 11, 4) + 0.5, 'ms'),
    }),
  ),
  ...days.map((i) => {
    const spo2 = 96 + wobble(i, 3, 1);
    return daily('daily-oxygen-saturation', dayOf(i), 'vital-signs', {
      code: { coding: [{ system: LOINC, code: '59408-5', display: 'Oxygen saturation in Arterial blood by Pulse oximetry' }, { system: LOINC, code: '2708-6', display: 'Oxygen saturation in Arterial blood' }], text: 'Blood oxygen (SpO2) during sleep' },
      valueQuantity: quantity(spo2, '%'),
      component: [part(`${GH}/code`, 'lower-bound', 'Lower bound', 'Lower bound', spo2 - 2, '%'), part(`${GH}/code`, 'upper-bound', 'Upper bound', 'Upper bound', spo2 + 2, '%')],
    });
  }),
  ...days.map((i) => daily('steps', dayOf(i), 'activity', { code: code(LOINC, '41950-7', 'Number of steps in 24 hour Measured', 'Steps'), valueQuantity: quantity(8000 + wobble(i, 4001, 1379), 'steps', '{steps}') })),
  ...days.filter((i) => i % 4 === 0).map((i) => weighing(dayOf(i), '07:00', 72 - i * 0.05)),
  weighing('2026-11-14', '19:30', 71.4),
  walk('2026-10-20', 35, 4000),
  walk('2026-11-10', 45, 5200),
  ...days
    .filter((i) => i % 3 === 0)
    .map((i) => daily('active-zone-minutes', dayOf(i), 'activity', { code: code(`${GH}/code`, 'active-zone-minutes-daily', 'Active zone minutes, daily total', 'Active zone minutes, daily total'), valueQuantity: quantity(20 + (i % 4) * 5, 'min') })),
];

const ASH_LAB = [result('ash lipids', '2026-11-03', ['2093-3', 'Cholesterol, total', 182, 'mg/dL', '<200'])];
const BEA_LAB = [result('bea lipids', '2026-10-28', ['2093-3', 'Cholesterol, total', 171, 'mg/dL', '<200'])];

const { root, at, imports } = machineWith(PEOPLE, SOURCES, '0.9.23');
at(12 * DAY, 'profiles', 'add', 'demo');
at(12 * DAY, 'init', root);
for (const p of Object.values(PEOPLE)) at(12 * DAY, 'people', 'add', p.name, '--birth-date', p.born, ...p.args);
imports(SOURCES.ashChart, 8 * DAY, ASH_LAB);
imports(SOURCES.beaChart, 8 * DAY, BEA_LAB);
imports(SOURCES.ashWatch, 3 * DAY, WATCH_DATA);
at(3 * DAY, 'views', 'write', '--all');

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
