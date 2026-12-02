// Routes live in the URL fragment, so every person and record has a stable
// link (`#/p/<person id>/r/<record id>`) that works on GitHub Pages without a
// server. Ids are medrec's (`p_…`, `r_…`, `d_…`, `m_…`, `s_…`), which name
// nothing about the person or the record.

import type { InviteRole } from '../model/access';
import { PROVIDER_FIELDS, type ProviderField } from '../model/providers';

export const SECTIONS = [
  'overview',
  'timeline',
  'results',
  'medicines',
  'conditions',
  'allergies',
  'immunizations',
  'claims',
  'documents',
  'imaging',
  'search',
] as const;
export type Section = (typeof SECTIONS)[number];
/** The sections that are still pages: a person's full lists, reached from Health. The others moved (see `moved`). */
export const LIST_SECTIONS = ['results', 'medicines', 'conditions', 'allergies', 'immunizations', 'imaging'] as const;
export type ListSection = (typeof LIST_SECTIONS)[number];
export const isListSection = (s: Section): s is ListSection => (LIST_SECTIONS as readonly string[]).includes(s);

export const SECTION_LABELS: Record<Section, string> = {
  overview: 'Overview',
  timeline: 'Timeline',
  results: 'Results',
  medicines: 'Medicines',
  conditions: 'Conditions',
  allergies: 'Allergies',
  immunizations: 'Immunizations',
  claims: 'Claims and bills',
  documents: 'Documents',
  imaging: 'Imaging',
  search: 'Search',
};

/** What the costs screen can be narrowed to, and what it can break costs down by. */
export const COST_FILTERS = ['person', 'provider', 'category', 'month', 'code'] as const;
export type CostFilterBy = (typeof COST_FILTERS)[number];
export const COST_BY = ['person', 'provider', 'category'] as const;
export type CostBy = (typeof COST_BY)[number];
export interface CostFilter {
  by: CostFilterBy;
  key: string;
}

const COST_PERIOD = /^(plan|plan-1|\d{4}|all)$/;

export type Route =
  | { name: 'home' }
  // `period`: plan (this plan year), plan-1, a calendar year, or all; `only`: the drill-down, one key per kind.
  | { name: 'costs'; period?: string; by?: CostBy; only?: CostFilter[] }
  | { name: 'settings' }
  | { name: 'sources' }
  // `words`: search every word as written, not the concept a word names (?words=1).
  // `who`: the person the search's filter starts on, from a person's own search before the redesign.
  | { name: 'search'; query?: string; words?: true; who?: string }
  | { name: 'source'; source: string }
  | { name: 'person'; person: string; section: Section; sub?: string; query?: string; words?: true }
  | { name: 'item'; person: string; id: string }
  // An event: a visit, stay, test or fill, with its claims and papers.
  | { name: 'event'; person: string; id: string }
  // A medicine, by any record of it: its prescriptions and fills.
  | { name: 'medicine'; person: string; id: string }
  // The provider an item names in a field, so its name is in no address: one person's items, or (`all`) everyone's.
  | { name: 'provider'; person: string; id: string; field: ProviderField; all?: true }
  // The calendar: a month (YYYY-MM) and a chosen day, the list (from the newest month, or before one), or what is ahead, for everyone or one person.
  | { name: 'calendar'; view?: 'list' | 'ahead'; month?: string; who?: string; day?: string; before?: string }
  // Money, for everyone or one person: the year (in a `period` as the costs screen's), the bills, those worth a
  // call (and the bill a row named), or where the money went (by network price, by your share, or by network discount).
  | { name: 'money'; view?: MoneyView; who?: string; bill?: string; period?: string; sort?: 'share' | 'discount' }
  // Health: each person's standing, one person's page, the sheet to hand their doctor, or their watch's trends over `days`.
  | { name: 'health'; view?: 'doctor' | 'trends'; who?: string; days?: 7 | 90 | 365 }
  | { name: 'papers'; who?: string }
  | { name: 'news' }
  | { name: 'updates'; month?: string; person?: string; entry?: string }
  | { name: 'access' }
  | { name: 'invite'; step: InviteStep; role?: InviteRole }
  | { name: 'remove'; id: string }
  | { name: 'join'; folder: string }
  | { name: 'huishouden'; hh: string }
  | { name: 'not_found' };

