// A record, document or study, plain first: what it is, what it says and
// what came with it. Its codes, every field, where it came from, the import
// that brought it in, its raw FHIR and its file in Drive sit folded under
// Technical details, whole, for the data-minded.

import { readJson } from '../../folder';
import { billList, INFERRED, inferredDue, portalBill, portalBillOf } from '../../model/billing';
import { CATEGORY_LABELS, claimAmounts, claimDiagnoses, type ClaimLine, claimLines, claimProvider, placedNotes, revenueText } from '../../model/claims';
import { conditionName, diagnosisNames, secondTitle } from '../../model/codeNames';
import { isOutOfRange, rangeFor, resultFlag } from '../../model/flags';
import { labTest } from '../../model/labtests';
import { learnMore } from '../../model/learn';
import { allergyList, conditionList, CRITICALITY_TEXT, isFill, medicineList, saidOf, statusText, type ItemStanding } from '../../model/lists';
import { isObject } from '../../model/parse';
import { AMOUNT_LABELS, asMoney, docTypeLabel, documentTitle, findItem, formatMoney, fromCents, importFor, isDoseGiven, isHeading, isQuantity, KIND_LABELS, LINE_AMOUNT_ORDER, memberIds, originNames, partSeries, readingOf, resultPoint, str, studyTitle, toCents, UNSAID, valueText } from '../../model/records';
import { rangeLine, rangePieces, rangeWords, resultContext, unitText, verdict } from '../../model/result';
import { leftOff, ownText, partSays } from '../../model/parts';
import { recordTitle, visitTitle } from '../../model/titles';
import type { ProviderField } from '../../model/providers';
import type { ImagingStudy, Json, MedDocument, MedRecord, PersonIndex, Provenance } from '../../model/types';
import { claimContext, visitKind, visitOf } from '../../model/visits';
import { tidyName } from '../../model/words';
import { markedList, notShared, partNote, partOfEvent } from '../../next/eventView';
import { apartControl, markedPayments, paidControl, viewOnlyNote } from '../../next/markPaid';
import { disputed, paymentText, selfPay, unreadText } from '../../next/money';
import type { Bill, BillPayment } from '../../model/billing';
import { conflictNote, otherVisit } from '../../next/conflict';
import { dueText, planText } from '../../next/plans';
import { labelNote } from '../../next/labelView';
import { providerLink } from '../../next/providerView';
import { paperView } from '../../paper/view';
import { linesOf, linesView, rangeBar } from '../chart';
import { button, card, chip, command, dotted, driveLink, empty, flagChip, jsonBlock, kv, link, outLink, phoneLink, row, type Ctx } from '../components';
import { h, icon, type Child } from '../dom';
import { bytes, count, dateText, dateTime, localDay } from '../format';
import type { Route } from '../router';
import { differChip, errorCard } from '../inError';
import { differing, fillDay, fillText, isText, saidLines } from '../standing';
import { visitContents, visitWhen } from '../visit';
import { called } from '../../model/people';

const itemRoute = (person: string, id: string): Route => ({ name: 'item', person, id });

const PROVENANCE_SHOWN = ['source', 'method', 'source_resource', 'fetched_at', 'filed_at', 'raw_path', 'classified_by', 'derived_from', 'filed_by'];

const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** A field as text where its shape is known (a quantity, a period, money), else as JSON. */
function fieldValue(v: Json): Child {
  if (v === null) return null;
  if (typeof v === 'string') return DATETIME.test(v) ? dateTime(v) : v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v.join(', ');
  if (isObject(v)) {
    const money = asMoney(v);
    if (money && Object.keys(v).length <= 2) return formatMoney(money);
    if (isQuantity(v)) return valueText(v) ?? jsonBlock(v);
    if (Object.keys(v).every((k) => k === 'start' || k === 'end')) {
      const fmt = (x: Json | undefined) => (typeof x === 'string' ? (DATETIME.test(x) ? dateTime(x) : dateText(x)) : '');
      return [fmt(v.start), fmt(v.end)].filter(Boolean).join(' to ');
    }
  }
  return jsonBlock(v);
}

