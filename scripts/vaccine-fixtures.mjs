// Writes test/fixtures/vaccines/: the vaccines claims tell of, as medrec 0.9.11
// writes them (scripts/cases.mjs). Run it after scripts/demo-folder.mjs, and
// commit the result.
//
// Robin's records are medrec's own fixture for them (test/fixtures/vaccines/
// medrec/, medrec's tests/fixtures/vaccines at v0.9.11, unmodified): a filed
// vaccine and claims, one for each of the contract's rules, with its invented
// tables in the layouts of CDC's files, which medrec keeps on the scratch
// machine. Its sources (medrec's tests/fixtures/standing/household.json) are
// added to the household, each Robin's, as medrec's own test does.
//
// - claims: as medrec writes them.
// - marked: the household marked the claim of two vaccines private.

import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEMO, writeCase } from './cases.mjs';

const MEDREC = join(dirname(fileURLToPath(import.meta.url)), '..', 'test', 'fixtures', 'vaccines', 'medrec');
const read = (file) => JSON.parse(readFileSync(join(MEDREC, file), 'utf8'));
const household = JSON.parse(readFileSync(join(DEMO, 'household.json'), 'utf8'));
const robin = household.people.find((p) => p.name === 'Robin Example');
const TABLES = [
  ['cvx', 'cvx.txt'],
  ['cpt-cvx', 'cpt.txt'],
];

/** Robin's records and sources are medrec's fixture's, and its tables are on the machine. */
function withFixture(root, home) {
  writeFileSync(join(root, robin.folder, 'index.json'), `${JSON.stringify({ ...read('index.json'), person: robin.id }, null, 1)}\n`);
  const sources = read('household.json').sources.map((s) => ({ ...s, person: robin.id }));
  writeFileSync(join(root, 'household.json'), `${JSON.stringify({ ...household, sources: [...household.sources, ...sources] }, null, 1)}\n`);
  for (const [, file] of TABLES) copyFileSync(join(MEDREC, file), join(home, file));
}

/** Keeps each table, CDC's file being none medrec records, on its SHA-256. */
const tables = (home) => TABLES.map(([table, file]) => ['tables', 'fetch', table, '--file', join(home, file), '--accept', createHash('sha256').update(readFileSync(join(MEDREC, file))).digest('hex')]);
const claim = (name) => `r_${name}`.padEnd(22, 'a');

writeCase('vaccines/claims', tables, withFixture);
writeCase('vaccines/marked', (home) => [...tables(home), ['private', 'mark', claim('twovaccines')]], withFixture);
