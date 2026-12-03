import { normaliseName, wholeCountryRegion } from './places/index';
import type { City, Country, PlacesIndex, Region } from './places/index';
import { zhHansName } from './places/zh-hans';
import searchAliasesEn from './places/search-aliases.en.json';
import type { Destination } from './destination';

export interface Suggestion {
  destination: Destination;
  label: string;            // '日本 → 關西' or '日本 → 全部地區'
  via: string | null;       // the city name that matched, e.g. '大阪'; null for region/country matches
}

export const ALL_REGIONS_LABEL = '全部地區';

type Place = { id: string; nameZh: string; nameEn: string; aliases: string[] };
type NameTest = (name: string) => boolean;

// English names a visitor may type that are not the place's own (UK, USA, Holland…). Search only: they are
// not data.json aliases, which the scraper's place index also reads, so operator text saying 'UK' or 'US'
// never resolves to a stop through them. The Chinese entries are group words of provinces that are no place of
// their own: 華中 / 华中 on 湖北, 河南 and 江西 (task 37), 華北 / 华北 on 北京, 天津, 山西 and 河北, 川渝 on 四川 and
// 重慶, 西北 and 大西北 on 陝西, 甘肅, 青海 and 寧夏 (task 40), so a visitor typing one is offered its provinces while
// operator text saying it gives no stop. The English entries NorthChina and NorthwestChina are the old groups'
// English names, kept findable (task 40 fix round 1): written as one word so that `chin…` does not find them through
// a later word `China`; a query `North China` is normalised to `northchina` and matches them. 華東 and 東北 are not here: they are area regions
// (Region.members), whose names offer their provinces (see addRegion).
const englishSearchAliases: Record<string, string[]> = searchAliasesEn;
const englishAliasesOf = (p: Place) => (Object.hasOwn(englishSearchAliases, p.id) ? englishSearchAliases[p.id] : []);

/** Every normalised name a place answers to: Traditional, Simplified, English, aliases, and English search aliases. */
function namesOf(p: Place): string[] {
  const chinese = [p.nameZh, ...p.aliases];
  return [...chinese, ...chinese.map(zhHansName), p.nameEn, ...englishAliasesOf(p)].map(normaliseName).filter(n => n !== '');
}

/**
 * The English names from each later word on, for prefix matching: 'South Korea' gives 'korea', 'Bosnia and
 * Herzegovina' gives 'andherzegovina' and 'herzegovina'. Only English names are split: Chinese matching is unchanged.
 */
function laterEnglishWords(p: Place): string[] {
  return [p.nameEn, ...englishAliasesOf(p)].flatMap(name => {
    const words = name.split(/[^\p{L}\p{N}]+/u).filter(w => w !== '');
    return words.slice(1).map((_, i) => normaliseName(words.slice(i + 1).join('')));
  });
}

const namesCache = new WeakMap<Place, { all: string[]; withWords: string[] }>();
function names(p: Place) {
  let cached = namesCache.get(p);
  if (!cached) {
    const all = namesOf(p);
    cached = { all, withWords: [...all, ...laterEnglishWords(p)] };
    namesCache.set(p, cached);
  }
  return cached;
}

function matching<T extends Place>(items: T[], test: NameTest, byWord = false): T[] {
  return items.filter(p => (byWord ? names(p).withWords : names(p).all).some(test));
}

/**
 * Turns a search-bar query into `Country → Region` suggestions, best matches first:
 * exact city, region, country; then prefix city, region, country; then substring city, region.
 * A country reached by an exact city or region match also gets its 全部地區 row, after its last such row.
 * A country not divided into regions (its only region stands for it: wholeCountryRegion) never gets a region row:
 * its single row is the whole country (with `via` when a city matched), so 新加坡 is offered once, never also as the
 * region 新加坡. The website labels that row with the country's name alone (task 83).
 * Traditional and Simplified Chinese names, aliases, English names and English search aliases all match,
 * and an English name also matches by prefix from any of its words ('korea' → South Korea). Labels are always
 * Traditional Chinese (the website builds its own labels in the visitor's language from `destination`).
 */
