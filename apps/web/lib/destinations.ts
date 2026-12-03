import { groupCountries, isWholeCountryRegion, places as allPlaces, type Country, type CountryGroupId, type Destination, type PlacesIndex, type Region } from '@hktours/core';
import type { DestinationCounts, ListedCount } from '@hktours/db/read';
import { LOCALES, type T } from './i18n';
import { localeHref } from './locale-path';
import { placeName } from './place-names';

// A destination's page is '/tours/<id>' in each language ('/tours/japan', '/en/tours/china-beijing'): the id of a
// country or of a region from the places data, exactly what the search address accepted as `dest=` before. Cities
// have no page. These addresses are permanent once search engines have indexed them.

/** The destinations index's path, without a language. */
export const TOURS_PATH = '/tours' as const;

/**
 * The destination an id names: a region (with its country), or a whole country; undefined for anything else. The id
 * of a region standing for its whole country (`france-france`: wholeCountryRegion in @hktours/core) names the country:
 * for visitors the two are one place (task 83), and its address redirects to the country's (wholeCountryRedirects).
 */
export function destinationFromId(id: string, places: PlacesIndex): Destination | undefined {
  const region = places.region(id);
  if (region && isWholeCountryRegion(places, region.id)) return { countryId: region.countryId, regionId: null };
  if (region) return { countryId: region.countryId, regionId: region.id };
  if (places.country(id)) return { countryId: id, regionId: null };
  return undefined;
}

/**
 * The id in a destination's address: the region's, or the country's for the whole country, and for a region standing
 * for its whole country (task 83: {France, its region 法國} is '/tours/france', never '/tours/france-france').
 */
export function destinationId(destination: Destination): string {
  // The shared places data (no index parameter: this is passed to map() as it is).
  if (destination.regionId === null || isWholeCountryRegion(allPlaces, destination.regionId)) return destination.countryId;
  return destination.regionId;
}

/** A destination's page ('/tours/japan'), or the search page ('/') for none. A path without a language: see localeHref. */
export function destinationPath(destination: Destination | null | undefined): '/' | `/tours/${string}` {
  return destination ? `${TOURS_PATH}/${destinationId(destination)}` : '/';
}

/** An area region (華東, 東北): it names regions it covers and finds only the tours whose own place it is. */
export function isArea(destination: Destination, places: PlacesIndex): boolean {
  return destination.regionId !== null && places.region(destination.regionId)?.members !== undefined;
}

/**
 * The region standing for its whole country (法國 → 法國: wholeCountryRegion in @hktours/core): it lists exactly the
 * country's tours, so it is never a page, box or choice of its own; its address redirects to the country's.
 */
export function isOnlyRegion(destination: Destination, places: PlacesIndex): boolean {
  return destination.regionId !== null && isWholeCountryRegion(places, destination.regionId);
}

/**
 * The permanent (308) redirects from each whole-country region's address to its country's, in each language
 * ('/tours/france-france' → '/tours/france', '/en/tours/france-france' → '/en/tours/france'), for next.config.ts
 * (which also sends the '/zh-hant'-prefixed address there in one hop): routing rules, applied before any page runs,
 * the query string (the filters) passed on unchanged. Made from the places data, so a country added without regions of
 * its own gets its rule.
 */
export function wholeCountryRedirects(places: PlacesIndex): { source: string; destination: string; permanent: true }[] {
  const regions = places.data.regions.filter(r => isWholeCountryRegion(places, r.id));
  return LOCALES.flatMap(locale => regions.map(r => ({
    source: localeHref(locale, `${TOURS_PATH}/${r.id}`),
    destination: localeHref(locale, `${TOURS_PATH}/${r.countryId}`),
    permanent: true as const,
  })));
}

const NONE: ListedCount = { tours: 0, operators: 0 };

/** Each counts list's lines by country, then by region (null for the country's own line); the first of a repeat. */
const countLines = new WeakMap<DestinationCounts['destinations'], Map<string, Map<string | null, ListedCount>>>();

function linesOf(counts: DestinationCounts): Map<string, Map<string | null, ListedCount>> {
  const known = countLines.get(counts.destinations);
  if (known) return known;
  const byCountry = new Map<string, Map<string | null, ListedCount>>();
  for (const line of counts.destinations) {
    const byRegion = byCountry.get(line.countryId) ?? new Map<string | null, ListedCount>();
    byCountry.set(line.countryId, byRegion);
    if (!byRegion.has(line.regionId)) {
      const { countryId: _country, regionId: _region, ...count } = line;
      byRegion.set(line.regionId, count);
    }
  }
  countLines.set(counts.destinations, byCountry);
  return byCountry;
}

/**
 * How many tours are listed for a destination now, and from how many operators, with their range when the counts
 * have it (ListedCount in @hktours/db; none when it has no line). The
 * lines are indexed once per counts list (a page asks for every destination's), which is never changed once read.
 */