function fieldLabel(k: string): string {
  const t = k.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** A raw file: shown on request, with its earlier versions beside it. */
function rawFile(ctx: Ctx, path: string): HTMLElement {
  const box = h('div', { class: 'raw' });
  const slash = path.lastIndexOf('/');
  const dir = path.slice(0, slash);
  const name = path.slice(slash + 1);
  const stem = name.replace(/\.json$/, '');
  const versions = h('div');
  const show = (p: string, label: string) => {
    const pre = h('div', null, h('p', { class: 'muted small' }, `Reading ${label}…`));
    box.appendChild(pre);
    readJson(ctx.store.folder, p).then(
      (v) => pre.replaceChildren(h('p', { class: 'small strong' }, label), v === null ? empty('The file is not in the folder.') : jsonBlock(v)),
      (e: unknown) => pre.replaceChildren(empty(e instanceof Error ? e.message : 'The file could not be read.')),
    );
  };
  const raw = button(
    'Show raw FHIR',
    () => {
      raw.remove();
      show(path, 'As the source served it');
      void ctx.store.folder.list(dir).then((entries) => {
        const earlier = (entries ?? []).filter((e) => !e.folder && e.name.startsWith(`${stem}~`) && e.name.endsWith('.json') && !e.name.includes('~refresh-'));
        if (earlier.length) {
          versions.replaceChildren(
            h('p', { class: 'small' }, count(earlier.length, 'earlier version')),
            ...earlier.map((e) => {
              const tag = e.name.slice(stem.length + 1, -5);
              return button(`Version ${tag}`, () => show(`${dir}/${e.name}`, `Earlier version ${tag}`), { ghost: true, small: true });
            }),
          );
        }
      });
    },
    { small: true },
  );
  box.append(h('div', { class: 'row-actions' }, raw, driveLink(ctx, path, 'Open the file in Drive')), versions);
  return box;
}

function provenanceCard(ctx: Ctx, idx: PersonIndex, p: Provenance, i: number, total: number): HTMLElement {
  const run = importFor(p, idx.imports);
  const extra = Object.entries(p).filter(([k, v]) => !PROVENANCE_SHOWN.includes(k) && v !== undefined && v !== null);
  return card(
    { title: total > 1 ? `Source ${i + 1} of ${total}` : 'Where it came from' },
    kv([
      ['From', [p.source.cli, p.source.organization_id].filter(Boolean).join(' · ') || p.source.kind],
      ['Method', p.method],
      ['Read by', p.source.cli ? `${p.source.cli} ${p.source.cli_version ?? ''}`.trim() : undefined],
      ['Server', p.source.fhir_base],
      ['Resource', p.source_resource ? `${p.source_resource.type}/${p.source_resource.id}${p.source_resource.version_id ? ` (version ${p.source_resource.version_id})` : ''}` : undefined],
      ['Updated at source', p.source_resource?.last_updated ? dateTime(p.source_resource.last_updated) : undefined],
      ['Fetched', p.fetched_at ? dateTime(p.fetched_at) : undefined],
      ['Filed', dateTime(p.filed_at)],
      ['Classified by', p.classified_by],
      ['Filed by', p.filed_by],
      ['Derived from', p.derived_from ? link({ name: 'item', person: idx.person, id: p.derived_from.document_id }, `document, rule ${p.derived_from.rule_id}`) : undefined],
    ]),
    run
      ? h(
          'div',
          { class: 'subcard' },
          h('h3', null, 'The import that brought it in'),
          kv([
            ['Import', h('code', null, run.id)],
            ['Imported', dateTime(run.imported_at)],
            ['Pulled from the source', dateTime(run.pulled_at)],
            ['Provider CLI', `${run.cli} ${run.cli_version}`],
            ['That import', `${run.records_added} new, ${run.records_updated} changed, ${run.records_unchanged} unchanged records`],
          ]),
        )
      : null,
    extra.length ? h('div', { class: 'subcard' }, h('h3', null, 'More'), kv(extra.map(([k, v]) => [fieldLabel(k), fieldValue(v as Json)]))) : null,
    p.raw_path ? h('div', { class: 'subcard' }, h('h3', null, 'Raw record'), h('p', { class: 'muted small mono' }, p.raw_path), rawFile(ctx, p.raw_path)) : null,
  );
}

/** Links to records, "LDL cholesterol, Glucose and HDL cholesterol". */
function recordLinks(person: string, rs: MedRecord[]): Child[] {
  return rs.flatMap((x, i) => [i === 0 ? null : i === rs.length - 1 ? ' and ' : ', ', link(itemRoute(person, x.id), recordTitle(x))]);
}

/** A claim's lines: what each paid for, its code, the amounts, and the records medrec linked to it; and each that shared screens leave out. */
function linesCard(person: string, lines: readonly Readonly<ClaimLine>[], lineRecords: MedRecord[][], off: (l: Readonly<ClaimLine>) => boolean): HTMLElement {
  // medrec links every lab line to all of its day's results, so lines that
  // all link the same records say nothing the Paid for card does not. A line
  // the totals leave out paid for nothing.
  const linked = lineRecords.filter((rs, i) => rs.length && lines[i]?.counted).map((rs) => rs.map((r) => r.id).join(' '));
  const telling = linked.length < 2 || new Set(linked).size > 1;
  return card(
    { title: lines.length === 1 ? 'Line' : `${lines.length} lines` },
    lines.map((l, i) => {
      const amounts = LINE_AMOUNT_ORDER.filter((k) => l.amounts[k]).map((k) => `${AMOUNT_LABELS[k]} ${formatMoney(l.amounts[k])}`);
      const paidFor = telling ? (lineRecords[i] ?? []) : [];
      // A revenue code beside the service code says which part of the hospital it was billed under.
      const revenue = l.revenue && l.revenue.code !== l.code ? revenueText(l.revenue) : null;
      const lineMeta = [l.code, CATEGORY_LABELS[l.category].one, revenue, l.date ? dateText(l.date) : null].filter(Boolean).join(' · ');
      const notes = l.payerNotes.length ? h('p', { class: 'small muted claim-notes' }, `The plan’s ${l.payerNotes.length === 1 ? 'note' : 'notes'}: ${l.payerNotes.join(' · ')}`) : null;
      // A line the plan replaced or wrote off: what was billed, never what it marked not covered, as none of it is owed.
      const said = l.counted
        ? [
            h('p', { class: ['small', 'claim-amounts', amounts.length ? null : 'muted'] }, amounts.length ? amounts.join(' · ') : 'The claim gives no amounts for this line.'),
            notes,
            paidFor.length ? h('p', { class: 'small claim-paid-for' }, 'Paid for: ', ...recordLinks(person, paidFor)) : null,
          ]
        : [h('p', { class: 'small claim-amounts' }, `Left out by the plan, not owed: the claim’s totals do not count this line.${l.amounts.billed ? ` Billed ${formatMoney(l.amounts.billed)}.` : ''}`), notes];
      return row({
        title: l.label,
        meta: lineMeta,
        aside: l.counted ? null : chip('Left out'),
        extra: [off(l) ? h('p', { class: 'part-mark' }, notShared()) : null, ...said],
      });
    }),
  );
}

/** Everything for the data-minded, folded away: codes, every field, where it came from, identifiers and the raw FHIR. */
function technical(...cards: Child[]): HTMLElement {
  return h('details', { class: 'tech' }, h('summary', null, 'Technical details'), h('div', { class: 'stack' }, ...cards));
}

/** The record as medrec keeps it: its code, status and every field. */
function fieldsCard(r: MedRecord, skip: string[], extra: [string, Child][]): HTMLElement {
  const fields = Object.entries(r.fields).filter(([k]) => !UNSAID.has(k) && !skip.includes(k));
  return card(
    { title: 'The record' },
    kv([
      ['Kind', KIND_LABELS[r.kind] ?? r.kind],
      ['Name at the source', r.display],
      ['Code', r.code ? [r.code.display, r.code.code].filter(Boolean).join(' · ') : undefined],
      ['Code system', r.code?.system],
      ...extra,
      ['Status', r.status],
      ['Date', r.date],
      ...fields.map(([k, v]): [string, Child] => [fieldLabel(k), fieldValue(v)]),
    ]),
  );
}

/** The results a report or a panel lists, in its order. */
function membersCard(idx: PersonIndex, r: MedRecord): HTMLElement | null {
  const listed = memberIds(r.fields).flatMap((id) => idx.records.find((x) => x.id === id) ?? []);
  if (!listed.length) return null;
  return card({ title: 'Its results' }, listed.map((x) => resultRow(idx.person, x)));
}

/** A result among others: its name, its value and how it reads. */
function resultRow(person: string, x: MedRecord): HTMLElement {
  const value = readingOf(x).text;
  return row({ route: itemRoute(person, x.id), title: recordTitle(x), meta: value ? (unitText(value) ?? value) : undefined, aside: flagChip(resultFlag(resultPoint(x))) });
}

/** A record whole, folded: without the fields to skip, and with what its page adds after its code. */
function recordTechnical(ctx: Ctx, idx: PersonIndex, r: MedRecord, skip: string[] = [], extra: [string, Child][] = []): HTMLElement {
  return technical(
    fieldsCard(r, skip, extra),
    ...r.provenance.map((p, i) => provenanceCard(ctx, idx, p, i, r.provenance.length)),
    card({ title: 'Identifiers' }, kv([['Record', h('code', null, r.id)], ['Merge key', h('code', null, r.key)]])),
  );
}

/** The newest `n` points, newest first, with the one shown always among them. */
function newestWith<T extends { id: string }>(points: T[], id: string, n: number): T[] {
  const newest = [...points].reverse();
  const out = newest.slice(0, n);
  if (out.some((p) => p.id === id)) return out;
  const own = newest.find((p) => p.id === id);
  return own ? [...out.slice(0, n - 1), own] : out;
}

/** "Read about LDL cholesterol on MedlinePlus", saying where it goes and what it carries. */
function learnLink(r: MedRecord, name: string): HTMLElement | null {
  const l = learnMore(r, name);
  if (!l) return null;
  const site = l.site === 'CDC' ? 'CDC' : 'MedlinePlus';
  const c = l.carries;
  const note =
    'search' in c
      ? `Searches the National Library of Medicine’s health site for “${c.search}”, the name in these records. Nothing else goes with it.`
      : c.vaccine
        ? 'Opens the CDC’s statement on this vaccine. The link names only the vaccine, nothing about the person.'
        : `Opens the National Library of Medicine’s health site. The link carries only ${c.named ? 'the code and its name' : 'the code'}, nothing about the person.`;
  // The site's name and the icon stay on one line.
  return h(
    'div',
    { class: 'learn-more' },
    outLink(l.url, `Read about ${name} on `, h('span', { class: 'learn-site' }, site, ' ', icon('external', 14)), h('span', { class: 'sr-only' }, ' (opens in a new tab)')),
    h('p', { class: 'small muted' }, note),
  );
}

/** A record page's head: its name, a chip only when it says something, and one plain line. */
function head(title: string, chipEl: Child, metaParts: Child[], ...rest: Child[]): HTMLElement {
  return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h1', null, title), chipEl), h('p', { class: 'muted' }, dotted(metaParts)), ...rest);
}

const sentence = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const fromText = (ctx: Ctx, idx: PersonIndex, r: MedRecord) => {
  const names = originNames(r.provenance, ctx.store.household, idx.person);
  return names.length ? `from ${names.join(' and ')}` : null;
};

const RESULT_STATUS: Record<string, [string, 'attention' | 'muted']> = {
  preliminary: ['Preliminary', 'attention'],
  registered: ['Not resulted yet', 'attention'],
  amended: ['Amended', 'muted'],
  corrected: ['Corrected', 'muted'],
  cancelled: ['Cancelled', 'muted'],
  'entered-in-error': ['Entered in error', 'attention'],
};

function resultView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  const person = idx.person;
  const c = resultContext(idx, ctx.store.household, person, localDay(ctx.now()), r);
  const point = c.point ?? resultPoint(r);
  const v = verdict(point);
  const name = recordTitle(r);
  const test = labTest(r.code);
  const value = readingOf(r).text;
  const shown = value ? (unitText(value) ?? value) : 'No value';
  const status = r.status && Object.hasOwn(RESULT_STATUS, r.status) ? RESULT_STATUS[r.status]! : undefined;
  const series = c.series;
  // A result of several parts has a line for each part, where the whole has none.
  const lines = series ? linesOf(series, () => partSeries(idx, r)) : [];
  const parts = point.parts ?? [];
  const heading = isHeading(r);
  const sameDay = c.sameDraw.reduce((n, g) => n + g.records.length, 0);
  const seriesRoute: Route | undefined = series ? { name: 'person', person, section: 'results', sub: series.key } : undefined;
  return [
    head(
      name,
      status ? chip(status[0], status[1]) : null,
      [heading ? 'Panel' : c.panel, dateText(r.date), fromText(ctx, idx, r)],
      heading ? null : h('p', { class: ['result-value', parts.length && shown.length > 24 ? 'result-value-text' : null] }, shown),
      heading ? null : h('p', { class: ['verdict', v.flag?.level === 'normal' ? 'verdict-in' : null, v.outOfRange ? ['verdict-out', `verdict-${v.flag!.level}`] : null].flat() }, v.text),
      point.value !== undefined && v.range ? rangeBar(point.value, v.range, v.flag?.level, `${shown}. ${v.text}`) : null,
      test?.about
        ? h(
            'div',
            { class: 'about' },
            h('h2', null, 'What it measures'),
            h('p', null, test.about),
            h('p', { class: 'small muted' }, 'What a result means for you is a question for your doctor.'),
            test.page ? h('p', { class: 'small muted' }, 'Written for this app from ', outLink(test.page, 'MedlinePlus'), ', the National Library of Medicine’s health site.') : null,
          )
        : null,
      learnLink(r, name),
    ),
    parts.length
      ? card(
          { title: 'Its parts' },
          h(
            'table',
            { class: 'table' },
            h('thead', null, h('tr', null, h('th', null, 'Part'), h('th', null, 'Value'), h('th', null, 'Range'))),
            h(
              'tbody',
              null,
              parts.map(({ name: part, point: p }) => {
                const f = resultFlag(p);
                const range = rangeFor(p.range, p.unit);
                return h('tr', null, h('td', null, part), h('td', { class: 'num' }, unitText(p.text) ?? p.text, isOutOfRange(f) ? [' ', flagChip(f)] : null), h('td', null, range ? rangeWords(range, p.unit) : p.range ? (unitText(p.range) ?? p.range) : ''));
              }),
            ),
          ),
        )
      : null,
    membersCard(idx, r),
    series && series.points.length > 1
      ? card(
          { title: 'Over time' },
          linesView(lines, 'The shaded band is the lab’s range at each result.'),
          h(
            'table',
            { class: 'table' },
            h('thead', null, h('tr', null, h('th', null, 'Date'), h('th', null, 'Value'))),
            h(
              'tbody',
              null,
              newestWith(series.points, r.id, 6).map((p) => {
                  const [f, range] = [resultFlag(p), rangeLine(p, series.name)];
                  const current = p.id === r.id;
                  return h(
                    'tr',
                    { class: current ? 'current' : undefined, 'aria-current': current ? 'true' : undefined },
                    h('td', { class: 'table-date' }, current ? [dateText(p.date), h('span', { class: 'sr-only' }, ' (this result)')] : link(itemRoute(person, p.id), dateText(p.date))),
                    h('td', { class: 'num' }, unitText(p.text) ?? p.text, isOutOfRange(f) ? [' ', flagChip(f)] : null, range ? h('div', { class: 'table-range' }, range.words, rangePieces(range.range).map((x) => (x.whole ? h('span', { class: 'table-range-value' }, x.text) : x.text))) : null),
                  );
                }),
            ),
          ),
          series.points.length > 6 && seriesRoute ? h('p', { class: 'card-more' }, link(seriesRoute, `All ${series.points.length} results`, ' ', icon('next', 14))) : null,
        )
      : null,
    sameDay
      ? card(
          { title: `Also tested on ${dateText(r.date)}` },
          c.sameDraw.map((g) => [
            c.sameDraw.length > 1 ? h('h3', { class: 'group-head' }, g.panel) : null,
            g.records.map((x) => resultRow(person, x)),
          ]),
        )
      : null,
    c.visit || c.documents.length || c.reports.length
      ? card(
          { title: 'Came with' },
          c.visit ? row({ route: itemRoute(person, c.visit.record.id), title: recordTitle(c.visit.record), meta: ['Visit', visitWhen(c.visit), str(c.visit.record.fields.location)].filter(Boolean).join(' · ') }) : null,
          c.reports.map((x) => row({ route: itemRoute(person, x.id), title: recordTitle(x), meta: ['Report', dateText(x.date)].join(' · ') })),
          c.documents.map((d) => row({ route: itemRoute(person, d.id), title: documentTitle(d), meta: [docTypeLabel(d.doc_type), dateText(d.date), d.organization].filter(Boolean).join(' · ') })),
        )
      : null,
    recordTechnical(ctx, idx, r),
  ];
}

