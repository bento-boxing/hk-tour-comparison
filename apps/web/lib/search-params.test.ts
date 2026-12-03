import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { places } from '@hktours/core';
import {
  parseSearchParams, buildSearchQuery, withFilters, withPageSize, pageSizeOf, searchHref, movedSearchHref, DEFAULT_SORT, SORT_KEYS,
  SEARCH_QUERY_NAMES,
} from './search-params';
import { operatorSearchHref } from './operators';

it('parses a full address', () => {
  const s = parseSearchParams({ dest: 'japan-kansai', from: '2026-12-01', to: '2026-12-31', dmin: '4', dmax: '6',
    pmin: '5000', pmax: '12000', op: 'egl,jetour', sort: 'days', page: '2' }, places);
  expect(s).toEqual({
    filters: { destination: { countryId: 'japan', regionId: 'japan-kansai' }, dateFrom: '2026-12-01', dateTo: '2026-12-31',
      daysMin: 4, daysMax: 6, priceMin: 5000, priceMax: 12000, operators: ['egl', 'jetour'] },
    sort: 'days', page: 2,
  });
});

it('a country id means all regions', () => {
  expect(parseSearchParams({ dest: 'japan' }, places).filters.destination).toEqual({ countryId: 'japan', regionId: null });
});

it('a province that was part of 華中 is a destination; an old 華中 address (china-central) is dropped, not an error', () => {
  expect(parseSearchParams({ dest: 'china-hubei' }, places).filters.destination).toEqual({ countryId: 'china', regionId: 'china-hubei' });
  expect(parseSearchParams({ dest: 'china-central', sort: 'days' }, places)).toEqual({ filters: {}, sort: 'days', page: 1 });
});

it('the provinces and areas of task 40 are destinations, the kept ids still work, and the two retired ids are dropped', () => {
  for (const id of ['china-beijing', 'china-shanghai', 'china-sichuan', 'china-zhejiang', 'china-chongqing', 'china-jilin', 'china-shaanxi', 'china-area-east', 'china-area-northeast']) {
    expect(parseSearchParams({ dest: id }, places).filters.destination, id).toEqual({ countryId: 'china', regionId: id });
  }
  for (const id of ['china-northeast', 'china-northwest']) {
    expect(parseSearchParams({ dest: id, sort: 'days' }, places), id).toEqual({ filters: {}, sort: 'days', page: 1 });
  }
});

it('empty address gives defaults', () => {
  expect(parseSearchParams({}, places)).toEqual({ filters: {}, sort: 'price', page: 1 });
  expect(DEFAULT_SORT).toBe('price');
});

it.each([
  [{ dest: 'atlantis' }], [{ from: '2026-02-30' }], [{ from: '2026-12-31', to: '2026-12-01' }],
  [{ dmin: '0' }], [{ dmin: '4.5' }], [{ dmax: '61' }], [{ pmin: '-5' }], [{ pmin: 'abc' }],
  [{ op: 'wingon' }], [{ sort: 'random' }], [{ page: '0' }], [{ page: '-3' }], [{ page: 'x' }],
  [{ dest: '<script>' }], [{ ex: 'atlantis' }],
])('ignores invalid input %j', raw => {
  expect(parseSearchParams(raw, places)).toEqual({ filters: {}, sort: 'price', page: 1 });
});

it.each([
  [{ dmin: '1e1' }], [{ dmin: ' 4' }], [{ pmax: '2000001' }], [{ pmin: '0x10' }], [{ page: '1.5' }],
  [{ page: '99999999999999999999' }], [{ dest: '__proto__' }], [{ dest: 'constructor' }], [{ sort: 'toString' }],
  [{ op: '' }], [{ op: ',,,' }], [{ from: '2026-12-1' }], [{ to: 'tomorrow' }], [{ dest: '' }],
])('also ignores %j', raw => {
  expect(parseSearchParams(raw, places)).toEqual({ filters: {}, sort: 'price', page: 1 });
});

