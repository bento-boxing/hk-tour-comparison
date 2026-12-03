import { it, expect, vi } from 'vitest';
import type { Stop } from '@hktours/core';
import type { Db, TourCardData } from '@hktours/db/read';
import type { Reads, SearchQuery } from './cached-reads';
import { homeOf, loadSharedPage, mainPlaces, rankSimilar, similarSteps, SIMILAR_MAX } from './shared-page-data';

const OSAKA: Stop = { countryId: 'japan', regionId: 'japan-kansai', cityId: 'japan-kansai-osaka' };
const KYOTO: Stop = { countryId: 'japan', regionId: 'japan-kansai', cityId: 'japan-kansai-kyoto' };
const TOKYO: Stop = { countryId: 'japan', regionId: 'japan-kanto', cityId: 'japan-kanto-tokyo' };
const SEOUL: Stop = { countryId: 'korea', regionId: 'korea-seoul', cityId: 'korea-seoul-seoul' };
const PARIS: Stop = { countryId: 'france', regionId: 'france-france', cityId: 'france-france-paris' };
const MONACO: Stop = { countryId: 'monaco', regionId: 'monaco-monaco', cityId: null };

const card = (key: string, stops: Stop[], days = 5, price = 5000): TourCardData => ({
  key, operatorId: key.split(':')[0] as TourCardData['operatorId'], url: `https://example.test/${key}`, title: 'NAME NOT SHOWN',
  days, nights: days - 1, stops, start: { kind: 'hk', label: null }, end: { kind: 'hk', label: null },
  fromPriceHkd: price, windowPriceHkd: price, fallbackPriceHkd: price,
  departures: [{ date: '2026-12-18', priceHkd: price }], priceChange: null, lastUpdated: '2026-12-01T18:30:00Z',
});

it('a tour\'s main places: its countries by stops, and the region with most stops in the first', () => {
  expect(mainPlaces([OSAKA, KYOTO, TOKYO])).toEqual({ countries: ['japan'], region: 'japan-kansai' });
  expect(mainPlaces([TOKYO, OSAKA, KYOTO])).toEqual({ countries: ['japan'], region: 'japan-kansai' });
  // Ties: the one visited first.
  expect(mainPlaces([TOKYO, OSAKA])).toEqual({ countries: ['japan'], region: 'japan-kanto' });
  expect(mainPlaces([SEOUL, OSAKA, KYOTO])).toEqual({ countries: ['japan', 'korea'], region: 'japan-kansai' });
  // An unknown region is not counted; with none known, nothing.
  expect(mainPlaces([{ countryId: 'japan', regionId: 'japan-nowhere', cityId: null }])).toEqual({ countries: [], region: null });
});

it('the similar tours\' steps (the owner\'s rule): the region within a day, the country within a day, then within two', () => {
  const tour = card('egl:KIX5', [OSAKA, KYOTO], 5);
  expect(similarSteps(tour)).toEqual([
    { destination: { countryId: 'japan', regionId: 'japan-kansai' }, minDays: 4, maxDays: 6 },
    { destination: { countryId: 'japan', regionId: null }, minDays: 4, maxDays: 6 },
    { destination: { countryId: 'japan', regionId: null }, minDays: 3, maxDays: 7 },
  ]);
  // Never under one day.
  expect(similarSteps(card('egl:D1', [OSAKA], 1))[0]).toMatchObject({ minDays: 1, maxDays: 2 });
  // Across several countries: the same main countries (two at most), within a day, then two.
  expect(similarSteps(card('jetour:FR', [PARIS, MONACO], 8))).toEqual([
    { destination: { countryId: 'france', regionId: null }, allCountryIds: ['france', 'monaco'], minDays: 7, maxDays: 9 },
    { destination: { countryId: 'france', regionId: null }, allCountryIds: ['france', 'monaco'], minDays: 6, maxDays: 10 },
  ]);
  expect(homeOf(card('egl:KIX5', [OSAKA, KYOTO]))).toEqual({ countryId: 'japan', regionId: 'japan-kansai' });
  expect(homeOf(card('jetour:FR', [PARIS, MONACO]))).toEqual({ countryId: 'france', regionId: null });
});

it('similar tours visiting the same regions come first, a tour merely passing through after; each group cheapest first', () => {
  const KIX = card('egl:KIX5', [OSAKA, KYOTO, OSAKA]);
  const passing = card('jetour:PASS', [TOKYO, OSAKA, TOKYO], 5, 3000); // Kanto, through Kansai
  const kansai1 = card('jetour:K1', [KYOTO], 5, 4000);
  const korea = card('egl:KR', [OSAKA, SEOUL], 5, 4500); // Kansai and Seoul
  const kansai2 = card('egl:K2', [OSAKA, KYOTO], 5, 5000);
  expect(rankSimilar(KIX, [passing, kansai1, KIX, korea, kansai2]).map(t => t.key)).toEqual(['jetour:K1', 'egl:K2', 'jetour:PASS', 'egl:KR']);
  // A tour in two regions: the tours in exactly those two first.
  const TWO = card('egl:TWO', [OSAKA, TOKYO]);
  expect(rankSimilar(TWO, [kansai1, passing]).map(t => t.key)).toEqual(['jetour:PASS', 'jetour:K1']);
});

