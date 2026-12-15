// Money. Its landing is the year (moneyYear.ts). Bills sets each
// open bill beside what the claims say you owe, then the shares no bill has
// asked for yet and the bills paid. Worth a call gives each bill that asks
// something else the facts to read out on the phone. Everyone's view is a
// shared screen: private bills stay off it, its words are the same whether or
// not there are any, and they show on their person's own view.

import { INFERRED, type Bill } from '../model/billing';
import { seesEverything } from '../model/viewer';
import { formatMoney } from '../model/records';
import { card, chip, driveLink, kv, link, phoneLink, row, type Ctx } from '../ui/components';
import { h } from '../ui/dom';
import { count, dateText, localDay, periodText } from '../ui/format';
import { differChip } from '../ui/inError';
import type { Route } from '../ui/router';
import { paidControl } from './markPaid';
import { daysBetween } from './needs';
import { eventRoute, eventWhen, notShared } from './eventView';
import { callsSummary, disputed, mayBePaid, NO_CLAIM_EXPECTED, overAsked, overdueLabel, PAID_ELSEWHERE, paymentText, partText, toPay, unreadText, worthACall, type OpenBill, type PaidBill } from './money';
import { billErrors, billNotes, forBill, gather, head, listLine, money, num, privateChip, visitText, type Mine, type MoneyRoute } from './moneyParts';
import { eventsPage, overviewPage } from './moneyYear';
import { labelPhone } from './labelView';
import { sharedPaper } from './papers';
import { dueText, planText, type PlannedBill } from './plans';
import { providerLink } from './providerView';
import { andList, heldNotes } from './shared';
import { called } from '../model/people';
import { conflictNote, conflictText, otherVisit } from './conflict';

const billWhen = (b: Pick<PaidBill, 'bill'>) => {
  const d = b.bill.doc.statement?.statement_date ?? b.bill.date;
  return d ? `statement ${dateText(d)}` : null;
};

function dueChip(b: OpenBill, today: string): HTMLElement | null {
  const due = b.bill.due;
  if (!due) return null;
  if (!b.overdue) return chip(`Due ${dateText(due)}`, 'muted');
  const late = daysBetween(due, today);
  return chip(late === 1 ? `Was due yesterday, ${dateText(due)}` : `Was due ${dateText(due)}`, 'attention');
}

/** What is said beside a bill whose amount medrec inferred. */
const inferredText = (b: Pick<Bill, 'inferred'>): string | null => (b.inferred ? `amount ${INFERRED}` : null);

/** What marks an open bill paid. */
const markOf = (ctx: Ctx, m: Mine<OpenBill>): HTMLElement | null => paidControl(ctx, ctx.store.index(m.person.id)!, m.item.bill);

function openRow(ctx: Ctx, m: Mine<OpenBill>, today: string, named: boolean): HTMLElement {
  const b = m.item;
  const e = b.event;
  // One marked paid, or that a receipt may be for, is not chased.
  const late = b.overdue && !b.marked && !mayBePaid(b);
  return row({
    route: e ? eventRoute(m.person.id, e.event.id) : { name: 'item', person: m.person.id, id: b.bill.doc.id },
    title: late ? [h('span', { class: 'need-kind need-attention' }, overdueLabel(b)), h('span', null, b.bill.provider ?? 'A provider')] : (b.bill.provider ?? 'A provider'),
    meta: [named ? called(m.person) : null, e ? visitText(e) : null, billWhen(b), inferredText(b.bill), disputed(b.bill) ? conflictText(b.bill, otherVisit(ctx.store.index(m.person.id)!, ctx.store.household, today, b.bill, named)) : partText(b), unreadText(b.bill.unread), late && !b.bill.payments.length ? PAID_ELSEWHERE : null].filter(Boolean).join(' · '),
    aside: num(b.cents),
    extra: [
      h(
        'div',
        { class: 'bill-line' },
        h('div', { class: 'chips' }, differChip({ type: 'document', document: b.bill.doc }), b.marked || mayBePaid(b) ? null : dueChip(b, today), b.verdict === 'matches' ? chip('Matches the claim', 'ok') : b.verdict === 'self_pay' ? chip(NO_CLAIM_EXPECTED, 'muted') : null, privateChip(b.private)),
        h(
          'div',
          { class: 'bill-links' },
          link({ name: 'item', person: m.person.id, id: b.bill.doc.id }, 'The bill'),
          // A portal's bill with no statement has no file of its own.
          b.bill.doc.path ? driveLink(ctx, b.bill.doc.path, 'Open the bill in Drive') : null,
          b.bill.unread.map((r) => link({ name: 'item', person: m.person.id, id: r.id }, 'The receipt')),
        ),
      ),
      markOf(ctx, m),
    ],
  });
}