it('never throws on values of the wrong shape', () => {
  const odd = { dest: [] as string[], op: [undefined as unknown as string], page: 5 as unknown as string, sort: {} as unknown as string };
  expect(parseSearchParams(odd, places)).toEqual({ filters: {}, sort: 'price', page: 1 });
});

it('accepts the range ends', () => {
  expect(parseSearchParams({ dmin: '1', dmax: '60', pmin: '0', pmax: '2000000' }, places).filters)
    .toEqual({ daysMin: 1, daysMax: 60, priceMin: 0, priceMax: 2000000 });
});

it('keeps one valid end of a date window', () => {
  expect(parseSearchParams({ from: '2026-12-01', to: 'garbage' }, places).filters).toEqual({ dateFrom: '2026-12-01' });
  expect(parseSearchParams({ to: '2026-12-31' }, places).filters).toEqual({ dateTo: '2026-12-31' });
});

it('swaps reversed ranges', () => {
  expect(parseSearchParams({ dmin: '6', dmax: '4', pmin: '9000', pmax: '5000' }, places).filters)
    .toEqual({ daysMin: 4, daysMax: 6, priceMin: 5000, priceMax: 9000 });
});

it('keeps valid operators and exclusions, drops unknown ones', () => {
  const f = parseSearchParams({ op: 'egl,wingon,jetour', ex: 'japan,atlantis' }, places).filters;
  expect(f.operators).toEqual(['egl', 'jetour']); expect(f.excludeCountryIds).toEqual(['japan']);
});

it('lists each operator and exclusion once', () => {
  const f = parseSearchParams({ op: 'jetour,egl,jetour', ex: 'korea,japan,korea' }, places).filters;
  expect(f.operators).toEqual(['egl', 'jetour']);
  expect(f.excludeCountryIds).toEqual(['korea', 'japan']);
});

it('uses the first value of a repeated parameter', () => {
  expect(parseSearchParams({ sort: ['days', 'date'] }, places).sort).toBe('days');
  expect(parseSearchParams({ dmin: ['5', '9'] }, places).filters.daysMin).toBe(5);
});

it('reads every value of a repeated list (op, ex), as a form without JavaScript sends ticked boxes', () => {
  const f = parseSearchParams({ op: ['jetour', 'egl', 'nope'], ex: ['korea', 'japan,korea'] }, places).filters;
  expect(f.operators).toEqual(['egl', 'jetour']);
  expect(f.excludeCountryIds).toEqual(['korea', 'japan']);
  // Written back as one comma list: the canonical address is the same however the ids came.
  const one = buildSearchQuery(parseSearchParams({ op: 'egl,jetour' }, places)).toString();
  expect(buildSearchQuery(parseSearchParams({ op: ['jetour', 'egl'] }, places)).toString()).toBe(one);
  expect(one).toBe('op=egl%2Cjetour');
});

it('a many-valued list is still bounded by the known ids, each once', () => {
  const many = Array.from({ length: 5000 }, (_, i) => (i % 2 ? 'egl' : `junk${i}`));
  const f = parseSearchParams({ op: many, ex: Array.from({ length: 5000 }, () => 'japan') }, places).filters;
  expect(f.operators).toEqual(['egl']);
  expect(f.excludeCountryIds).toEqual(['japan']);
});

it('includeDates false drops the date window', () => {
  expect(parseSearchParams({ from: '2026-12-01', dmin: '4' }, places, { includeDates: false }).filters).toEqual({ daysMin: 4 });
});

it('buildSearchQuery omits defaults and round-trips', () => {
  expect(buildSearchQuery({ filters: {}, sort: 'price', page: 1 }).toString()).toBe('');
  const s = parseSearchParams({ dest: 'japan', op: 'egl', sort: 'date', page: '3', ex: 'korea' }, places);
  expect(parseSearchParams(Object.fromEntries(buildSearchQuery(s)), places)).toEqual(s);
});

