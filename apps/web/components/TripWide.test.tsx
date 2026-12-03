import { StrictMode } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { places, type ChainState, type OperatorId, type ScrapedDeparture, type Stop } from '@hktours/core';
import type { OperatorInfo, TourCardData } from '@hktours/db/read';
import { WIDE_MEDIA } from '../lib/breakpoints';
import { makeT } from '../lib/i18n';
import { resolveChain, type ResolvedLeg } from '../lib/chain';
import { getTripUndo, markTripAdded, requestTripFocus, setTripUndo, takeTripFocus, type TripUndo } from '../lib/trip-undo';
import { getOpenedTours } from '../lib/opened-tours';
import { ADDED_MS, TRIP_OPEN_KEY, TripWide, TripWideUndo, type TripWideProps } from './TripWide';

const t = makeT('zh-Hant');
const today = '2026-11-12';
const HERE = '/chain?legs=x&gap=1-3';

const kansai = (city: string): Stop => ({ countryId: 'japan', regionId: 'japan-kansai', cityId: `japan-kansai-${city}` });
const SEOUL: Stop = { countryId: 'korea', regionId: 'korea-seoul', cityId: 'korea-seoul-seoul' };

function card(key: string, days: number, stops: Stop[], departures: ScrapedDeparture[], fallbackPriceHkd: number): TourCardData {
  return {
    key, operatorId: key.split(':')[0] as OperatorId, url: `https://example.test/${key}`, title: key, days, nights: days - 1, stops,
    start: { kind: 'hk', label: null }, end: { kind: 'hk', label: null },
    fromPriceHkd: fallbackPriceHkd, windowPriceHkd: fallbackPriceHkd, fallbackPriceHkd,
    departures, priceChange: null, lastUpdated: '2026-11-11T19:10:00Z',
  };
}

const A = card('egl:KIX5', 5, [kansai('osaka'), kansai('kyoto'), kansai('nara'), kansai('kobe')],
  [{ date: '2026-12-18', priceHkd: 7999 }, { date: '2026-12-27', priceHkd: 8999 }], 7999);
const B = card('texpert:SEL5', 5, [SEOUL], [{ date: '2026-12-24', priceHkd: 5699 }, { date: '2026-12-25', priceHkd: null }], 5699);
const D = card('egl:D1', 1, [kansai('osaka')], [{ date: '2026-12-29', priceHkd: 500 }, { date: '2026-12-30', priceHkd: 500 }, { date: '2027-01-02', priceHkd: 500 }, { date: '2027-01-04', priceHkd: 500 }], 500);
const E = card('egl:E1', 1, [kansai('kyoto')], [{ date: '2027-01-03', priceHkd: 600 }, { date: '2027-01-06', priceHkd: 600 }], 600);
const tours = new Map([A, B, D, E].map(c => [c.key, c]));

const operators: OperatorInfo[] = [
  { id: 'egl', nameZh: '東瀛遊', nameEn: 'EGL Tours', color: '#d62839', lastGoodRunAt: null },
  { id: 'texpert', nameZh: '專業旅運', nameEn: 'Travel Expert', color: '#7d3cc8', lastGoodRunAt: null },
];

const legsOf = (...legs: [string, string][]): ResolvedLeg[] => {
  const state: ChainState = { legs: legs.map(([tourKey, departure]) => ({ tourKey, departure })), gap: { min: 1, max: 3 } };
  return resolveChain(state, tours, today).legs;
};
const TWO: [string, string][] = [['egl:KIX5', '2026-12-18'], ['texpert:SEL5', '2026-12-24']];
/** Six tours: 12/18, 12/24 (5 days), then four one-day tours: 12/30, 1/3, 1/4, 1/6. */
const SIX: [string, string][] = [...TWO, ['egl:D1', '2026-12-30'], ['egl:E1', '2027-01-03'], ['egl:D1', '2027-01-04'], ['egl:E1', '2027-01-06']];
const FIVE = SIX.slice(0, 5);

