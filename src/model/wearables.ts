// A person's watch or band data, as medrec files it from googlehealth
// (`views/<pid>/wearables.json`, `medrec-wearables/v1`, 0.9.23 and later):
// daily series and readings, oldest first, and sessions (sleep, exercise),
// each on the day it is of. It is never part of an answer about the
// household, and no private rule applies to it: like anything about one
// person, it shows to whoever opens that person.
import { FolderError, isObject } from './parse';

export const WEARABLES_SCHEMA = 'medrec-wearables/v1';

export interface WearablePart {
  name: string;
  value: number;
  unit?: string;
}

export interface WearablePoint {
  id: string;
  /** The day it is of (YYYY-MM-DD). */
  date: string;
  value: number;
  /** For a reading taken at a time of day, such as a weighing. */
  time?: string;
  parts: WearablePart[];
}

export interface WearableSeries {
  type: string;
  name: string;
  unit?: string;
  points: WearablePoint[];
}

export interface WearableSession {
  id: string;
  type: string;
  name: string;
  /** The day it counts on: a night's sleep, the morning it ends. */
  date: string;
  start?: string;
  end?: string;
  value?: number;
  unit?: string;
  note?: string;
  parts: WearablePart[];
}

export interface Wearables {
  series: WearableSeries[];
  sessions: WearableSession[];
  /** How many entries were left out for lacking what the page relies on: a newer shape, which the page says. */
  dropped?: number;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject) : []);

function parts(v: unknown): WearablePart[] {
  return list(v)
    .filter((p) => isStr(p.name) && isNum(p.value))
    .map((p) => ({ name: p.name as string, value: p.value as number, ...(isStr(p.unit) ? { unit: p.unit } : {}) }));
}

function point(p: Record<string, unknown>): WearablePoint[] {
  if (!isStr(p.id) || !isStr(p.date) || !DAY.test(p.date) || !isNum(p.value)) return [];
  return [{ id: p.id, date: p.date, value: p.value, ...(isStr(p.time) ? { time: p.time } : {}), parts: parts(p.parts) }];
}

function series(s: Record<string, unknown>): WearableSeries[] {
  if (!isStr(s.type)) return [];
  const name = isStr(s.name) && s.name ? s.name : s.type;
  return [{ type: s.type, name, ...(isStr(s.unit) ? { unit: s.unit } : {}), points: list(s.points).flatMap(point) }];
}

function session(s: Record<string, unknown>): WearableSession[] {
  if (!isStr(s.id) || !isStr(s.type) || !isStr(s.date) || !DAY.test(s.date)) return [];
  return [
    {
      id: s.id,
      type: s.type,
      name: isStr(s.name) && s.name ? s.name : s.type,
      date: s.date,
      ...(isStr(s.start) ? { start: s.start } : {}),
      ...(isStr(s.end) ? { end: s.end } : {}),
      ...(isNum(s.value) ? { value: s.value } : {}),
      ...(isStr(s.unit) ? { unit: s.unit } : {}),
      ...(isStr(s.note) && s.note ? { note: s.note } : {}),
      parts: parts(s.parts),
    },
  ];
}

/** A person's wearables.json; entries missing what the page relies on are dropped. */
export function parseWearables(raw: unknown, person: string): Wearables {
  if (!isObject(raw) || raw.schema !== WEARABLES_SCHEMA) throw new FolderError('malformed', 'it is not medrec’s file of watch data.');
  if (raw.person !== person) throw new FolderError('malformed', 'it is for someone else.');
  const rawSeries = list(raw.series);
  const read = rawSeries.flatMap(series);
  const sessions = list(raw.sessions).flatMap(session);
  const given = rawSeries.length + rawSeries.reduce((n, s) => n + list(s.points).length, 0) + list(raw.sessions).length;
  const kept = read.length + read.reduce((n, s) => n + s.points.length, 0) + sessions.length;
  return { series: read, sessions, ...(given > kept ? { dropped: given - kept } : {}) };
}

export const hasWearables = (w: Wearables | undefined): w is Wearables => !!w && (w.series.some((s) => s.points.length > 0) || w.sessions.length > 0);

/** The newest day anything is of. */
export function newestDay(w: Wearables): string | undefined {
  const days = [...w.series.flatMap((s) => s.points.map((p) => p.date)), ...w.sessions.map((s) => s.date)];
  return days.length ? days.reduce((a, b) => (b > a ? b : a)) : undefined;
}

