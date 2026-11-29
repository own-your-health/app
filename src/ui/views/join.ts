// The invited person's side: the page an invitation link opens before they
// sign in, and the one after, which says whose records these are and what
// they may do with them.

import { card, button } from '../components';
import { h } from '../dom';

const list = (items: (string | HTMLElement | (string | HTMLElement)[])[]) => h('ul', { class: 'access-list' }, items.map((i) => h('li', null, i)));

/** Before signing in: what the link is, and what Google will say. */
export function joinView(onContinue: () => void): HTMLElement {
  return h(
    'div',
    { class: 'stack narrow' },
    h('h1', null, 'You are invited to a household’s health records'),
    card(
      { title: 'Before you sign in' },
      h('p', null, 'Someone shared a folder of health records with your Google account, and sent you this link. If you did not expect it, close this page.'),
      list(['Sign in with the account they shared it with.', 'This app runs in your browser. It has no server, and what you open goes nowhere but to this device.']),
    ),
    card(
      { title: 'What Google will say' },
      list([
        [h('strong', null, 'That it has not verified this app.'), ' The household runs its own copy of the sign-in, which Google does not review. Go on only if you know who sent you this link.'],
        [h('strong', null, 'That it wants to see your Drive files.'), ' Google has no smaller permission that can open a folder shared with you. The app opens this folder and no other.'],
        [h('strong', null, 'That it wants to create files of its own.'), ' It uses that only to ask the household’s Mac for something, which a Viewer cannot.'],
      ]),
    ),
    h('div', { class: 'actions' }, button('Continue to sign in', onContinue, { primary: true })),
    h('p', { class: 'small muted' }, 'To leave at any time: remove the app at myaccount.google.com/connections.'),
  );
}

export interface Joined {
  /** What the screens call each person in the folder. */
  names: string[];
  folder: string;
  owner?: { name?: string; email?: string };
  account?: string;
  editor: boolean;
}

const andList = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** Signed in, with the folder open: whose records these are, and what to keep in mind. */
export function joinedView(j: Joined, onOpen: () => void): HTMLElement {
  const owner = j.owner ? [j.owner.name, j.owner.email && `(${j.owner.email})`].filter(Boolean).join(' ') : undefined;
  const role = j.editor ? 'an Editor' : 'a Viewer';
  return h(
    'div',
    { class: 'stack narrow' },
    // Focused when drawn, so a screen reader starts at whose records these are.
    h('h1', { tabindex: '-1' }, j.names.length ? `These are the records of ${andList(j.names)}` : 'These are a household’s records'),
    card(
      {},
      h(
        'dl',
        { class: 'kv' },
        [['Folder', j.folder], ['Shared by', owner], ['You are', [j.account, role].filter(Boolean).join(', ')]].flatMap(([k, v]) => (v ? [h('div', { class: 'kv-row' }, h('dt', null, k), h('dd', null, v))] : [])),
      ),
      list([
        j.editor
          ? 'You can see everything in it, ask the Mac to refresh and mark a bill paid. Drive also lets you change and delete its files: leave those to medrec.'
          : 'You can see everything in it. You can change nothing, and the app has no buttons that do.',
        'Some items are marked private. They are kept off shared screens: please leave them so.',
        'These are other people’s records. Keep a screen lock on this device, and 2-Step Verification on your account.',
        'Whoever shared it can take it back at any time.',
      ]),
    ),
    card({ title: 'To leave' }, h('p', null, `Remove the app at myaccount.google.com/connections, and ask ${j.owner?.name ?? 'whoever shared it'} to remove your access in Drive.`)),
    h('div', { class: 'actions' }, button('Open the records', onOpen, { primary: true })),
  );
}
