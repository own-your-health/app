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
/**
 * An invitation was begun with Invite someone in this page load. Step 1
 * reached any other way (a reload, a sign-in renewal, a typed address) may
 * come after sharing, so it takes no start, and the last step says it
 * cannot tell who is new.
 */
let started = false;
/** Viewer or Editor, as chosen in step 2, so a redraw keeps it. */
let chosen: InviteRole | undefined;

const timeText = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const back = (route: Route, text: string) => h('p', null, h('a', { href: href(route) }, `‹ ${text}`));
const go = (route: Route, text: string, primary = false, attrs: Record<string, unknown> = {}) => h('a', { class: ['button', primary ? 'button-primary' : 'button-outline'], href: href(route), ...attrs }, text);
const actions = (...xs: (HTMLElement | null)[]) => h('div', { class: 'actions' }, ...xs);
const small = (text: string) => h('p', { class: 'small muted' }, text);
const list = (items: (string | HTMLElement | (string | HTMLElement)[])[], ordered = false) => h(ordered ? 'ol' : 'ul', { class: 'access-list' }, items.map((i) => h('li', null, i)));
/** Drive's own folder page, where Share is. */
const driveLink = (folder: { id: string }, text: string, primary = false) =>
  h('a', { class: ['button', primary ? 'button-primary' : 'button-outline'], href: viewUrl({ id: folder.id, mimeType: FOLDER_MIME }), target: '_blank', rel: 'noopener noreferrer' }, text);
/** A step's words, with the names on Google's page in bold. */
const stepText = (text: string) => text.split(/(Viewer|Editor|Notify people|Restricted|Share)\b/).map((part, i) => (i % 2 ? h('strong', null, part) : part));

interface Said {
  els: HTMLElement[];
  /** The answer in a sentence, for a screen reader. */
  say?: string;
}

/**
 * Reads what Drive says into `box`, once the read is back; a failed read says
 * why and offers another. `status` stays on the page across reads, so each
 * answer is announced, and focus inside `box` moves to it rather than to the
 * page when what held it is replaced.
 */