/**
 * A record by its sources' words: what it is, and what each of them says of
 * it, with the line it is one of where that is current. Null where they are
 * not known.
 */
function standingOf(ctx: Ctx, idx: PersonIndex, r: MedRecord, item: { standing?: ItemStanding } | undefined): { is: string; says: [string, Child | undefined] } | null {
  const of = idx.standing?.records.get(r.id);
  if (!of) return null;
  const s = item?.standing;
  const today = localDay(ctx.now());
  // One entered in error is in no list.
  const lines = saidLines(s ?? saidOf(idx.standing!, { records: [r.id], against: [], unheard: of.unheard }));
  return { is: isText(of, today, s?.filled, s?.filledFromClaim), says: ['Each source says', lines.length ? h('ul', { class: 'said-list' }, lines.map((x) => h('li', null, x))) : undefined] };
}

function medicationView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  const { active, past, onHold, endedByDate } = medicineList(idx, localDay(ctx.now()));
  const all = [...active, ...onHold, ...endedByDate, ...past];
  const m = all.find((x) => x.latest === r) ?? all.find((x) => x.records.includes(r));
  const st = standingOf(ctx, idx, r, m);
  const name = recordTitle(r);
  const fills = (m?.records ?? []).filter(isFill);
  const qty = (x: MedRecord) => {
    const q = x.fields.quantity;
    return isObject(q) && q.value !== undefined && q.value !== null ? [String(q.value), str(q.unit as Json)].filter(Boolean).join(' ') : undefined;
  };
  const days = (x: MedRecord) => (typeof x.fields.days_supply === 'number' ? `${x.fields.days_supply} days` : undefined);
  // The record of the medicine that prints the name.
  const printing = (field: 'prescriber' | 'pharmacy', text: string | undefined) => (m?.records ?? []).find((x) => tidyName(str(x.fields[field])) === tidyName(text)) ?? r;
  const named = (field: 'prescriber' | 'pharmacy', text: string | undefined) => providerLink(ctx, idx, printing(field, text).id, [field], text);
  const noted = (field: 'prescriber' | 'pharmacy', text: string | undefined) => (text ? labelNote(idx, printing(field, text).id, printing(field, text).fields[field]) : null);
  // By the sources' words a fill is a fact of its own, beside the prescriptions of its medicine.
  const fill = idx.standing !== undefined && isFill(r);
  const state = st ? st.is : fill ? fillText(idx, r) : m ? (m.active ? 'Taking now' : 'Past medicine') : (statusText(r.status) ?? undefined);
  const prescriber = fill ? str(r.fields.prescriber) : (m?.prescriber ?? str(r.fields.prescriber));
  return [
    head(
      name,
      null,
      ['Medicine', state, m?.first && !fill ? `since ${dateText(m.first)}` : dateText(r.date), fromText(ctx, idx, r)],
      st ? differing(m?.standing) : null,
      str(r.fields.dosage) ? h('p', { class: 'result-value result-value-text' }, str(r.fields.dosage)) : null,
      kv([
        ['Prescribed by', prescriber ? [named('prescriber', prescriber), noted('prescriber', prescriber)] : undefined],
        ['Last filled', m?.lastFill ? [fillDay(m.lastFill), m.lastFill.pharmacy ? [' at ', named('pharmacy', m.lastFill.pharmacy)] : null, m.lastFill.daysSupply ? ` for ${m.lastFill.daysSupply} days` : null, noted('pharmacy', m.lastFill.pharmacy)] : undefined],
        ['How the records know of it', m?.known.length ? m.known.join(', ') : undefined],
        ...(st ? [st.says] : []),
      ]),
      learnLink(r, name),
    ),
    fills.length > 1
      ? card(
          { title: 'Fills' },
          fills.map((x) => row({ route: itemRoute(idx.person, x.id), title: dateText(x.date), meta: [qty(x), days(x), str(x.fields.pharmacy)].filter(Boolean).join(' · ') })),
        )
      : null,
    recordTechnical(ctx, idx, r),
  ];
}