it('buildSearchQuery writes every filter and round-trips a full address', () => {
  const s = parseSearchParams({ dest: 'japan-kansai', from: '2026-12-01', to: '2026-12-31', dmin: '4', dmax: '6',
    pmin: '0', pmax: '12000', op: 'egl,jetour', ex: 'korea', sort: 'destination', page: '2' }, places);
  const query = buildSearchQuery(s);
  expect(Object.fromEntries(query)).toEqual({
    dest: 'japan-kansai', ex: 'korea', from: '2026-12-01', to: '2026-12-31', dmin: '4', dmax: '6',
    pmin: '0', pmax: '12000', op: 'egl,jetour', sort: 'destination', page: '2',
  });
  expect(parseSearchParams(Object.fromEntries(query), places)).toEqual(s);
});

it('withFilters applies a change, removes cleared filters and goes back to page 1', () => {
  const s = { filters: { daysMin: 4, daysMax: 6, operators: ['egl' as const] }, sort: 'days' as const, page: 3 };
  expect(withFilters(s, { daysMax: undefined, operators: [], priceMin: 5000 }))
    .toStrictEqual({ filters: { daysMin: 4, priceMin: 5000 }, sort: 'days', page: 1 });
  expect(s.filters).toEqual({ daysMin: 4, daysMax: 6, operators: ['egl'] }); // not changed in place
});

it('searchHref is the bare path for the default state, else the search page with the query', () => {
  expect(searchHref({ filters: {}, sort: 'price', page: 1 })).toBe('/');
  expect(searchHref({ filters: { daysMin: 4 }, sort: 'price', page: 2 })).toBe('/?dmin=4&page=2');
});

describe('in a browser without URLSearchParams.size (Safari before 17, Chrome before 113, Firefox before 112)', () => {
  // Those browsers are among the site's oldest supported ones; there `size` is undefined, so an address built from
  // it would lose its query and every filter with it.
  let size: PropertyDescriptor | undefined;
  beforeEach(() => {
    size = Object.getOwnPropertyDescriptor(URLSearchParams.prototype, 'size');
    delete (URLSearchParams.prototype as { size?: number }).size;
  });
  afterEach(() => { if (size) Object.defineProperty(URLSearchParams.prototype, 'size', size); });

  it('searchHref and an operator\'s page keep the query', () => {
    expect(new URLSearchParams('a=1').size).toBeUndefined(); // the stand-in for such a browser holds
    expect(searchHref({ filters: { daysMin: 5 }, sort: 'price', page: 1 })).toBe('/?dmin=5');
    expect(searchHref({ filters: { destination: { countryId: 'japan', regionId: null } }, sort: 'days', page: 2 }))
      .toBe('/tours/japan?sort=days&page=2');
    expect(searchHref({ filters: {}, sort: 'price', page: 1 })).toBe('/');
    expect(operatorSearchHref('egl', parseSearchParams({ dmin: '5', sort: 'days' }, places))).toBe('/operators/egl?dmin=5&sort=days');
    expect(operatorSearchHref('egl', parseSearchParams({}, places))).toBe('/operators/egl');
  });
});

it('searchHref puts the destination in the path, never in the query, and keeps everything else', () => {
  const japan = { countryId: 'japan', regionId: null };
  const kansai = { countryId: 'japan', regionId: 'japan-kansai' };
  expect(searchHref({ filters: { destination: japan }, sort: 'price', page: 1 })).toBe('/tours/japan');
  expect(searchHref({ filters: { destination: kansai }, sort: 'price', page: 1 })).toBe('/tours/japan-kansai');
  expect(searchHref({ filters: { destination: japan, daysMin: 5, operators: ['egl'] }, sort: 'days', page: 3 }))
    .toBe('/tours/japan?dmin=5&op=egl&sort=days&page=3');
  // Changing and clearing the destination, as the pickers and the pill do: the other filters stay, back on page 1.
  const state = parseSearchParams({ dest: 'japan', dmin: '5', pmax: '9000', sort: 'days', page: '4' }, places);
  expect(searchHref(withFilters(state, { destination: { countryId: 'korea', regionId: 'korea-seoul' } })))
    .toBe('/tours/korea-seoul?dmin=5&pmax=9000&sort=days');
  expect(searchHref(withFilters(state, { destination: undefined }))).toBe('/?dmin=5&pmax=9000&sort=days');
  // The state still reads and writes `dest` itself (the filter bar's typed values and the chain page round-trip it).
  expect(buildSearchQuery(state).get('dest')).toBe('japan');
});

