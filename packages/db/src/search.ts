import {
  OPERATOR_IDS, PAGE_SIZE, PAGE_SIZES, comparePrice, groupBy, isPageSize,
  type Destination, type PageSize, type IsoDate, type OperatorId, type PriceChange,
  type ScrapedDeparture, type StartKind, type Stop, type TourPoint,
} from '@hktours/core';
import type { Db } from './db';

export interface TourFilters {
  destination?: Destination;          // matches if ANY stop is in it
  excludeCountryIds?: string[];       // drops tours with ANY stop in these countries
  /**
   * Keeps only tours with a stop in EVERY one of these countries (task 82: a shared tour's similar tours, when it
   * covers several countries). Each id counts once; an empty list is no filter.
   */
  allCountryIds?: string[];
  dateFrom?: IsoDate; dateTo?: IsoDate; // departure window, inclusive
  /**
   * The visitor's free dates, inclusive: a departure fits when it leaves on or after travelFrom and is back
   * on or before travelTo (date + days − 1 ≤ travelTo). Applies together with the departure window.
   */
  travelFrom?: IsoDate; travelTo?: IsoDate;
  /** Whole days. Integers only: any of these four that is not an integer in the int4 range is ignored. */
  daysMin?: number; daysMax?: number;
  /** Whole HKD, applied to windowPriceHkd. Integers only, as for the day bounds. */
  priceMin?: number; priceMax?: number;
  operators?: OperatorId[];
}
/** Each order and its reverse. A bare name is the original direction (cheapest, shortest, soonest, first name). */
export type SortKey =
  | 'price' | 'price-desc' | 'days' | 'days-desc' | 'date' | 'date-desc' | 'destination' | 'destination-desc';
// The page sizes live in @hktours/core (browser code needs them); re-exported here for the database's callers.
export { PAGE_SIZE, PAGE_SIZES, isPageSize, type PageSize };

export interface TourCardData {
  key: string;                        // 'egl:HTBKOK06'
  operatorId: OperatorId; url: string; title: string;
  days: number; nights: number | null;
  stops: Stop[]; start: TourPoint; end: TourPoint;
  fromPriceHkd: number;               // lowest across all upcoming departures
  windowPriceHkd: number;             // lowest across the departures listed below
  fallbackPriceHkd: number;           // the price of a departure whose priceHkd is null, on today (fallbackPrice)
  departures: ScrapedDeparture[];     // upcoming and inside the window (both windows), ascending
  priceChange: PriceChange | null;    // compares fromPriceHkd with the snapshots
  lastUpdated: string;                // operator's last_good_run_at, ISO timestamp
}

export interface SearchInput {
  filters: TourFilters; sort: SortKey; page: number; today: IsoDate;
  /** Tours per page: one of PAGE_SIZES; PAGE_SIZE when left out or anything else. */
  pageSize?: PageSize;
  /**
   * Region ids in the order the visitor reads their names (country name, then region name), for the
   * destination sorts. A tour sorts by its first region, the one its card names first; a region missing
   * from the list comes after every listed one in both directions, in id order (reverse id order under
   * destination-desc). Without it, the destination sorts use id order.
   */
  destinationOrder?: string[];
}

export interface OperatorInfo { id: OperatorId; nameZh: string; nameEn: string; color: string; lastGoodRunAt: string | null }

/*
 * Every query below shares one parameter list ($1 … $15); a null parameter
 * switches its condition off. Values only ever travel as parameters.
 *
 *   $1 today        $2 dateFrom     $3 dateTo
 *   $4 countryId    $5 regionId     $6 excludeCountryIds (text[])
 *   $7 daysMin      $8 daysMax      $9 priceMin    $10 priceMax
 *   $11 operators (text[])          $12 tour keys (text[])
 *   $13 travelFrom  $14 travelTo    $15 allCountryIds (text[], each once)
 */
type Params = [
  today: IsoDate, dateFrom: IsoDate | null, dateTo: IsoDate | null,
  countryId: string | null, regionId: string | null, excludeCountryIds: string[] | null,
  daysMin: number | null, daysMax: number | null, priceMin: number | null, priceMax: number | null,
  operators: string[] | null, keys: string[] | null,
  travelFrom: IsoDate | null, travelTo: IsoDate | null,
  allCountryIds: string[] | null,
];

