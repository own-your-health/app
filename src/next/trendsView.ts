// Trends: one person's watch or band data over a window ending on the newest
// day it has. Sleep, resting heart rate, heart-rate variability, blood
// oxygen, weight and steps lead, each with its average, its latest value, a
// line over the window and a table of every value; anything else the watch
// gives is listed by medrec's name. Nothing here is private or shared: it is
// that person's, shown to whoever opens them, as medrec answers.

import { hasWearables, trendsOf, windowOf, type Trend, type TrendPoint, type WearableSession } from '../model/wearables';
import type { Person, PersonIndex } from '../model/types';
import type { ResultPoint } from '../model/records';
import { unitText } from '../model/result';
import { called } from '../model/people';
import { resultChart } from '../ui/chart';
import { card, empty, type Ctx } from '../ui/components';
import { h } from '../ui/dom';
import { count, dateText } from '../ui/format';
import { href } from '../ui/router';

/** How many days Trends can show, the first its default. */
export const TREND_DAYS = [30, 7, 90, 365] as const;
export type TrendDays = (typeof TREND_DAYS)[number];

const DAYS_WORDS: Record<TrendDays, string> = { 7: '7 days', 30: '30 days', 90: '90 days', 365: 'Year' };

interface Kind {
  title: string;
  /** The unit medrec gives it in, which the words below assume. */
  unit?: string;
  /** What the average is of: "a night", "a day". */
  per: string;
  /** The value in words. */
  text: (v: number) => string;
  /** What the chart draws: a value in the chart's unit, and that unit's name. */
  chart?: { value: (v: number) => number; unit: string };
}