it('buildSearchQuery leaves out empty lists', () => {
  expect(buildSearchQuery({ filters: { operators: [], excludeCountryIds: [] }, sort: 'price', page: 1 }).toString()).toBe('');
});

it('reads the travel window from tfrom and tto, and writes it back', () => {
  const s = parseSearchParams({ tfrom: '2027-01-12', tto: '2027-01-15', from: '2027-01-01' }, places);
  expect(s.filters).toEqual({ dateFrom: '2027-01-01', travelFrom: '2027-01-12', travelTo: '2027-01-15' });
  expect(Object.fromEntries(buildSearchQuery(s))).toEqual({ from: '2027-01-01', tfrom: '2027-01-12', tto: '2027-01-15' });
  expect(parseSearchParams(Object.fromEntries(buildSearchQuery(s)), places)).toEqual(s);
});

it('keeps one valid end of the travel window and drops a bad one', () => {
  expect(parseSearchParams({ tfrom: '2027-01-12', tto: '2027-02-30' }, places).filters).toEqual({ travelFrom: '2027-01-12' });
  expect(parseSearchParams({ tfrom: 'soon', tto: '2027-01-15' }, places).filters).toEqual({ travelTo: '2027-01-15' });
});

it('drops a travel window that ends before it starts, as it drops such a departure window', () => {
  expect(parseSearchParams({ tfrom: '2027-01-15', tto: '2027-01-12' }, places).filters).toEqual({});
  expect(parseSearchParams({ tfrom: '2027-01-15', tto: '2027-01-12', from: '2027-01-01' }, places).filters)
    .toEqual({ dateFrom: '2027-01-01' });
  // One day is a window, not a reversed one.
  expect(parseSearchParams({ tfrom: '2027-01-12', tto: '2027-01-12' }, places).filters)
    .toEqual({ travelFrom: '2027-01-12', travelTo: '2027-01-12' });
});

it.each(['from', 'to', 'tfrom', 'tto'])('drops a %s date before year 1, which the database would refuse', name => {
  for (const text of ['0000-01-01', '0000-12-31']) {
    expect(parseSearchParams({ [name]: text }, places).filters, text).toEqual({});
  }
  // The first and last days the address accepts.
  expect(Object.values(parseSearchParams({ [name]: '0001-01-01' }, places).filters)).toEqual(['0001-01-01']);
  expect(Object.values(parseSearchParams({ [name]: '9999-12-31' }, places).filters)).toEqual(['9999-12-31']);
});

it.each(['10000-01-01', '2027-02-30', '2027-13-01', '+02027-01-01', '2027-01-01T00:00'])('drops the date %s', text => {
  expect(parseSearchParams({ from: text, to: text, tfrom: text, tto: text }, places).filters).toEqual({});
});

it('includeDates false drops the travel window too', () => {
  expect(parseSearchParams({ tfrom: '2027-01-12', tto: '2027-01-15', dmin: '4' }, places, { includeDates: false }).filters)
    .toEqual({ daysMin: 4 });
});

it.each([
  ['price'], ['price-desc'], ['days'], ['days-desc'], ['date'], ['date-desc'], ['destination'], ['destination-desc'],
] as const)('sort=%s is read and written back as itself', sort => {
  const s = parseSearchParams({ sort }, places);
  expect(s.sort).toBe(sort);
  expect(parseSearchParams(Object.fromEntries(buildSearchQuery(s)), places).sort).toBe(sort);
});

