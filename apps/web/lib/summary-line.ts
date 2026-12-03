import type { ListedCount, TourFilters } from '@hktours/db/read';
import type { T } from './i18n';
import { formatCount, formatPrice } from './format';

// The line beside a list page's heading (task 84): one plain sentence a reader or a program can quote on its own,
// naming what is listed, how many tours from how many operators, and the lowest price when the page's counts read
// already has it ('現時列出 28 個日本關西旅行團，來自 5 間旅行社，團費由 HK$4,699 起。'). It is true for exactly
// what the page lists: on the page's own address, its whole list; once the visitor narrows the list with a filter of
// their own, the number of tours that match (the list's own total), as the page then has no operators' count or
// lowest price for that set without another database read.

/** A filter the visitor set, beyond the ones the page's address fixes (its destination, its season's days…). */
export function hasVisitorFilters(filters: TourFilters, fixed: readonly (keyof TourFilters)[]): boolean {
  return (Object.keys(filters) as (keyof TourFilters)[]).some(key => !fixed.includes(key) && filters[key] !== undefined);
}

/** The line for a filtered list: how many tours match, from the list's own total. */
export function filteredLine(t: T, total: number): string {
  return total > 0 ? t('summary.filtered', { tours: formatCount(total) }) : t('summary.filteredNone');
}

const numbers = (count: ListedCount) => ({ tours: formatCount(count.tours), operators: formatCount(count.operators) });

/** A destination's page: its tours, operators and lowest price ('… 個日本關西旅行團 …'); `place` as its heading names it. */
export function destinationLine(t: T, place: string, count: ListedCount): string {
  if (count.tours === 0) return t('summary.destNone', { place });
  const vars = { place, ...numbers(count) };
  return count.range ? t('summary.dest', { ...vars, price: formatPrice(count.range.minPriceHkd) }) : t('summary.destNoPrice', vars);
}

/** A season's page, alone or with a destination: its year and days, then as a destination's line. */
export function seasonLine(
  t: T, season: { name: string; year: number; dates: string }, place: string | null, count: ListedCount,
): string {
  const vars = { season: season.name, year: season.year, dates: season.dates, ...(place !== null && { place }) };
  if (count.tours === 0) return t(place === null ? 'summary.seasonNone' : 'summary.seasonPlaceNone', vars);
  const all = { ...vars, ...numbers(count) };
  if (!count.range) return t(place === null ? 'summary.seasonNoPrice' : 'summary.seasonPlaceNoPrice', all);
  return t(place === null ? 'summary.season' : 'summary.seasonPlace', { ...all, price: formatPrice(count.range.minPriceHkd) });
}

/**
 * An operator's page: its name and its tours. No lowest price: the operators read gives none, and its page's counts
 * are the site's, not the operator's (a price would need another read).
 */
export function operatorLine(t: T, operator: string, tours: number): string {
  return tours > 0 ? t('summary.operator', { operator, tours: formatCount(tours) }) : t('summary.operatorNone', { operator });
}
