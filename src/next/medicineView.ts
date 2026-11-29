// A medicine's own page: what it is and who prescribed it, whether it is
// taken, then refills, when it runs out and what it cost, its fills and how it
// changed, each fill opening its record.

import { called } from '../model/people';
import { formatMoney } from '../model/records';
import { card, chip, empty, kv, link, row, type Ctx } from '../ui/components';
import { h, icon } from '../ui/dom';
import { count, dateText, localDay } from '../ui/format';
import type { Route } from '../ui/router';
import { medicinePage, paidText, refillsText, type MedicineFill, type MedicinePage } from './medicine';
import { privateChip } from './moneyParts';
import { privateOf } from './health';

type MedicineRoute = Extract<Route, { name: 'medicine' }>;

const dotted = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');

const estimated = (day: string) => [`About ${dateText(day)}`, h('span', { class: 'small muted' }, ' (estimated)')];

function fillRow(person: string, f: MedicineFill): HTMLElement {
  return row({
    route: { name: 'item', person, id: f.record.id },
    title: f.date ? dateText(f.date) : 'Undated fill',
    meta: dotted([f.pharmacy, f.quantity, f.daysSupply ? (f.daysSupply === 1 ? '1 day’s supply' : `${f.daysSupply} days’ supply`) : null]),
    aside: f.paid ? h('span', { class: 'amount' }, formatMoney(f.paid)) : null,
  });
}

function headCard(person: string, p: MedicinePage, today: string, area: string | undefined): HTMLElement {
  const status = p.taking ? chip('Taking', 'ok') : chip('Not taking', 'muted');
  const prescriber = p.prescriber && p.prescribedBy ? link({ name: 'provider', person, id: p.prescribedBy.id, field: 'prescriber' }, p.prescriber) : (p.prescriber ?? null);
  return h(
    'section',
    { class: 'card' },
    h('div', { class: 'card-head' }, h('h1', null, p.name), h('span', null, status, privateChip(area))),
    p.dosage ? h('p', null, p.dosage) : null,
    prescriber ? h('p', { class: 'muted' }, 'Prescribed by ', prescriber) : null,
    kv([
      ['Taking', p.taking ? undefined : p.since ? `No, not since ${dateText(p.since)}` : 'No'],
      ['Refills', p.refills ? refillsText(p.refills) : undefined],
      ['Next refill', p.nextRefill ? estimated(p.nextRefill < today ? today : p.nextRefill) : undefined],
      ['Runs out', p.runsOut ? estimated(p.runsOut) : undefined],
      ['Paid this year', p.paidThisYear ? paidText(p.paidThisYear) : undefined],
      ['Pharmacy', p.pharmacy ? link({ name: 'provider', person, id: p.pharmacy.record.id, field: 'pharmacy' }, p.pharmacy.name) : undefined],
    ]),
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
    headCard(route.person, p, today, privateOf(idx, p.item)),
    card({ title: 'Fills' }, p.fills.length ? p.fills.map((f) => fillRow(route.person, f)) : empty('No fill of it is in these records.')),
    p.changes.length
      ? card(
          { title: 'Changes' },
          [...p.changes].reverse().map((c) => row({ route: { name: 'item', person: route.person, id: c.record.id }, title: c.text, meta: dateText(c.date) })),
        )
      : null,
    card({ title: 'Its records' }, h('p', null, link({ name: 'item', person: route.person, id: p.item.latest.id }, 'The newest record of it'), h('span', { class: 'small muted' }, ` · ${count(p.item.records.length, 'record')} in all`))),
  );
}
