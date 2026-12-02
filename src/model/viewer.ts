// Who is looking (medrec 0.9.21 and later): views.json's `viewers` says, by
// person, what each may see and which accounts are theirs. A person who sees
// `everything` is shown every item on every screen, each private one with its
// tag, with nothing left off, cut or counted apart. Anyone else, an account
// that is no person's, and the sample see by today's private rules: private
// items show only on their person's own pages.

import { isObject } from './parse';

export type Sees = 'everything' | 'private-rules';

/** What views.json says of one viewer. */
export interface Viewer {
  sees: Sees;
  /** Their Google accounts' emails, lower case. */
  emails: string[];
}

/** views.json's `viewers`, by person id; empty where it is absent or does not read. A value this app does not know sees by the rules. */
export function parseViewers(raw: unknown): Map<string, Viewer> {
  if (!isObject(raw)) return new Map();
  return new Map(
    Object.entries(raw).flatMap(([id, v]): [string, Viewer][] => {
      if (!isObject(v)) return [];
      const emails = (Array.isArray(v.accounts) ? v.accounts : []).flatMap((a) => (isObject(a) && a.provider === 'google' && typeof a.email === 'string' && a.email.trim() ? [a.email.trim().toLowerCase()] : []));
      return [[id, { sees: v.sees === 'everything' ? 'everything' : 'private-rules', emails }]];
    }),
  );
}

/** What a signed-in account sees: everything only when every person it is an account of sees everything, and it is somebody's. */
export function seesOf(viewers: ReadonlyMap<string, Viewer>, account: string | undefined): Sees {
  const email = account?.trim().toLowerCase();
  if (!email) return 'private-rules';
  const theirs = [...viewers.values()].filter((v) => v.emails.includes(email));
  return theirs.length && theirs.every((v) => v.sees === 'everything') ? 'everything' : 'private-rules';
}

let current: Sees = 'private-rules';

/** Whether whoever is looking sees everything: what every shared screen asks before leaving an item off. Set as the folder is read. */
export const seesEverything = (): boolean => current === 'everything';

export const setSees = (sees: Sees): void => {
  current = sees;
};

/** Whether a screen leaves private items off: everyone's view (no person chosen), for anyone who does not see everything. */
export const leavesPrivate = (who: string | undefined): boolean => !who && !seesEverything();
