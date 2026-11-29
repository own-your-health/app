// A medicine's own page: what it is and who prescribed it, whether it is
// taken, then refills, when it runs out and what it cost, its fills and how it
// changed, each fill opening its record. The dates and the year's sum are
// medrec's, worked out from the fills, and the page says so, with no word of
// anything being due.

import { called } from '../model/people';
import { formatMoney } from '../model/records';
import { card, chip, empty, kv, link, row, type Ctx } from '../ui/components';
import { h, icon } from '../ui/dom';
import { count, dateText, localDay } from '../ui/format';
import type { Route } from '../ui/router';
import { differChips, differing, isText, prescriptionOf, saidLines } from '../ui/standing';
import type { PersonIndex } from '../model/types';
import { medicinePage, paidText, refillsText, type MedicineFill, type MedicinePage } from './medicine';
import { privateChip } from './moneyParts';
import { privateOf } from './health';

type MedicineRoute = Extract<Route, { name: 'medicine' }>;

const dotted = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');
const supply = (days: number) => (days === 1 ? '1 day’s supply' : `${days} days’ supply`);
const about = (day: string) => `About ${dateText(day)}`;

function fillRow(person: string, f: MedicineFill): HTMLElement {
  return row({
    route: { name: 'item', person, id: f.id },
    title: f.date ? dateText(f.date) : 'Undated fill',
    meta: dotted([f.product ?? null, f.pharmacy, f.quantity, f.daysSupply !== undefined ? supply(f.daysSupply) : null, f.paidFromClaim ? 'paid as its claim says' : null]),
    aside: [f.paid ? h('span', { class: 'amount' }, formatMoney(f.paid)) : null, privateChip(f.private)],
  });
}

/** What medrec worked out, said as such: from the newest fill and its days' supply. */
function workedOut(p: MedicinePage, today: string): HTMLElement | null {
  if (!p.runsOut && !p.paidThisYear) return null;
  const how = [
    p.runsOut ? 'when it runs out from the last fill and its days’ supply' : null,
    p.nextRefill && p.nextRefill >= today && p.nextRefillDays ? `the next refill ${p.nextRefillDays} days before, as pharmacies allow` : null,
    p.paidThisYear ? 'what was paid from the fills that say it' : null,
  ].filter(Boolean);
  return h('p', { class: 'small muted' }, `medrec works out ${how.join(', ')}.`);
}

function headCard(person: string, p: MedicinePage, area: string | undefined, today: string): HTMLElement {
  // Where medrec says what each source says, the page says it as the lists do: on hold, ended by its date, a draft.
  const st = p.item.standing;
  const status = st ? chip(isText(st.of, today), st.group === 'current' ? 'ok' : 'muted') : p.taking ? chip('Taking', 'ok') : chip('Not taking', 'muted');
  const said = st ? saidLines(st) : [];
  const past = (day: string) => day < today;
  const prescriber = p.prescriber && p.prescribedBy ? link({ name: 'provider', person, id: p.prescribedBy, field: 'prescriber' }, p.prescriber) : (p.prescriber ?? null);
  return h(
    'section',
    { class: 'card' },
    h('div', { class: 'card-head' }, h('h1', null, p.name), h('span', null, status, privateChip(area))),
    p.dosage ? h('p', null, p.dosage) : null,
    prescriber ? h('p', { class: 'muted' }, 'Prescribed by ', prescriber) : null,
    st ? differing(st) : null,
    p.prescriptions.length > 1 ? h('p', { class: 'small muted' }, whoseText(p)) : null,
    kv([
      // The newest record's day is when it was last recorded, not when it was stopped.
      ['Taking', st || p.taking ? undefined : p.since ? `No; last recorded ${dateText(p.since)}` : 'No'],
      ['Each source says', said.length ? h('ul', { class: 'said-list' }, said.map((x) => h('li', null, x))) : undefined],
      ['Refills', p.refills ? refillsText(p.refills) : undefined],
      ['Prescription', p.validUntil ? (p.validUntil.past ? `Ended ${dateText(p.validUntil.day)}` : `Good until ${dateText(p.validUntil.day)}`) : undefined],
      // A past one is no refill to come, and the page says nothing is due: only an upcoming one is shown.
      ['Next refill', p.nextRefill && !past(p.nextRefill) ? about(p.nextRefill) : undefined],
      [p.runsOut && past(p.runsOut) ? 'Ran out' : 'Runs out', p.runsOut ? about(p.runsOut) : undefined],
      ['Paid this year', p.paidThisYear ? paidText(p.paidThisYear, p.fillsThisYear) : undefined],
      ['Pharmacy', p.pharmacy ? link({ name: 'provider', person, id: p.pharmacy.record, field: 'pharmacy' }, p.pharmacy.name) : undefined],
    ]),
    workedOut(p, today),
    p.unsaid ? h('p', { class: 'small muted' }, p.unsaid) : null,
  );
}