it('the loader shows the same-region tours first, as many as fit', async () => {
  const KIX = card('egl:KIX5', [OSAKA, KYOTO]);
  const passing = Array.from({ length: 6 }, (_, i) => card(`jetour:P${i}`, [TOKYO, OSAKA], 5, 3000 + i));
  const own = card('egl:OWN', [KYOTO], 5, 6000);
  const { reads } = fakeReads([KIX], [[...passing, own]]);
  const data = await loadSharedPage(async () => db, { tours: 'egl:KIX5' }, today, 'zh-Hant', reads);
  expect(data.single?.similar?.tours.map(t => t.key)).toEqual(['egl:OWN', 'jetour:P0', 'jetour:P1', 'jetour:P2', 'jetour:P3', 'jetour:P4']);
});

/** Reads over a fixed table: getToursByKeys finds LISTED; searchTours answers per step with `answers`, in turn. */
function fakeReads(listed: TourCardData[], answers: TourCardData[][]) {
  const searches: SearchQuery[] = [];
  const reads: Reads = {
    getToursByKeys: vi.fn(async (_db, keys) => new Map(listed.filter(t => keys.includes(t.key)).map(t => [t.key, t]))),
    getOperators: vi.fn(async () => []),
    searchTours: vi.fn(async (_db, query) => { searches.push(query); const tours = answers[searches.length - 1] ?? []; return { tours, total: tours.length }; }),
    countToursByDestination: vi.fn(async () => ({
      all: { tours: 100, operators: 5 },
      destinations: [
        { countryId: 'japan', regionId: null, tours: 60, operators: 5 },
        { countryId: 'japan', regionId: 'japan-kansai', tours: 28, operators: 5 },
      ],
    })),
    getOperatorListings: vi.fn(async () => []),
    countToursInWindows: vi.fn(async () => []),
  };
  return { reads, searches };
}

const today = '2026-12-02';
const db = {} as Db;

it('nothing readable in the link: the database is not asked at all', async () => {
  const connect = vi.fn(async () => db);
  const { reads } = fakeReads([], []);
  expect(await loadSharedPage(connect, { tours: '<script>,nobody:X' }, today, 'zh-Hant', reads)).toEqual({ asked: [], tours: [], operators: [] });
  expect(connect).not.toHaveBeenCalled();
});

it('several tours: two reads, the listed ones in the link\'s order, without their names; no similar tours', async () => {
  const A = card('egl:A', [OSAKA]);
  const B = card('jetour:B', [SEOUL]);
  const { reads } = fakeReads([A, B], []);
  const data = await loadSharedPage(async () => db, { tours: 'jetour:B,egl:GONE,egl:A' }, today, 'zh-Hant', reads);
  expect(data.asked).toEqual(['jetour:B', 'egl:GONE', 'egl:A']);
  expect(data.tours.map(t => t.key)).toEqual(['jetour:B', 'egl:A']);
  expect(data.tours.every(t => !('title' in t))).toBe(true);
  expect(data.single).toBeUndefined();
  expect(reads.searchTours).not.toHaveBeenCalled();
  expect(reads.countToursByDestination).not.toHaveBeenCalled();
});

it('one tour: its similar tours, cheapest first, never itself, at most six; the first step with three or more is used', async () => {
  const KIX = card('egl:KIX5', [OSAKA, KYOTO]);
  const others = Array.from({ length: 9 }, (_, i) => card(`jetour:S${i}`, [OSAKA], 5, 4000 + i));
  // Step 1 (the region) finds two besides itself; step 2 (the country) finds plenty: step 3 is never asked.
  const { reads, searches } = fakeReads([KIX], [[others[0], KIX, others[1]], [KIX, ...others]]);
  const data = await loadSharedPage(async () => db, { tours: 'egl:KIX5' }, today, 'zh-Hant', reads);
  expect(searches.map(q => q.filters)).toEqual([
    { destination: { countryId: 'japan', regionId: 'japan-kansai' }, daysMin: 4, daysMax: 6 },
    { destination: { countryId: 'japan', regionId: null }, daysMin: 4, daysMax: 6 },
  ]);
  expect(searches.every(q => q.sort === 'price' && q.page === 1 && q.today === today)).toBe(true);
  expect(data.single?.home).toEqual({ countryId: 'japan', regionId: 'japan-kansai' });
  expect(data.single?.similar?.tours.map(t => t.key)).toEqual(others.slice(0, SIMILAR_MAX).map(t => t.key));
  expect(data.single?.similar?.step.destination).toEqual({ countryId: 'japan', regionId: null });
  // The box counts the step's destination's tours, of any length.
  expect(data.single?.similar?.listed).toBe(60);
});

it('one tour with too few similar tours anywhere: the widest step\'s, however few', async () => {
  const KIX = card('egl:KIX5', [OSAKA, KYOTO]);
  const one = card('jetour:ONE', [OSAKA]);
  const { reads, searches } = fakeReads([KIX], [[KIX], [KIX], [one, KIX]]);
  const data = await loadSharedPage(async () => db, { tours: 'egl:KIX5' }, today, 'zh-Hant', reads);
  expect(searches).toHaveLength(3);
  expect(data.single?.similar?.tours.map(t => t.key)).toEqual(['jetour:ONE']);
  expect(data.single?.similar?.step).toMatchObject({ minDays: 3, maxDays: 7 });
});

it('one tour no longer listed: no similar tours, no counts', async () => {
  const { reads } = fakeReads([], []);
  const data = await loadSharedPage(async () => db, { tours: 'egl:GONE' }, today, 'zh-Hant', reads);
  expect(data).toEqual({ asked: ['egl:GONE'], tours: [], operators: [] });
  expect(reads.searchTours).not.toHaveBeenCalled();
});
