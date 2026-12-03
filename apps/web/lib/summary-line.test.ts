import { it, expect } from 'vitest';
import { makeT, type Locale } from './i18n';
import { destinationLine, filteredLine, hasVisitorFilters, operatorLine, seasonLine } from './summary-line';

const range = { minDays: 4, maxDays: 8, minPriceHkd: 4699 };
const t = (locale: Locale) => makeT(locale);

it('a destination: tours, operators and the lowest price in one sentence, in each language', () => {
  const count = { tours: 28, operators: 5, range };
  expect(destinationLine(t('zh-Hant'), '日本關西', count)).toBe('現時列出 28 個日本關西旅行團，來自 5 間旅行社，團費由 HK$4,699 起。');
  expect(destinationLine(t('zh-Hans'), '日本关西', count)).toBe('目前列出 28 个日本关西旅行团，来自 5 家旅行社，团费 HK$4,699 起。');
  expect(destinationLine(t('en'), 'Kansai, Japan', count)).toBe('Listing 28 group tours to Kansai, Japan from 5 operators, priced from HK$4,699.');
});

it('a destination: one tour from one operator, no price known, no tours', () => {
  expect(destinationLine(t('en'), 'France', { tours: 1, operators: 1, range })).toBe('Listing 1 group tour to France from 1 operator, priced from HK$4,699.');
  expect(destinationLine(t('en'), 'France', { tours: 3, operators: 2 })).toBe('Listing 3 group tours to France from 2 operators.');
  expect(destinationLine(t('zh-Hant'), '法國', { tours: 3, operators: 2 })).toBe('現時列出 3 個法國旅行團，來自 2 間旅行社。');
  expect(destinationLine(t('zh-Hant'), '法國', { tours: 0, operators: 0 })).toBe('現時沒有列出法國旅行團。');
  expect(destinationLine(t('en'), 'France', { tours: 0, operators: 0 })).toBe('No group tours to France are listed right now.');
  expect(destinationLine(t('en'), 'China', { tours: 1463, operators: 6, range })).toBe('Listing 1,463 group tours to China from 6 operators, priced from HK$4,699.');
});

it('a season, alone and with a destination, with its year and days', () => {
  const zh = { name: '聖誕', year: 2026, dates: '12月19日至27日' };
  const en = { name: 'Christmas', year: 2026, dates: '19 to 27 Dec' };
  const count = { tours: 58, operators: 6, range: { ...range, minPriceHkd: 199 } };
  expect(seasonLine(t('zh-Hant'), zh, null, count)).toBe('2026年12月19日至27日出發的聖誕旅行團：現時列出 58 個，來自 6 間旅行社，團費由 HK$199 起。');
  expect(seasonLine(t('zh-Hant'), zh, '日本', count)).toBe('2026年12月19日至27日出發的聖誕日本旅行團：現時列出 58 個，來自 6 間旅行社，團費由 HK$199 起。');
  expect(seasonLine(t('en'), en, null, count)).toBe('Listing 58 Christmas 2026 group tours departing 19 to 27 Dec, from 6 operators, priced from HK$199.');
  expect(seasonLine(t('en'), en, 'Japan', { tours: 1, operators: 1 })).toBe('Listing 1 Christmas 2026 group tour to Japan departing 19 to 27 Dec, from 1 operator.');
  expect(seasonLine(t('en'), en, 'Japan', { tours: 0, operators: 0 })).toBe('No Christmas 2026 group tours to Japan departing 19 to 27 Dec are listed right now.');
  expect(seasonLine(t('zh-Hans'), { ...zh, name: '圣诞' }, null, { tours: 0, operators: 0 })).toBe('2026年12月19日至27日出发的圣诞旅行团：目前没有列出。');
});

it('an operator: its name and its tours, no price (its page has no read that gives one)', () => {
  expect(operatorLine(t('zh-Hant'), '專業旅運', 102)).toBe('現時列出專業旅運的 102 個旅行團。');
  expect(operatorLine(t('en'), 'Travel Expert', 1)).toBe('Listing 1 group tour from Travel Expert.');
  expect(operatorLine(t('zh-Hans'), '专业旅运', 0)).toBe('目前没有列出专业旅运的旅行团。');
});

it('once the visitor filters, the line counts what the filters leave; the page\'s own filters do not count as theirs', () => {
  expect(hasVisitorFilters({ destination: { countryId: 'japan', regionId: null } }, ['destination'])).toBe(false);
  expect(hasVisitorFilters({ destination: { countryId: 'japan', regionId: null }, daysMin: 5 }, ['destination'])).toBe(true);
  expect(hasVisitorFilters({ dateFrom: '2026-12-19', dateTo: '2026-12-27', destination: { countryId: 'japan', regionId: null } }, ['dateFrom', 'dateTo', 'destination'])).toBe(false);
  expect(hasVisitorFilters({ operators: ['egl'], destination: { countryId: 'japan', regionId: null } }, ['operators'])).toBe(true);
  expect(filteredLine(t('zh-Hant'), 12)).toBe('符合所選條件的旅行團有 12 個。');
  expect(filteredLine(t('en'), 1)).toBe('1 tour matches the chosen filters.');
  expect(filteredLine(t('en'), 0)).toBe('No tours match the chosen filters.');
  expect(filteredLine(t('zh-Hans'), 0)).toBe('没有旅行团符合所选条件。');
});