const prescriptionName = (m: MedicinePage['item']) => (typeof m.latest.fields.dosage === 'string' ? m.latest.fields.dosage : prescriptionOf(m).replace(/^P/, 'the p'));

/**
 * With several prescriptions: whose the status is; which of what the card
 * shows (the dose, prescriber, refills, good-until date) are another
 * prescription's, where medrec takes them from it; and where the dose shown
 * is the newest record's that gives one, not the opened prescription's.
 */
export function whoseText(p: MedicinePage): string {
  const facts = p.factsOf ? p.prescriptions.find((m) => m.latest.id === p.factsOf || m.records.some((r) => r.id === p.factsOf)) : undefined;
  const parts = [`Its status is that of ${prescriptionName(p.item)}, one of the ${p.prescriptions.length} prescriptions below`];
  if (facts && facts !== p.item) {
    const shown = [p.factsDose && p.dosage ? 'dose' : null, p.factsPrescriber && p.prescriber ? 'prescriber' : null, p.refills ? 'refills' : null, p.validUntil ? 'good-until date' : null].filter((x): x is string => !!x);
    const list = shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}` : shown[0];
    if (list) parts.push(`the ${list} ${shown.length > 1 || list === 'refills' ? 'are those' : 'is that'} of ${prescriptionName(facts)}, the newest${p.factsFilled ? ' filled' : ''}`);
  }
  if (p.doseFromNewest) parts.push('the dose is that of the newest record of it that gives one');
  return `${parts.join('; ')}.`;
}

/** Where medrec puts several prescriptions under one medicine: each with what the records say of it, opening its record, the one above marked. */
function prescriptionsCard(person: string, idx: PersonIndex, p: MedicinePage, today: string): HTMLElement {
  const dosage = (m: MedicinePage['item']) => (typeof m.latest.fields.dosage === 'string' ? m.latest.fields.dosage : null);
  return card(
    { title: 'Prescriptions' },
    p.prescriptions.map((m) =>
      row({
        route: { name: 'item', person, id: m.latest.id },
        title: dosage(m) ?? prescriptionOf(m),
        meta: dotted([m.standing ? isText(m.standing.of, today) : m.active ? 'Taking' : 'Not taking', dosage(m) ? prescriptionOf(m) : null, m.prescriber ? `prescribed by ${m.prescriber}` : null]),
        // Marked as Health and the Medicines list mark them: private, and where the sources differ or one is not heard.
        aside: [privateChip(privateOf(idx, m)), ...differChips(m.standing), m === p.item ? chip('Shown above', 'muted') : null],
      }),
    ),
  );
}

export function medicineView(ctx: Ctx, route: MedicineRoute): HTMLElement {
  const person = ctx.store.person(route.person);
  const idx = ctx.store.index(route.person);
  const back = person ? h('p', null, link({ name: 'health', who: route.person }, icon('back', 16), ` ${called(person)}`)) : null;
  if (!person || !idx) return card({}, empty('This person is not in the records folder.'));
  const today = localDay(ctx.now());
  const p = medicinePage(idx, route.id, today);
  if (!p) return h('div', { class: 'stack' }, back, card({}, empty('This medicine is not in the index. It may have been merged or removed by medrec.')));
  return h(
    'div',
    { class: 'stack' },
    back,
    headCard(route.person, p, privateOf(idx, p.item), today),
    card({ title: 'Fills' }, p.fills.length ? p.fills.map((f) => fillRow(route.person, f)) : empty('No fill of it is in these records.')),
    p.changes.length ? card({ title: 'Changes' }, p.changes.map((c) => row({ route: { name: 'item', person: route.person, id: c.id }, title: c.text, meta: c.date ? dateText(c.date) : null }))) : null,
    p.prescriptions.length > 1 ? prescriptionsCard(route.person, idx, p, today) : null,
    card({ title: 'Its records' }, h('p', null, link({ name: 'item', person: route.person, id: p.newest }, 'The newest record of it'), h('span', { class: 'small muted' }, ` · ${count(p.records, 'record')} in all`))),
  );
}