/** What the claims say, in a few words: "the claim says $53.68", "the visit's claims say $50.70". */
function saysText(b: OpenBill): string {
  if (b.claimSays === undefined) return 'no claim in these records is for it';
  return `the ${b.claimSaysVisit ? 'visit’s claims say' : 'claim says'} you owe ${money(b.claimSays)}`;
}

/** What the bills ready to pay ask, against their claims. */
export function readyText(bills: Pick<OpenBill, 'verdict'>[]): string {
  const of = (v: OpenBill['verdict']) => bills.filter((b) => b.verdict === v).length;
  const [all, matched, none] = [bills.length, of('matches'), of('self_pay')];
  if (matched === all) return `${all === 1 ? 'asking' : 'each asking'} what its claim says you owe.`;
  if (none === all) return 'for which no claim is expected.';
  if (!matched) return 'with no one claim to set beside.';
  return `${matched} of them asking what ${matched === 1 ? 'its claim says' : 'their claims say'} you owe${none ? `, and ${none} for which no claim is expected` : ''}.`;
}

/** Bills: each open bill beside its claim, then what is not billed yet, then what is paid. */
function billsPage(ctx: Ctx, route: MoneyRoute, who: string | undefined): HTMLElement {
  const g = gather(ctx, who);
  const named = !who;
  const ready = g.open.filter((m) => toPay(m.item));
  const maybe = g.open.filter((m) => mayBePaid(m.item));
  const marked = g.open.filter((m) => m.item.marked);
  const check = g.open.filter((m) => worthACall(m.item));
  const readyCents = ready.reduce((t, m) => t + m.item.cents, 0);
  const unbilledCents = g.unbilled.reduce((t, m) => t + m.item.cents, 0);
  const callsRoute = (bill?: string): Route => ({ name: 'money', view: 'calls', ...(who ? { who } : {}), ...(bill ? { bill } : {}) });

  const hero = card(
    { class: 'money-hero' },
    h('p', { class: 'money-hero-label' }, 'Ready to pay'),
    h('p', { class: 'money-hero-number num' }, money(readyCents)),
    h(
      'p',
      null,
      ready.length ? `${count(ready.length, 'bill')}, ${readyText(ready.map((m) => m.item))}` : g.plans.length ? 'No bill besides those on a payment plan is ready to pay.' : who ? 'No bill that matches its claim is waiting.' : 'No bill listed here matches its claim.',
      check.length ? [' ', link(callsRoute(), `${count(check.length, 'more bill')} ${check.length === 1 ? 'is' : 'are'} worth a call first.`)] : ready.length && who ? ' None asks for more than the claims say.' : null,
    ),
  );

  const dueNow = ready.length ? card({ title: 'Due now', actions: h('span', { class: 'small muted' }, String(ready.length)) }, ready.map((m) => openRow(ctx, m, g.today, named))) : null;

  const checkCard = check.length
    ? card(
        { title: 'Check before paying', actions: h('span', { class: 'small muted' }, String(check.length)) },
        h('p', { class: 'small muted' }, 'These ask for something other than what the claims say you owe, or no claim backs them.'),
        check.map((m) =>
          row({
            route: callsRoute(m.item.bill.doc.id),
            title: m.item.bill.provider ?? 'A provider',
            meta: [named ? called(m.person) : null, m.item.event ? visitText(m.item.event) : null, `asks ${money(m.item.asked)}${m.item.bill.inferred ? ` (${INFERRED})` : ''}; ${saysText(m.item)}`, disputed(m.item.bill) ? conflictText(m.item.bill, otherVisit(ctx.store.index(m.person.id)!, ctx.store.household, g.today, m.item.bill, named)) : partText(m.item)].filter(Boolean).join(' · '),
            aside: [privateChip(m.item.private), num(m.item.cents)],
            extra: markOf(ctx, m),
          }),
        ),
      )
    : null;

  const markedCard = marked.length
    ? card(
        { title: 'Marked paid', actions: h('span', { class: 'small muted' }, String(marked.length)) },
        h('p', { class: 'small muted' }, 'Each is under Paid once the Mac has filed its payment.'),
        marked.map((m) => openRow(ctx, m, g.today, named)),
      )
    : null;

  // A plan is paid month by month: nothing of it is due now, unpaid or in a total.
  const planCard = g.plans.length
    ? card(
        { title: 'On a payment plan', actions: h('span', { class: 'small muted' }, String(g.plans.length)) },
        h('p', { class: 'small muted' }, 'Paid month by month, so none of it is counted as unpaid or past due.'),
        g.plans.map((m) =>
          row({
            route: { name: 'item', person: m.person.id, id: m.item.bill.doc.id },
            title: m.item.bill.provider ?? 'A provider',
            meta: [named ? called(m.person) : null, m.item.event ? visitText(m.item.event) : billWhen(m.item), planText(m.item.plan, g.today).replace('On a payment plan · ', '')].filter(Boolean).join(' · '),
            aside: [m.item.missed.length ? chip('Missed payment', 'attention') : null, privateChip(m.item.private)],
            extra: m.item.missed.length ? h('div', { class: 'bill-links' }, link(callsRoute(m.item.bill.doc.id), 'What to say on the call')) : null,
          }),
        ),
      )
    : null;

  const maybeCard = maybe.length
    ? card(
        { title: 'May be paid', actions: h('span', { class: 'small muted' }, String(maybe.length)) },
        h('p', { class: 'small muted' }, 'A receipt that can be for each of these is in the folder. Check it before paying.'),
        maybe.map((m) => openRow(ctx, m, g.today, named)),
      )
    : null;

  const unbilledCard = g.unbilled.length
    ? card(
        { title: who ? 'Not billed yet' : 'No bill listed yet', actions: h('span', { class: 'num small' }, money(unbilledCents)) },
        h('p', { class: 'small muted' }, `The claims say you owe these, and no bill or receipt from the provider is ${who ? 'in the folder yet' : 'listed here'}. A copay is often paid at the desk without one.`),
        g.unbilled.map((m) =>
          row({
            route: eventRoute(m.person.id, m.item.event.event.id),
            title: m.item.provider,
            meta: [named ? called(m.person) : null, visitText(m.item.event)].filter(Boolean).join(' · '),
            aside: [privateChip(m.item.private), num(m.item.cents)],
          }),
        ),
      )
    : null;

  const paidCard = g.paid.length
    ? card(
        { title: 'Paid' },
        h('p', { class: 'small muted' }, g.paid.some((m) => m.item.bill.payments.some((p) => p.from === 'payment')) ? 'Paid by a receipt in the folder, a payment in the provider’s records, or a payment the household marked.' : 'Paid by a receipt in the folder, or by a payment the household marked.'),
        g.paid.map((m) =>
          row({
            route: m.item.event ? eventRoute(m.person.id, m.item.event.event.id) : { name: 'item', person: m.person.id, id: m.item.bill.doc.id },
            title: m.item.bill.provider ?? 'A provider',
            meta: [named ? called(m.person) : null, m.item.event ? visitText(m.item.event) : billWhen(m.item), inferredText(m.item.bill), ...m.item.bill.payments.map((p) => paymentText(p, m.item.bill.payments.length > 1))].filter(Boolean).join(' · '),
            aside: [differChip({ type: 'document', document: m.item.bill.doc }), privateChip(m.item.private), m.item.cents !== undefined ? num(m.item.cents) : null],
          }),
        ),
      )
    : null;

  // Paid, but what was paid is another visit's share: not under Paid, as its own visit is not settled by it.
  const doubtCard = g.doubt.length
    ? card(
        { title: 'Paid, maybe for another visit', actions: h('span', { class: 'small muted' }, String(g.doubt.length)) },
        h('p', { class: 'small muted' }, 'Each of these is paid. Nothing more is owed on it. Check which visit it was for.'),
        g.doubt.map((m) => {
          const other = otherVisit(ctx.store.index(m.person.id)!, ctx.store.household, g.today, m.item.bill, named);
          return row({
            route: { name: 'item', person: m.person.id, id: m.item.bill.doc.id },
            title: m.item.bill.provider ?? 'A provider',
            meta: [named ? called(m.person) : null, m.item.event ? visitText(m.item.event) : billWhen(m.item), inferredText(m.item.bill), conflictText(m.item.bill, other)].filter(Boolean).join(' · '),
            aside: [differChip({ type: 'document', document: m.item.bill.doc }), privateChip(m.item.private), m.item.cents !== undefined ? num(m.item.cents) : null],
          });
        }),
      )
    : null;

  return h(
    'div',
    { class: 'stack money' },
    ...head(ctx, route, 'Bills', 'Each bill beside what the claims say you owe, and the receipts in the folder.', who),
    g.loading ? h('p', { class: 'small muted' }, `Still loading the records of ${count(g.loading, 'person', 'people')}.`) : null,
    hero,
    dueNow,
    checkCard,
    planCard,
    maybeCard,
    markedCard,
    unbilledCard,
    doubtCard,
    paidCard,
    billErrors(ctx, who),
    ...billNotes(ctx, who),
    listLine(who, 'Bills'),
    ...(who ? [] : heldNotes(ctx, 'this shared view')),
    !g.open.length && !g.plans.length && !g.unbilled.length && !g.paid.length && !g.doubt.length ? card({}, h('p', null, 'No bills, receipts or claim shares to show here.')) : null,
  );
}