function conditionView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  const { active, ended, other } = conditionList(idx, localDay(ctx.now()));
  const i = [...active, ...ended, ...other].find((x) => x.records.includes(r));
  const st = standingOf(ctx, idx, r, i);
  const name = recordTitle(r);
  const named = conditionName(idx, r);
  const status = st ? st.is : statusText(r.status);
  return [
    head(
      named.name,
      st ? null : i?.refuted ? chip('Ruled out', 'muted') : i?.unconfirmed ? chip('Unconfirmed', 'muted') : null,
      ['Condition', status, fromText(ctx, idx, r)],
      st ? differing(i?.standing, i?.unconfirmed ? chip('Unconfirmed', 'muted') : null) : null,
      kv([
        ['Since', i?.first ? dateText(i.first) : r.date ? dateText(r.date) : undefined],
        ['Ended', i?.ended ? dateText(i.ended) : str(r.fields.abatement) ? fieldValue(r.fields.abatement!) : undefined],
        ['Kind', str(r.fields.category)],
        ['Recorded', i && i.records.length > 1 ? count(i.records.length, 'time') : undefined],
        ...(st ? [st.says] : []),
      ]),
      learnLink(r, name),
    ),
    recordTechnical(ctx, idx, r, [], [['The code’s published title', secondTitle(named)]]),
  ];
}

function allergyView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  const { current, ended } = allergyList(idx, localDay(ctx.now()));
  const i = [...current, ...ended].find((x) => x.records.includes(r));
  const st = standingOf(ctx, idx, r, i);
  const name = recordTitle(r);
  const reactions = Array.isArray(r.fields.reaction) ? r.fields.reaction.filter((x): x is string => typeof x === 'string') : str(r.fields.reaction) ? [str(r.fields.reaction)!] : [];
  const crit = str(r.fields.criticality);
  return [
    head(
      name,
      null,
      ['Allergy', st ? st.is : statusText(r.status), r.date ? `since ${dateText(r.date)}` : null, fromText(ctx, idx, r)],
      st ? differing(i?.standing) : null,
      kv([
        ['Reaction', reactions.length ? reactions.join(', ') : undefined],
        ['Risk', crit && Object.hasOwn(CRITICALITY_TEXT, crit) ? sentence(CRITICALITY_TEXT[crit]!) : crit],
        ...(st ? [st.says] : []),
      ]),
      learnLink(r, name),
    ),
    recordTechnical(ctx, idx, r),
  ];
}

