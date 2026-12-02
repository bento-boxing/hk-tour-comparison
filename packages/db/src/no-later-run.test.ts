import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { IsoDate, NormalisedTour, OperatorId, ScrapedDeparture, Stop } from '@hktours/core';
import type { Db } from './db';
import { createTestDb } from './test-db';
import { saveOperatorRun } from './save-run';
import { getToursByKeys, searchTours } from './search';
import { countToursByDestination } from './destinations';
import { countToursInWindows } from './windows';
import { getOperatorListings } from './operators';

// Task 79: the crawl runs every second night, and the site must not wait for it to drop a departure that has passed.
// The data below is saved once, on RUN; no run follows. Every read decides "upcoming" from the today it is given: a
// departure is upcoming when it is after today, so a tour leaving on day D is gone on D itself (and after).

const RUN: IsoDate = '2026-12-05';
const D: IsoDate = '2026-12-10';
const DAY_BEFORE: IsoDate = '2026-12-09';
const DAY_AFTER: IsoDate = '2026-12-11';

const OSAKA: Stop = { countryId: 'japan', regionId: 'japan-kansai', cityId: 'japan-kansai-osaka' };
const SEOUL: Stop = { countryId: 'korea', regionId: 'korea-seoul', cityId: 'korea-seoul-seoul' };
const TAIPEI: Stop = { countryId: 'taiwan', regionId: 'taiwan-north', cityId: 'taiwan-north-taipei' };

function tour(operatorId: OperatorId, code: string, stops: Stop[], departures: ScrapedDeparture[], fromPriceHkd: number): NormalisedTour {
  return {
    operatorId, code, url: `https://example.test/${operatorId}/${code}`, title: `${code} 團`,
    days: 5, nights: 4, stops,
    start: { kind: 'hk', label: null }, end: { kind: 'hk', label: null },
    fromPriceHkd, departures,
  };
}

/** Its only departure is on D. Its operator, Japan and Kansai have no other tour. */
const ONE = tour('egl', 'ONE', [OSAKA], [{ date: D, priceHkd: 3000 }], 3000);
/**
 * The cheapest departure is on D; two later ones, one without a price of its own. Saved from-price 2000: the lower of
 * the lowest departure price (D's) and the operator's own "from" price (say 2500), as core's normaliseTour gives it.
 */
const TWO = tour('jetour', 'TWO', [SEOUL], [
  { date: D, priceHkd: 2000 }, { date: '2026-12-13', priceHkd: 5000 }, { date: '2026-12-15', priceHkd: null },
], 2000);
/** The operator's own "from" price (1200) is below every departure's: it was no departure's price, and it stands. */
const OWN = tour('texpert', 'OWN', [TAIPEI], [{ date: D, priceHkd: 1500 }, { date: '2026-12-20', priceHkd: null }], 1200);

let db: Db;
beforeAll(async () => {
  db = await createTestDb();
  const stats = { startedAt: new Date('2026-12-04T20:00:00Z'), finishedAt: new Date('2026-12-04T21:00:00Z'), pagesFetched: 1, parseFailures: 0 };
  for (const t of [ONE, TWO, OWN]) {
    await saveOperatorRun(db, { operatorId: t.operatorId, runDate: RUN, tours: [t], unmatched: [], stats });
  }
});
afterAll(async () => { await db.close(); });

const search = (today: IsoDate) => searchTours(db, { filters: {}, sort: 'price', page: 1, today });