let onGapChange: ReturnType<typeof vi.fn<(gap: { min: number; max: number }) => void>>;
let onRemove: ReturnType<typeof vi.fn<(what: 'first' | 'last', label: string) => void>>;
let onClear: ReturnType<typeof vi.fn<() => void>>;
let user: ReturnType<typeof userEvent.setup>;
beforeEach(() => {
  onGapChange = vi.fn(); onRemove = vi.fn(); onClear = vi.fn(); user = userEvent.setup();
  window.sessionStorage.clear();
  setTripUndo(null); takeTripFocus(['first', 'last', 'add', 'undo', 'rest', 'pick']);
});
afterEach(() => { delete (window as { matchMedia?: unknown }).matchMedia; });

function renderTrip(legs: ResolvedLeg[], extra: Partial<TripWideProps> = {}) {
  const props: TripWideProps = {
    legs, operators, places, today, t, here: HERE, gap: { min: 1, max: 3 },
    departWindow: { from: '2026-12-24', to: '2026-12-26' }, onGapChange, onRemove, onClear, ...extra,
  };
  return render(<TripWide {...props} />);
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[data-leg]')];
const items = () => within(screen.getByRole('list')).getAllByRole('listitem');
const css = () => readFileSync(join(__dirname, 'TripWide.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');

/** A window of 1024px or wider (or not), and whether the visitor asked for reduced motion. */
function windowIs({ wide = true, reduced = false } = {}) {
  window.matchMedia = ((query: string) => ({
    matches: (query === WIDE_MEDIA && wide) || (query === '(prefers-reduced-motion: reduce)' && reduced),
    media: query, addEventListener: () => {}, removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

it('a row per tour, in an ordered list: its number, operator, days, region, route, dates and price', () => {
  renderTrip(legsOf(['egl:KIX5', '2026-12-18'], ['texpert:SEL5', '2026-12-25']));
  expect(screen.getByRole('list').tagName).toBe('OL');
  const [first, second] = rows();
  expect(within(first).getByText('1')).toBeInTheDocument();
  expect(within(first).getByText('東瀛遊')).toBeInTheDocument();
  expect(within(first).getByText('5天')).toBeInTheDocument();
  // The region and the route: each place one unit (a line breaks between places only), its dot glued to it.
  expect(within(first).getAllByText('日本 ·')).not.toHaveLength(0);
  const route = first.querySelector('p')!;
  expect(route).toHaveTextContent('大阪 → 京都 → 奈良 → 神戶');
  expect([...route.children].map(stop => stop.textContent)).toEqual(['大阪', '京都', '奈良', '神戶']);
  expect(css()).toMatch(/\.place, \.stop \{ display: inline-block; max-width: 100%; \}/);
  expect(within(first).getByText('12/18 (五)').parentElement).toHaveTextContent('12/18 (五) – 12/22 (二)');
  expect(within(second).getByText('12/25 (五)').parentElement).toHaveTextContent('12/25 (五) – 12/29 (二)');
  expect(within(first).getByText('HK$7,999')).toBeInTheDocument();
  expect(within(second).getByText('2')).toBeInTheDocument();
  expect(within(second).getByText('專業旅運')).toBeInTheDocument();
  // A departure without its own price: the stored from-price, marked 起.
  expect(within(second).getByText('起')).toBeInTheDocument();
  expect(second).toHaveTextContent('HK$5,699 起');
});

it('a one-day tour shows one date; a date in another year shows the year', () => {
  renderTrip(legsOf(['egl:D1', '2026-12-30'], ['egl:E1', '2027-01-03']), { departWindow: { from: '2027-01-05', to: '2027-01-07' } });
  const [first, second] = rows();
  expect(within(first).getByText('12/30 (三)').parentElement).toHaveTextContent(/^12\/30 \(三\)$/);
  expect(within(second).getByText('2027/1/3 (日)')).toBeInTheDocument();
  expect(screen.getByText('可出發日：2027/1/5 – 2027/1/7')).toBeInTheDocument();
});

it('the rest between two tours: its own band, read as part of the next tour\'s item, never as a tour', () => {
  renderTrip(legsOf(['egl:KIX5', '2026-12-18'], ['texpert:SEL5', '2026-12-24'], ['egl:D1', '2026-12-29']));
  expect(items()).toHaveLength(3);
  const [first, second, third] = items();
  expect(first).not.toHaveTextContent('休息');
  const rest = within(second).getByText('休息 1 天');
  expect(rest.compareDocumentPosition(within(second).getByText('專業旅運')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // No rest at all: the phone's words (翌日出發).
  expect(within(third).getByText('休息 0 天（翌日出發）')).toBeInTheDocument();
  expect(css()).toMatch(/\.rest \{[^}]*min-height: 32px;[^}]*background: var\(--panel\);/);
  expect(css()).toMatch(/\.restText \{ grid-column: op \/ x-end;/);
});

it('the next tour\'s row: its number dashed, what to do and when, and the rest fields under their visible label', () => {
  renderTrip(legsOf(...TWO));
  const next = document.querySelector<HTMLElement>('[data-next]')!;
  expect(next).toHaveTextContent('3從下方選擇下一個旅行團可出發日：12/24 – 12/26上一個團之後休息最少至最多天');
  expect(next.closest('ol')).toBeNull(); // not a tour of the list
  const group = within(next).getByRole('group', { name: '上一個團之後休息' });
  expect(within(group).getByRole('textbox', { name: '最少' })).toHaveValue('1');
  expect(within(group).getByRole('textbox', { name: '最多' })).toHaveValue('3');
  expect(group).toHaveTextContent('最少至最多天'); // 最少 and 最多 name the fields for screen readers only
  // The dashed circle is the other circles' size, in their column.
  expect(css()).toMatch(/\.num \{ grid-column: num;[^}]*width: 26px; height: 26px;/);
  expect(css()).toMatch(/\.numNext \{ background: transparent; border: 2px dashed var\(--ink\); color: var\(--ink\); \}/);
});

it.each([
  ['zh-Hans', '上一个团之后休息', '至', '从下方选择下一个旅行团'],
  ['en', 'After the previous tour, rest', 'to', 'Choose the next tour below'],
] as const)('in %s, the next tour\'s row in the language\'s words', (locale, label, joiner, pick) => {
  renderTrip(legsOf(...TWO), { t: makeT(locale) });
  const group = screen.getByRole('group', { name: label });
  expect(group).toHaveTextContent(joiner);
  expect(screen.getByText(pick)).toBeInTheDocument();
});

it('changing the rest calls back', async () => {
  renderTrip(legsOf(...TWO));
  const max = screen.getByRole('textbox', { name: '最多' });
  await user.clear(max);
  await user.type(max, '5{Enter}');
  expect(onGapChange).toHaveBeenCalledWith({ min: 1, max: 5 });
});

it('a full trip (no window) has no row for the next tour', () => {
  renderTrip(legsOf(...TWO), { departWindow: null });
  expect(document.querySelector('[data-next]')).toBeNull();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(document.querySelector('[data-wide-total]')).toBeInTheDocument();
});

it('the gold total: the tours and the whole span, 清空行程, and the summed price (起 when inexact)', async () => {
  const { unmount } = renderTrip(legsOf(['egl:KIX5', '2026-12-18'], ['texpert:SEL5', '2026-12-24']));
  const total = document.querySelector<HTMLElement>('[data-wide-total]')!;
  expect(total).toHaveTextContent('2 個旅行團 · 11 天清空行程目前合計 HK$13,698');
  expect(total).not.toHaveTextContent('起');
  await user.click(within(total).getByRole('button', { name: '清空行程' }));
  expect(onClear).toHaveBeenCalledTimes(1);
  expect(onRemove).not.toHaveBeenCalled();
  unmount();
  renderTrip(legsOf(['egl:KIX5', '2026-12-18'], ['texpert:SEL5', '2026-12-25']));
  expect(document.querySelector('[data-wide-total]')).toHaveTextContent('2 個旅行團 · 12 天清空行程目前合計 HK$13,698 起');
  expect(css()).toMatch(/\.total \{[^}]*background: var\(--gold\); color: var\(--on-gold\);/);
});

it.each([
  ['zh-Hans', '2 个旅行团 · 11 天清空行程目前合计 HK$13,698'],
  ['en', '2 tours · 11 daysClear the tripTotal so far HK$13,698'],
] as const)('in %s, the total in the language\'s words', (locale, text) => {
  renderTrip(legsOf(...TWO), { t: makeT(locale) });
  expect(document.querySelector('[data-wide-total]')).toHaveTextContent(text);
});

it('the first and the last tour each have a × (as on the phone), named by the tour; a tour between has none', async () => {
  const { unmount } = renderTrip(legsOf(...SIX.slice(0, 3)));
  const [first, middle, last] = rows();
  expect(within(middle).queryByRole('button')).toBeNull();
  await user.click(within(first).getByRole('button', { name: '移除「東瀛遊：大阪、京都、奈良、神戶，5天4夜」' }));
  expect(onRemove).toHaveBeenLastCalledWith('first', '東瀛遊：大阪、京都、奈良、神戶，5天4夜');
  await user.click(within(last).getByRole('button', { name: '移除「東瀛遊：大阪，1天0夜」' }));
  expect(onRemove).toHaveBeenLastCalledWith('last', '東瀛遊：大阪，1天0夜');
  expect(onRemove).toHaveBeenCalledTimes(2);
  unmount();
  // One tour: one ×, removing it as the first (as the phone does: the trip becomes empty either way).
  renderTrip(legsOf(TWO[0]));
  expect(screen.getAllByRole('button', { name: /^移除/ })).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: /^移除/ }));
  expect(onRemove).toHaveBeenLastCalledWith('first', '東瀛遊：大阪、京都、奈良、神戶，5天4夜');
  expect(css()).toMatch(/\.remove \{[^}]*width: 32px; height: 32px;/);
  expect(css()).toMatch(/\.remove:focus-visible[^{]*\{ outline: 2px solid var\(--focus\);/);
});

it('names the operator, route and region in the visitor\'s language', () => {
  renderTrip(legsOf(['egl:KIX5', '2026-12-18'], ['texpert:SEL5', '2026-12-25']), { t: makeT('en') });
  const [first, second] = rows();
  expect(first).toHaveTextContent('EGL Tours');
  expect(first).toHaveTextContent('Osaka → Kyoto → Nara → Kobe');
  expect(first).toHaveTextContent('Japan · Kansai');
  expect(first).toHaveTextContent('18 Dec Fri – 22 Dec Tue');
  expect(second).toHaveTextContent('from HK$5,699');
  expect(second).toHaveTextContent('Seoul');
});

it('marks each row with its operator colour; an unsafe colour falls back to the grey', () => {
  const { unmount } = renderTrip(legsOf(...TWO));
  expect(rows()[0].style.getPropertyValue('--c')).toBe('#d62839');
  unmount();
  renderTrip(legsOf(...TWO), { operators: [{ ...operators[0], color: 'red; background: url(x)' }] });
  expect(rows()[0].style.getPropertyValue('--c')).toBe('var(--op-fallback)');
  expect(rows()[1]).toHaveTextContent('texpert'); // an operator missing from the list: its id
});

it('columns line up: the box is a grid and every row, rest band and the next row a subgrid of it', () => {
  expect(css()).toMatch(/\.box \{ display: grid; grid-template-columns: \[edge\] 6px \[num\] 26px \[op\] auto \[days\] auto \[region\]/);
  expect(css()).toMatch(/\.list, \.item, \.row, \.rest, \.next, \.foldLine \{ display: grid; grid-template-columns: subgrid; grid-column: 1 \/ -1; \}/);
  // Dates never break inside a date; the price never wraps.
  expect(css()).toMatch(/\.date \{ white-space: nowrap; \}/);
  expect(css()).toMatch(/\.price \{[^}]*white-space: nowrap;/);
});

it('four tours or fewer: no fold, all four shown', () => {
  renderTrip(legsOf(...FIVE.slice(0, 4)));
  expect(rows()).toHaveLength(4);
  expect(screen.queryByRole('button', { name: /顯示全部/ })).toBeNull();
  expect(document.querySelectorAll('[data-folded]')).toHaveLength(0);
});

it('five tours or more: the earlier ones fold into one line, the last three shown; the numbers stay true and the total counts all', async () => {
  renderTrip(legsOf(...FIVE));
  const fold = screen.getByRole('button', { name: '顯示全部 5 個旅行團' });
  expect(fold).toHaveAttribute('aria-expanded', 'false');
  expect(fold).toHaveAttribute('aria-controls', screen.getByRole('list').id);
  const folded = [...document.querySelectorAll('[data-folded]')];
  expect(folded).toHaveLength(2);
  expect(folded.map(li => li.querySelector('[data-leg] span')!.textContent)).toEqual(['1', '2']);
  // The first tour shown is marked, so its rest band above (from a folded tour) is not drawn while folded.
  expect(items()[2]).toHaveAttribute('data-first-shown');
  expect(document.querySelector('[data-wide-total]')).toHaveTextContent('5 個旅行團');

  await user.click(fold);
  expect(screen.getByRole('button', { name: '只顯示最後 3 個' })).toHaveAttribute('aria-expanded', 'true');
  expect(document.querySelectorAll('[data-folded], [data-first-shown]')).toHaveLength(0);
  expect(window.sessionStorage.getItem(TRIP_OPEN_KEY)).toBe('1');
  await user.click(screen.getByRole('button', { name: '只顯示最後 3 個' }));
  expect(window.sessionStorage.getItem(TRIP_OPEN_KEY)).toBeNull();
});

it('the fold stays open for the rest of the visit: a new address (a tour added or removed) keeps it', async () => {
  const { unmount } = renderTrip(legsOf(...SIX));
  await user.click(screen.getByRole('button', { name: '顯示全部 6 個旅行團' }));
  unmount();
  renderTrip(legsOf(...FIVE));
  expect(screen.getByRole('button', { name: '只顯示最後 3 個' })).toHaveAttribute('aria-expanded', 'true');
  expect(document.querySelectorAll('[data-folded]')).toHaveLength(0);
});

it.each([
  ['zh-Hans', '显示全部 5 个旅行团', '只显示最后 3 个'],
  ['en', 'Show all 5 tours', 'Show only the last 3'],
] as const)('in %s, the fold in the language\'s words', async (locale, all, last) => {
  renderTrip(legsOf(...FIVE), { t: makeT(locale) });
  await user.click(screen.getByRole('button', { name: all }));
  expect(screen.getByRole('button', { name: last })).toBeInTheDocument();
});

it('without JavaScript every tour is shown and the fold line is not', () => {
  expect(css()).toMatch(/@media \(scripting: enabled\) \{ \.item\[data-folded\] \{ display: none; \} \.item\[data-first-shown\] \.rest \{ display: none; \} \}/);
  expect(css()).toMatch(/@media \(scripting: none\) \{ \.foldLine \{ display: none; \} \}/);
});

it('after the visitor\'s own add (from 1024px): the new row is marked for 2 seconds, the price pulses, and it is read out', () => {
  vi.useFakeTimers();
  try {
    windowIs();
    markTripAdded(HERE);
    renderTrip(legsOf(...TWO));
    const [first, second] = rows();
    expect(second).toHaveAttribute('data-added');
    expect(first).not.toHaveAttribute('data-added');
    expect(document.querySelector('[data-wide-total] b')!.className).toMatch(/pulse/);
    expect(screen.getByRole('status')).toHaveTextContent('已加入第 2 個旅行團：專業旅運：首爾，5天4夜');
    act(() => { vi.advanceTimersByTime(ADDED_MS); });
    expect(rows()[1]).not.toHaveAttribute('data-added');
    expect(document.querySelector('[data-wide-total] b')!.className).not.toMatch(/pulse/);
  } finally {
    vi.useRealTimers();
  }
});

it('the mark is taken once: a later render, a reload or Back shows nothing', () => {
  windowIs();
  markTripAdded(HERE);
  const first = renderTrip(legsOf(...TWO));
  expect(rows()[1]).toHaveAttribute('data-added');
  first.unmount();
  renderTrip(legsOf(...TWO));
  expect(document.querySelector('[data-added]')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('');
});

it('effects run twice (React\'s development checks) still show the add', () => {
  windowIs();
  markTripAdded(HERE);
  const props: TripWideProps = {
    legs: legsOf(...TWO), operators, places, today, t, here: HERE, gap: { min: 1, max: 3 },
    departWindow: { from: '2026-12-24', to: '2026-12-26' }, onGapChange, onRemove, onClear,
  };
  render(<StrictMode><TripWide {...props} /></StrictMode>);
  expect(rows()[1]).toHaveAttribute('data-added');
});

it('nothing for an add that led to another address, and nothing under 1024px (the phone shows its own trip)', () => {
  windowIs();
  markTripAdded('/chain?legs=other');
  const other = renderTrip(legsOf(...TWO));
  expect(document.querySelector('[data-added]')).toBeNull();
  other.unmount();
  windowIs({ wide: false });
  markTripAdded(HERE);
  renderTrip(legsOf(...TWO));
  expect(document.querySelector('[data-added]')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('');
});

it('brings the box into view when it is out of view: smoothly, or at once with reduced motion', () => {
  const scrolled: { what: string; options: unknown }[] = [];
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element, options?: boolean | ScrollIntoViewOptions) {
    scrolled.push({ what: this.hasAttribute('data-trip-wide') ? 'box' : 'row', options });
  };
  const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function rectOf(this: Element) {
    return { top: -500, bottom: -100, height: 400, left: 0, right: 0, width: 0, x: 0, y: -500, toJSON: () => ({}) } as DOMRect;
  });
  try {
    for (const reduced of [false, true]) {
      windowIs({ reduced });
      markTripAdded(HERE);
      const view = renderTrip(legsOf(...TWO));
      view.unmount();
    }
    // The whole box fits the window (768px in jsdom): it is scrolled to its top.
    expect(scrolled).toEqual([
      { what: 'box', options: { block: 'start', behavior: 'smooth' } },
      { what: 'box', options: { block: 'start', behavior: 'auto' } },
    ]);
  } finally {
    Element.prototype.scrollIntoView = original;
    rect.mockRestore();
  }
});

it('the new row blinks gold twice and ends on its own colour; the price pulses twice, gently; reduced motion: a still tint', () => {
  expect(css()).toMatch(/\.row\[data-added\] \{ animation: added 1\.2s ease-in-out; \}/);
  expect(css()).toMatch(/@keyframes added \{ 0%, 50%, 100% \{ background: var\(--surface\); \} 25%, 75% \{ background: var\(--saved-bg\); \} \}/);
  expect(css()).toMatch(/\.pulse \{ animation: pulse 1\.05s ease-in-out; \}/);
  expect(css()).toMatch(/@keyframes pulse \{ 0%, 50%, 100% \{ transform: none; \} 25% \{ transform: scale\(1\.15\); \} 75% \{ transform: scale\(1\.08\); \} \}/);
  // No fill: when the blinks end the row is drawn as any other.
  expect(css()).not.toMatch(/animation-fill-mode|animation: added[^;]*(forwards|both)/);
  expect(css()).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \.row\[data-added\] \{ animation: none; background: var\(--saved-bg\); \} \.pulse \{ animation: none; \} \}/);
});

it('each row\'s 網站 ↗ opens the operator\'s page: named by the tour (as the phone\'s step), a new tab from 1024px, the visit noted', async () => {
  renderTrip(legsOf(...TWO));
  const [first] = rows();
  const link = within(first).getByRole('link', { name: '東瀛遊：大阪、京都、奈良、神戶，2026年12月18日（五）至2026年12月22日（二），HK$7,999' });
  expect(link).toHaveAttribute('href', 'https://example.test/egl:KIX5');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  expect(link).toHaveTextContent(/^網站 ↗$/);
  expect(within(first).getAllByRole('link')).toHaveLength(1);
  link.addEventListener('click', e => e.preventDefault());
  await user.click(link);
  expect(getOpenedTours()).toContain('egl:KIX5');
  // Its own column between the price and the ×, outlined as the list's 加入行程 +, 32px tall; the row is no link.
  expect(css()).toMatch(/\[price\] auto \[site\] auto \[x\] 32px \[x-end\] 6px;/);
  expect(css()).toMatch(/\.site \{ grid-column: site;[^}]*min-height: 32px;[^}]*border: 1px solid var\(--line-control\);/);
  expect(css()).not.toMatch(/\.row:has|\.row:hover/);
});

it.each([
  ['zh-Hans', '网站 ↗'],
  ['en', 'Site ↗'],
] as const)('in %s, 網站 ↗ in the language\'s words', (locale, text) => {
  renderTrip(legsOf(...TWO), { t: makeT(locale) });
  expect(within(rows()[0]).getByRole('link')).toHaveTextContent(text);
});

it('a tour whose address is not https has no link: the row itself takes the focus', () => {
  const unsafe = card('egl:X1', 1, [kansai('osaka')], [{ date: '2026-12-18', priceHkd: 100 }], 100);
  tours.set(unsafe.key, { ...unsafe, url: 'http://example.test/x' });
  try {
    renderTrip(legsOf(['egl:X1', '2026-12-18']));
    expect(screen.queryByRole('link')).toBeNull();
    expect(rows()[0]).toHaveAttribute('tabindex', '-1');
    expect(rows()[0]).toHaveAttribute('data-focus-tour');
  } finally {
    tours.delete('egl:X1');
  }
});

it('from 1024px, the first or the last tour takes the focus a restore asks for (before the phone\'s steps)', () => {
  windowIs();
  requestTripFocus('last');
  const view = renderTrip(legsOf(...SIX.slice(0, 3)));
  expect(document.activeElement).toBe(within(rows()[2]).getByRole('link'));
  view.unmount();
  requestTripFocus('first');
  const again = renderTrip(legsOf(...SIX.slice(0, 3)));
  expect(document.activeElement).toBe(within(rows()[0]).getByRole('link'));
  again.unmount();
  // Under 1024px the request is left for the phone's steps.
  windowIs({ wide: false });
  requestTripFocus('first');
  renderTrip(legsOf(...TWO));
  expect(takeTripFocus(['first'])).toBe('first');
});

const removed: TripUndo = { what: 'last', label: '專業旅運：首爾，5天4夜', from: '/chain?legs=y', to: HERE };

it('a restore of the first tour of a folded trip focuses the first tour that is shown, never a hidden row', () => {
  windowIs();
  requestTripFocus('first');
  renderTrip(legsOf(...SIX));
  // Six tours fold to the last three: the first shown is the fourth.
  expect(rows()[0].closest('[data-folded]')).not.toBeNull();
  expect(document.activeElement).toBe(within(rows()[3]).getByRole('link'));
});

it('after a removal, the phone\'s offer to undo it: 已移除, the tour for screen readers, and 還原', async () => {
  const onRestore = vi.fn();
  setTripUndo(removed);
  render(<TripWideUndo here={HERE} t={t} onRestore={onRestore} />);
  const status = screen.getByRole('status');
  expect(status).toHaveTextContent('已移除 專業旅運：首爾，5天4夜·還原');
  await user.click(within(status).getByRole('button', { name: '還原' }));
  expect(onRestore).toHaveBeenCalledWith(removed);
  expect(css()).toMatch(/\.undo \{[^}]*background: var\(--selected-bg\); color: var\(--on-selected\);/);
});

it.each([
  ['zh-Hant', '已清空·還原'],
  ['zh-Hans', '已清空·还原'],
  ['en', 'Trip cleared·Undo'],
] as const)('in %s, after 清空行程 the offer to undo it', (locale, text) => {
  setTripUndo({ what: 'all', from: '/chain?legs=y', to: HERE });
  render(<TripWideUndo here={HERE} t={makeT(locale)} onRestore={vi.fn()} />);
  expect(screen.getByRole('status')).toHaveTextContent(text);
});

it('the offer is for its own address: elsewhere nothing is shown and the offer is dropped', () => {
  setTripUndo({ ...removed, to: '/chain?legs=other' });
  render(<TripWideUndo here={HERE} t={t} onRestore={vi.fn()} />);
  expect(screen.getByRole('status')).toHaveTextContent('');
  expect(getTripUndo()).toBeNull();
});

it('from 1024px, 還原 takes the focus the removal asked for; under 1024px the request is left for the phone', () => {
  windowIs();
  setTripUndo(removed);
  requestTripFocus('undo');
  const view = render(<TripWideUndo here={HERE} t={t} onRestore={vi.fn()} />);
  expect(document.activeElement).toBe(screen.getByRole('button', { name: '還原' }));
  view.unmount();
  windowIs({ wide: false });
  requestTripFocus('undo');
  render(<TripWideUndo here={HERE} t={t} onRestore={vi.fn()} />);
  expect(document.activeElement).not.toBe(screen.getByRole('button', { name: '還原' }));
  expect(takeTripFocus(['undo'])).toBe('undo');
});
