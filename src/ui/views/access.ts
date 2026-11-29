// People with access, and inviting someone: who Drive says can open the
// records folder, and the steps to share it on Google's own page. The app
// adds and removes no one. It reads back what Drive says, and makes the link
// the invited person opens.

import { viewUrl, FOLDER_MIME, type FolderAccess } from '../../drive';
import { accessView, addedSince, canText, permissionOf, roleOf, shareSteps, type AccessRow, type AccessView, type InviteRole } from '../../model/access';
import { called } from '../../model/people';
import type { Person } from '../../model/types';
import { andList } from '../../next/shared';
import { joinLinkFor } from '../../setup-link';
import { button, card, chip, row, type Ctx } from '../components';
import { h } from '../dom';
import { href, type InviteStep, type Route } from '../router';

export interface AccessOpts {
  folder: { id: string; name: string };
  clientId: string | null;
  /** The app's own address, for the link. */
  base: string;
  read: () => Promise<FolderAccess>;
}

/** What Drive said last, and when. */
let last: { at: Date; access: FolderAccess } | undefined;
/** The people Drive listed when an invitation began, so the end can say who is new. */
let before: Set<string> | undefined;
/** Every adult was asked, as ticked in step 1 for this page. */
let asked = false;

const timeText = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const back = (route: Route, text: string) => h('p', null, h('a', { href: href(route) }, `‹ ${text}`));
const go = (route: Route, text: string, primary = false) => h('a', { class: ['button', primary ? 'button-primary' : 'button-outline'], href: href(route) }, text);
const actions = (...xs: (HTMLElement | null)[]) => h('div', { class: 'actions' }, ...xs);
const small = (text: string) => h('p', { class: 'small muted' }, text);
const list = (items: (string | HTMLElement | (string | HTMLElement)[])[], ordered = false) => h(ordered ? 'ol' : 'ul', { class: 'access-list' }, items.map((i) => h('li', null, i)));
/** Drive's own folder page, where Share is. */
const driveLink = (folder: { id: string }, text: string, primary = false) =>
  h('a', { class: ['button', primary ? 'button-primary' : 'button-outline'], href: viewUrl({ id: folder.id, mimeType: FOLDER_MIME }), target: '_blank', rel: 'noopener noreferrer' }, text);
/** A step's words, with the names on Google's page in bold. */
const stepText = (text: string) => text.split(/(Viewer|Editor|Notify people|Restricted|Share)\b/).map((part, i) => (i % 2 ? h('strong', null, part) : part));

