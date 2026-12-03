import { places as defaultPlaces, type Destination, type IsoDate, type PlacesIndex, type Stop } from '@hktours/core';
import type { Db, OperatorInfo } from '@hktours/db/read';
import type { Locale } from './i18n';
import type { Reads } from './cached-reads';
import type { RawParams } from './raw-params';
import { countOf } from './destinations';
import { parseSharedKeys } from './share-link';
import { uncachedReads } from './search-page-data';
import { withoutTitle, type TourRow } from './tour-row';

/** At most this many similar tours, and fewer than this many widens the search a step. */
export const SIMILAR_MAX = 6;
export const SIMILAR_MIN = 3;

/** One step of the similar tours' search: where, and how far their length may be from the shared tour's. */
export interface SimilarStep {
  /** The destination searched (a region or a country): any stop in it. */
  destination: Destination;
  /** For a tour across several countries: every one of these must be visited too (its main countries). */
  allCountryIds?: string[];
  minDays: number; maxDays: number;
}

export interface SimilarTours {
  /** The similar tours, cheapest first (never the shared tour itself). */
  tours: TourRow[];
  /** The step they came from. */
  step: SimilarStep;
  /** How many tours that step's destination lists now, of any length (the box 全部 N 個…旅行團 ›). */
  listed: number;
}

export interface SharedPageData {
  /** The tour keys the link holds (validated, each once, at most SHARE_CAP), in its order. */
  asked: string[];
  /** The asked tours that are listed now, in the asked order. */
  tours: TourRow[];
  /** Every operator, for the rows' names and colours. Empty when nothing was asked. */
  operators: OperatorInfo[];
  /** One tour asked and listed: where its page's back link goes (none for a tour with no known place), and its similar tours. */
  single?: { home: Destination | null; similar: SimilarTours | null };
}

/** How many of the stops fall in each key, in the order each key first appears. */
function tally(keys: string[]): string[] {
  const counts = new Map<string, number>();
  for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  // A stable sort keeps the route order among equal counts.
  return [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)!);
}

/** Each stop's region as the rows count it (its city's current region), stops in an unknown region left out. */
function knownRegions(stops: Stop[], places: PlacesIndex): { countryId: string; regionId: string }[] {
  return stops.flatMap(s => {
    const regionId = (s.cityId === null ? undefined : places.city(s.cityId)?.regionId) ?? s.regionId;
    const region = places.region(regionId);
    return region ? [{ countryId: region.countryId, regionId }] : [];
  });
}

/** The set of regions a tour visits (knownRegions), as one sorted text, to compare two tours' sets. */
export function regionSet(stops: Stop[], places: PlacesIndex = defaultPlaces): string {
  return [...new Set(knownRegions(stops, places).map(s => s.regionId))].sort().join(',');
}

/**
 * The similar tours in the order shown: first those visiting exactly the same regions as the shared tour (for a tour
 * in one region, the tours only in that region), then the rest, a tour merely passing through coming after; each group
 * in the order given (cheapest first). Never the shared tour itself.
 */
export function rankSimilar<T extends { key: string; stops: Stop[] }>(shared: { key: string; stops: Stop[] }, tours: T[], places: PlacesIndex = defaultPlaces): T[] {
  const same = regionSet(shared.stops, places);
  const others = tours.filter(t => t.key !== shared.key);
  return [...others.filter(t => regionSet(t.stops, places) === same), ...others.filter(t => regionSet(t.stops, places) !== same)];
}

/**
 * A tour's main places, for its page's back link and its similar tours: each stop in its city's current region (as
 * the rows' region column counts it), stops in a region the places list does not know left out. The countries by how
 * many stops each has (ties: the one visited first), and the region with the most stops in the first country.
 */
export function mainPlaces(stops: Stop[], places: PlacesIndex = defaultPlaces): { countries: string[]; region: string | null } {
  const known = knownRegions(stops, places);
  const countries = tally(known.map(s => s.countryId));
  const region = countries.length === 0 ? null : tally(known.filter(s => s.countryId === countries[0]).map(s => s.regionId))[0] ?? null;
  return { countries, region };
}

/**
 * The similar tours' steps (the owner's rule): within one country, the tour's main region with a length within a day
 * of the shared tour's; then the whole country; then the country within two days. Across several countries, tours that
 * also visit its two main countries (by stops), within a day, then within two. Empty when no place is known.
 */