/**
 * A departure `d` of tour `t` inside both windows, from the placeholders of today, dateFrom, dateTo,
 * travelFrom and travelTo. Only departures after today are upcoming, so the lower bound is the latest of
 * tomorrow, dateFrom and travelFrom; a tour of n days is back n − 1 days after it leaves.
 */
function inWindow(today: string, dateFrom: string, dateTo: string, travelFrom: string, travelTo: string): string {
  return `d.date >= greatest(${today}::date + 1, ${dateFrom}::date, ${travelFrom}::date)
    and (${dateTo}::date is null or d.date <= ${dateTo}::date)
    and (${travelTo}::date is null or d.date + (t.days - 1) <= ${travelTo}::date)`;
}
const IN_WINDOW = inWindow('$1', '$2', '$3', '$13', '$14');
/**
 * Per tour `t`, as the lateral row `fb`: `fb.price`, the price a departure without a price of its own is shown at on
 * `today` (a placeholder). The stored tours.from_price_hkd is the lower of the crawl's lowest departure price and the
 * operator's own "from" price (core normaliseTour), so it is never above a stored departure's price; when it equals the
 * price of a departure that has passed since (one dated today or before), and no departure still to come has a price
 * that low, it may be a price that can no longer be booked: the lowest price of a departure still to come takes its
 * place, so the site's prices follow the date without waiting for the next crawl (task 79). With no priced departure
 * still to come, the stored price stands: nothing else states a price until the next crawl. Every read that prices a
 * departure uses this.
 */
export function fallbackPrice(today: string): string {
  return `cross join lateral (
  select case
    when min(p.price_hkd) filter (where p.date <= ${today}::date) <= t.from_price_hkd
     and min(p.price_hkd) filter (where p.date > ${today}::date) > t.from_price_hkd
    then min(p.price_hkd) filter (where p.date > ${today}::date)
    else t.from_price_hkd
  end as price
  from departures p where p.tour_id = t.id
) fb`;
}
/** A departure's own price, or its tour's fallback price (fallbackPrice) when it has none. */
const EFFECTIVE_PRICE = `coalesce(d.price_hkd, fb.price)`;
/** UTC ISO-8601 with milliseconds, the same text Date#toISOString gives, on every driver. */
export const isoUtc = (col: string) => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/** Active tours with at least one departure in the window that pass every filter, as CTE `matched`. */
const MATCHED_CTE = `
with eligible as (
  select t.id,
         t.operator_id || ':' || t.code as key,
         t.days,
         min(${EFFECTIVE_PRICE}) as from_price,
         min(${EFFECTIVE_PRICE}) filter (where ${IN_WINDOW}) as window_price,
         min(d.date) filter (where ${IN_WINDOW}) as first_date,
         fb.price as fallback_price
  from tours t
  ${fallbackPrice('$1')}
  join departures d on d.tour_id = t.id and d.date > $1::date
  where t.active
    and ($4::text is null or exists (
          select 1 from tour_stops s
          where s.tour_id = t.id
            and (s.region_id = $5::text or ($5::text is null and s.country_id = $4::text))))
    and ($6::text[] is null or not exists (
          select 1 from tour_stops s where s.tour_id = t.id and s.country_id = any($6::text[])))
    and ($7::int is null or t.days >= $7::int)
    and ($8::int is null or t.days <= $8::int)
    and ($11::text[] is null or t.operator_id = any($11::text[]))
    and ($12::text[] is null or t.operator_id || ':' || t.code = any($12::text[]))
    and ($15::text[] is null or (
          select count(distinct s.country_id) from tour_stops s
          where s.tour_id = t.id and s.country_id = any($15::text[])) = cardinality($15::text[]))
  group by t.id, fb.price
  having count(*) filter (where ${IN_WINDOW}) > 0
),
matched as (
  select * from eligible
  where ($9::int is null or window_price >= $9::int)
    and ($10::int is null or window_price <= $10::int)
)`;

/**
 * A closed table: the sort order is never built from caller text. Within equal values the shown price,
 * lowest first, then the key decide, in both directions; the key is unique, so the order is total and
 * paging never repeats or skips a tour. `first_date` is the first departure the card lists.
 */
