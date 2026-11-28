// Checks that public/tables/cvx.txt, CDC's CVX codes the app names a vaccine
// from a claim by, is the file the sample's medrec release records: its size,
// SHA-256 and rows. medrec reads of it only each code and whether it is a
// vaccine, so the folder names none; the app carries the same file. When
// medrec records another, download it from the address this prints, check it
// against the SHA-256, and put it in place unchanged (.gitattributes keeps its
// line ends).

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recordedTables } from './medrec.mjs';

const FILE = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'tables', 'cvx.txt');
const bytes = readFileSync(FILE);
const cvx = recordedTables().find((t) => t.id === 'cvx');
if (!cvx) throw new Error('medrec records no cvx table');
const here = {
  bytes: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
  rows: bytes.toString('utf8').split(/\r?\n/).filter((row) => row.trim()).length,
};
const wrong = ['bytes', 'sha256', 'rows'].filter((k) => here[k] !== cvx[k]);
if (wrong.length) {
  console.error(`public/tables/cvx.txt is not the file medrec records (${wrong.map((k) => `${k} ${here[k]}, not ${cvx[k]}`).join('; ')}).`);
  console.error(`Download ${cvx.url}, check that its SHA-256 is ${cvx.sha256}, and put it in place unchanged.`);
  process.exit(1);
}
console.log(`public/tables/cvx.txt is medrec's cvx table of ${cvx.version}: ${cvx.rows} rows, SHA-256 ${cvx.sha256}.`);
