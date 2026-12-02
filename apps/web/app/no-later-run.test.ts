// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import type { IsoDate, NormalisedTour, OperatorId, ScrapedDeparture, Stop } from '@hktours/core';
import { saveOperatorRun, type Db } from '@hktours/db';
// The in-memory test database is imported here, in the test, never by app code.
import { createTestDb } from '@hktours/db/test';

// Task 79: the crawl runs every second night, and the site must not wait for it to drop a departure that has passed.
// Data saved once, with no run after it: the pages' own loads and the sitemap, read on the real database code with
// the clock set (their today is Hong Kong's date by the server's clock, read at each load). A tour whose only departure
// is on D is gone on D itself (a departure is upcoming when it is after today) and after it; the database package's
// no-later-run.test.ts goes through each read in detail.

const db = vi.hoisted(() => ({ current: null as Db | null }));
vi.mock('../lib/db', () => ({ requestDb: async () => db.current!, storedDb: async () => db.current! }));
// The pages' reads straight to the database (the data cache is Next.js's, not here).
vi.mock('../lib/search-page-data', async importOriginal => {
  const original = await importOriginal<typeof import('../lib/search-page-data')>();
  return { ...original, cachedReads: original.uncachedReads };
});

const { default: sitemap } = await import('./sitemap');
const { loadOperator, loadSearch, loadStoredCounts, loadStoredOperatorListings, loadStoredSearch } = await import('./_site/page-data');

const RUN: IsoDate = '2026-12-05';
const D: IsoDate = '2026-12-10';

const OSAKA: Stop = { countryId: 'japan', regionId: 'japan-kansai', cityId: 'japan-kansai-osaka' };
const SEOUL: Stop = { countryId: 'korea', regionId: 'korea-seoul', cityId: 'korea-seoul-seoul' };

function tour(operatorId: OperatorId, code: string, stops: Stop[], departures: ScrapedDeparture[], fromPriceHkd: number): NormalisedTour {
  return {
    operatorId, code, url: `https://example.test/${operatorId}/${code}`, title: `${code} 團`,
    days: 5, nights: 4, stops,
    start: { kind: 'hk', label: null }, end: { kind: 'hk', label: null },
    fromPriceHkd, departures,
  };
}

/** Its only departure is on D; its operator and Japan have no other tour. */
const ONE = tour('egl', 'ONE', [OSAKA], [{ date: D, priceHkd: 3000 }], 3000);
/** Its cheapest departure is on D; the later ones are 5000 and one without a price of its own. */
const TWO = tour('jetour', 'TWO', [SEOUL], [
  { date: D, priceHkd: 2000 }, { date: '2026-12-13', priceHkd: 5000 }, { date: '2026-12-15', priceHkd: null },
], 2000);

beforeAll(async () => {
  db.current = await createTestDb();
  const stats = { startedAt: new Date('2026-12-04T20:00:00Z'), finishedAt: new Date('2026-12-04T21:00:00Z'), pagesFetched: 1, parseFailures: 0 };
  for (const t of [ONE, TWO]) {
    await saveOperatorRun(db.current, { operatorId: t.operatorId, runDate: RUN, tours: [t], unmatched: [], stats });
  }
});
afterAll(async () => { await db.current!.close(); });
afterEach(() => { vi.useRealTimers(); });

/** The server's clock at `time` (UTC); Hong Kong is eight hours ahead. */
function clockAt(time: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(time));
}

const paths = async () => (await sitemap()).map(e => new URL(e.url).pathname).filter(p => !p.startsWith('/zh-hans') && !p.startsWith('/en'));

describe('the evening before D (Hong Kong): the tour is listed', () => {
  it('in the sitemap, the stored pages and the per-request pages', async () => {
    clockAt('2026-12-09T15:59:00Z'); // 23:59 on 9 December in Hong Kong
    expect(await paths()).toEqual(expect.arrayContaining(['/tours/japan', '/operators/egl']));
    const home = await loadStoredSearch('zh-Hant');
    expect(home.today).toBe('2026-12-09');
    expect(home.data.tours.map(t => [t.key, t.windowPriceHkd])).toEqual([['jetour:TWO', 2000], ['egl:ONE', 3000]]);
    expect((await loadStoredCounts()).data.all.tours).toBe(2);
  });
});

describe.each([
  ['D itself, just after Hong Kong midnight', '2026-12-09T16:00:00Z', D],
  ['the day after D', '2026-12-11T04:00:00Z', '2026-12-11'],
])('%s, with no run since', (_name, time, today) => {
  it('the sitemap no longer links its destination or its operator', async () => {
    clockAt(time);
    const listed = await paths();
    expect(listed).not.toContain('/tours/japan');
    expect(listed).not.toContain('/tours/japan-kansai');
    expect(listed).not.toContain('/operators/egl');
    expect(listed).toEqual(expect.arrayContaining(['/tours/korea', '/operators/jetour']));
  });

  it('the stored pages are made without it: not listed, counted or priced', async () => {
    clockAt(time);
    const home = await loadStoredSearch('zh-Hant');
    expect(home.today).toBe(today);
    expect(home.data.total).toBe(1);
    expect(home.data.counts.all).toMatchObject({ tours: 1, range: { minPriceHkd: 5000 } });
    const [two] = home.data.tours;
    expect([two.key, two.departures.map(d => d.date), two.fromPriceHkd, two.fallbackPriceHkd])
      .toEqual(['jetour:TWO', ['2026-12-13', '2026-12-15'], 5000, 5000]);
    expect((await loadStoredCounts()).data.destinations.some(d => d.countryId === 'japan')).toBe(false);
    expect((await loadStoredOperatorListings()).data.find(o => o.id === 'egl')?.tours).toBe(0);
  });

  it('the per-request pages read the same: the search, a destination, the operator', async () => {
    clockAt(time);
    const search = await loadSearch('zh-Hant', null, '');
    expect(search.ok && search.data.tours.map(t => t.key)).toEqual(['jetour:TWO']);
    const japan = await loadSearch('zh-Hant', 'japan', '');
    expect(japan.ok && japan.data.total).toBe(0);
    const egl = await loadOperator('zh-Hant', 'egl', '');
    expect(egl.ok && [egl.data.listing?.tours, egl.data.search]).toEqual([0, null]);
  });
});