function reading(ctx: Ctx, opts: AccessOpts, fill: (a: FolderAccess, at: Date) => Said): { box: HTMLElement; status: HTMLElement; look: () => void } {
  const box = h('div', { class: 'stack', tabindex: '-1' });
  const status = h('p', { class: 'sr-only', role: 'status' });
  const put = (els: HTMLElement[], say: string) => {
    const held = box.contains(document.activeElement);
    box.replaceChildren(...els);
    status.textContent = say;
    if (held && !box.contains(document.activeElement)) box.focus();
  };
  const look = () => {
    put([h('div', { class: 'loading' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', null, 'Asking Google Drive…'))], 'Asking Google Drive…');
    void opts.read().then(
      (a) => {
        if (ctx.leaving.aborted) return;
        last = { at: ctx.now(), access: a };
        const said = fill(a, last.at);
        put(said.els, said.say ?? '');
      },
      (e: unknown) => {
        if (ctx.leaving.aborted) return;
        const text = `Google Drive did not say who has access: ${e instanceof Error ? e.message : 'unknown error'}`;
        put([card({}, h('p', { class: 'error-text' }, text), actions(button('Try again', look)))], text);
      },
    );
  };
  look();
  return { box, status, look };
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
  const said = reading(ctx, opts, (a, at) => {
    const v = accessView(a, ctx.user.email);
    if (!v) return { els: [notSharer(a)] };
    return {
      els: [
        card(
          {},
          h('p', null, 'Who Google Drive says can open the records folder.'),
          v.rows.map((r) => personRow(r, r.role === 'Owner' || r.me ? null : actions(go({ name: 'remove', id: r.id }, 'How to remove', false, { 'aria-label': `How to remove ${r.name}` })))),
          // Each invitation starts afresh: who Drive lists now is what its last step compares with.
          actions(go({ name: 'invite', step: 'before' }, 'Invite someone', true, { on: { click: startInvite } }), driveLink(a, 'Open sharing in Drive')),
          small(`This app adds and removes no one: Google’s own page does. Read from Drive at ${timeText(at)}.`),
        ),
        ...generalCards(a, v),
        card({}, small('An assistant connected to the records has its own list of accounts, which is not this one.')),
      ],
    };
  });
  return h('div', { class: 'stack narrow access' }, back({ name: 'settings' }, 'Settings'), h('h1', null, 'People with access'), said.status, said.box);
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
  // Who Drive lists when the invitation begins, so the last step can say who
  // is new. Taken once: coming back to this step after sharing keeps it.
  if (!before && started)
    void opts.read().then(
      (a) => void (before ??= new Set((a.permissions ?? []).map((p) => p.id))),
      () => undefined,
    );
  const go2 = h(
    'a',
    { class: 'button button-primary', href: href({ name: 'invite', step: 'role' }), 'aria-disabled': asked ? 'false' : 'true', on: { click: (ev: Event) => void (asked || ev.preventDefault()) } },
    'Continue',
  );
  const unshared = started ? ' Nothing has been shared yet.' : '';
  const noteText = () => (asked ? unshared.trim() : `Tick the box to continue.${unshared}`);
  const note = small(noteText());
  const box = h('input', {
    type: 'checkbox',
    checked: asked,
    on: {
      change: (ev: Event) => {
        asked = (ev.currentTarget as HTMLInputElement).checked;
        go2.setAttribute('aria-disabled', asked ? 'false' : 'true');
        note.textContent = noteText();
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
  let role: InviteRole = route.role ?? chosen ?? 'viewer';
  const word = (r: InviteRole) => (r === 'editor' ? 'Editor' : 'Viewer');
  const next = h('a', { class: 'button button-primary', href: href({ name: 'invite', step: 'drive', role }) }, `Continue as ${word(role)}`);
  const pick = (ev: Event) => {
    role = chosen = (ev.currentTarget as HTMLInputElement).value as InviteRole;
    next.textContent = `Continue as ${word(role)}`;
    next.setAttribute('href', href({ name: 'invite', step: 'drive', role }));
    history.replaceState(null, '', href({ name: 'invite', step: 'role', role }));
  };
  return [
    back({ name: 'invite', step: 'before' }, 'Before you invite someone'),
    ...stepHead(2, 'You choose what they can do'),
    h(
      'div',
      { class: 'role-choices', role: 'radiogroup', 'aria-label': 'What they can do' },
      ROLES.map(([value, title, who, does]) => {
        // The radio is named by the role alone, and described by the rest.
        const id = `role-${value}`;
        const input = h('input', { type: 'radio', name: 'role', value, checked: value === role, 'aria-labelledby': `${id}-name`, 'aria-describedby': `${id}-who ${id}-does`, on: { change: pick } });
        const tag = chip(who, value === 'editor' ? 'attention' : 'ok');
        tag.id = `${id}-who`;
        const what = list(does);
        what.id = `${id}-does`;
        // The whole card chooses, as the label alone would only around its head.
        const choose = (ev: Event) => {
          if (input.checked || (ev.target as Element).closest('label')) return;
          input.checked = true;
          input.dispatchEvent(new Event('change'));
        };
        return h('div', { class: ['card', 'role-choice', value === 'editor' ? 'role-editor' : null], on: { click: choose } }, h('label', { class: 'role-head' }, input, h('span', { class: 'role-name', id: `${id}-name` }, title), tag), what);
      }),
    ),
    actions(next),
    small('You choose it on Google’s page, next.'),
  ];
}

/** Step 3: the steps on Google's sharing page. */
function driveStep(ctx: Ctx, opts: AccessOpts, route: Extract<Route, { name: 'invite' }>): HTMLElement[] {
  const role = route.role ?? chosen ?? 'viewer';
  return [
    back({ name: 'invite', step: 'role', role }, 'You choose what they can do'),
    ...stepHead(3, 'Share the folder in Drive'),
    card({ title: 'On Google’s page' }, list(shareSteps(role, ctx.user.email).map(stepText), true), actions(driveLink(opts.folder, 'Open the folder in Drive', true))),
    actions(go({ name: 'invite', step: 'done', role }, 'I have shared it')),
    small('The app then reads from Drive who has access.'),
  ];
}

/** After: everyone Drive lists, those it did not list before marked New, and the link to send them. */
function doneStep(ctx: Ctx, opts: AccessOpts, route: Extract<Route, { name: 'invite' }>): (HTMLElement | null)[] {
  const link = opts.clientId ? joinLinkFor(opts.clientId, opts.base, opts.folder.id) : null;
  const copy = () =>
    link &&
    navigator.clipboard.writeText(link).then(
      () => ctx.toast('Link copied'),
      () => ctx.toast('Copying did not work. Select the link and copy it.', 'error'),
    );
  const share = () => link && void navigator.share({ title: 'Own Your Health', url: link }).catch(() => undefined);
  const said = reading(ctx, opts, (a, at) => {
    const v = accessView(a, ctx.user.email);
    if (!v) return { els: [notSharer(a)], say: 'Google does not show this account who has access.' };
    // Without what Drive said when the invitation began (a reload loses it),
    // no one is called new: everyone is listed, to check by eye.
    const fresh = before ? new Set(addedSince(before, v).map((r) => r.id)) : undefined;
    const n = fresh?.size ?? 0;
    const count = n === 1 ? 'one person' : `${n} people`;
    const text = !fresh
      ? 'The app cannot tell who is new: what Drive said when you began is gone, as it is after the page reloads. Check that the person you invited is among everyone Drive lists here, with the role you chose.'
      : n
        ? `Drive lists ${count} that it did not when you began, marked New. If that is not the address you meant, remove it in Drive now.`
        : 'Drive lists no one new since you began. Google can take a moment: look again.';
    const open = v.general.map((g) => (g.anyone ? 'Anyone with the link can open this folder.' : `Anyone at ${g.domain ?? 'your organization'} can open this folder.`));
    return {
      els: [...generalCards(a, v), card({}, h('p', null, text), v.rows.map((r) => personRow(r, null, fresh?.has(r.id) ? chip('New', 'ok') : null)), small(`Read from Drive at ${timeText(at)}.`))],
      say: [...open, !fresh ? 'The app cannot tell who is new.' : n ? `Drive lists ${count} new.` : 'Drive lists no one new yet.'].join(' '),
    };
  });
  return [
    back({ name: 'invite', step: 'drive', ...(route.role ? { role: route.role } : {}) }, 'Share the folder in Drive'),
    h('h1', null, 'What Drive says now'),
    said.status,
    said.box,
    actions(button('Look again', said.look), driveLink(opts.folder, 'Open sharing in Drive')),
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
  // Choosing and sharing come after every adult was asked; what Drive says after can be looked at again any time.
  const step = (route.step === 'role' || route.step === 'drive') && !asked ? 'before' : route.step;
  // The address says step 1 too, or its Continue would link to where it already is.
  if (step !== route.step) history.replaceState(null, '', href({ name: 'invite', step: 'before' }));
  const steps: Record<InviteStep, () => (HTMLElement | null)[]> = {
    before: () => beforeStep(ctx, opts),
    role: () => roleStep(route),
    drive: () => driveStep(ctx, opts, route),
    done: () => doneStep(ctx, opts, route),
  };
  return h('div', { class: 'stack narrow access' }, ...steps[step]());
}

/** How to remove one person: on Google's page, what that does, and whether Drive still lists them. */
export function removeView(ctx: Ctx, opts: AccessOpts, id: string): HTMLElement {
  // Named from the last read until this page's own read is back.
  let known = last && permissionOf(last.access, id);
  const as = ctx.user.email ? ` as ${ctx.user.email}` : '';
  const heading = h('h1');
  const steps = h('div');
  const name = () => {
    const who = known?.name ?? known?.email ?? 'someone';
    heading.textContent = `Remove ${who}`;
    steps.replaceChildren(list([`Open the folder${as}, and choose Share.`, `Beside ${known?.email ?? who}, open the menu and choose Remove access.`, 'Save.'].map(stepText), true));
  };
  name();
  const said = reading(ctx, opts, (a, at) => {
    const v = accessView(a, ctx.user.email);
    if (!v) return { els: [notSharer(a)], say: 'Google does not show this account who has access.' };
    const p = permissionOf(a, id);
    const when = `read at ${timeText(at)}`;
    if (p) {
      known = p;
      name();
      const text = `Drive lists ${p.email ?? p.name ?? 'them'} as ${roleOf(p.role) === 'Editor' ? 'an Editor' : `a ${roleOf(p.role)}`}, ${when}.`;
      return { els: [small(text)], say: text };
    }
    if (!known) {
      const text = `Drive lists no one by the id in this page’s address, ${when}. They may have been removed already, or the address is not whole.`;
      return { els: [card({}, h('p', null, text), actions(go({ name: 'access' }, 'People with access')))], say: text };
    }
    // Not listed by name is not yet "can open nothing": a group, or the
    // folder's general access, can still let them in.
    const groups = v.rows.filter((r) => r.group).map((r) => r.name);
    const text = [
      `Drive no longer lists ${known.email ?? known.name ?? 'them'}, ${when}.`,
      groups.length ? `If they are in ${andList(groups)}, they can still open the folder through that group.` : null,
      v.general.length ? 'The folder is also open beyond the people Drive lists: see below.' : null,
      !groups.length && !v.general.length ? 'Drive lists no group and no general access that would let them in.' : null,
    ]
      .filter(Boolean)
      .join(' ');
    return { els: [small(text), ...generalCards(a, v)], say: text };
  });
  return h(
    'div',
    { class: 'stack narrow access' },
    back({ name: 'access' }, 'People with access'),
    heading,
    card({ title: 'On Google’s page' }, steps, actions(driveLink(opts.folder, 'Open sharing in Drive', true), button('Look again', said.look))),
    said.status,
    said.box,
    card(
      { title: 'What that does' },
      list([
        'They can open nothing in the folder from then on, in the app or in Drive, unless a group or the folder’s general access still lets them in.',
        'What they downloaded or copied stays theirs.',
        'Someone an Editor added stays, until you remove them too.',
        'An assistant they connected has its own list: remove them there as well.',
      ]),
    ),
  );
}

/** For Settings: the card that opens People with access. */
export function accessCard(): HTMLElement {
  return card({ title: 'People with access' }, h('p', null, 'Who Google Drive says can open the records folder, and how to invite someone or take access away.'), actions(go({ name: 'access' }, 'People with access')));
}

function clearInvite(): void {
  before = undefined;
  asked = false;
  chosen = undefined;
}

/** A new invitation, from People with access: nothing carried over from the last one. */
function startInvite(): void {
  clearInvite();
  started = true;
}

/** Forgets the invitation's state: a sign-out or another folder starts it again. */
export function forgetInvite(): void {
  last = undefined;
  clearInvite();
  started = false;
}