/** Reads what Drive says into the page, once the read is back; a failed read says why and offers another. */
function drawn(ctx: Ctx, opts: AccessOpts, fill: (a: FolderAccess, at: Date) => HTMLElement[]): HTMLElement {
  const box = h('div', { class: 'stack' }, h('div', { class: 'loading', role: 'status' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', null, 'Asking Google Drive…')));
  const run = () =>
    void opts.read().then(
      (a) => {
        if (ctx.leaving.aborted) return;
        last = { at: ctx.now(), access: a };
        box.replaceChildren(...fill(a, last.at));
      },
      (e: unknown) => {
        if (ctx.leaving.aborted) return;
        box.replaceChildren(card({}, h('p', { class: 'error-text' }, `Google Drive did not say who has access: ${e instanceof Error ? e.message : 'unknown error'}`), actions(button('Try again', run))));
      },
    );
  run();
  return box;
}

function personRow(r: AccessRow, extra: HTMLElement | null = null, aside: HTMLElement | null = null): HTMLElement {
  const what = r.me ? 'this account' : canText(r.role);
  return row({
    title: r.name,
    meta: [r.email && r.email !== r.name ? r.email : null, r.group ? 'a group' : null, what].filter(Boolean).join(' · '),
    aside: [aside, chip(r.role, r.role === 'Editor' ? 'attention' : 'muted')],
    extra,
  });
}

/** People with access, as Drive says; to an account that may not share the folder, whose it is. */
export function peopleView(ctx: Ctx, opts: AccessOpts): HTMLElement {
  return h(
    'div',
    { class: 'stack narrow access' },
    back({ name: 'settings' }, 'Settings'),
    h('h1', null, 'People with access'),
    drawn(ctx, opts, (a, at) => {
      const v = accessView(a, ctx.user.email);
      if (!v) return [notSharer(a)];
      return [
        card(
          {},
          h('p', null, 'Who Google Drive says can open the records folder.'),
          v.rows.map((r) => personRow(r, r.role === 'Owner' || r.me ? null : actions(go({ name: 'remove', id: r.id }, 'How to remove')))),
          actions(go({ name: 'invite', step: 'before' }, 'Invite someone', true), driveLink(a, 'Open sharing in Drive')),
          small(`This app adds and removes no one: Google’s own page does. Read from Drive at ${timeText(at)}.`),
        ),
        ...generalCards(a, v),
        card({}, small('An assistant connected to the records has its own list of accounts, which is not this one.')),
      ];
    }),
  );
}

/** Drive shows the folder's people only to whoever may share it. */
function notSharer(a: FolderAccess): HTMLElement {
  const owner = a.owners[0];
  const whose = owner ? `The folder belongs to ${[owner.name, owner.email && `(${owner.email})`].filter(Boolean).join(' ')}.` : null;
  if (a.canShare)
    return card({}, h('p', null, 'Google Drive does not list who can open this folder here: it is in a shared drive, whose members are managed in Drive.'), actions(driveLink(a, 'Open the folder in Drive')));
  return card(
    {},
    h('p', null, 'Google does not show this account who else can open the records folder. It shows that to the owner, and to people who may share it.'),
    whose ? h('p', null, whose) : null,
    h('p', null, a.canAdd ? 'This account can change files in it, and cannot share it.' : 'This account can view it and change nothing in it.'),
  );
}

/** General access that lets in more than the people listed. */
function generalCards(a: FolderAccess, v: AccessView): HTMLElement[] {
  return v.general.map((g) =>
    card(
      {},
      h(
        'p',
        null,
        h('strong', { class: 'attention' }, g.anyone ? `Anyone with the link can ${g.role === 'Editor' ? 'edit' : 'view'} this folder.` : `Anyone at ${g.domain ?? 'your organization'} can ${g.role === 'Editor' ? 'edit' : 'view'} this folder.`),
        g.anyone ? ' Google lets anyone who has the folder’s address open every file in it, without signing in.' : ' Google lets everyone with an account there open every file in it.',
      ),
      h('p', null, 'To turn that off: open sharing in Drive, and under General access choose Restricted.'),
      actions(driveLink(a, 'Open sharing in Drive')),
    ),
  );
}

const isAdult = (p: Person, today: string): boolean => {
  if (p.adult !== undefined) return p.adult;
  if (!p.birth_date) return true;
  const [y, md] = [Number(p.birth_date.slice(0, 4)), p.birth_date.slice(4)];
  return `${y + 18}${md}` <= today;
};

function stepHead(n: number, title: string): HTMLElement[] {
  return [h('p', { class: 'small muted' }, `Step ${n} of 3`), h('h1', null, title)];
}

/** Step 1: what they will have, and the adults to ask first. */
function beforeStep(ctx: Ctx, opts: AccessOpts): HTMLElement[] {
  const people = ctx.store.household.people;
  const names = andList(people.map(called));
  const today = ctx.now().toISOString().slice(0, 10);
  const adults = people.filter((p) => isAdult(p, today)).map(called);
  // Who Drive lists now, so the last step can say who is new.
  void opts.read().then(
    (a) => (before = new Set((a.permissions ?? []).map((p) => p.id))),
    () => undefined,
  );
  const go2 = h(
    'a',
    { class: 'button button-primary', href: href({ name: 'invite', step: 'role' }), 'aria-disabled': asked ? 'false' : 'true', on: { click: (ev: Event) => void (asked || ev.preventDefault()) } },
    'Continue',
  );
  const note = small(asked ? 'Nothing has been shared yet.' : 'Tick the box to continue. Nothing has been shared.');
  const box = h('input', {
    type: 'checkbox',
    checked: asked,
    on: {
      change: (ev: Event) => {
        asked = (ev.currentTarget as HTMLInputElement).checked;
        go2.setAttribute('aria-disabled', asked ? 'false' : 'true');
        note.textContent = asked ? 'Nothing has been shared yet.' : 'Tick the box to continue. Nothing has been shared.';
      },
    },
  });
  return [
    back({ name: 'access' }, 'People with access'),
    ...stepHead(1, 'Before you invite someone'),
    card(
      { title: 'What they will have' },
      list([
        [h('strong', null, 'Everything in the folder.'), ` The records, papers, claims and images of ${names || 'everyone in it'}, and whatever is added later. A folder cannot be shared in part.`],
        [h('strong', null, 'Private items too.'), ' The app keeps those off shared screens. It does not lock them: anyone with access can open them, in the app or in Drive.'],
        [h('strong', null, 'Copies.'), ' They can download any file. Taking access away later does not take back what they saved.'],
        [h('strong', null, 'A way in through them.'), ' Their phone and their Google account open the records from now on. Ask them for a screen lock and 2-Step Verification.'],
      ]),
    ),
    card(
      { title: 'Ask first' },
      h('p', null, `Another adult’s records are theirs to share.${adults.length ? ` The adults here are ${andList(adults)}.` : ''}`),
      h('label', { class: 'check' }, box, h('span', null, 'I have asked every adult whose records are in this folder.')),
    ),
    actions(go2),
    note,
  ];
}

const ROLES: [InviteRole, string, string, string[]][] = [
  ['viewer', 'Viewer', 'For most people', ['Sees and downloads every file.', 'Changes, adds and deletes nothing.', 'In this app: everything is shown, and there is no Refresh and no Mark paid.', 'Cannot share the folder with anyone else.']],
  [
    'editor',
    'Editor',
    'For someone who keeps the records with you',
    ['All of the above, and changes, adds and deletes files: the records themselves among them.', 'In this app: can also ask the Mac to refresh, and mark a bill paid.', 'Can share the folder with other people, unless that is switched off in Drive’s sharing settings.'],
  ],
];

/** Step 2: the person who shares it chooses Viewer or Editor. */
function roleStep(route: Extract<Route, { name: 'invite' }>): HTMLElement[] {
  let role: InviteRole = route.role ?? 'viewer';
  const word = (r: InviteRole) => (r === 'editor' ? 'Editor' : 'Viewer');
  const next = h('a', { class: 'button button-primary', href: href({ name: 'invite', step: 'drive', role }) }, `Continue as ${word(role)}`);
  const pick = (ev: Event) => {
    role = (ev.currentTarget as HTMLInputElement).value as InviteRole;
    next.textContent = `Continue as ${word(role)}`;
    next.setAttribute('href', href({ name: 'invite', step: 'drive', role }));
  };
  return [
    back({ name: 'invite', step: 'before' }, 'Before you invite someone'),
    ...stepHead(2, 'You choose what they can do'),
    h(
      'div',
      { class: 'role-choices', role: 'radiogroup', 'aria-label': 'What they can do' },
      ROLES.map(([value, title, who, does]) =>
        h(
          'label',
          { class: ['card', 'role-choice', value === 'editor' ? 'role-editor' : null] },
          h('span', { class: 'role-head' }, h('input', { type: 'radio', name: 'role', value, checked: value === role, on: { change: pick } }), h('span', { class: 'role-name' }, title), chip(who, value === 'editor' ? 'attention' : 'ok')),
          list(does),
        ),
      ),
    ),
    actions(next),
    small('You choose it on Google’s page, next.'),
  ];
}

/** Step 3: the steps on Google's sharing page. */
function driveStep(ctx: Ctx, opts: AccessOpts, route: Extract<Route, { name: 'invite' }>): HTMLElement[] {
  const role = route.role ?? 'viewer';
  return [
    back({ name: 'invite', step: 'role', role }, 'You choose what they can do'),
    ...stepHead(3, 'Share the folder in Drive'),
    card({ title: 'On Google’s page' }, list(shareSteps(role, ctx.user.email).map(stepText), true), actions(driveLink(opts.folder, 'Open the folder in Drive', true))),
    actions(go({ name: 'invite', step: 'done', role }, 'I have shared it')),
    small('The app then reads from Drive who has access.'),
  ];
}

/** After: who Drive lists that it did not before, and the link to send them. */
function doneStep(ctx: Ctx, opts: AccessOpts, route: Extract<Route, { name: 'invite' }>): (HTMLElement | null)[] {
  const link = opts.clientId ? joinLinkFor(opts.clientId, opts.base, opts.folder.id) : null;
  const copy = () =>
    link &&
    navigator.clipboard.writeText(link).then(
      () => ctx.toast('Link copied'),
      () => ctx.toast('Copying did not work. Select the link and copy it.', 'error'),
    );
  const share = () => link && void navigator.share({ title: 'Own Your Health', url: link }).catch(() => undefined);
  const said = h('div', { class: 'stack' });
  const look = () => said.replaceChildren(drawn(ctx, opts, (a, at) => saidNow(a, at)));
  const saidNow = (a: FolderAccess, at: Date): HTMLElement[] => {
    const v = accessView(a, ctx.user.email);
    if (!v) return [notSharer(a)];
    const fresh = before ? addedSince(before, v) : v.rows.filter((r) => r.role !== 'Owner' && !r.me);
    return [
      card(
        {},
        fresh.length ? fresh.map((r) => personRow(r, null, before ? chip('New', 'ok') : null)) : h('p', null, 'Drive lists no one new yet. Google can take a moment: look again.'),
        small(`Read from Drive at ${timeText(at)}. If that is not the address you meant, remove it in Drive now.`),
        actions(button('Look again', look), driveLink(a, 'Open sharing in Drive')),
      ),
    ];
  };
  look();
  return [
    back({ name: 'invite', step: 'drive', ...(route.role ? { role: route.role } : {}) }, 'Share the folder in Drive'),
    h('h1', null, 'What Drive says now'),
    said,
    link
      ? card(
          { title: 'Send them this link' },
          h('p', null, 'It opens the app on their phone with your Google client and this folder filled in. In the app on an iPhone’s Home Screen, they paste it.'),
          h('code', { class: 'wrap setup-link' }, link),
          actions(button('Copy', () => void copy(), { primary: true, icon: 'copy' }), typeof navigator.share === 'function' ? button('Share', share, { icon: 'external' }) : null),
          small('Send it only to them. By itself it opens nothing: Google decides who may open the folder. The folder’s id is in the part of the address that browsers do not send to a server.'),
        )
      : null,
    card({ title: 'To take access away' }, h('p', null, 'People with access, How to remove. It ends what they can open; what they saved stays theirs.')),
  ];
}

export function inviteView(ctx: Ctx, opts: AccessOpts, route: Extract<Route, { name: 'invite' }>): HTMLElement {
  const steps: Record<InviteStep, () => (HTMLElement | null)[]> = {
    before: () => beforeStep(ctx, opts),
    role: () => roleStep(route),
    drive: () => driveStep(ctx, opts, route),
    done: () => doneStep(ctx, opts, route),
  };
  // Choosing and sharing come after every adult was asked; what Drive says after can be looked at again any time.
  const step = (route.step === 'role' || route.step === 'drive') && !asked ? 'before' : route.step;
  return h('div', { class: 'stack narrow access' }, ...steps[step]());
}

/** How to remove one person: on Google's page, and what that does. */
export function removeView(ctx: Ctx, opts: AccessOpts, id: string): HTMLElement {
  const known = last && permissionOf(last.access, id);
  const who = known?.name ?? known?.email ?? 'someone';
  const said = h('div');
  const look = () =>
    said.replaceChildren(
      drawn(ctx, opts, (a, at) => {
        const p = permissionOf(a, id);
        return [small(p ? `Drive lists ${p.email ?? p.name ?? 'them'} as ${roleOf(p.role) === 'Editor' ? 'an Editor' : `a ${roleOf(p.role)}`}, read at ${timeText(at)}.` : `Drive no longer lists them, read at ${timeText(at)}: they can open nothing in the folder.`)];
      }),
    );
  look();
  const as = ctx.user.email ? ` as ${ctx.user.email}` : '';
  return h(
    'div',
    { class: 'stack narrow access' },
    back({ name: 'access' }, 'People with access'),
    h('h1', null, `Remove ${who}`),
    card(
      { title: 'On Google’s page' },
      list([`Open the folder${as}, and choose Share.`, `Beside ${known?.email ?? who}, open the menu and choose Remove access.`, 'Save.'].map(stepText), true),
      actions(driveLink(opts.folder, 'Open sharing in Drive', true), button('Look again', look)),
      said,
    ),
    card(
      { title: 'What that does' },
      list(['They can open nothing in the folder from then on, in the app or in Drive.', 'What they downloaded or copied stays theirs.', 'Someone an Editor added stays, until you remove them too.', 'An assistant they connected has its own list: remove them there as well.']),
    ),
  );
}

/** For Settings: the card that opens People with access. */
export function accessCard(): HTMLElement {
  return card({ title: 'People with access' }, h('p', null, 'Who Google Drive says can open the records folder, and how to invite someone or take access away.'), actions(go({ name: 'access' }, 'People with access')));
}

/** Forgets the invitation's state: a sign-out or another folder starts it again. */
export function forgetInvite(): void {
  last = undefined;
  before = undefined;
  asked = false;
}
