// Card charges as medrec 0.9.20 keeps them (scripts/card-fixtures.mjs): one
// that pays Ash's Sep 3 visit, one that pays the Oct 20 visit, one that pays
// the Nov 12 visit the household marked private, and one that Ash's and Bea's
// visits both fit, which pays none.
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { countsAny, parseChangeIndex } from '../src/model/changes';
import { cardPrivate, HELD } from '../src/model/private';
import { householdEvents, sharedEvents } from '../src/next/calendar';
import { cardConflicts, paidToward, visitPayments } from '../src/next/money';
import { cardFiles, folderOf } from './helpers';

const store = new Store(folderOf(cardFiles()));
await store.load();
const TODAY = '2026-11-29';
const person = (name: string) => store.household.people.find((p) => p.name === name)!.id;
const [ASH, BEA] = [person('Ash Example'), person('Bea Example')];
const ash = store.index(ASH)!;
const bea = store.index(BEA)!;
const byDay = (day: string) => ash.bills!.cards.find((c) => c.on === day)!;
const events = householdEvents(store.household, (id) => store.index(id), TODAY);
const visitOn = (who: string, day: string) => events.find((x) => x.person.id === who && x.event.start.startsWith(day))!;

describe('card charges, as medrec 0.9.20 keeps them', () => {
  it('are read with what each paid, and the card’s last four digits', () => {
    expect(ash.bills!.cards.map((c) => [c.on, c.amount?.amount, c.applied.map((a) => [a.amount?.amount, a.by, a.equals]), !!c.conflict, !!c.otherPerson])).toEqual([
      ['2026-09-05', '30.00', [['30.00', 'card', 'share']], false, false],
      ['2026-09-12', '45.00', [], true, true],
      ['2026-10-22', '50.00', [['50.00', 'card', 'share']], false, false],
      ['2026-11-14', '10.00', [['10.00', 'card', 'share']], false, false],
    ]);
    expect(new Set(ash.bills!.cards.map((c) => c.last4))).toEqual(new Set(['4321']));
  });

  it('are private with their visit, held back when another person’s visits fit, and else not', () => {
    expect([cardPrivate(ash, byDay('2026-11-14').card), cardPrivate(ash, byDay('2026-09-12').card), cardPrivate(ash, byDay('2026-09-05').card)]).toEqual(['household', HELD, undefined]);
    expect(cardPrivate(bea, bea.bills!.cards[0]!.card)).toBe(HELD);
  });

  it('are all held back where the private list is older than 0.9.20, which judges none', async () => {
    const files = cardFiles();
    const views = JSON.parse(files['views/views.json']!);
    views.medrec = '0.9.19';
    views.reader = '0.9.19';
    const older = new Store(folderOf({ ...files, 'views/views.json': JSON.stringify(views) }));
    await older.load();
    const idx = older.index(ASH)!;
    expect(idx.privacy?.kind).toBe('known');
    expect(idx.bills!.cards.map((c) => cardPrivate(idx, c.card))).toEqual([HELD, HELD, HELD, HELD]);
  });

  it('pay their visit on its own page, and count toward its claims', () => {
    const checkup = visitOn(ASH, '2026-09-03');
    expect(visitPayments(ash, checkup.event).map((p) => [p.cents, p.card])).toEqual([[3000, { last4: '4321' }]]);
    expect(paidToward(ash, checkup.event.claims.map((c) => c.record.id))).toEqual({ cents: 3000 });
  });

  it('count toward a private visit’s claims as private', () => {
    const cough = visitOn(ASH, '2026-11-12');
    expect(paidToward(ash, cough.event.claims.map((c) => c.record.id))).toEqual({ cents: 1000, private: 'household' });
  });

  it('that pay no visit are worth a call on their person’s own pages, and on no shared screen', () => {
    const mine = events.filter((x) => x.person.id === ASH);
    expect(cardConflicts(ash, mine).map((c) => [c.cents, c.otherPerson, c.events.length, c.private])).toEqual([[4500, true, 0, HELD]]);
    const shared = sharedEvents(store.household, (id) => store.index(id), TODAY).filter((x) => x.person.id === ASH);
    expect(cardConflicts(ash, shared).filter((c) => !c.private)).toEqual([]);
  });
});

describe('changes.json, as medrec 0.9.20 writes it', () => {
  it('has months with open and no counts', () => {
    const raw = JSON.parse(cardFiles()[Object.keys(cardFiles()).find((f) => new RegExp(`^views/${ASH}/changes\\.[0-9a-f]{12}\\.json$`).test(f))!]!);
    const months = parseChangeIndex(raw, ASH);
    expect(months.map((m) => [m.month, m.counts, countsAny(m.open)])).toEqual([['2026-11', undefined, true]]);
  });

  it('skips a month with nothing open, and one without at', () => {
    const months = parseChangeIndex({ schema: 'medrec-changes-index/v1', person: ASH, months: [{ month: '2026-10', open: {} }] }, ASH);
    expect(months.map((m) => [m.month, m.at, countsAny(m.open)])).toEqual([['2026-10', undefined, false]]);
  });
});

describe('countsAny', () => {
  const none = { added: {}, changed: {}, removed: {}, derived: {} };
  it('counts nothing of no counts, of empty ones, or of zeros', () => {
    expect([countsAny(undefined), countsAny(none), countsAny({ ...none, added: { result: 0 } }), countsAny({ ...none, derived: { result_flagged: { result: 0 } } })]).toEqual([false, false, false, false]);
  });
  it('counts something in any part, derived alone too', () => {
    expect([countsAny({ ...none, added: { result: 1 } }), countsAny({ ...none, changed: { condition: 2 } }), countsAny({ ...none, removed: { record: 1 } }), countsAny({ ...none, derived: { now_current: { condition: 1 } } })]).toEqual([true, true, true, true]);
  });
});