it('offers eight sort orders, each bare name keeping its old meaning', () => {
  expect(SORT_KEYS).toEqual(['price', 'price-desc', 'days', 'days-desc', 'date', 'date-desc', 'destination', 'destination-desc']);
  expect(parseSearchParams({ sort: 'days' }, places).sort).toBe('days');
  expect(parseSearchParams({ sort: 'DAYS-DESC' }, places).sort).toBe('price');
  expect(parseSearchParams({ sort: '-price' }, places).sort).toBe('price');
});

it('an old address with dest= moves to the destination\'s page, keeping the other filters', () => {
  expect(movedSearchHref({ dest: 'japan', dmin: '5' }, places)).toBe('/tours/japan?dmin=5');
  expect(movedSearchHref({ dest: 'china-beijing', sort: 'days', page: '2', op: 'egl' }, places)).toBe('/tours/china-beijing?op=egl&sort=days&page=2');
  expect(movedSearchHref({ dest: 'china-area-east' }, places)).toBe('/tours/china-area-east');
  // A region standing for its whole country goes to the country's page (task 83: the region has no page of its own).
  expect(movedSearchHref({ dest: 'france-france', dmin: '5' }, places)).toBe('/tours/france?dmin=5');
  expect(movedSearchHref({ dest: 'singapore-singapore' }, places)).toBe('/tours/singapore');
  // Any page reading `dest` (the trip planner, an operator's page) reads it as the country: one place, one chip.
  expect(parseSearchParams({ dest: 'france-france' }, places).filters.destination).toEqual({ countryId: 'france', regionId: null });
  // Invalid values are dropped as the page drops them; the search page has no exclusions.
  expect(movedSearchHref({ dest: 'japan', dmin: 'x', ex: 'korea', utm_source: 'mail' }, places)).toBe('/tours/japan');
  // A repeated dest uses its first value, as the page always has.
  expect(movedSearchHref({ dest: ['korea', 'japan'] }, places)).toBe('/tours/korea');
});

it('an old address whose dest names no destination stays where it is (its dest ignored, as before)', () => {
  for (const dest of ['nonsense', 'Japan', 'china-central', 'japan-kansai-osaka', '', '//evil.example', '../en']) {
    expect(movedSearchHref({ dest, dmin: '5' }, places), dest).toBeNull();
  }
  expect(movedSearchHref({ dmin: '5' }, places)).toBeNull();
  expect(movedSearchHref({}, places)).toBeNull();
});


describe('rows per page (size)', () => {
  const parse = (raw: Record<string, string>) => parseSearchParams(raw, places);

  it('keeps 48 and 96; 24 (the default) and anything else leave it out', () => {
    expect(parse({ size: '48' }).size).toBe(48);
    expect(parse({ size: '96' }).size).toBe(96);
    for (const odd of ['24', '25', '0', '480', '048', '096', '-48', '48.0', ' 48', '4.8e1', 'abc', '']) {
      expect(parse({ size: odd }), odd).not.toHaveProperty('size');
    }
    expect(pageSizeOf(parse({}))).toBe(24);
    expect(pageSizeOf(parse({ size: '96' }))).toBe(96);
  });

  it('is written to the address only when it is not the default, and survives a filter or sort change', () => {
    const state = parse({ size: '48', dmin: '4', page: '3' });
    expect(buildSearchQuery(state).toString()).toBe('dmin=4&size=48&page=3');
    expect(searchHref(withFilters(state, { daysMax: 6 }))).toBe('/?dmin=4&dmax=6&size=48');
    expect(searchHref({ ...state, sort: 'days', page: 1 })).toBe('/?dmin=4&sort=days&size=48');
  });

  it('a new size keeps the first row in view and never passes the last page', () => {
    const at = (page: number, size?: 48 | 96) => ({ ...parse({}), page, ...(size ? { size } : {}) });
    // Page 3 of 24 shows rows 49–72: page 2 of 48 (rows 49–96), page 1 of 96.
    expect(withPageSize(at(3), 48, 2122)).toMatchObject({ page: 2, size: 48 });
    expect(withPageSize(at(3), 96, 2122)).toMatchObject({ page: 1, size: 96 });
    // Back from page 2 of 96 (rows 97–192) to 24: page 5 (rows 97–120); the default size leaves the address.
    const back = withPageSize(at(2, 96), 24, 2122);
    expect(back).toEqual({ ...parse({}), page: 5 });
    expect(searchHref(back)).toBe('/?page=5');
    // Page 9 of 24 with 200 rows starts at row 193: page 3 of 96, the last. A page past the end comes back to the last.
    expect(withPageSize(at(9), 96, 200).page).toBe(3);
    expect(withPageSize(at(40), 96, 200).page).toBe(3);
    expect(withPageSize(at(1), 48, 0).page).toBe(1);
  });
});