describe('the day before D: everything saved is listed', () => {
  it('lists, counts and prices all three tours', async () => {
    const r = await search(DAY_BEFORE);
    expect(r.tours.map(t => [t.key, t.fromPriceHkd, t.fallbackPriceHkd])).toEqual([
      ['texpert:OWN', 1200, 1200], ['jetour:TWO', 2000, 2000], ['egl:ONE', 3000, 3000],
    ]);
    expect(r.total).toBe(3);
    const counts = await countToursByDestination(db, DAY_BEFORE);
    expect(counts.all).toEqual({ tours: 3, operators: 3, range: { minDays: 5, maxDays: 5, minPriceHkd: 1200 } });
    expect(counts.destinations.map(d => d.regionId ?? d.countryId)).toContain('japan-kansai');
    const listings = await getOperatorListings(db, DAY_BEFORE);
    expect(listings.find(o => o.id === 'egl')).toMatchObject({ tours: 1, countries: [{ countryId: 'japan', tours: 1 }] });
    const [onD] = await countToursInWindows(db, DAY_BEFORE, [{ from: D, to: D }]);
    expect(onD.tours).toBe(3);
  });
});

// D itself: a departure dated today is not upcoming (the rule is "after today"), so D and the day after read the same.
describe.each([D, DAY_AFTER])('on %s, with no run since %s', today => {
  it('the tour leaving only on D is not listed, and the later tours keep only their later dates', async () => {
    const r = await search(today);
    expect(r.tours.map(t => [t.key, t.departures])).toEqual([
      ['texpert:OWN', [{ date: '2026-12-20', priceHkd: null }]],
      ['jetour:TWO', [{ date: '2026-12-13', priceHkd: 5000 }, { date: '2026-12-15', priceHkd: null }]],
    ]);
    expect(r.total).toBe(2);
    expect([...(await getToursByKeys(db, ['egl:ONE', 'jetour:TWO', 'texpert:OWN'], today)).keys()])
      .toEqual(['jetour:TWO', 'texpert:OWN']);
  });

  it('a from price comes from the later dates: never from D\'s, also for a date without a price of its own', async () => {
    const two = (await getToursByKeys(db, ['jetour:TWO'], today)).get('jetour:TWO')!;
    // 2000 was D's price: the dates still to come start at 5000, and the one without a price is priced at that.
    expect([two.fromPriceHkd, two.windowPriceHkd, two.fallbackPriceHkd]).toEqual([5000, 5000, 5000]);
    // The run's snapshot (2000, the from-price on RUN) is the week-old baseline: the mark compares today's from price.
    expect(two.priceChange).toEqual({ kind: 'higher', diffHkd: 3000, sinceDate: RUN });
    // The operator's own price was no departure's: it is still the price of the date without one.
    const own = (await getToursByKeys(db, ['texpert:OWN'], today)).get('texpert:OWN')!;
    expect([own.fromPriceHkd, own.fallbackPriceHkd]).toEqual([1200, 1200]);
    // The price filters and the price sort see the same prices.
    const cheap = await searchTours(db, { filters: { priceMax: 4999, operators: ['jetour'] }, sort: 'price', page: 1, today });
    expect(cheap.total).toBe(0);
  });

  it('is not counted: in all, per country and region, per operator, or in a window', async () => {
    const counts = await countToursByDestination(db, today);
    expect(counts.all).toEqual({ tours: 2, operators: 2, range: { minDays: 5, maxDays: 5, minPriceHkd: 1200 } });
    expect(counts.destinations.map(d => d.regionId ?? d.countryId)).toEqual(['korea', 'korea-seoul', 'taiwan', 'taiwan-north']);
    expect(counts.destinations.find(d => d.regionId === 'korea-seoul')!.range!.minPriceHkd).toBe(5000);

    const listings = await getOperatorListings(db, today);
    expect(listings.map(o => [o.id, o.tours])).toEqual([['egl', 0], ['jetour', 1], ['texpert', 1]]);
    expect(listings.find(o => o.id === 'egl')!.countries).toEqual([]);

    const [onD, december] = await countToursInWindows(db, today, [{ from: D, to: D }, { from: '2026-12-01', to: '2026-12-31' }]);
    expect(onD).toEqual({ tours: 0, operators: 0, destinations: [] });
    expect(december).toMatchObject({ tours: 2, operators: 2, range: { minDays: 5, maxDays: 5, minPriceHkd: 1200 } });
    expect(december.destinations!.find(d => d.regionId === 'korea-seoul')!.range!.minPriceHkd).toBe(5000);
  });
});