const ORDER_BY: Record<SortKey, string> = {
  'price': `m.window_price, m.key collate "C"`,
  'price-desc': `m.window_price desc, m.key collate "C"`,
  'days': `m.days, m.window_price, m.key collate "C"`,
  'days-desc': `m.days desc, m.window_price, m.key collate "C"`,
  'date': `m.first_date, m.window_price, m.key collate "C"`,
  'date-desc': `m.first_date desc, m.window_price, m.key collate "C"`,
  'destination': `fs.rank nulls last, fs.country_id collate "C", fs.region_id collate "C", m.window_price, m.key collate "C"`,
  'destination-desc': `fs.rank desc nulls last, fs.country_id collate "C" desc, fs.region_id collate "C" desc, m.window_price, m.key collate "C"`,
};

interface TourRow {
  id: string; key: string; operator_id: OperatorId; url: string; title: string;
  days: number; nights: number | null;
  start_kind: StartKind; start_label: string | null; end_kind: StartKind; end_label: string | null;
  from_price: number; window_price: number; fallback_price: number; last_updated: string;
}

/**
 * One page of `matched`, in sort order: the shared parameters, then $16 destinationOrder (text[], the
 * ranking of first regions), $17 limit (null means every row) and $18 offset.
 */
function selectPage(sort: SortKey): string {
  const orderBy = Object.hasOwn(ORDER_BY, sort) ? ORDER_BY[sort] : ORDER_BY.price;
  return `${MATCHED_CTE}
select m.id::text as id, m.key, t.operator_id, t.url, t.title, t.days, t.nights,
       t.start_kind, t.start_label, t.end_kind, t.end_label,
       m.from_price, m.window_price, m.fallback_price, ${isoUtc('o.last_good_run_at')} as last_updated
from matched m
join tours t on t.id = m.id
join operators o on o.id = t.operator_id
left join lateral (
  select s.country_id, s.region_id, array_position($16::text[], s.region_id) as rank
  from tour_stops s where s.tour_id = m.id order by s.position limit 1
) fs on true
order by ${orderBy}
limit $17::int offset $18::int`;
}

function noFilters(today: IsoDate): Params {
  return [today, null, null, null, null, null, null, null, null, null, null, null, null, null, null];
}

const nonEmpty = <T>(xs: T[] | undefined): T[] | null => (xs && xs.length > 0 ? xs : null);

const INT4_MIN = -(2 ** 31);
const INT4_MAX = 2 ** 31 - 1;

/** The value when it fits an SQL `int`; otherwise null, which switches its filter off. */
const int4OrNull = (n: number | undefined): number | null =>
  n !== undefined && Number.isInteger(n) && n >= INT4_MIN && n <= INT4_MAX ? n : null;

/** The last page of `size` rows whose offset still fits an SQL `int`; any later page is past the end anyway. */
const maxPage = (size: PageSize): number => Math.floor(INT4_MAX / size) + 1;

/** Pages below 1, fractions and non-finite values become a whole page in 1 … the last whose offset fits. */
const cleanPage = (page: number, size: PageSize): number =>
  Number.isFinite(page) ? Math.min(maxPage(size), Math.max(1, Math.floor(page))) : 1;

function searchParams(filters: TourFilters, today: IsoDate): Params {
  return [
    today, filters.dateFrom ?? null, filters.dateTo ?? null,
    filters.destination?.countryId ?? null, filters.destination?.regionId ?? null,
    nonEmpty(filters.excludeCountryIds),
    int4OrNull(filters.daysMin), int4OrNull(filters.daysMax), int4OrNull(filters.priceMin), int4OrNull(filters.priceMax),
    nonEmpty(filters.operators), null,
    filters.travelFrom ?? null, filters.travelTo ?? null,
    nonEmpty(filters.allCountryIds && [...new Set(filters.allCountryIds)]),
  ];
}

/** Filtered, sorted, paged search. `total` counts every match before paging. */
export async function searchTours(db: Db, input: SearchInput): Promise<{ tours: TourCardData[]; total: number }> {
  const params = searchParams(input.filters, input.today);
  const size = isPageSize(input.pageSize) ? input.pageSize : PAGE_SIZE;
  const page = cleanPage(input.page, size);

  const [{ total }] = await db.query<{ total: number }>(`${MATCHED_CTE} select count(*)::int as total from matched`, params);
  if (total === 0) return { tours: [], total };

  const rows = await db.query<TourRow>(
    selectPage(input.sort), [...params, nonEmpty(input.destinationOrder), size, (page - 1) * size],
  );
  return { tours: await toCards(db, rows, params), total };
}