describe('SEARCH_QUERY_NAMES: every query name the search pages read', () => {
  // The home page is a stored copy that reads no query string: an address of it carrying any of these names is answered
  // by its per-request copy (lib/search-rewrites.ts). A name read but not listed would silently get the stored,
  // unfiltered page, so these tests tie the list to what the code reads and writes.

  /** The names parseSearchParams looks up in an address, recorded by a stand-in for the address's parameters. */
  function namesRead(opts?: { includeDates?: boolean }): Set<string> {
    const read = new Set<string>();
    const note = (name: string | symbol) => { if (typeof name === 'string') read.add(name); };
    const raw = new Proxy({} as Record<string, string | string[] | undefined>, {
      get: (target, name) => { note(name); return Reflect.get(target, name); },
      has: (target, name) => { note(name); return Reflect.has(target, name); },
      getOwnPropertyDescriptor: (target, name) => { note(name); return Reflect.getOwnPropertyDescriptor(target, name); },
    });
    parseSearchParams(raw, places, opts);
    return read;
  }

  it('is exactly the names parseSearchParams reads, dest among them (the home page moves an old ?dest= address)', () => {
    expect(new Set(SEARCH_QUERY_NAMES)).toEqual(namesRead());
    expect(SEARCH_QUERY_NAMES).toContain('dest');
    expect(new Set(SEARCH_QUERY_NAMES).size).toBe(SEARCH_QUERY_NAMES.length);
    // Without the date windows (the chain page's reading) nothing outside the list is read either.
    for (const name of namesRead({ includeDates: false })) expect(SEARCH_QUERY_NAMES).toContain(name);
  });

  it('holds every name buildSearchQuery and the search pages\' addresses (searchHref, an operator\'s page, a moved address) write', () => {
    const full = parseSearchParams({
      dest: 'japan-kansai', ex: 'korea', from: '2026-12-01', to: '2026-12-31', tfrom: '2026-12-02', tto: '2027-01-10',
      dmin: '4', dmax: '6', pmin: '0', pmax: '12000', op: 'egl,jetour', sort: 'days-desc', size: '96', page: '3',
    }, places);
    const queryNames = (href: string | null) => [...new URLSearchParams(href?.split('?')[1] ?? '').keys()];
    // Every filter, the sort, the rows per page and the page are written for this state: the whole list.
    expect(new Set(buildSearchQuery(full).keys())).toEqual(new Set(SEARCH_QUERY_NAMES));
    const written = [
      ...queryNames(searchHref(full)),
      ...queryNames(operatorSearchHref('egl', full)),
      ...queryNames(movedSearchHref(Object.fromEntries(buildSearchQuery(full)), places)),
    ];
    expect(written.length).toBeGreaterThan(0);
    for (const name of written) expect(SEARCH_QUERY_NAMES).toContain(name);
  });
});