/** A provider a record names in a field, with its label. */
function where(ctx: Ctx, idx: PersonIndex, r: MedRecord, field: ProviderField): Child {
  const text = str(r.fields[field]);
  return text ? [providerLink(ctx, idx, r.id, [field], text), labelNote(idx, r.id, r.fields[field])] : undefined;
}

function immunizationView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  const name = recordTitle(r);
  const given = isDoseGiven(r);
  const route = r.fields.route;
  return [
    head(
      name,
      given ? null : chip(statusText(r.status) ?? 'Not given', 'muted'),
      ['Vaccine', given ? `given ${dateText(r.date)}` : dateText(r.date), fromText(ctx, idx, r)],
      kv([
        ['Where', where(ctx, idx, r, 'performer')],
        ['Site', str(r.fields.site)],
        ['How', route !== undefined ? fieldValue(route) : undefined],
        ['Lot', str(r.fields.lot_number)],
      ]),
      learnLink(r, name),
    ),
    recordTechnical(ctx, idx, r),
  ];
}

function encounterView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  const visit = visitOf(idx, ctx.store.household, idx.person, localDay(ctx.now()), r.id);
  const inVisit = visit ? visitContents(idx, visit) : [];
  const kind = visit ? visitKind(visit) : undefined;
  const title = recordTitle(r);
  return [
    head(
      title,
      null,
      [kind ?? 'Visit', visit ? visitWhen(visit) : dateText(r.date), fromText(ctx, idx, r)],
      kv([
        ['Reason', str(r.fields.reason) === title ? undefined : str(r.fields.reason)],
        ['With', where(ctx, idx, r, 'practitioner')],
        ['Where', where(ctx, idx, r, 'location') ?? where(ctx, idx, r, 'service_provider')],
        ['Status', r.status && r.status !== 'finished' ? (statusText(r.status) ?? r.status) : undefined],
      ]),
    ),
    visit
      ? card(
          { title: 'At this visit' },
          inVisit.length ? inVisit : empty('Nothing else in these records is from this visit.'),
          h('p', { class: 'small muted' }, `Documents medrec linked to the visit, ${visit.recorded.some((g) => g.kind === 'message') ? 'messages that name it, ' : ''}and records and documents from ${visitWhen(visit)} at the same place.`),
        )
      : null,
    recordTechnical(ctx, idx, r),
  ];
}

/** The strings of a field that is a list of them, or one. */
const texts = (v: Json | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : str(v) ? [str(v)!] : []);

/** A portal's message (medrec 0.9.14 and later), as it is: who wrote it to whom and when, its words, and the names of its attachments. */
function messageView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  const from = str(r.fields.from);
  const words = texts(r.fields.text);
  const attachments = texts(r.fields.attachments);
  return [
    head(
      recordTitle(r),
      null,
      ['Message', dateText(r.date), fromText(ctx, idx, r)],
      kv([
        ['From', from],
        ['To', texts(r.fields.to).join(', ') || undefined],
        ['Sent', str(r.fields.sent) ? dateTime(str(r.fields.sent)) : undefined],
        ['Received', str(r.fields.received) ? dateTime(str(r.fields.received)) : undefined],
        ['Category', str(r.fields.category)],
      ]),
    ),
    card({ title: 'What it says' }, words.length ? words.map((t) => h('p', { class: 'message-text' }, t)) : empty('No words of this message are in these records.')),
    attachments.length ? card({ title: attachments.length === 1 ? 'Attachment' : 'Attachments' }, h('p', null, attachments.join(', ')), h('p', { class: 'small muted' }, 'Only the names of attachments are in these records.')) : null,
    recordTechnical(ctx, idx, r),
  ];
}

function claimView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  const lines = claimLines(r);
  const a = claimAmounts(r);
  const c = claimContext(idx, ctx.store.household, idx.person, localDay(ctx.now()), r);
  const placed = claimDiagnoses(r);
  const diagnoses = diagnosisNames(idx, r).map((d, i) => ({ ...d, off: leftOff(idx, r, 'diagnoses', placed[i]?.at) }));
  const titles = diagnoses.flatMap((d) => (secondTitle(d) ? [{ text: secondTitle(d)!, off: d.off }] : []));
  const words = diagnoses.flatMap((d) => (d.source ? [{ text: d.source, off: d.off }] : []));
  const notes = placedNotes(r).map((n) => ({ text: n.text, off: leftOff(idx, r, 'payerNotes', n.at) }));
  const docs = r.documents.map((id) => idx.documents.find((d) => d.id === id)).filter((d): d is MedDocument => !!d);
  const start = isObject(r.fields.billable_period) ? str(r.fields.billable_period.start) : undefined;
  return [
    head(
      recordTitle(r),
      null,
      ['Claim', dateText(start ?? r.date), providerLink(ctx, idx, r.id, ['provider'], claimProvider(r)), str(r.fields.insurer) ? `by ${str(r.fields.insurer)}` : null],
      labelNote(idx, r.id, r.fields.provider),
      // The payer's figure is what you owe; the parts added up are your share.
      a.yourShare ? h('p', { class: 'result-value' }, toCents(a.yourShare) === 0 ? 'Nothing for you to pay' : `${a.shareAdded ? 'Your share' : 'You owe'} ${formatMoney(a.yourShare)}`) : null,
      kv([
        ['Billed', formatMoney(a.billed)],
        ['Discount', toCents(a.discount) ? formatMoney(a.discount) : undefined],
        ['Plan allowed', formatMoney(a.allowed)],
        ['Plan paid', formatMoney(a.planPaid)],
        ['Your share comes from', a.parts.length ? sentence(a.parts.map((p) => `${p.label.toLowerCase()} ${formatMoney(p.amount)}`).join(', ')) : undefined],
        [diagnoses.length > 1 ? 'Diagnoses' : 'Diagnosis', diagnoses.length ? markedList(diagnoses.map((d) => ({ text: d.name, off: d.off }))) : undefined],
        ['Outcome', str(r.fields.outcome) && r.fields.outcome !== 'complete' ? str(r.fields.outcome) : undefined],
        ['The plan’s notes', notes.length ? markedList(notes, ' · ') : undefined],
      ]),
    ),
    c.visit || c.results.length
      ? card(
          { title: 'Paid for' },
          c.visit ? row({ route: itemRoute(idx.person, c.visit.record.id), title: visitTitle(c.visit.record), meta: ['Visit', visitWhen(c.visit), str(c.visit.record.fields.location)].filter(Boolean).join(' · ') }) : null,
          c.results.map((x) => {
            const reading = x.kind === 'result' ? readingOf(x).text : undefined;
            return row({ route: itemRoute(idx.person, x.id), title: recordTitle(x), meta: [KIND_LABELS[x.kind] ?? x.kind, dateText(x.date), reading ? (unitText(reading) ?? reading) : null].filter(Boolean).join(' · '), aside: x.kind === 'result' ? flagChip(resultFlag(resultPoint(x))) : null });
          }),
        )
      : null,
    lines.length ? linesCard(idx.person, lines, c.lineRecords, (l) => leftOff(idx, r, 'lines', l.at)) : null,
    docs.length ? card({ title: 'Documents' }, docs.map((d) => row({ route: itemRoute(idx.person, d.id), title: documentTitle(d), meta: [docTypeLabel(d.doc_type), dateText(d.date)].filter(Boolean).join(' · ') }))) : null,
    recordTechnical(ctx, idx, r, lines.length ? ['items'] : [], [
      [titles.length > 1 ? 'Diagnoses, by published title' : 'Diagnosis, by published title', titles.length ? markedList(titles) : undefined],
      [words.length > 1 ? 'Diagnoses, in the claim’s words' : 'Diagnosis, in the claim’s words', words.length ? markedList(words) : undefined],
    ]),
  ];
}