/** What to read out on the call, in the household's words. */
function script(b: OpenBill): string {
  const s = b.bill.doc.statement;
  const dated = s?.statement_date ?? b.bill.date;
  const visit = b.event ? ` for the visit on ${dateText(b.event.event.start)}` : '';
  const opening = `I have ${b.bill.inferred ? 'an invoice' : 'a statement'}${dated ? ` dated ${dateText(dated)}` : ''} ${b.bill.inferred ? 'that shows' : 'for'} ${money(b.asked)}${s?.account ? `, account ${s.account}${visit ? ',' : ''}` : ''}`;
  const paid = b.cents < b.asked ? ` I have paid ${money(b.asked - b.cents)} of it.` : '';
  if (b.claimSays === undefined) return `“${opening}${visit}.${paid} I can’t find an insurance claim for it. Was it billed to my insurance, and if so, under which claim?”`;
  if (b.claimSaysVisit) {
    const owing = (b.event?.money.charges ?? []).filter((c) => (c.share ?? 0) > 0);
    // Named only where theirs are the shares that come to it.
    const to = owing.reduce((t, c) => t + c.share!, 0) === b.claimSays ? owing.map((c) => c.provider) : [];
    return `“${opening}${visit}.${paid} My plan’s claims for that visit say I owe ${money(b.claimSays)} in all${to.length ? `, to ${to.join(' and ')}` : ''}. Which claim is this bill for, and can you check the balance?”`;
  }
  return `“${opening}${visit}.${paid} My plan’s claim for that visit says I owe ${money(b.claimSays)}. Can you check the balance, or send an itemized bill?”`;
}

