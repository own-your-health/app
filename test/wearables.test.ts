// A watch's data, as medrec 0.9.23 writes it (test/fixtures/wearables-0923,
// scripts/wearable-fixtures.mjs): read into its own view, and left out of
// every other list.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { parseIndex } from '../src/model/parse';
import { daysBefore, hasWearables, parseWearables, trendsOf, windowOf, type Wearables } from '../src/model/wearables';
import { folderOf, wearableFiles } from './helpers';

const files = wearableFiles();
const household = JSON.parse(files['household.json']!) as { people: { id: string; name: string; folder: string }[] };
const ash = household.people.find((p) => p.name === 'Ash Example')!;
const bea = household.people.find((p) => p.name === 'Bea Example')!;
const md5Hex = (text: string) => createHash('md5').update(text).digest('hex');
const fileOf = (pid: string) => Object.entries(files).find(([path]) => path.startsWith(`views/${pid}/wearables.`))![1];

describe('wearables.json', () => {
  it('is read as medrec writes it: series by type, points and sessions oldest first', () => {
    const w = parseWearables(JSON.parse(fileOf(ash.id)), ash.id);
    expect(w.series.map((s) => s.type)).toEqual(['active-zone-minutes', 'daily-heart-rate-variability', 'daily-oxygen-saturation', 'daily-resting-heart-rate', 'steps', 'weight']);
    const steps = w.series.find((s) => s.type === 'steps')!;
    expect([steps.points.length, steps.points[0]!.date, steps.points.at(-1)!.date]).toEqual([37, '2026-10-13', '2026-11-18']);
    expect(w.series.find((s) => s.type === 'daily-oxygen-saturation')!.points[0]!.parts.map((p) => p.name)).toEqual(['Lower bound', 'Upper bound']);
    expect(w.sessions.filter((s) => s.type === 'sleep')).toHaveLength(38);
    expect(w.sessions.filter((s) => s.type === 'exercise').map((s) => s.date)).toEqual(['2026-10-20', '2026-11-10']);
  });

  it('is empty for someone with no watch', () => {
    const w = parseWearables(JSON.parse(fileOf(bea.id)), bea.id);
    expect([w, hasWearables(w)]).toEqual([{ series: [], sessions: [] }, false]);
  });

  it('is refused when it is not medrec’s, or is someone else’s; an entry without what the page needs is dropped', () => {
    expect(() => parseWearables({ schema: 'medrec-wearables/v2', person: ash.id }, ash.id)).toThrow('not medrec’s file of watch data');
    expect(() => parseWearables(JSON.parse(fileOf(ash.id)), bea.id)).toThrow('for someone else');
    const w = parseWearables(
      {
        schema: 'medrec-wearables/v1',
        person: ash.id,
        series: [{ type: 'steps', name: 'Steps', points: [{ id: 'r_1', date: '2026-11-01', value: 10 }, { id: 'r_2', date: 'Nov 2', value: 10 }, { id: 'r_3', date: '2026-11-03', value: 'many' }] }, { name: 'no type' }],
        sessions: [{ id: 's_1', type: 'sleep', date: '2026-11-01', value: 400, unit: 'min' }, { id: 's_2', type: 'sleep' }],
      },
      ash.id,
    );
    expect([w.series.length, w.series[0]!.points.map((p) => p.id), w.sessions.map((s) => s.id), w.dropped]).toEqual([1, ['r_1'], ['s_1'], 4]);
    expect(parseWearables(JSON.parse(fileOf(ash.id)), ash.id).dropped).toBeUndefined();
  });
});