/**
 * Active tours only; `departures` holds every upcoming departure (after today). Unknown or inactive keys,
 * and tours with no upcoming departure, are absent from the map.
 */
export async function getToursByKeys(db: Db, keys: string[], today: IsoDate): Promise<Map<string, TourCardData>> {
  const wanted = [...new Set(keys)];
  const result = new Map<string, TourCardData>();
  if (wanted.length === 0) return result;

  const params = noFilters(today);
  params[11] = wanted;
  const rows = await db.query<TourRow>(selectPage('price'), [...params, null, null, 0]);
  const byKey = new Map((await toCards(db, rows, params)).map(card => [card.key, card]));
  for (const key of wanted) {
    const card = byKey.get(key);
    if (card) result.set(key, card);
  }
  return result;
}

/** Loads the stops, listed departures and snapshots of these tours in three queries and builds the cards. */
async function toCards(db: Db, rows: TourRow[], params: Params): Promise<TourCardData[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(r => r.id);

  const stops = await db.query<{ id: string; country_id: string; region_id: string; city_id: string | null }>(
    `select tour_id::text as id, country_id, region_id, city_id
     from tour_stops where tour_id = any($1::bigint[])
     order by tour_id, position`,
    [ids],
  );
  // The same windows as the search, so a card lists exactly the departures its price and sort came from.
  const departures = await db.query<{ id: string; date: IsoDate; price_hkd: number | null }>(
    `select d.tour_id::text as id, d.date::text as date, d.price_hkd
     from departures d
     join tours t on t.id = d.tour_id and t.id = any($6::bigint[]) -- only the page's tours, by primary key
     where d.tour_id = any($6::bigint[]) and ${inWindow('$1', '$2', '$3', '$4', '$5')}
     order by d.tour_id, d.date`,
    [params[0], params[1], params[2], params[12], params[13], ids],
  );
  const snapshots = await db.query<{ id: string; date: IsoDate; price_hkd: number }>(
    `select tour_id::text as id, date::text as date, price_hkd
     from price_snapshots where tour_id = any($1::bigint[])`,
    [ids],
  );

  const byId = (row: { id: string }) => row.id;
  const stopsById = groupBy(stops, byId, s => ({ countryId: s.country_id, regionId: s.region_id, cityId: s.city_id }));
  const departuresById = groupBy(departures, byId, d => ({ date: d.date, priceHkd: d.price_hkd }));
  const snapshotsById = groupBy(snapshots, byId, s => ({ date: s.date, priceHkd: s.price_hkd }));
  const today = params[0];

  return rows.map(r => ({
    key: r.key,
    operatorId: r.operator_id, url: r.url, title: r.title,
    days: r.days, nights: r.nights,
    stops: stopsById.get(r.id) ?? [],
    start: { kind: r.start_kind, label: r.start_label },
    end: { kind: r.end_kind, label: r.end_label },
    fromPriceHkd: r.from_price,
    windowPriceHkd: r.window_price,
    fallbackPriceHkd: r.fallback_price,
    departures: departuresById.get(r.id) ?? [],
    priceChange: comparePrice(r.from_price, snapshotsById.get(r.id) ?? [], today),
    lastUpdated: r.last_updated,
  }));
}

/**
 * All operators in the canonical order, with their freshness as an ISO UTC timestamp (null before any good run).
 * `onlyWithGoodRun` keeps those that have had at least one good run (the ones that can have tours), as the
 * website's operator filter offers; anything that looks an operator up by id wants the full list.
 */
export async function getOperators(db: Db, opts: { onlyWithGoodRun?: boolean } = {}): Promise<OperatorInfo[]> {
  const rows = await db.query<{ id: OperatorId; name_zh: string; name_en: string; color: string; last_good_run_at: string | null }>(
    `select id, name_zh, name_en, color, ${isoUtc('last_good_run_at')} as last_good_run_at
     from operators
     ${opts.onlyWithGoodRun ? 'where last_good_run_at is not null' : ''}
     order by array_position($1::text[], id), id`,
    [[...OPERATOR_IDS]],
  );
  return rows.map(r => ({ id: r.id, nameZh: r.name_zh, nameEn: r.name_en, color: r.color, lastGoodRunAt: r.last_good_run_at }));
}
