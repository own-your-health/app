import { parseCvx } from '../model/cvx';

let table: Promise<Map<string, string>> | null = null;

/**
 * CDC's CVX names from the app's own copy of the table, read once a page
 * load. Without it, a vaccine from a claim is named by its line's words; a
 * read that fails is tried again the next time.
 */
export function cvxTable(): Promise<Map<string, string>> {
  table ??= fetch(`${import.meta.env.BASE_URL}tables/cvx.txt`).then(async (r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return parseCvx(await r.text());
  });
  return table.catch(() => {
    table = null;
    return new Map<string, string>();
  });
}