export function similarSteps(tour: TourRow, places: PlacesIndex = defaultPlaces): SimilarStep[] {
  const { countries, region } = mainPlaces(tour.stops, places);
  if (countries.length === 0) return [];
  const within = (spread: number) => ({ minDays: Math.max(1, tour.days - spread), maxDays: tour.days + spread });
  const country: Destination = { countryId: countries[0], regionId: null };
  if (countries.length === 1) {
    return [
      ...(region === null ? [] : [{ destination: { countryId: countries[0], regionId: region }, ...within(1) }]),
      { destination: country, ...within(1) },
      { destination: country, ...within(2) },
    ];
  }
  const allCountryIds = countries.slice(0, 2);
  return [{ destination: country, allCountryIds, ...within(1) }, { destination: country, allCountryIds, ...within(2) }];
}

/** Where a tour's page's back link goes: its main region within one country, else its main country. */
export function homeOf(tour: TourRow, places: PlacesIndex = defaultPlaces): Destination | null {
  const { countries, region } = mainPlaces(tour.stops, places);
  if (countries.length === 0) return null;
  return { countryId: countries[0], regionId: countries.length === 1 ? region : null };
}

/**
 * The similar tours: each step in turn (one cached searchTours, the first page of 24, cheapest first, departures still
 * to come only) until one gives SIMILAR_MIN or more besides the tour itself; the last step's otherwise. Those visiting
 * the same regions as the shared tour first (rankSimilar), at most SIMILAR_MAX. Null when the tour has no known place.
 */
async function similarTours(db: Db, tour: TourRow, today: IsoDate, locale: Locale, reads: Reads, places: PlacesIndex): Promise<Omit<SimilarTours, 'listed'> | null> {
  const steps = similarSteps(tour, places);
  let found: Omit<SimilarTours, 'listed'> | null = null;
  for (const step of steps) {
    const { tours } = await reads.searchTours(db, {
      filters: {
        destination: step.destination, daysMin: step.minDays, daysMax: step.maxDays,
        ...(step.allCountryIds ? { allCountryIds: step.allCountryIds } : {}),
      },
      sort: 'price', page: 1, today,
    }, locale);
    found = { tours: rankSimilar(tour, tours, places).slice(0, SIMILAR_MAX).map(withoutTitle), step };
    if (found.tours.length >= SIMILAR_MIN) break;
  }
  return found;
}

/**
 * Everything a shared link's page renders (app/_site/shared-view.tsx), from the raw address (`tours`:
 * lib/share-link.ts). The address is untrusted: only keys parseSharedKeys validated reach the database, through the
 * cached reads. With no key, the database is not asked at all. One tour, listed, also gets its similar tours and its
 * destination's count. The reads: getToursByKeys and getOperators; for one tour, besides, countToursByDestination (one
 * per day, shared with every page that counts) and one to three searchTours (one per step). Each is a cached result:
 * no statement on a warm cache. Database errors are passed on to the caller.
 */
export async function loadSharedPage(
  connect: () => Promise<Db>, raw: RawParams, today: IsoDate, locale: Locale, reads: Reads = uncachedReads,
  places: PlacesIndex = defaultPlaces,
): Promise<SharedPageData> {
  const asked = parseSharedKeys(raw);
  if (asked.length === 0) return { asked, tours: [], operators: [] };
  const db = await connect();
  const [found, operators] = await Promise.all([reads.getToursByKeys(db, asked, today), reads.getOperators(db)]);
  // The tours' own names are not shown, so they are not sent to the browser.
  const tours = asked.flatMap(key => {
    const tour = found.get(key);
    return tour ? [withoutTitle(tour)] : [];
  });
  if (asked.length !== 1 || tours.length !== 1) return { asked, tours, operators };
  const tour = tours[0];
  const home = homeOf(tour, places);
  if (home === null) return { asked, tours, operators, single: { home: null, similar: null } };
  const [similar, counts] = await Promise.all([
    similarTours(db, tour, today, locale, reads, places), reads.countToursByDestination(db, today),
  ]);
  return {
    asked, tours, operators,
    single: { home, similar: similar && { ...similar, listed: countOf(similar.step.destination, counts).tours } },
  };
}
