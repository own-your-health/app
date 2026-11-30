// What Updates says of medrec's words for why something is no longer current
// (medrec 0.9.19's `no_longer_current.why`), and of a changed field's name.
import { describe, expect, it } from 'vitest';
import { countsText } from '../src/next/updates';
import { fieldWord, whyWord } from '../src/next/updatesView';

describe('why something is no longer current', () => {
  it('says each of medrec’s own words', () => {
    expect(['ended_by_date', 'on_hold', 'verification_refuted', 'status_refuted', 'current_not_listed', 'no_standing', 'status_other'].map(whyWord)).toEqual([
      'ended by its date',
      'on hold',
      'ruled out',
      'ruled out',
      'no longer among the current, though its source still says current',
      'medrec made no list of what is current',
      'its source gave another status',
    ]);
  });

  it('says a source’s own status word as its source’s', () => {
    expect(['status_resolved', 'status_remission', 'status_entered-in-error', 'status_on-hold'].map(whyWord)).toEqual(['resolved by its source', 'remission by its source', 'entered in error', 'on hold by its source']);
  });
});

describe('a changed field', () => {
  it('is named without medrec’s prefix for a record’s own fields', () => {
    expect(['fields.interpretation', 'status', 'fields.days_supply'].map(fieldWord)).toEqual(['flag', 'status', 'days’ supply']);
  });
});

describe('a derived count of several kinds', () => {
  it('names records, not the kind medrec counts most often', () => {
    expect(countsText({ added: {}, changed: {}, removed: {}, derived: { no_longer_current: { condition: 1, medication: 2 } } }, 'Ash')).toBe('3 records no longer listed as current for Ash');
  });

  it('names records where the kind is not known, but for what can be of one kind only', () => {
    const of = (derived: Parameters<typeof countsText>[0]['derived']) => countsText({ added: {}, changed: {}, removed: {}, derived });
    expect([of({ no_longer_current: { record: 2 } }), of({ result_flagged: { record: 2 } })]).toEqual(['2 records no longer listed as current', '2 results flagged out of range']);
  });
});

describe('a settled bill', () => {
  it('is a bill whether medrec counts a statement (document) or a source’s own bill (bill)', () => {
    const settled = (by: Record<string, number>) => countsText({ added: {}, changed: {}, removed: {}, derived: { bill_settled: by } }, 'Ash');
    expect([settled({ document: 2 }), settled({ bill: 1, document: 1 }), settled({ bill: 1 })]).toEqual(['2 bills settled for Ash', '2 bills settled for Ash', 'a bill settled for Ash']);
  });
});
