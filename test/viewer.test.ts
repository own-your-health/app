// What a signed-in account sees, by views.json's `viewers` (medrec 0.9.21).
import { afterEach, describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { leavesPrivate, parseViewers, seesEverything, seesOf, setSees } from '../src/model/viewer';
import { knownArea } from '../src/model/private';
import { sharedEvents, shown } from '../src/next/calendar';
import { folderOf, viewerFiles } from './helpers';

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

describe('a folder medrec 0.9.21 wrote, read for an account', () => {
  afterEach(() => setSees('private-rules'));

  const opened = async (signedIn: string | undefined) => {
    const store = new Store(folderOf(viewerFiles()));
    store.account = signedIn;
    await store.load();
    return store;
  };

  it('sees everything as Ash, whatever the letters’ case, and by the rules as Bea, as nobody’s account, and signed out', async () => {
    expect([(await opened('ASH@example.com')).sees, seesEverything()]).toEqual(['everything', true]);
    for (const other of ['bea@example.com', 'other@example.com', undefined]) expect([(await opened(other)).sees, seesEverything()], String(other)).toEqual(['private-rules', false]);
  });

  it('gives Ash everyone’s view with Ash’s private visit in it, marked, and Bea the view without it', async () => {
    const shared = async (who: string) => {
      const store = await opened(who);
      const ash = store.household.people.find((p) => p.name === 'Ash Example')!.id;
      return sharedEvents(store.household, (id) => store.index(id), '2026-11-29')
        .filter((x) => x.person.id === ash && x.event.start.startsWith('2026-11-12'))
        .map((x) => [shown([x], undefined, false).events.length, knownArea(x.private)]);
    };
    expect(await shared('ash@example.com')).toEqual([[1, 'household']]);
    expect(await shared('bea@example.com')).toEqual([[0, 'household']]);
  });
});