export function countOf(destination: Destination, counts: DestinationCounts): ListedCount {
  const line = linesOf(counts).get(destination.countryId)?.get(destination.regionId);
  return line ? { ...line } : NONE;
}

/**
 * True for a destination with a page of its own for search engines: listed in the destinations index and the
 * sitemap, and not marked noindex. It has tours now, and its page is not a narrower copy of another: not an area
 * region, and not a region standing for its whole country (whose address redirects to the country's). Every other
 * destination's page still answers, marked noindex.
 */
export function isListed(destination: Destination, places: PlacesIndex, counts: DestinationCounts): boolean {
  return countOf(destination, counts).tours > 0 && !isArea(destination, places) && !isOnlyRegion(destination, places);
}

export interface IndexRegion { region: Region; destination: Destination; count: ListedCount }
export interface IndexCountry { country: Country; destination: Destination; count: ListedCount; regions: IndexRegion[] }
export interface IndexGroup { id: CountryGroupId; countries: IndexCountry[] }

/**
 * Every listed destination, arranged as the country picker arranges countries: parts of the world in their order,
 * countries in data order, each with its listed regions in data order. A part of the world with no listed country
 * is left out.
 */
export function destinationIndex(places: PlacesIndex, counts: DestinationCounts): IndexGroup[] {
  const listed = (d: Destination) => isListed(d, places, counts);
  return groupCountries(places.data.countries).flatMap(group => {
    const countries = group.countries.flatMap(country => {
      const destination: Destination = { countryId: country.id, regionId: null };
      if (!listed(destination)) return [];
      const regions = places.regionsOf(country.id).flatMap(region => {
        const d: Destination = { countryId: country.id, regionId: region.id };
        return listed(d) ? [{ region, destination: d, count: countOf(d, counts) }] : [];
      });
      return [{ country, destination, count: countOf(destination, counts), regions }];
    });
    return countries.length > 0 ? [{ id: group.id, countries }] : [];
  });
}

/** A part of the world in the directory (destinationDirectory): its countries with listed regions, then those without. */
export interface DirectoryGroup { id: CountryGroupId; withRegions: IndexCountry[]; withoutRegions: IndexCountry[] }

/** Most tours first; equal counts keep their order (the sort is stable). */
function byMostTours<T extends { count: ListedCount }>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => b.count.tours - a.count.tours);
}

/**
 * The destinations index's page (/tours): the index's destinations, the same ones, arranged as a directory. Parts of
 * the world in their order; in each, the countries with at least one listed region (each a line with its regions),
 * then the countries with none (together in one grid); countries and regions most tours first, ties in the index's
 * order. The index itself (destinationIndex) keeps the data's order for the sitemap and the band.
 */
export function destinationDirectory(places: PlacesIndex, counts: DestinationCounts): DirectoryGroup[] {
  return destinationIndex(places, counts).map(group => {
    const countries = byMostTours(group.countries).map(country => ({ ...country, regions: byMostTours(country.regions) }));
    return {
      id: group.id,
      withRegions: countries.filter(country => country.regions.length > 0),
      withoutRegions: countries.filter(country => country.regions.length === 0),
    };
  });
}

/** Every listed destination, in the index's order: each country, then its regions. */
export function listedDestinations(places: PlacesIndex, counts: DestinationCounts): Destination[] {
  return destinationIndex(places, counts).flatMap(g => g.countries.flatMap(c => [c.destination, ...c.regions.map(r => r.destination)]));
}

/** How many destinations the gold band offers as shortcuts. */
export const SHORTCUT_COUNT = 7;

/**
 * The countries with the most tours now, for the gold band's shortcuts: every listed country (isListed), most tours
 * first, equal counts in the index's order; at most `n`. Countries only, so a country and its own regions are never
 * offered side by side (日本, 日本關西). From the counts the page already has, so no extra read.
 */
export function topDestinations(
  places: PlacesIndex, counts: DestinationCounts, n: number = SHORTCUT_COUNT,
): { destination: Destination; count: ListedCount }[] {
  return listedDestinations(places, counts)
    .filter(destination => destination.regionId === null)
    .map((destination, order) => ({ destination, count: countOf(destination, counts), order }))
    .sort((a, b) => b.count.tours - a.count.tours || a.order - b.order)
    .slice(0, Math.max(0, n))
    .map(({ destination, count }) => ({ destination, count }));
}

/**
 * A destination's name for headings and titles, in `t`'s language: the country's name ('日本'), or a region's
 * with its country (dest.regionOf: '日本關西', 'Kansai, Japan'), unless the region's name already holds the
 * country's ('Northern Taiwan', 'East China').
 */
export function destinationName(destination: Destination, places: PlacesIndex, t: T): string {
  const country = places.country(destination.countryId);
  const countryName = country ? placeName(country, t.locale) : destination.countryId;
  if (destination.regionId === null) return countryName;
  const region = places.region(destination.regionId);
  const regionName = region ? placeName(region, t.locale) : destination.regionId;
  return regionName.includes(countryName) ? regionName : t('dest.regionOf', { region: regionName, country: countryName });
}