/** A bill worth a call. `shared` is for everyone's page: which papers it may name. */
function callCard(ctx: Ctx, m: Mine<OpenBill>, shared?: (id: string) => boolean): HTMLElement {
  const named = shared !== undefined;
  const b = m.item;
  const e = b.event;
  const over = overAsked(b);
  const s = b.bill.doc.statement;
  const phone = s?.phone ? phoneLink(s.phone) : labelPhone(ctx.store.index(m.person.id)!, b.bill.doc, shared);
  const shares = (e?.money.charges ?? []).filter((c) => (c.share ?? 0) > 0);
  const el = card(
    { title: providerLink(ctx, ctx.store.index(m.person.id), b.bill.doc.id, ['organization'], b.bill.provider, named) ?? 'A provider', class: 'call', actions: privateChip(b.private) },
    h('p', { class: 'call-claim' }, `Asks ${money(b.asked)}.`, b.claimSays === undefined ? ' No claim in these records is for it.' : ` The ${b.claimSaysVisit ? 'visit’s claims say' : 'claim says'} ${money(b.claimSays)}.`),
    b.bill.inferred ? h('p', { class: 'small' }, `That amount is ${INFERRED}. Check it on the paper.`) : null,
    over > 0 ? h('p', { class: 'call-number' }, num(over), h('span', null, ' may not be owed')) : null,
    b.claimSays === undefined ? h('p', { class: 'small' }, 'If it went through insurance, its claim may not be in these records yet. If it didn’t, it may not be an insurance bill.') : null,
    kv([
      ['Call', phone],
      ['Whose', named ? called(m.person) : null],
      ['Visit', e ? link(eventRoute(m.person.id, e.event.id), visitText(e)) : 'None in these records'],
      ['Statement', [dateText(s?.statement_date ?? b.bill.date), s?.account ? `account ${s.account}` : null, b.bill.due ? `${b.overdue ? 'was due' : 'due'} ${dateText(b.bill.due)}` : null].filter(Boolean).join(' · ')],
      ['The claims say', shares.length ? shares.map((c) => `${money(c.share!)} to ${c.provider}`).join(', ') : b.claimSays === undefined ? null : money(b.claimSays)],
      ['The bill asks', b.bill.inferred ? `${money(b.asked)}, ${INFERRED}` : money(b.asked)],
      ['Paid', b.bill.payments.length ? b.bill.payments.map((p) => paymentText(p, true)).join(', ') : null],
      ['Left to pay', b.cents < b.asked ? money(b.cents) : null],
    ]),
    disputed(b.bill) ? conflictNote(m.person.id, b.bill, otherVisit(ctx.store.index(m.person.id)!, ctx.store.household, localDay(ctx.now()), b.bill, named)) : null,
    h('div', { class: 'call-script' }, h('p', { class: 'call-script-label' }, 'What to say'), h('p', null, script(b))),
    s?.phone ? null : h('p', { class: 'small muted' }, phone ? 'The bill’s own phone number isn’t in these records; it is on the paper.' : 'The bill’s phone number isn’t in these records; it is on the paper.'),
    h('div', { class: 'bill-links' }, link({ name: 'item', person: m.person.id, id: b.bill.doc.id }, 'The bill'), b.bill.doc.path ? driveLink(ctx, b.bill.doc.path, 'Open the bill in Drive') : null),
    markOf(ctx, m),
  );
  return forBill(el, b.bill.doc.id);
}