const ID = /^[a-z]_[a-z2-7]{20}$|^[A-Za-z0-9_.-]{1,80}$/;
/** A Drive folder's id. */
const FOLDER_ID = /^[A-Za-z0-9_-]{10,100}$/;
/** The invitation's steps: before, the role, Google's page, and what Drive says after. */
export type InviteStep = 'before' | 'role' | 'drive' | 'done';
const INVITE_STEPS: readonly string[] = ['before', 'role', 'drive', 'done'];

/** Money's pages under its landing, the year: `#/money/<view>`. */
export const MONEY_VIEWS = ['bills', 'calls', 'events'] as const;
export type MoneyView = (typeof MONEY_VIEWS)[number];

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const [pathPart = '', queryPart = ''] = raw.split('?', 2);
  const parts = pathPart.split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return '';
    }
  });
  const query = new URLSearchParams(queryPart);
  if (parts.length === 0) return { name: 'home' };
  const [head, a, b, c] = parts;
  if (head === 'settings' && parts.length === 1) return { name: 'settings' };
  if (head === 'sources' && parts.length === 1) return { name: 'sources' };
  if (head === 'new' && parts.length === 1) return { name: 'news' };
  const updatesMonth = /^\d{4}-\d{2}$/.test(query.get('month') ?? '') ? { month: query.get('month')! } : {};
  if (head === 'updates' && parts.length === 1) return { name: 'updates', ...updatesMonth };
  // A line's page carries its month, so a line of an older month opens from a link.
  if (head === 'updates' && a && ID.test(a) && b && ID.test(b) && parts.length === 3) return { name: 'updates', person: a, entry: b, ...updatesMonth };
  if (head === 'access' && parts.length === 1) return { name: 'access' };
  if (head === 'access' && a === 'invite' && parts.length <= 3) {
    const step = (b ?? 'before') as InviteStep;
    const role = query.get('role');
    if (INVITE_STEPS.includes(step)) return { name: 'invite', step, ...(role === 'viewer' || role === 'editor' ? { role } : {}) };
  }
  if (head === 'access' && a === 'remove' && b && ID.test(b) && parts.length === 3) return { name: 'remove', id: b };
  if (head === 'join' && a && FOLDER_ID.test(a) && parts.length === 2) return { name: 'join', folder: a };
  if (head === 'costs' && parts.length === 1) return costsRoute(query);
  if (head === 'calendar' && parts.length === 1) return calendarRoute(query);
  if (head === 'health' && (parts.length === 1 || (parts.length === 2 && (a === 'doctor' || a === 'trends')))) {
    const who = query.get('who') ?? '';
    const days = Number(query.get('days'));
    const view = a === 'doctor' || a === 'trends' ? { view: a as 'doctor' | 'trends' } : {};
    return { name: 'health', ...view, ...(ID.test(who) ? { who } : {}), ...(a === 'trends' && (days === 7 || days === 90 || days === 365) ? { days } : {}) };
  }
  if (head === 'papers' && parts.length === 1) {
    const who = query.get('who') ?? '';
    return { name: 'papers', ...(ID.test(who) ? { who } : {}) };
  }
  if (head === 'money' && (parts.length === 1 || (parts.length === 2 && (MONEY_VIEWS as readonly string[]).includes(a ?? '')))) {
    const who = query.get('who') ?? '';
    const bill = query.get('bill') ?? '';
    const view = a as MoneyView | undefined;
    const period = query.get('period') ?? '';
    const yearly = !view || view === 'events';
    return {
      name: 'money',
      ...(view ? { view } : {}),
      ...(ID.test(who) ? { who } : {}),
      ...(view === 'calls' && ID.test(bill) ? { bill } : {}),
      ...(yearly && COST_PERIOD.test(period) ? { period } : {}),
      ...(view === 'events' && (query.get('sort') === 'share' || query.get('sort') === 'discount') ? { sort: query.get('sort') as 'share' | 'discount' } : {}),
    };
  }
  if (head === 'search' && parts.length === 1) {
    const q = query.get('q') ?? undefined;
    const who = query.get('who') ?? '';
    return { name: 'search', ...(q ? { query: q } : {}), ...(q && query.get('words') === '1' ? { words: true as const } : {}), ...(ID.test(who) ? { who } : {}) };
  }
  if (head === 's' && a && ID.test(a) && parts.length === 2) return { name: 'source', source: a };
  if (head === 'hh' && a && ID.test(a) && parts.length === 2) return { name: 'huishouden', hh: a };
  if (head === 'p' && a && ID.test(a)) {
    if (!b) return { name: 'person', person: a, section: 'overview' };
    if (b === 'r' && c && ID.test(c) && parts.length === 4) return { name: 'item', person: a, id: c };
    if (b === 'e' && c && ID.test(c) && parts.length === 4) return { name: 'event', person: a, id: c };
    if (b === 'm' && c && ID.test(c) && parts.length === 4) return { name: 'medicine', person: a, id: c };
    const field = PROVIDER_FIELDS.find((f) => f === parts[4]);
    // `all=1` is everyone's, and any other value the person's: the item in the path is theirs either way.
    if (b === 'provider' && c && ID.test(c) && field && parts.length === 5) return { name: 'provider', person: a, id: c, field, ...(query.get('all') === '1' ? { all: true as const } : {}) };
    if ((SECTIONS as readonly string[]).includes(b)) {
      const section = b as Section;
      const q = query.get('q') ?? undefined;
      if (c !== undefined && section === 'results' && parts.length === 4) return { name: 'person', person: a, section, sub: c };
      if (c === 'all' && section === 'timeline' && parts.length === 4) return { name: 'person', person: a, section, sub: c };
      if (parts.length === 3) return { name: 'person', person: a, section, ...(q !== undefined ? { query: q } : {}), ...(q && section === 'search' && query.get('words') === '1' ? { words: true as const } : {}) };
    }
  }
  return { name: 'not_found' };
}

