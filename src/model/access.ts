// Who may open the records folder, as Drive says (src/drive.ts `access`),
// in the words the People with access page uses. The app adds and removes no
// one: Google's own sharing page does, and this reads back what it did.
import type { FolderAccess, Permission } from '../drive';

export type Role = 'Owner' | 'Editor' | 'Commenter' | 'Viewer';
export type InviteRole = 'viewer' | 'editor';

/** Drive's role in the app's word: an organizer or file organizer of a shared drive can change files, as an Editor. */
export function roleOf(role: string): Role {
  if (role === 'owner') return 'Owner';
  if (role === 'writer' || role === 'organizer' || role === 'fileOrganizer') return 'Editor';
  if (role === 'commenter') return 'Commenter';
  return 'Viewer';
}

/** What a role may do with the folder, in a few words. */
export function canText(role: Role): string {
  switch (role) {
    case 'Owner':
      return 'owns the folder';
    case 'Editor':
      return 'can also change and delete files, and share them';
    case 'Commenter':
      return 'can see, comment on and download everything';
    case 'Viewer':
      return 'can see and download everything';
  }
}

export interface AccessRow {
  id: string;
  /** A person's or a group's name, else their address. */
  name: string;
  email?: string;
  role: Role;
  group: boolean;
  /** This is the signed-in account. */
  me: boolean;
}

export interface AccessView {
  /** People and groups, the owner first, then Editors, then the rest, by name. */
  rows: AccessRow[];
  /** Anyone with the link, or anyone at a domain: what the folder's general access lets in. */
  general: { anyone: boolean; domain?: string; role: Role }[];
}

const ORDER: Record<Role, number> = { Owner: 0, Editor: 1, Commenter: 2, Viewer: 3 };

/** What Drive's permissions say, for the page; undefined where Drive does not show them to this account. */
export function accessView(a: FolderAccess, account: string | undefined): AccessView | undefined {
  if (!a.permissions) return undefined;
  const people = a.permissions.filter((p) => (p.type === 'user' || p.type === 'group') && !p.deleted);
  const rows = people
    .map((p) => ({ id: p.id, name: p.name ?? p.email ?? 'Someone Drive does not name', ...(p.email ? { email: p.email } : {}), role: roleOf(p.role), group: p.type === 'group', me: !!account && p.email?.toLowerCase() === account.toLowerCase() }))
    .sort((x, y) => ORDER[x.role] - ORDER[y.role] || x.name.localeCompare(y.name));
  const general = a.permissions.flatMap((p) => (p.type === 'anyone' ? [{ anyone: true, role: roleOf(p.role) }] : p.type === 'domain' ? [{ anyone: false, ...(p.domain ? { domain: p.domain } : {}), role: roleOf(p.role) }] : []));
  return { rows, general };
}

/** The people and groups Drive lists now that it did not list before. */
export function addedSince(before: ReadonlySet<string>, now: AccessView): AccessRow[] {
  return now.rows.filter((r) => r.role !== 'Owner' && !before.has(r.id));
}

/** The permission a row stands for, by its id. */
export function permissionOf(a: FolderAccess, id: string): Permission | undefined {
  return a.permissions?.find((p) => p.id === id);
}

/** The steps on Google's page, for the role chosen, as the account that may share it. */
export function shareSteps(role: InviteRole, account: string | undefined): string[] {
  const as = account ? ` as ${account}` : '';
  const word = role === 'editor' ? 'Editor' : 'Viewer';
  return [
    `Open the folder${as}, and choose Share.`,
    'Type their Google address. Check every letter: whoever holds that address gets the records.',
    `Choose ${word}.`,
    'Untick Notify people, unless you want Google to email them. That email names the folder. Send them the link from this app instead, next.',
    'Leave General access on Restricted.',
    ...(role === 'viewer' ? ['In Drive’s sharing settings, leave downloading on for viewers: the app cannot show them the records without it.'] : []),
  ];
}