/** Any other kind (a procedure, a report, a coverage): its name, plain line and what it says, then the rest folded. */
function otherView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  const name = recordTitle(r);
  const docs = r.documents.map((id) => idx.documents.find((d) => d.id === id)).filter((d): d is MedDocument => !!d);
  return [
    head(
      name,
      null,
      [KIND_LABELS[r.kind] ?? r.kind, statusText(r.status), dateText(r.date), fromText(ctx, idx, r)],
      kv([
        ['Conclusion', str(r.fields.conclusion)],
        ['Where', where(ctx, idx, r, 'location')],
        ['Plan', str(r.fields.plan)],
        ['Paid by', str(r.fields.payer)],
      ]),
      learnLink(r, name),
    ),
    membersCard(idx, r),
    docs.length ? card({ title: 'Documents' }, docs.map((d) => row({ route: itemRoute(idx.person, d.id), title: documentTitle(d), meta: [docTypeLabel(d.doc_type), dateText(d.date)].filter(Boolean).join(' · ') }))) : null,
    recordTechnical(ctx, idx, r),
  ];
}

/** One payment on a portal's bill: "$20.00 on Sep 22, 2026", and how it is known where the provider's records do not say it. */
function paidLine(p: BillPayment): string {
  const how = p.from === 'household' ? 'marked paid' : p.from === 'receipt' ? 'receipt' : p.from === 'card' ? 'card charge' : undefined;
  return [`${p.amount ? formatMoney(p.amount) : 'Amount not read'}${p.on ? ` on ${dateText(p.on)}` : ''}`, how, p.apart ? 'in another currency' : undefined, p.again ? 'the same payment as another here' : undefined].filter(Boolean).join(', ');
}

/**
 * What was paid on a portal's bill, said once: each payment on a line of its
 * own, and the total under them when there is more than one and every amount
 * was read. The bill's own paid figure is kept apart, as "The bill says paid",
 * where it differs from that total or there is no total to compare it with.
 */
function paidRows(r: MedRecord, bill: Bill | undefined): [string, Child][] {
  const payments = bill?.payments ?? [];
  const counted = payments.filter((p) => !p.apart && !p.again);
  const cents = counted.reduce((t, p) => t + (toCents(p.amount) ?? 0), 0);
  const currency = counted.find((p) => p.amount)?.amount?.currency;
  const own = asMoney(r.fields.patient_paid);
  // A payment whose amount was not read leaves the total unknown, not short.
  const read = counted.length > 0 && counted.every((p) => toCents(p.amount) !== undefined);
  const lines = payments.map((p) => h('div', null, paidLine(p)));
  return [
    ['You paid', payments.length ? [lines, payments.length > 1 && read ? h('div', null, `${formatMoney(fromCents(cents, currency))} in all`) : null] : undefined],
    ['The bill says paid', own && (!read || toCents(own) !== cents) ? formatMoney(own) : undefined],
  ];
}

/** A bill's payment plan, month by month; or, of a bill another's plan pays, the way to that one. */
function planCard(ctx: Ctx, idx: PersonIndex, bill: Bill | undefined): HTMLElement | null {
  if (!bill) return null;
  const today = localDay(ctx.now());
  const name = (id: string) => {
    const of = idx.documents.find((d) => d.id === id);
    return link(itemRoute(idx.person, id), of ? [documentTitle(of), dateText(of.statement?.statement_date ?? of.date)].filter(Boolean).join(', ') : 'another bill');
  };
  if (bill.planOn) return card({ title: 'Payment plan' }, h('p', null, 'The payment plan on ', name(bill.planOn), ' pays this bill too. Don’t add the two up.'));
  const plan = bill.plan;
  if (!plan) return null;
  const also = [...(idx.bills?.states ?? [])].filter(([, s]) => s.planOn === bill.doc.id).map(([id]) => id);
  const agreement = idx.documents.find((d) => d.id === plan.agreement);
  const how = (p: Pick<BillPayment, 'from' | 'on'>) => [p.on ? dateText(p.on) : null, p.from === 'household' ? 'marked paid' : p.from === 'receipt' ? 'receipt' : p.from === 'card' ? 'card charge' : 'the provider’s records'].filter(Boolean).join(', ');
  return card(
    { title: 'Payment plan' },
    h('p', null, `${planText(plan, today)}.`),
    h(
      'table',
      { class: 'table' },
      h('thead', null, h('tr', null, ['Due', 'Amount', 'Paid'].map((x) => h('th', { scope: 'col' }, x)))),
      h('tbody', null, plan.schedule.map((d) => h('tr', null, h('td', null, dueText(d)), h('td', { class: 'num' }, formatMoney(d.amount)), h('td', null, d.paid ? how(d.paid) : d.pending ? `Pending, ${how(d.pending)}` : d.missed ? chip('Missed', 'attention') : d.due < today ? 'No payment seen yet' : 'To come')))),
    ),
    also.length ? h('p', null, 'It also pays ', also.map((id, i) => [i ? ', ' : null, name(id)]), '. Don’t add them up.') : null,
    agreement ? h('p', { class: 'small' }, link(itemRoute(idx.person, agreement.id), 'The plan’s agreement')) : null,
  );
}

