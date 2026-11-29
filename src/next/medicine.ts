// One medicine, as its own page shows it: what it is and who prescribed it,
// whether it is taken, its refills, when it runs out, what it cost this year,
// its fills, and how its dose and its name changed.
//
// Refills and what a fill cost come from fields medrec is adding
// (`refills_allowed` on a prescription, `refills_left` and `paid` on a fill).
// They are read in `refillsOf` and `paidOf` alone, so the shape medrec settles
// on changes those two and nothing else.
import { asMoney, formatMoney, fromCents, str, toCents, type Money } from '../model/records';
import { isFill, isGiven, medicineList, recordsOf, type MedicineItem } from '../model/lists';
import type { MedRecord, PersonIndex } from '../model/types';
import { addDays } from './needs';

export interface MedicineFill {
  record: MedRecord;
  date?: string;
  pharmacy?: string;
  /** "30 tablets". */
  quantity?: string;
  daysSupply?: number;
  paid?: Money;
}

export interface MedicineChange {
  date: string;
  /** "Dose changed to take 2 tablets at bedtime", "Filled as the generic". */
  text: string;
  record: MedRecord;
}

export interface MedicinePage {
  item: MedicineItem;
  name: string;
  dosage?: string;
  prescriber?: string;
  /** The newest fill's pharmacy, with the record that names it. */
  pharmacy?: { name: string; record: MedRecord };
  /** The newest record naming who prescribed it. */
  prescribedBy?: MedRecord;
  taking: boolean;
  /** For one no longer taken: the day of its newest record. */
  since?: string;
  refills?: { left: number; allowed?: number };
  /** Estimated: when the newest fill's supply ends, and a week before it, when to ask for the next. */
  runsOut?: string;
  nextRefill?: string;
  /** What its fills this calendar year cost, and whether any of them did not say. */
  paidThisYear?: { total: Money; unsaid: number };
  fills: MedicineFill[];
  changes: MedicineChange[];
}

/** How many days before it runs out a refill is asked for. */
export const REFILL_AHEAD = 7;

const byDate = (a: MedRecord, b: MedRecord) => (a.date ?? '').localeCompare(b.date ?? '');

/** The refills a prescription allows and the fill after it says are left. */
function refillsOf(prescription: MedRecord | undefined, fill: MedRecord | undefined): MedicinePage['refills'] {
  const left = fill?.fields.refills_left;
  const allowed = prescription?.fields.refills_allowed;
  if (typeof left !== 'number') return undefined;
  return { left, ...(typeof allowed === 'number' ? { allowed } : {}) };
}

/** What the person paid for a fill. */
const paidOf = (fill: MedRecord): Money | undefined => asMoney(fill.fields.paid);

const quantityOf = (r: MedRecord): string | undefined => {
  const q = r.fields.quantity;
  if (!q || typeof q !== 'object' || Array.isArray(q)) return undefined;
  const { value, unit } = q as { value?: unknown; unit?: unknown };
  if (typeof value !== 'number') return undefined;
  const u = typeof unit === 'string' ? unit : '';
  return `${value}${u ? ` ${u}${value === 1 || u.endsWith('s') || u.includes(' ') ? '' : 's'}` : ''}`;
};

/** A dose said the same way whatever its case or spacing. */
const sameDose = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, ' ') === b.trim().toLowerCase().replace(/\s+/g, ' ');

/** The dose and name changes, oldest first: a new dosage, or a fill under another name (a brand or its generic). */
function changesOf(records: MedRecord[]): MedicineChange[] {
  const out: MedicineChange[] = [];
  let dose: string | undefined;
  let name: string | undefined;
  for (const r of [...records].filter((x) => x.date).sort(byDate)) {
    const d = str(r.fields.dosage);
    if (d && dose && !sameDose(d, dose)) out.push({ date: r.date!, text: `Dose changed to ${d.charAt(0).toLowerCase()}${d.slice(1)}`, record: r });
    if (d) dose = d;
    if (isFill(r)) {
      if (name && r.display !== name) out.push({ date: r.date!, text: `Filled as ${r.display}`, record: r });
      name = r.display;
    }
  }
  return out;
}