/** The day `n` days before `day` (YYYY-MM-DD), by the calendar. */
export function daysBefore(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

/** The window Trends shows: `days` days ending on the newest day with data. */
export interface TrendWindow {
  from: string;
  to: string;
  days: number;
}

export function windowOf(w: Wearables, days: number): TrendWindow | undefined {
  const to = newestDay(w);
  return to ? { from: daysBefore(to, days - 1), to, days } : undefined;
}

const within = (date: string, win: TrendWindow) => date >= win.from && date <= win.to;

/** One value on a day's line: a daily value, a reading, or a day's sleep. */
export interface TrendPoint {
  id: string;
  date: string;
  value: number;
  time?: string;
}

/** What Trends draws of one kind of data in the window. */
export interface Trend {
  type: string;
  /** medrec's name, for a type the app has no words of its own for. */
  name: string;
  unit?: string;
  points: TrendPoint[];
  latest?: TrendPoint;
  average?: number;
  /** The sessions behind a day's sleep, newest first. */
  sessions?: WearableSession[];
}

/** The kinds Trends leads with, in its order. */
export const TREND_TYPES = ['sleep', 'daily-resting-heart-rate', 'daily-heart-rate-variability', 'daily-oxygen-saturation', 'weight', 'steps'] as const;

const averageOf = (pts: TrendPoint[]) => (pts.length ? pts.reduce((n, p) => n + p.value, 0) / pts.length : undefined);

function trendOf(type: string, name: string, unit: string | undefined, points: TrendPoint[]): Trend {
  const latest = points[points.length - 1];
  const average = averageOf(points);
  return { type, name, ...(unit ? { unit } : {}), points, ...(latest ? { latest } : {}), ...(average !== undefined ? { average } : {}) };
}

/**
 * A day's sleep: every sleep session counted on that day, a nap beside a
 * night's sleep included, in minutes. Sessions in another unit, or with no
 * value, are listed but not added.
 */
export function sleepTrend(w: Wearables, win: TrendWindow): Trend {
  const sessions = w.sessions.filter((s) => s.type === 'sleep' && within(s.date, win));
  const byDay = new Map<string, WearableSession[]>();
  for (const s of sessions) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);
  const points = [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .flatMap(([date, xs]) => {
      const counted = xs.filter((s) => s.value !== undefined && (s.unit ?? 'min') === 'min');
      return counted.length ? [{ id: counted[0]!.id, date, value: counted.reduce((n, s) => n + s.value!, 0) }] : [];
    });
  return { ...trendOf('sleep', sessions[0]?.name ?? 'Sleep', 'min', points), sessions: [...sessions].reverse() };
}

/** A series' values in the window, each reading its own point. */
export function seriesTrend(s: WearableSeries, win: TrendWindow): Trend {
  return trendOf(
    s.type,
    s.name,
    s.unit,
    s.points.filter((p) => within(p.date, win)).map((p) => ({ id: p.id, date: p.date, value: p.value, ...(p.time ? { time: p.time } : {}) })),
  );
}

/** What Trends shows: the six it leads with, where there is any, and every other kind by medrec's name. */
export function trendsOf(w: Wearables, win: TrendWindow): { lead: Trend[]; more: Trend[]; sessions: { type: string; name: string; count: number }[] } {
  const lead: Trend[] = [];
  for (const type of TREND_TYPES) {
    if (type === 'sleep') {
      const t = sleepTrend(w, win);
      if (t.points.length || t.sessions?.length) lead.push(t);
      continue;
    }
    const s = w.series.find((x) => x.type === type);
    if (!s) continue;
    const t = seriesTrend(s, win);
    if (t.points.length) lead.push(t);
  }
  const more = w.series
    .filter((s) => !(TREND_TYPES as readonly string[]).includes(s.type))
    .map((s) => seriesTrend(s, win))
    .filter((t) => t.points.length);
  const counts = new Map<string, { type: string; name: string; count: number }>();
  for (const s of w.sessions) {
    if (s.type === 'sleep' || !within(s.date, win)) continue;
    const c = counts.get(s.type) ?? { type: s.type, name: s.name, count: 0 };
    c.count += 1;
    counts.set(s.type, c);
  }
  return { lead, more, sessions: [...counts.values()] };
}
