// What a signed-in account sees, by views.json's `viewers` (medrec 0.9.21).
import { afterEach, describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { leavesPrivate, parseViewers, seesEverything, seesOf, setSees } from '../src/model/viewer';
import { cardFiles, folderOf } from './helpers';

const account = (email: string) => ({ provider: 'google', email });

describe('viewers', () => {
  afterEach(() => setSees('private-rules'));

  it('read each person’s sees and Google accounts; anything else sees by the rules', () => {
    const v = parseViewers({ p_a: { sees: 'everything', accounts: [account(' Ash@Example.com '), { provider: 'apple', email: 'x@example.com' }] }, p_b: { sees: 'all' }, p_c: 'everything' });
    expect([...v]).toEqual([
      ['p_a', { sees: 'everything', emails: ['ash@example.com'] }],
      ['p_b', { sees: 'private-rules', emails: [] }],
    ]);
    expect([parseViewers(undefined).size, parseViewers([]).size, parseViewers('x').size]).toEqual([0, 0, 0]);
  });

  it('match an account by email whatever its case, and give everything only to an account of a person who sees it', () => {
    const v = parseViewers({ p_a: { sees: 'everything', accounts: [account('ash@example.com')] }, p_b: { sees: 'private-rules', accounts: [account('bea@example.com')] } });
    expect([seesOf(v, 'ASH@example.com'), seesOf(v, 'bea@example.com'), seesOf(v, 'cy@example.com'), seesOf(v, undefined), seesOf(new Map(), 'ash@example.com')]).toEqual(['everything', 'private-rules', 'private-rules', 'private-rules', 'private-rules']);
  });

  it('give an account two people list everything only when both see everything', () => {
    const both = (sees: string) => parseViewers({ p_a: { sees: 'everything', accounts: [account('one@example.com')] }, p_b: { sees, accounts: [account('one@example.com')] } });
    expect([seesOf(both('everything'), 'one@example.com'), seesOf(both('private-rules'), 'one@example.com')]).toEqual(['everything', 'private-rules']);
  });

  it('leave private items off everyone’s view only for someone who does not see everything', () => {
    expect([seesEverything(), leavesPrivate(undefined), leavesPrivate('p_a')]).toEqual([false, true, false]);
    setSees('everything');
    expect([seesEverything(), leavesPrivate(undefined), leavesPrivate('p_a')]).toEqual([true, false, false]);
  });
});

describe('a folder read for an account', () => {
  afterEach(() => setSees('private-rules'));

  const opened = async (signedIn: string | undefined) => {
    const files = cardFiles();
    const views = JSON.parse(files['views/views.json']!);
    const ash = Object.keys(views.people)[0]!;
    views.viewers = { [ash]: { sees: 'everything', accounts: [account('ash@example.com')] } };
    const store = new Store(folderOf({ ...files, 'views/views.json': JSON.stringify(views) }));
    store.account = signedIn;
    await store.load();
    return [store.sees, seesEverything()];
  };

  it('sees everything when the account is that of a person who does, and by the rules otherwise', async () => {
    expect(await opened('Ash@example.com')).toEqual(['everything', true]);
    expect(await opened('other@example.com')).toEqual(['private-rules', false]);
    expect(await opened(undefined)).toEqual(['private-rules', false]);
  });
});
