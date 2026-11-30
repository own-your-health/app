// What Updates says of medrec's words for why something is no longer current
// (medrec 0.9.19's `no_longer_current.why`), and of a changed field's name.
import { describe, expect, it } from 'vitest';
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
    expect(['fields.interpretation', 'status', 'fields.days_supply'].map(fieldWord)).toEqual(['interpretation', 'status', 'days supply']);
  });
});