function costsRoute(query: URLSearchParams): Route {
  const period = query.get('period') ?? '';
  const by = query.get('by') ?? '';
  const only = new Map<CostFilterBy, string>();
  for (const f of query.getAll('only')) {
    const at = f.indexOf(':');
    const kind = f.slice(0, at) as CostFilterBy;
    const key = f.slice(at + 1);
    if (at > 0 && COST_FILTERS.includes(kind) && key.length > 0 && key.length <= 120) only.set(kind, key);
  }
  return {
    name: 'costs',
    ...(COST_PERIOD.test(period) ? { period } : {}),
    ...(COST_BY.includes(by as CostBy) ? { by: by as CostBy } : {}),
    ...(only.size ? { only: [...only].map(([k, key]) => ({ by: k, key })) } : {}),
  };
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
/** A calendar day that exists: not Feb 31. */
const isDay = (d: string) => DAY.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

function calendarRoute(query: URLSearchParams): Route {
  const asked = query.get('view');
  const view = asked === 'list' || asked === 'ahead' ? asked : undefined;
  const month = query.get('month') ?? '';
  const before = query.get('before') ?? '';
  const who = query.get('who') ?? '';
  const day = query.get('day') ?? '';
  return {
    name: 'calendar',
    ...(view ? { view } : {}),
    ...(!view && MONTH.test(month) ? { month } : {}),
    ...(ID.test(who) ? { who } : {}),
    ...(!view && isDay(day) ? { day, month: day.slice(0, 7) } : {}),
    ...(view === 'list' && MONTH.test(before) ? { before } : {}),
  };
}

function calendarQuery(r: Extract<Route, { name: 'calendar' }>): string {
  const q = new URLSearchParams();
  if (r.view) q.set('view', r.view);
  if (r.month && !r.view) q.set('month', r.month);
  if (r.before && r.view === 'list') q.set('before', r.before);
  if (r.day && !r.view) q.set('day', r.day);
  if (r.who) q.set('who', r.who);
  const t = q.toString();
  return t ? `?${t}` : '';
}

function moneyQuery(r: Extract<Route, { name: 'money' }>): string {
  const q = new URLSearchParams();
  if (r.who) q.set('who', r.who);
  if (r.bill && r.view === 'calls') q.set('bill', r.bill);
  if (r.period && (!r.view || r.view === 'events')) q.set('period', r.period);
  if (r.sort && r.view === 'events') q.set('sort', r.sort);
  const t = q.toString();
  return t ? `?${t}` : '';
}

function costsQuery(r: Extract<Route, { name: 'costs' }>): string {
  const q = new URLSearchParams();
  if (r.period) q.set('period', r.period);
  if (r.by) q.set('by', r.by);
  for (const f of r.only ?? []) q.append('only', `${f.by}:${f.key}`);
  const t = q.toString();
  return t ? `?${t}` : '';
}

function searchQuery(q: string | undefined, words: true | undefined, who?: string): string {
  const t = new URLSearchParams({ ...(q ? { q } : {}), ...(q && words ? { words: '1' } : {}), ...(who ? { who } : {}) }).toString();
  return t ? `?${t}` : '';
}

/**
 * Where an address of the person page from before the redesign now lives, so
 * links and bookmarks still open: the overview is the person's Health, the
 * timeline their calendar's list, claims and bills their Money, and their
 * search the search, its filter on them, and their documents their Papers.
 * Undefined for an address that did not move.
 */
export function moved(r: Route): Route | undefined {
  if (r.name !== 'person') return undefined;
  switch (r.section) {
    case 'overview':
      return { name: 'health', who: r.person };
    case 'timeline':
      return { name: 'calendar', view: 'list', who: r.person };
    case 'claims':
      return { name: 'money', who: r.person };
    case 'search':
      return { name: 'search', ...(r.query ? { query: r.query } : {}), ...(r.query && r.words ? { words: true as const } : {}), who: r.person };
    case 'documents':
      return { name: 'papers', who: r.person };
    default:
      return undefined;
  }
}

export function href(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'settings':
      return '#/settings';
    case 'sources':
      return '#/sources';
    case 'costs':
      return `#/costs${costsQuery(route)}`;
    case 'calendar':
      return `#/calendar${calendarQuery(route)}`;
    case 'money':
      return `#/money${route.view ? `/${route.view}` : ''}${moneyQuery(route)}`;
    case 'health':
      return `#/health${route.view ? `/${route.view}` : ''}${route.who ? `?${new URLSearchParams({ who: route.who, ...(route.view === 'trends' && route.days ? { days: String(route.days) } : {}) })}` : ''}`;
    case 'news':
      return '#/new';
    case 'updates':
      return `#/updates${route.person && route.entry ? `/${encodeURIComponent(route.person)}/${encodeURIComponent(route.entry)}` : ''}${route.month ? `?${new URLSearchParams({ month: route.month })}` : ''}`;
    case 'access':
      return '#/access';
    case 'invite':
      return `#/access/invite${route.step === 'before' ? '' : `/${route.step}`}${route.role ? `?${new URLSearchParams({ role: route.role })}` : ''}`;
    case 'remove':
      return `#/access/remove/${encodeURIComponent(route.id)}`;
    case 'join':
      return `#/join/${encodeURIComponent(route.folder)}`;
    case 'papers':
      return `#/papers${route.who ? `?${new URLSearchParams({ who: route.who })}` : ''}`;
    case 'search':
      return `#/search${searchQuery(route.query, route.words, route.who)}`;
    case 'source':
      return `#/s/${encodeURIComponent(route.source)}`;
    case 'huishouden':
      return `#/hh/${encodeURIComponent(route.hh)}`;
    case 'item':
      return `#/p/${encodeURIComponent(route.person)}/r/${encodeURIComponent(route.id)}`;
    case 'event':
      return `#/p/${encodeURIComponent(route.person)}/e/${encodeURIComponent(route.id)}`;
    case 'medicine':
      return `#/p/${encodeURIComponent(route.person)}/m/${encodeURIComponent(route.id)}`;
    case 'provider':
      return `#/p/${encodeURIComponent(route.person)}/provider/${encodeURIComponent(route.id)}/${route.field}${route.all ? '?all=1' : ''}`;
    case 'person': {
      let h = `#/p/${encodeURIComponent(route.person)}`;
      if (route.section !== 'overview' || route.sub || route.query) h += `/${route.section}`;
      if (route.sub) h += `/${encodeURIComponent(route.sub)}`;
      if (route.query) h += searchQuery(route.query, route.words);
      return h;
    }
    case 'not_found':
      return '#/';
  }
}