const round = (v: number, digits: number) => v.toLocaleString(undefined, { maximumFractionDigits: digits });
const minutes = (v: number) => {
  const m = Math.round(v);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

const KINDS: Record<string, Kind> = {
  sleep: { title: 'Sleep', per: 'a day', text: minutes, chart: { value: (v) => Math.round((v / 60) * 100) / 100, unit: 'hours' } },
  'daily-resting-heart-rate': { title: 'Resting heart rate', unit: '/min', per: 'a day', text: (v) => `${round(v, 0)} beats a minute` },
  'daily-heart-rate-variability': { title: 'Heart rate variability', unit: 'ms', per: 'a day', text: (v) => `${round(v, 1)} ms` },
  'daily-oxygen-saturation': { title: 'Blood oxygen', unit: '%', per: 'a day', text: (v) => `${round(v, 1)}%` },
  weight: { title: 'Weight', unit: 'kg', per: 'a reading', text: (v) => `${round(v, 1)} kg` },
  steps: { title: 'Steps', unit: 'steps', per: 'a day', text: (v) => `${round(v, 0)} steps` },
};

/** A value of a kind the app has no words for: the number and medrec's unit. */
const plain = (unit: string | undefined) => (v: number) => {
  const u = unit ? (unitText(unit) ?? unit) : '';
  return u ? `${round(v, 2)} ${u}` : round(v, 2);
};

/** The app's words for a kind, in the unit they assume; in another unit, its number in that unit. */
const kindOf = (t: Trend): Kind => {
  const k = KINDS[t.type];
  if (!k) return { title: t.name, per: 'a day', text: plain(t.unit) };
  return k.unit && t.unit && t.unit !== k.unit ? { ...k, text: plain(t.unit) } : k;
};

/** A time of day as the watch wrote it, in its own zone: "11:10 PM". */
function clock(iso: string | undefined): string | null {
  const m = iso ? /T(\d{2}):(\d{2})/.exec(iso) : null;
  if (!m) return null;
  return new Date(Date.UTC(2000, 0, 1, Number(m[1]), Number(m[2]))).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
}

/** The day and, for a reading of a time of day, its time. */
const when = (p: TrendPoint) => [dateText(p.date), clock(p.time)].filter(Boolean).join(', ');

function chartOf(t: Trend, k: Kind): HTMLElement | null {
  const c = k.chart;
  const points: ResultPoint[] = t.points.map((p) => ({ id: p.id, date: p.date, value: c ? c.value(p.value) : p.value, text: k.text(p.value), ...(c ? { unit: c.unit } : t.unit ? { unit: t.unit } : {}) }));
  return resultChart(points, c?.unit ?? t.unit, k.title);
}

function table(head: string[], rows: string[][]): HTMLElement {
  return h(
    'table',
    { class: 'table trend-table' },
    h('thead', null, h('tr', null, head.map((x) => h('th', { scope: 'col' }, x)))),
    h('tbody', null, rows.map((r) => h('tr', null, r.map((x) => h('td', null, x))))),
  );
}

const sessionRow = (s: WearableSession): string[] => [
  dateText(s.date),
  [clock(s.start), clock(s.end)].every(Boolean) ? `${clock(s.start)} to ${clock(s.end)}` : '',
  s.value !== undefined && (s.unit ?? 'min') === 'min' ? minutes(s.value) : s.value !== undefined ? `${round(s.value, 2)} ${s.unit ?? ''}`.trim() : '',
  s.note ?? '',
];

function trendCard(t: Trend): HTMLElement {
  const k = kindOf(t);
  const said = [t.average !== undefined ? `Average ${k.text(t.average)} ${k.per}` : null, t.latest ? `latest ${k.text(t.latest.value)} on ${when(t.latest)}` : null].filter(Boolean).join(' · ');
  const chart = chartOf(t, k);
  const rows = t.type === 'sleep' ? table(['Day', 'Time', 'Asleep', 'Note'], (t.sessions ?? []).map(sessionRow)) : table(['Day', k.title], [...t.points].reverse().map((p) => [when(p), k.text(p.value)]));
  const listed = t.type === 'sleep' ? count(t.sessions?.length ?? 0, 'sleep') : count(t.points.length, t.points.some((p) => p.time) ? 'reading' : 'day');
  return card(
    { title: k.title, class: 'trend' },
    h('p', null, said),
    t.type === 'sleep' && (t.sessions?.length ?? 0) > t.points.length ? h('p', { class: 'small muted' }, 'A day counts every sleep on it, a nap too.') : null,
    chart ? h('div', { class: 'chart-box' }, chart) : null,
    chart && k.chart ? h('p', { class: 'small muted' }, `The line is in ${k.chart.unit}.`) : null,
    h('details', { class: 'trend-each' }, h('summary', null, `Each one: ${listed}`), rows),
  );
}

function moreCard(more: Trend[], sessions: { name: string; count: number }[]): HTMLElement | null {
  if (!more.length && !sessions.length) return null;
  const rows = [
    ...more.map((t) => {
      const k = kindOf(t);
      return [t.name, t.latest ? `${k.text(t.latest.value)} on ${when(t.latest)}` : '', t.average !== undefined ? k.text(t.average) : '', count(t.points.length, 'day')];
    }),
    ...sessions.map((s) => [s.name, '', '', count(s.count, 'session')]),
  ];
  return card({ title: 'More from the watch' }, table(['What', 'Latest', 'Average', 'In this window'], rows));
}

export function trendsPage(ctx: Ctx, p: Person, idx: PersonIndex, days: TrendDays, head: (title: string, lead: string) => HTMLElement[]): HTMLElement {
  const w = idx.wearables;
  const name = called(p);
  const unread = idx.wearablesUnread ? h('p', { class: 'small muted' }, idx.wearablesUnread) : null;
  if (!hasWearables(w)) {
    return h('div', { class: 'stack health trends' }, ...head(`${name}’s trends`, 'From a watch or band: sleep, heart rate, blood oxygen, weight and steps.'), unread, empty(`No watch or band data for ${name} yet. On the Mac, medrec imports it from googlehealth.`));
  }
  const win = windowOf(w, days)!;
  const { lead, more, sessions } = trendsOf(w, win);
  const picker = h(
    'div',
    { class: 'chips', role: 'group', 'aria-label': 'How many days' },
    TREND_DAYS.map((d) => {
      const on = d === days;
      return h('a', { class: ['filter', on ? 'filter-on' : null], href: href({ name: 'health', view: 'trends', who: p.id, ...(d === TREND_DAYS[0] ? {} : { days: d }) }), 'aria-current': on ? 'page' : false }, DAYS_WORDS[d]);
    }),
  );
  return h(
    'div',
    { class: 'stack health trends' },
    ...head(`${name}’s trends`, `From a watch or band: ${dateText(win.from)} to ${dateText(win.to)}, the newest day it has.`),
    unread,
    picker,
    ...lead.map(trendCard),
    lead.length ? null : empty(`Nothing from the watch in these ${count(days, 'day')}.`),
    moreCard(more, sessions),
  );
}