/** A source's own bill (0.9.15 and later): what it billed and asks, its statements, and the payments on it; or that its source cancelled it. */
function billView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  const bill = portalBill(idx, r.id);
  const status = bill?.source?.status ?? str(r.status);
  const gone = status === 'cancelled';
  const money = (k: string) => formatMoney(asMoney(r.fields[k]));
  const period = isObject(r.fields.service_period) ? r.fields.service_period : undefined;
  const papers = bill?.source?.papers ?? [];
  const event = bill?.medrec?.source?.event;
  const from = str(r.fields.provider) ?? bill?.provider;
  return [
    head(
      recordTitle(r),
      gone ? chip('Cancelled', 'muted') : bill && !bill.settled && (bill.plan || bill.planOn) ? chip('On a payment plan', 'muted') : bill && !bill.settled && bill.left ? chip(`${formatMoney(bill.left)} left`, 'attention') : bill?.settled ? chip('Paid', 'ok') : null,
      [KIND_LABELS.bill, status ? sentence(status) : null, dateText(r.date), fromText(ctx, idx, r)],
      gone ? h('p', null, `${from ?? 'The provider'} cancelled this bill, so it is not among the bills and asks for nothing.`) : null,
      kv([
        ['From', from !== recordTitle(r) ? from : undefined],
        ['For care', period && (str(period.start) || str(period.end)) ? [dateText(str(period.start)), str(period.end) && period.end !== period.start ? dateText(str(period.end)) : null].filter(Boolean).join(' to ') : undefined],
        ['Billed', money('billed')],
        ['Insurance paid', money('insurance_paid')],
        ['Adjustments', money('adjustments')],
        ['You are responsible for', gone ? undefined : money('patient_responsibility')],
        ['It says you owe', gone || money('owed') === formatMoney(bill?.left) ? undefined : money('owed')],
        ['Account', str(r.fields.account)],
        ...paidRows(r, bill),
        ['Left to pay', bill && !gone ? (bill.settled ? 'Nothing' : formatMoney(bill.left)) : undefined],
      ]),
      bill ? [markedPayments(ctx, idx, bill), gone ? apartControl(ctx, idx, bill) : paidControl(ctx, idx, bill), gone ? null : viewOnlyNote(ctx, idx, bill)] : null,
    ),
    gone ? null : planCard(ctx, idx, bill),
    event ? card({ title: 'For the visit' }, h('p', null, link({ name: 'event', person: idx.person, id: event }, 'The visit this bill is for'))) : null,
    papers.length ? card({ title: 'Statements' }, papers.map((d) => row({ route: itemRoute(idx.person, d.id), title: documentTitle(d), meta: [docTypeLabel(d.doc_type), dateText(d.date)].filter(Boolean).join(' · ') }))) : null,
    membersCard(idx, r),
    recordTechnical(ctx, idx, r, ['lines']),
  ];
}

/** A payment a source records (0.9.15 and later): how much, when, and what each part of it paid for. */
function paymentView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  // bills.json says which pay nothing: a refund, and a payment its refund undid.
  const said = idx.bills?.payments.find((p) => p.record === r.id);
  const nothing = said?.refunded ? 'Refunded' : said?.refund ? 'Refund' : undefined;
  const period = isObject(r.fields.period) ? r.fields.period : undefined;
  const parts = Array.isArray(r.fields.detail) ? r.fields.detail.flatMap((d) => (isObject(d) ? [d] : [])) : [];
  const forWhat = (d: Record<string, unknown>) => {
    const [billId, visitId] = [str(d.bill as Json), str(d.visit as Json)];
    const amount = formatMoney(asMoney(d.amount as Json));
    const to = billId ? itemRoute(idx.person, billId) : visitId ? itemRoute(idx.person, visitId) : undefined;
    const title = billId ? 'Toward a bill' : visitId ? 'Toward a visit' : 'Not toward a bill or a visit';
    return row({ ...(to ? { route: to } : {}), title, meta: [amount, str(d.type as Json)].filter(Boolean).join(' · ') });
  };
  return [
    head(
      recordTitle(r),
      nothing ? chip(nothing, 'muted') : null,
      [KIND_LABELS.payment, dateText(r.date), fromText(ctx, idx, r)],
      nothing ? h('p', null, said?.refunded ? 'A refund undid this payment, so it pays nothing toward a bill or a visit.' : 'This is a refund, so it pays nothing toward a bill or a visit.') : null,
      kv([
        ['Amount', formatMoney(asMoney(r.fields.amount))],
        ['To', str(r.fields.provider)],
        ['For', period && (str(period.start) || str(period.end)) ? [dateText(str(period.start)), dateText(str(period.end))].filter(Boolean).join(' to ') : undefined],
        ['Number', str(r.fields.identifier)],
      ]),
    ),
    said?.applied.flatMap((a) => (a.plan && a.bill ? [card({ title: 'What it paid' }, row({ route: itemRoute(idx.person, a.bill), title: 'Toward a payment plan', meta: formatMoney(a.amount) ?? null }))] : [])),
    parts.length ? card({ title: nothing ? 'What it was for' : 'What it paid' }, parts.map((d) => forWhat(d))) : null,
    recordTechnical(ctx, idx, r, ['detail']),
  ];
}

function recordView(ctx: Ctx, idx: PersonIndex, r: MedRecord): Child[] {
  switch (r.kind) {
    case 'bill':
      return billView(ctx, idx, r);
    case 'payment':
      return paymentView(ctx, idx, r);
    case 'result':
      return resultView(ctx, idx, r);
    case 'medication':
      return medicationView(ctx, idx, r);
    case 'condition':
      return conditionView(ctx, idx, r);
    case 'allergy':
      return allergyView(ctx, idx, r);
    case 'immunization':
      return immunizationView(ctx, idx, r);
    case 'encounter':
      return encounterView(ctx, idx, r);
    case 'claim':
      return claimView(ctx, idx, r);
    case 'message':
      return messageView(ctx, idx, r);
    default:
      return otherView(ctx, idx, r);
  }
}