/** A payment plan with a missed payment: which, what it comes to, and what to say. */
function planCall(ctx: Ctx, m: Mine<PlannedBill>, today: string, shared?: (id: string) => boolean): HTMLElement {
  const named = shared !== undefined;
  const { bill, plan, missed, missedCents, event } = m.item;
  const idx = ctx.store.index(m.person.id)!;
  const s = bill.doc.statement;
  const phone = s?.phone ? phoneLink(s.phone) : labelPhone(idx, bill.doc, shared);
  const said = `${missed.length === 1 ? 'the payment' : 'the payments'} due ${andList(missed.map(dueText))}`;
  const el = card(
    { title: providerLink(ctx, idx, bill.doc.id, ['organization'], bill.provider, named) ?? 'A provider', class: 'call', actions: privateChip(m.item.private) },
    h('p', { class: 'call-claim' }, 'A payment plan with a missed payment.'),
    h('p', { class: 'call-number' }, num(missedCents), h('span', null, ' not taken')),
    h('p', { class: 'small' }, `The card shows no charge for ${said}.`),
    kv([
      ['Call', phone],
      ['Whose', named ? called(m.person) : null],
      ['Visit', event ? link(eventRoute(m.person.id, event.event.id), visitText(event)) : null],
      ['Account', s?.account],
      ['The plan', planText(plan, today).replace('On a payment plan · ', '')],
    ]),
    h('div', { class: 'call-script' }, h('p', { class: 'call-script-label' }, 'What to say'), h('p', null, `“I have a payment plan with you${s?.account ? `, account ${s.account}` : ''}. I see no charge on my card for ${said}, ${money(missedCents)}${missed.length > 1 ? ' in all' : ''}. Did it go through, is the plan still in place, and how can I pay what was missed?”`)),
    h('div', { class: 'bill-links' }, link({ name: 'item', person: m.person.id, id: bill.doc.id }, 'The bill'), bill.doc.path ? driveLink(ctx, bill.doc.path, 'Open the bill in Drive') : null),
    paidControl(ctx, idx, bill),
  );
  return forBill(el, bill.doc.id);
}