describe('Trends', () => {
  const w = parseWearables(JSON.parse(fileOf(ash.id)), ash.id);

  it('shows the days ending on the newest day with data', () => {
    expect(windowOf(w, 30)).toEqual({ from: '2026-10-20', to: '2026-11-18', days: 30 });
    expect(windowOf(w, 7)).toEqual({ from: '2026-11-12', to: '2026-11-18', days: 7 });
    expect(daysBefore('2026-03-01', 1)).toBe('2026-02-28');
    expect(windowOf({ series: [], sessions: [] } as Wearables, 30)).toBeUndefined();
  });

  it('leads with sleep, resting heart rate, heart-rate variability, blood oxygen, weight and steps, and lists the rest by medrec’s name', () => {
    const { lead, more, sessions } = trendsOf(w, windowOf(w, 30)!);
    expect(lead.map((t) => [t.type, t.points.length])).toEqual([
      ['sleep', 30],
      ['daily-resting-heart-rate', 30],
      ['daily-heart-rate-variability', 30],
      ['daily-oxygen-saturation', 30],
      ['weight', 9],
      ['steps', 30],
    ]);
    expect(more.map((t) => t.name)).toEqual(['Active zone minutes, daily total']);
    expect(sessions).toEqual([{ type: 'exercise', name: 'Exercise duration', count: 2 }]);
  });

  it('counts a nap on its day beside the night’s sleep, and two weighings of a day as two readings', () => {
    const { lead } = trendsOf(w, windowOf(w, 30)!);
    const sleep = lead.find((t) => t.type === 'sleep')!;
    const nov8 = w.sessions.filter((s) => s.type === 'sleep' && s.date === '2026-11-08');
    expect(nov8).toHaveLength(2);
    expect(sleep.points.find((p) => p.date === '2026-11-08')!.value).toBe(nov8.reduce((n, s) => n + s.value!, 0));
    expect(sleep.sessions).toHaveLength(31);
    const weight = lead.find((t) => t.type === 'weight')!;
    expect(weight.points.filter((p) => p.date === '2026-11-14').map((p) => p.value)).toEqual([70.4, 71.4]);
    expect(weight.latest).toMatchObject({ date: '2026-11-18', value: 70.2 });
  });
});

describe('a folder with a watch’s data', () => {
  it('leaves the watch’s records out of the index: no list, count or search reads them', () => {
    const raw = JSON.parse(files[`${ash.folder}/index.json`]!) as { records: { kind: string }[] };
    expect(raw.records.filter((r) => r.kind === 'wearable')).toHaveLength(212);
    expect(parseIndex(raw, ash.id).records.map((r) => r.kind)).toEqual(['result']);
  });

  it('is loaded for each person, and is empty for someone with none', async () => {
    const store = new Store(folderOf(files));
    await store.load();
    expect(store.medrec).toBe('0.9.23');
    expect(store.index(ash.id)!.wearables!.series).toHaveLength(6);
    expect(store.index(ash.id)!.records).toHaveLength(1);
    expect(store.index(bea.id)!.wearables).toEqual({ series: [], sessions: [] });
    expect([store.index(ash.id)!.wearablesUnread, store.index(bea.id)!.wearablesUnread]).toEqual([undefined, undefined]);
  });

  it('says when entries of the watch’s data are in a shape the app cannot read', async () => {
    const [path, body] = Object.entries(files).find(([f]) => f.startsWith(`views/${ash.id}/wearables.`))!;
    const w = JSON.parse(body);
    w.sessions[0].date = 'yesterday';
    const changed = JSON.stringify(w);
    const views = JSON.parse(files['views/views.json']!);
    views.people[ash.id].files['wearables.json'] = md5Hex(changed);
    const name = `views/${ash.id}/wearables.${md5Hex(changed).slice(0, 12)}.json`;
    const moved: Record<string, string> = { ...files, 'views/views.json': JSON.stringify(views), [name]: changed };
    delete moved[path];
    const store = new Store(folderOf(moved));
    await store.load();
    expect(store.index(ash.id)!.wearables!.sessions).toHaveLength(39);
    expect(store.index(ash.id)!.wearablesUnread).toBe('1 entry of medrec’s watch data could not be read, so it is not shown. Update the app.');
  });

  it('says why the watch’s data is not shown when its file is behind the records', async () => {
    const changed = { ...files, [`${ash.folder}/index.json`]: files[`${ash.folder}/index.json`]!.replace('"rev":', '"rev": 0, "was":') };
    const store = new Store(folderOf(changed));
    await store.load();
    expect(store.index(ash.id)!.wearables).toBeUndefined();
    expect(store.index(ash.id)!.wearablesUnread).toBe('medrec’s file of watch data is behind their records, so it is not shown.');
  });
});