/** The medicine a record is one of, and what its page says, as of `today`. */
export function medicinePage(index: PersonIndex, id: string, today: string): MedicinePage | undefined {
  const lists = medicineList(index, today);
  const all = [...lists.active, ...lists.onHold, ...lists.endedByDate, ...lists.past];
  const item = all.find((m) => recordsOf(index, m).some((r) => r.id === id));
  if (!item) return undefined;
  const records = recordsOf(index, item);
  const newest = [...records].sort(byDate).reverse();
  const fillRecords = newest.filter((r) => isFill(r) && isGiven(r));
  const prescription = newest.find((r) => str(r.fields.source) === 'request');
  const fills = fillRecords.map((r): MedicineFill => {
    const days = r.fields.days_supply;
    const paid = paidOf(r);
    const quantity = quantityOf(r);
    const pharmacy = str(r.fields.pharmacy);
    return { record: r, ...(r.date ? { date: r.date } : {}), ...(pharmacy ? { pharmacy } : {}), ...(quantity ? { quantity } : {}), ...(typeof days === 'number' ? { daysSupply: days } : {}), ...(paid ? { paid } : {}) };
  });
  const last = fills[0];
  const runsOut = item.active && last?.date && last.daysSupply ? addDays(last.date, last.daysSupply) : undefined;
  const year = today.slice(0, 4);
  const thisYear = fills.filter((f) => f.date?.startsWith(year));
  const priced = thisYear.filter((f) => toCents(f.paid) !== undefined);
  const currency = priced[0]?.paid?.currency;
  const refills = refillsOf(prescription, fillRecords[0]);
  const pharmacyRecord = fillRecords.find((r) => str(r.fields.pharmacy));
  const prescribedBy = newest.find((r) => str(r.fields.prescriber));
  // The dose now: the newest record's that says one, a fill's as much as a prescription's.
  const dosage = newest.map((r) => str(r.fields.dosage)).find(Boolean);
  return {
    item,
    name: item.name,
    ...(dosage ? { dosage } : {}),
    ...(item.prescriber ? { prescriber: item.prescriber } : {}),
    ...(pharmacyRecord ? { pharmacy: { name: str(pharmacyRecord.fields.pharmacy)!, record: pharmacyRecord } } : {}),
    ...(prescribedBy ? { prescribedBy } : {}),
    taking: item.active,
    ...(!item.active && newest[0]?.date ? { since: newest[0].date } : {}),
    ...(refills ? { refills } : {}),
    ...(runsOut ? { runsOut, nextRefill: addDays(runsOut, -REFILL_AHEAD) } : {}),
    ...(priced.length ? { paidThisYear: { total: fromCents(priced.reduce((t, f) => t + toCents(f.paid)!, 0), currency), unsaid: thisYear.length - priced.length } } : {}),
    fills,
    changes: changesOf(records),
  };
}

/** "2 of 5 refills left", "No refills left", "1 refill left". */
export function refillsText(r: NonNullable<MedicinePage['refills']>): string {
  if (r.left === 0) return r.allowed ? `No refills left of ${r.allowed}` : 'No refills left';
  return r.allowed !== undefined ? `${r.left} of ${r.allowed} refills left` : `${r.left} ${r.left === 1 ? 'refill' : 'refills'} left`;
}

/** "$12.40 this year", "$12.40 this year, and 1 fill that does not say". */
export function paidText(p: NonNullable<MedicinePage['paidThisYear']>): string {
  return `${formatMoney(p.total)}${p.unsaid ? `, and ${p.unsaid === 1 ? '1 fill that does not say' : `${p.unsaid} fills that do not say`}` : ''}`;
}
