// CDC's CVX codes (cvx.txt), for the name of a vaccine only a claim tells of.
// medrec reads of the file only each code and whether it is a vaccine, so the
// folder names no vaccine by its code; the app carries the same file,
// public/tables/cvx.txt, the one medrec 0.9.11 records by its SHA-256.

/** A CVX code as CDC's file has it and as a claim may: `03` and `3` are one. */
export const cvxKey = (code: string): string => code.trim().replace(/^0+(?=\d)/, '');

/**
 * CDC's short description of each CVX code of a vaccine, by its key. A row
 * is a code, its short and full descriptions, a note, a status, whether it
 * is no vaccine and the day it changed, `|` between. One that is no vaccine
 * (an immune globulin, 998 "no vaccine administered", 999 "unknown"), which
 * names no vaccine from a claim, and one that does not read are left out.
 */
export function parseCvx(text: string): Map<string, string> {
  const names = new Map<string, string>();
  for (const row of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const [code, short, , , , nonvaccine] = row.split('|');
    const name = short?.trim();
    if (!code || !/^\s*\d+\s*$/.test(code) || !name || nonvaccine?.trim() !== 'False') continue;
    if (['998', '999'].includes(cvxKey(code))) continue;
    names.set(cvxKey(code), name);
  }
  return names;
}
