// A portal's messages (medrec 0.9.14's `message` kind), as medrec 0.9.14
// writes them (scripts/message-fixtures.mjs): one about a visit, one that
// names none, and one about a visit the household marked private.
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { itemPrivate, recordPrivate } from '../src/model/private';
import { KIND_LABELS } from '../src/model/records';
import { search, searchAll } from '../src/model/search';
import { eventOf, eventPrivate, sharedForm } from '../src/next/event';
import { personEvents } from '../src/next/load';
import { visitTimeline } from '../src/model/visits';
import { sharedIndex } from '../src/model/parts';
import { folderOf, messagesFiles } from './helpers';

const store = new Store(folderOf(messagesFiles()));
await store.load();
const idx = store.index(store.household.people.find((p) => p.name === 'Ash Example')!.id)!;
const TODAY = '2026-11-22';
const events = personEvents(idx, store.household, TODAY);
const message = (topic: string) => idx.records.find((r) => r.kind === 'message' && r.display === topic)!;

describe('a portal’s messages', () => {
  it('are read from a 0.9.14 folder, each a record of kind message with what medrec keeps of it', () => {
    expect(idx.records.filter((r) => r.kind === 'message').map((r) => [r.display, r.date])).toEqual([
      ['Your visit on Sep 3', '2026-09-04'],
      ['Refill question', '2026-09-20'],
      ['Follow-up notes', '2026-10-09'],
    ]);
    expect(message('Your visit on Sep 3').fields).toMatchObject({ from: 'Jordan Placeholder, MD', to: ['Ash Example'], text: ['Thank you for coming in yesterday.', 'Your blood pressure looked fine. See you next year.'], attachments: ['Visit summary'] });
    expect(KIND_LABELS.message).toBe('Message');
  });

  it('are part of the visit they name, and one that names none is in no visit', () => {
    const about = eventOf(events, message('Your visit on Sep 3').id)!;
    expect([about.start, about.visits.map((v) => v.record.id)]).toEqual(['2026-09-03', [message('Your visit on Sep 3').fields.visit]]);
    expect(about.recorded.map((r) => r.display)).toContain('Your visit on Sep 3');
    expect(eventOf(events, message('Refill question').id)).toBeUndefined();
  });

  it('are of the visit they name where the app groups the visits itself too', () => {
    const own = personEvents({ ...idx, events: undefined }, store.household, TODAY);
    expect(eventOf(own, message('Your visit on Sep 3').id)?.recorded.map((r) => r.display)).toContain('Your visit on Sep 3');
    expect(eventOf(own, message('Refill question').id)).toBeUndefined();
    const checkup = visitTimeline(idx, store.household, idx.person, TODAY).visits.find((v) => v.record.id === message('Your visit on Sep 3').fields.visit)!;
    expect(checkup.recorded).toEqual([{ kind: 'message', records: [message('Your visit on Sep 3')] }]);
  });

  it('are private by the visit they name, as private.json says, and stay off a shared screen with it', () => {
    expect([recordPrivate(idx, message('Follow-up notes').id), recordPrivate(idx, message('Your visit on Sep 3').id), recordPrivate(idx, message('Refill question').id)]).toEqual(['household', undefined, undefined]);
    const followUp = eventOf(events, message('Follow-up notes').id)!;
    expect(eventPrivate(followUp, idx)).toBeTruthy();
    const open = eventOf(events, message('Your visit on Sep 3').id)!;
    expect(eventPrivate(open, idx)).toBeUndefined();
    expect(sharedForm(open).recorded.map((r) => r.display)).toContain('Your visit on Sep 3');
  });

  it('are found by their words, on everyone’s search too, but for one private with its visit', () => {
    const shared = (q: string) => searchAll([{ person: idx.person, index: sharedIndex(idx), text: null, leave: (kind, id) => !!itemPrivate(idx, kind, id) }], q).map((x) => x.id);
    expect([shared('blood pressure'), shared('follow-up notes')]).toEqual([[message('Your visit on Sep 3').id], []]);
    expect(search(idx, null, 'follow-up notes').map((x) => x.id)).toEqual([message('Follow-up notes').id]);
  });

  it('are found by their words', () => {
    expect(search(idx, null, 'blood pressure').map((x) => x.id)).toEqual([message('Your visit on Sep 3').id]);
    expect(search(idx, null, 'refill pharmacy').map((x) => x.id)).toEqual([message('Refill question').id]);
  });
});