export function suggestRegions(query: string, index: PlacesIndex, limit = 8): Suggestion[] {
  const q = normaliseName(query);
  if (q === '') return [];

  const results: Suggestion[] = [];
  const seen = new Set<string>();
  const add = (s: Suggestion) => {
    const key = `${s.destination.countryId}:${s.destination.regionId ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push(s);
  };
  // A country whose only region stands for it gets its whole-country row instead: the two are one place. An area
  // region (華東, 東北; Region.members) is never a row of its own (task 40 fix round 1, review I1): it holds only the few
  // tours whose only place it is, so a match on its name offers the provinces it covers instead.
  const addRegion = (region: Region | undefined, via: string | null = null) => {
    if (region?.members !== undefined) return region.members.forEach(id => addRegion(index.region(id), via));
    const country = region && index.country(region.countryId);
    if (!region || !country) return;
    if (wholeCountryRegion(index, country.id) === region) return add(allRegionsRow(country, via));
    add({ destination: { countryId: country.id, regionId: region.id }, label: `${country.nameZh} → ${region.nameZh}`, via });
  };
  const addCity = (city: City) => addRegion(index.region(city.regionId), city.nameZh);
  const addAllRegions = (country: Country) => add(allRegionsRow(country));

  const { countries, regions, cities } = index.data;
  const equals: NameTest = n => n === q;
  const startsWith: NameTest = n => n.startsWith(q);
  const contains: NameTest = n => n.includes(q);

  // Every rule matches nameZh, its Simplified form, nameEn, aliases and the English search aliases.
  // 1–3: exact city, region, country.
  matching(cities, equals).forEach(addCity);
  matching(regions, equals).forEach(r => addRegion(r));
  const exactRegionRows = results.length;
  for (const country of matching(countries, equals)) {
    addAllRegions(country);
    index.regionsOf(country.id).forEach(r => addRegion(r));
  }
  // 4–5: city, region, then country starts with the query; an English name also from any of its words
  // ('korea' finds South Korea).
  // An area's own names count from their start only (`Northeast` finds 東北's provinces, `chin` does not through
  // `East China`), and never by containing the query, so its provinces do not crowd out other rows.
  const areas = regions.filter(r => r.members !== undefined);
  const notAreas = regions.filter(r => r.members === undefined);
  matching(cities, startsWith, true).forEach(addCity);
  matching(notAreas, startsWith, true).forEach(r => addRegion(r));
  matching(areas, startsWith).forEach(r => addRegion(r));
  matching(countries, startsWith, true).forEach(addAllRegions);
  // 6: city, then region, contains the query.
  matching(cities, contains).forEach(addCity);
  matching(notAreas, contains).forEach(r => addRegion(r));

  return withAllRegionsAfterExact(results, exactRegionRows, index).slice(0, limit);
}

function allRegionsRow(country: Country, via: string | null = null): Suggestion {
  return { destination: { countryId: country.id, regionId: null }, label: `${country.nameZh} → ${ALL_REGIONS_LABEL}`, via };
}

/**
 * The first `exactRows` results come from exact city or region matches (rules 1–2). For each country among
 * them that has no 全部地區 row anywhere yet, puts one right after that country's last such row.
 */
function withAllRegionsAfterExact(results: Suggestion[], exactRows: number, index: PlacesIndex): Suggestion[] {
  const offered = new Set(results.filter(s => s.destination.regionId === null).map(s => s.destination.countryId));
  const lastExactRow = new Map<string, number>();
  results.slice(0, exactRows).forEach((s, i) => lastExactRow.set(s.destination.countryId, i));
  return results.flatMap((s, i) => {
    const country = index.country(s.destination.countryId);
    if (!country || offered.has(country.id) || lastExactRow.get(country.id) !== i) return [s];
    return [s, allRegionsRow(country)];
  });
}