function documentView(ctx: Ctx, idx: PersonIndex, d: MedDocument, inError: boolean): Child[] {
  const textBox = h('div');
  const showText = button(
    'Show extracted text',
    () => {
      showText.remove();
      textBox.replaceChildren(h('p', { class: 'muted small' }, 'Reading…'));
      void ctx.store.text(idx.person).then((t) => {
        const body = t?.texts[d.id];
        const pieces = t && body ? ownText(idx, t, d.id) : [];
        textBox.replaceChildren(body ? h('pre', { class: 'text' }, pieces.map((p) => (p.off ? [h('mark', { class: 'not-shared' }, p.text), ' ', notShared()] : p.text))) : empty('No extracted text for this document.'));
      });
    },
    { small: true },
  );
  const same = d.same_statement_as ? idx.documents.find((x) => x.id === d.same_statement_as) : undefined;
  // One entered in error is in no bill, whatever statement it copies.
  const bill = d.doc_type === 'bill' && !inError ? billList(idx).find((b) => b.doc.id === (same ?? d).id) : undefined;
  const later = bill?.medrec && bill.replacedBy ? idx.documents.find((x) => x.id === bill.replacedBy) : undefined;
  // A statement a portal's bill lists is that bill's paper: what it owes is on the bill (0.9.15 and later).
  const portal = d.doc_type === 'bill' && !inError ? portalBillOf(idx, d) : undefined;
  const portalState = portal ? (portal.source?.status === 'cancelled' ? 'cancelled by the provider' : portal.settled ? 'paid' : portal.plan || portal.planOn ? 'on a payment plan' : portal.left ? `${formatMoney(portal.left)} left to pay` : undefined) : undefined;
  const paper = paperView(ctx, d);
  return [
    h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head card-head-paper' }, h('h1', null, documentTitle(d)), h('div', { class: 'chips-aside' }, differChip({ type: 'document', document: d }), chip(docTypeLabel(d.doc_type), 'muted'))),
      h('p', { class: 'muted' }, dotted([dateText(d.date), providerLink(ctx, idx, d.id, ['organization'], d.organization)])),
      labelNote(idx, d.id, d.organization),
      h('div', { class: 'row-actions' }, paper.button, driveLink(ctx, d.path, 'Open in Drive')),
      paper.panel,
      kv([
        ['Amount due', formatMoney(d.statement?.amount_due) && (inferredDue(d) || bill?.inferred) ? `${formatMoney(d.statement?.amount_due)}, ${INFERRED}` : formatMoney(d.statement?.amount_due)],
        ['Due', d.statement?.due_date ? dateText(d.statement.due_date) : undefined],
        ['Call', d.statement?.phone ? phoneLink(d.statement.phone) : undefined],
        ['Statement date', d.statement?.statement_date ? dateText(d.statement.statement_date) : undefined],
        ['Paid', d.doc_type === 'receipt' ? (formatMoney(d.statement?.amount_paid) ?? 'The amount could not be read') : bill?.payments.length ? bill.payments.map((p) => paymentText(p, true)).join(', ') : bill ? unreadText(bill.unread) : undefined],
        ['Paid on', d.doc_type === 'receipt' && d.statement?.paid_on ? dateText(d.statement.paid_on) : undefined],
        ['Claim', d.doc_type === 'bill' && selfPay(idx, d) ? 'None expected: no insurer is billed for this' : undefined],
        ['Left to pay', bill && (bill.settled || bill.payments.length) ? (bill.settled ? 'Nothing' : formatMoney(bill.plan?.left ?? bill.left)) : undefined],
        ['Later statement', later ? ['Its balance includes this one: ', link({ name: 'item', person: idx.person, id: later.id }, documentTitle(later))] : undefined],
        ['Same statement as', same ? link({ name: 'item', person: idx.person, id: same.id }, documentTitle(same)) : undefined],
        ['Its bill', portal ? [link({ name: 'item', person: idx.person, id: portal.doc.id }, `${portal.provider ?? 'The provider'}’s bill`), portalState ? `, ${portalState}` : ''] : undefined],
        ['Pages', d.pages !== undefined ? String(d.pages) : undefined],
      ]),
      bill && disputed(bill) ? conflictNote(idx.person, bill, otherVisit(idx, ctx.store.household, localDay(ctx.now()), bill, false)) : null,
      bill ? [markedPayments(ctx, idx, bill), paidControl(ctx, idx, bill), viewOnlyNote(ctx, idx, bill)] : null,
      d.text?.chars ? h('div', null, showText, textBox) : null,
    ),
    planCard(ctx, idx, bill),
    technical(
      card(
        { title: 'The file' },
        kv([
          ['Account', d.statement?.account],
          ['Size', bytes(d.size)],
          ['Type of file', d.media_type],
          ['Original name', d.original_name],
          ['Filed', dateTime(d.filed_at)],
          ['Came in', d.origin ? `${d.origin.kind}, ${d.origin.action}` : undefined],
          ['Text', d.text ? `${count(d.text.chars, 'character')}${d.text.ocr_pages ? `, ${count(d.text.ocr_pages, 'page')} read by OCR` : ''}` : undefined],
          ['Path', h('span', { class: 'mono small' }, d.path)],
        ]),
        d.near_duplicates?.length
          ? h(
              'div',
              { class: 'subcard' },
              h('h3', null, 'Likely duplicates'),
              d.near_duplicates.map((n) => {
                const o = idx.documents.find((x) => x.id === n.document);
                return h('p', null, link({ name: 'item', person: idx.person, id: n.document }, o ? documentTitle(o) : n.document), ` · ${Math.round(n.similarity * 100)}% similar text`);
              }),
            )
          : null,
      ),
      ...[d.provenance, ...(d.also_from ?? [])].map((p, i, all) => provenanceCard(ctx, idx, p, i, all.length)),
      card({ title: 'Identifiers' }, kv([['Document', h('code', null, d.id)], ['SHA-256', h('code', { class: 'wrap' }, d.sha256)]])),
    ),
  ];
}

function studyView(ctx: Ctx, idx: PersonIndex, st: ImagingStudy): Child[] {
  const report = st.report ? findItem(idx, st.report) : undefined;
  return [
    h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h1', null, studyTitle(st)), chip(st.modalities.join('/') || 'Imaging', 'muted')),
      h('p', { class: 'muted' }, dotted([dateText(st.date), providerLink(ctx, idx, st.id, ['facility'], st.facility)])),
      h('p', { class: 'small' }, 'Open it in the DICOM viewer on the Mac:'),
      command(`medrec images open ${st.id}`, ctx),
      h('div', { class: 'row-actions' }, driveLink(ctx, st.path, 'The study’s folder in Drive')),
      kv([
        ['Body part', st.body_part],
        ['Referred by', st.referring],
        ['Images', `${count(st.instances, 'image')} in ${count(st.series.length, 'series', 'series')}`],
        ['Report', report && !('inError' in report) ? link({ name: 'item', person: idx.person, id: st.report! }, report.type === 'document' ? documentTitle(report.document) : report.type === 'record' ? recordTitle(report.record) : 'Report') : undefined],
      ]),
    ),
    technical(
      card(
        { title: 'The study' },
        kv([
          ['Accession', st.accession],
          ['Size', bytes(st.size)],
          ['Filed', dateTime(st.filed_at)],
          ['Study UID', h('code', { class: 'wrap' }, st.study_uid)],
        ]),
      ),
      st.series.length
        ? card(
            { title: 'Series' },
            h(
              'table',
              { class: 'table' },
              h('thead', null, h('tr', null, h('th', null, 'Number'), h('th', null, 'Modality'), h('th', null, 'Description'), h('th', null, 'Images'))),
              h('tbody', null, st.series.map((se) => h('tr', null, h('td', null, se.number !== undefined ? String(se.number) : ''), h('td', null, se.modality ?? ''), h('td', null, se.description ?? ''), h('td', { class: 'num' }, String(Object.keys(se.instances ?? {}).length))))),
            ),
          )
        : null,
      ...st.provenance.map((p, i) => provenanceCard(ctx, idx, p, i, st.provenance.length)),
    ),
  ];
}

export function itemView(ctx: Ctx, personId: string, id: string): HTMLElement {
  const person = ctx.store.person(personId);
  const idx = ctx.store.index(personId);
  const back = person ? h('p', null, link({ name: 'health', who: personId }, icon('back', 16), ` ${called(person)}`)) : null;
  if (!person || !idx) return card({}, empty('This person is not in the records folder.'));
  const item = findItem(idx, id);
  if (!item) return h('div', { class: 'stack' }, back, card({}, empty('This record is not in the index. It may have been merged or removed by medrec.')));
  const body = item.type === 'record' ? recordView(ctx, idx, item.record) : item.type === 'document' ? documentView(ctx, idx, item.document, !!item.inError) : studyView(ctx, idx, item.study);
  return h('div', { class: 'stack' }, back, partOfEvent(ctx, personId, idx, id), partNote(partSays(idx, id)), errorCard(ctx, idx, id, item), ...body);
}
