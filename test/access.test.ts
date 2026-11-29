// Who may open the records folder, from Drive's answer (test/fixtures/drive/folder-access.json, invented).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Drive } from '../src/drive';
import { accessView, addedSince, roleOf, shareSteps } from '../src/model/access';
import { parseRoute, href } from '../src/ui/router';

const ANSWER = readFileSync(new URL('./fixtures/drive/folder-access.json', import.meta.url), 'utf8');

/** Drive answering the folder's access, and the request it got. */
async function read(answer = ANSWER) {
  const asked: string[] = [];
  const drive = new Drive(
    () => 'token',
    async (url) => (asked.push(String(url)), new Response(answer, { status: 200, headers: { 'content-type': 'application/json' } })),
  );
  return { access: await drive.access('1AbCdEfGhIjKlMnOp'), asked };
}

describe('people with access', () => {
  it('reads the folder once, asking for its owners, what this account may do and its permissions', async () => {
    const { access, asked } = await read();
    expect(asked).toHaveLength(1);
    const url = new URL(asked[0]!);
    expect(url.pathname).toBe('/drive/v3/files/1AbCdEfGhIjKlMnOp');
    expect(url.searchParams.get('fields')).toContain('permissions(id,type,role,emailAddress,displayName,domain,deleted)');
    expect(access).toMatchObject({ canShare: true, canAdd: true, owners: [{ name: 'Robin Example', email: 'robin@example.com' }] });
  });

  it('lists the owner first, then Editors, then the rest, and leaves out deleted accounts', async () => {
    const v = accessView((await read()).access, 'robin@example.com')!;
    expect(v.rows.map((r) => [r.name, r.role, r.me, r.group])).toEqual([
      ['Robin Example', 'Owner', true, false],
      ['Jamie Sample', 'Editor', false, false],
      ['Example Family', 'Commenter', false, true],
      ['Sam Example', 'Viewer', false, false],
    ]);
  });

  it('says what general access lets in: anyone with the link, or anyone at a domain', async () => {
    expect(accessView((await read()).access, undefined)!.general).toEqual([
      { anyone: true, role: 'Viewer' },
      { anyone: false, domain: 'example.com', role: 'Viewer' },
    ]);
  });

  it('shows no one to an account Drive gives no permissions to', async () => {
    const answer = JSON.parse(ANSWER) as Record<string, unknown>;
    delete answer.permissions;
    answer.capabilities = { canShare: false, canAddChildren: false };
    const { access } = await read(JSON.stringify(answer));
    expect(access.permissions).toBeUndefined();
    expect(accessView(access, 'sam@example.com')).toBeUndefined();
  });

  it('tells who is new since the invitation began', async () => {
    const v = accessView((await read()).access, 'robin@example.com')!;
    const before = new Set(['01234567890123456789', '11234567890123456789', '31234567890123456789']);
    expect(addedSince(before, v).map((r) => r.name)).toEqual(['Jamie Sample']);
  });

  it('names Drive’s roles in the app’s words', () => {
    expect(['owner', 'organizer', 'fileOrganizer', 'writer', 'commenter', 'reader'].map(roleOf)).toEqual(['Owner', 'Editor', 'Editor', 'Editor', 'Commenter', 'Viewer']);
  });
});

describe('the steps on Google’s page', () => {
  it('name the role chosen, and ask a Viewer’s downloading to stay on', () => {
    const viewer = shareSteps('viewer', 'robin@example.com');
    expect(viewer[0]).toBe('Open the folder as robin@example.com, and choose Share.');
    expect(viewer).toContain('Choose Viewer.');
    expect(viewer.some((s) => s.includes('leave downloading on'))).toBe(true);
    const editor = shareSteps('editor', 'robin@example.com');
    expect(editor).toContain('Choose Editor.');
    expect(editor.some((s) => s.includes('downloading'))).toBe(false);
  });
});

describe('the routes', () => {
  it('go to and from each page', () => {
    for (const r of [
      { name: 'access' },
      { name: 'invite', step: 'before' },
      { name: 'invite', step: 'role' },
      { name: 'invite', step: 'drive', role: 'editor' },
      { name: 'invite', step: 'done', role: 'viewer' },
      { name: 'remove', id: '11234567890123456789' },
      { name: 'join', folder: '1AbCdEfGhIjKlMnOp' },
    ] as const)
      expect(parseRoute(href(r))).toEqual(r);
    expect(parseRoute('#/access/invite/elsewhere').name).toBe('not_found');
    expect(parseRoute('#/join/short').name).toBe('not_found');
  });
});