/** Worth a call: the bills to ask about, with the figures and the words; then those worth a look, and what the plan changed. */
function callsPage(ctx: Ctx, route: MoneyRoute, who: string | undefined): HTMLElement {
  const g = gather(ctx, who);
  const named = !who;
  const mayName = named ? sharedPaper(ctx.store.household, ctx.store.indexes, g.today) : undefined;
  const sum = callsSummary(g.open, (m) => m.item);
  // What this page would have shown on someone's own view: the bills that don't match, what was paid at a visit, and what the plan changed.

  const hero = sum.asksMore.length
    ? card(
        { class: 'money-hero' },
        h('p', { class: 'money-hero-label' }, 'May not be owed'),
        h('p', { class: 'money-hero-number num' }, money(sum.overCents)),
        h(
          'p',
          null,
          [`Across ${count(sum.providers, 'provider')}.`, sum.unbacked ? `${count(sum.unbacked, 'bill')} no claim backs ${sum.unbacked === 1 ? 'is' : 'are'} not counted in it.` : null, 'Each below has the dates and amounts to read out on the call.'].filter(Boolean).join(' '),
        ),
      )
    : card({}, h('p', null, !who ? 'No bill listed here asks for more than the claims say you owe.' : 'No bill asks for more than the claims say you owe.'));

  const look = sum.asksLess.length
    ? card(
        { title: 'Worth a look' },
        sum.asksLess.map((m) =>
          forBill(
            row({
              route: m.item.event ? eventRoute(m.person.id, m.item.event.event.id) : { name: 'item', person: m.person.id, id: m.item.bill.doc.id },
              title: m.item.bill.provider ?? 'A provider',
              meta: [named ? called(m.person) : null, `The bill asks ${money(m.item.claimSays! - m.item.asked)} less than ${saysText(m.item)}. Ask for an itemized bill if you want to be sure.`, inferredText(m.item.bill), disputed(m.item.bill) ? conflictText(m.item.bill, otherVisit(ctx.store.index(m.person.id)!, ctx.store.household, g.today, m.item.bill, named)) : null].filter(Boolean).join(' · '),
              aside: privateChip(m.item.private),
              extra: markOf(ctx, m),
            }),
            m.item.bill.doc.id,
          ),
        ),
      )
    : null;

  const desk = g.desk.length
    ? card(
        { title: 'Paid at a visit' },
        h('p', { class: 'small muted' }, 'More was paid than the claims say you owe. Ask whether the rest was credited or comes back.'),
        g.desk.map(({ person, item: d }) =>
          row({
            route: d.event ? eventRoute(person.id, d.event.event.id) : { name: 'item', person: person.id, id: d.id },
            title: d.provider,
            meta: [named ? called(person) : null, d.event ? visitText(d.event) : null, d.receipt ? `receipt ${dateText(d.on)}` : `paid ${dateText(d.on)}, as ${d.provider}’s records say`, `paid ${money(d.cents)}; the claims say you owe ${money(d.claimSays)}`].filter(Boolean).join(' · '),
            aside: [privateChip(d.private), num(d.cents - d.claimSays)],
          }),
        ),
      )
    : null;

  // A subscription that paid for a period in which a claim says you owe a share: it may cover it.
  const subscriptions = g.subscriptions.length
    ? card(
        { title: 'Paid by a subscription' },
        h('p', { class: 'small muted' }, 'A subscription paid for the time of these visits, and a claim still says you owe a share. Ask whether the subscription covers it.'),
        g.subscriptions.map(({ person, item: x }) =>
          row({
            route: x.event ? eventRoute(person.id, x.event.event.id) : { name: 'item', person: person.id, id: x.id },
            title: x.provider,
            meta: [named ? called(person) : null, x.event ? visitText(x.event) : null, `a subscription of ${money(x.cents)}${periodText(x.period)}; the claim says you owe ${money(x.claimSays)}`].filter(Boolean).join(' · '),
            aside: [privateChip(x.private), num(x.claimSays)],
          }),
        ),
      )
    : null;

  // A card charge medrec could not put to one visit: which it paid is for the person to say. Shared screens list none, but to someone who sees everything.
  const cards = g.cards.length
    ? card(
        { title: 'Card charges that paid no visit' },
        h('p', { class: 'small muted' }, 'More than one visit or claim fits each of these, so it counts toward none of them. Check the receipt, or ask the provider which visit it paid.'),
        g.cards.map(({ person, item: c }) =>
          row({
            route: c.events.length === 1 ? eventRoute(person.id, c.events[0]!.event.id) : undefined,
            title: c.provider,
            meta: [named ? called(person) : null, `charged ${money(c.cents)}${c.on ? ` ${dateText(c.on)}` : ''}`, (!named || seesEverything()) && c.last4 ? `card ending ${c.last4}` : null, c.otherPerson ? 'another person’s visits there fit it too' : c.events.length ? `fits ${andList(c.events.map(visitText))}` : null].filter(Boolean).join(' · '),
            aside: [privateChip(c.private), num(c.cents)],
          }),
        ),
      )
    : null;

  const explained = g.explained.length
    ? card(
        { title: 'Explained, nothing to do' },
        g.explained.map(({ person, item: x }) =>
          row({
            route: eventRoute(person.id, x.event.event.id),
            title: `${x.provider ?? 'A provider'}, ${eventWhen(x.event.event)}`,
            meta: [named ? called(person) : null, `${x.insurer} left “${x.line.label}”${x.line.amounts.billed ? ` (${formatMoney(x.line.amounts.billed)})` : ''} out of the claim’s totals${x.share !== undefined ? `; you owe ${money(x.share)} for it all` : ''}.`].filter(Boolean).join(' · '),
            aside: privateChip(x.private),
            extra: x.notShared ? h('p', { class: 'part-mark' }, notShared()) : null,
          }),
        ),
      )
    : null;

  const page = h(
    'div',
    { class: 'stack money' },
    ...head(ctx, route, 'Worth a call', 'Bills that don’t match what the claims say you owe.', who),
    g.loading ? h('p', { class: 'small muted' }, `Still loading the records of ${count(g.loading, 'person', 'people')}.`) : null,
    hero,
    ...sum.asksMore.map((m) => callCard(ctx, m, mayName)),
    ...g.plans.filter((m) => m.item.missed.length).map((m) => planCall(ctx, m, g.today, mayName)),
    look,
    desk,
    subscriptions,
    cards,
    explained,
    ...billNotes(ctx, who),
    listLine(who, 'Worth a call'),
    ...(who ? [] : heldNotes(ctx, 'this shared view')),
    h('p', { class: 'small' }, link({ name: 'money', view: 'bills', ...(who ? { who } : {}) }, 'All bills')),
  );
  // A row elsewhere named one bill: mark it, and take the reader and the keyboard to it once the page is in place.
  const picked = route.bill ? page.querySelector<HTMLElement>(`[data-bill="${CSS.escape(route.bill)}"]`) : null;
  if (picked) {
    picked.classList.add('bill-picked');
    picked.tabIndex = -1;
    queueMicrotask(() => picked.focus());
  }
  return page;
}

export function moneyView(ctx: Ctx, route: MoneyRoute): HTMLElement {
  const who = route.who && ctx.store.household.people.some((p) => p.id === route.who) ? route.who : undefined;
  switch (route.view) {
    case 'bills':
      return billsPage(ctx, route, who);
    case 'calls':
      return callsPage(ctx, route, who);
    case 'events':
      return eventsPage(ctx, route, who);
    default:
      return overviewPage(ctx, route, who);
  }
}
