import { parseCvx } from '../model/cvx';

/** How long a read of the table may take before it is given up, so a stalled one is tried again. */
export const TABLE_MS = 10_000;

let table: Promise<Map<string, string>> | null = null;

/**
 * CDC's CVX names from the app's own copy of the table, read once a page
 * load. A read that fails, or takes longer than TABLE_MS, is refused, and
 * the next call reads it again.
 */
export function cvxTable(): Promise<Map<string, string>> {
  if (table) return table;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(new Error(`no answer in ${TABLE_MS / 1000} seconds`)), TABLE_MS);
  const read = fetch(`${import.meta.env.BASE_URL}tables/cvx.txt`, { signal: stop.signal })
    .then(async (r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return parseCvx(await r.text());
    })
    .finally(() => clearTimeout(timer));
  table = read;
  read.catch(() => {
    if (table === read) table = null;
  });
  return read;
}
