import { it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import type { Db, OperatorInfo } from '@hktours/db/read';
import { I18nProvider } from '../../lib/i18n-client';
import type { Locale } from '../../lib/i18n';
import { localeHref, siteUrl } from '../../lib/locale-path';
import type { TourRow } from '../../lib/tour-row';
import type { SharedPageData } from '../../lib/shared-page-data';
import { resetSavedCache } from '../../lib/saved-tours';
import styles from './shared-view.module.css';

const mocks = vi.hoisted(() => ({
  requestDb: vi.fn<() => Promise<Db>>(),
  loadSharedPage: vi.fn<(...args: unknown[]) => Promise<SharedPageData>>(),
  loadSavedPage: vi.fn(),
}));
vi.mock('../../lib/db', () => ({ requestDb: mocks.requestDb }));
vi.mock('../../lib/shared-page-data', () => ({ loadSharedPage: mocks.loadSharedPage }));
vi.mock('../../lib/saved-page-data', () => ({ loadSavedPage: mocks.loadSavedPage }));
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/saved',
}));

const { SavedPage, savedPageMetadata } = await import('./saved-page');
const { cellWidthEm } = await import('./shared-view');

beforeAll(() => { vi.setSystemTime(new Date('2026-12-02T04:00:00Z')); });
afterAll(() => { vi.useRealTimers(); });
beforeEach(() => { mocks.loadSharedPage.mockReset(); mocks.loadSavedPage.mockReset(); window.localStorage.clear(); resetSavedCache(); });
afterEach(() => { vi.restoreAllMocks(); });

const operators: OperatorInfo[] = [
  { id: 'egl', nameZh: '東瀛遊', nameEn: 'EGL Tours', color: '#d62839', lastGoodRunAt: '2026-12-01T18:30:00Z' },
  { id: 'jetour', nameZh: '捷旅', nameEn: 'Jetour', color: '#ee7b06', lastGoodRunAt: '2026-12-01T18:30:00Z' },
];
const OSAKA = { countryId: 'japan', regionId: 'japan-kansai', cityId: 'japan-kansai-osaka' };
const KYOTO = { countryId: 'japan', regionId: 'japan-kansai', cityId: 'japan-kansai-kyoto' };
const day = (n: number) => new Date(Date.UTC(2026, 11, 3 + n * 7)).toISOString().slice(0, 10);
const row = (key: string, prices: (number | null)[], over: Partial<TourRow> = {}): TourRow => ({
  key, operatorId: key.split(':')[0] as TourRow['operatorId'], url: `https://example.test/${key.replace(':', '/')}`,
  days: 5, nights: 4, stops: [OSAKA, KYOTO, OSAKA], start: { kind: 'hk', label: null }, end: { kind: 'hk', label: null },
  fromPriceHkd: 7999, windowPriceHkd: 7999, fallbackPriceHkd: 7999,
  departures: prices.map((priceHkd, i) => ({ date: day(i), priceHkd })), priceChange: null, lastUpdated: '2026-12-01T18:30:00Z',
  ...over,
});
const KIX = row('egl:KIX5', [7999, 8499, 9299, 8299, 7999, 7999, 8299, 8299, 9999, 10499, 8299, 8299, 9999, 7999]);
const SIMILAR = [row('jetour:A', [8299]), row('jetour:B', [9499])];
const one = (tour: TourRow = KIX): SharedPageData => ({
  asked: [tour.key], tours: [tour], operators,
  single: {
    home: { countryId: 'japan', regionId: 'japan-kansai' },
    similar: { tours: SIMILAR, step: { destination: { countryId: 'japan', regionId: 'japan-kansai' }, minDays: 4, maxDays: 6 }, listed: 28 },
  },
});

const renderPage = async (locale: Locale, query: Record<string, string>) =>
  render(<I18nProvider locale={locale}>{await SavedPage({ locale, searchParams: Promise.resolve(query) })}</I18nProvider>);

it('a date cell fits two columns from a 360px-wide phone: the estimate of its words plus its sides (22px) is half the row', () => {
  // 360px less the page's 16px sides, less the 6px between the columns, halved: 161px; the text is 14px.
  const half = (360 - 32 - 6) / 2;
  for (const cell of [
    { day: '12/19', weekday: '六', price: 'HK$7,999', marker: '起', cheap: false },
    { day: '12/19', weekday: '六', price: 'HK$10,499', cheap: true },
    { day: '12/19', weekday: '六', price: 'HK$29,999', cheap: false },
  ]) expect(cellWidthEm(cell) * 14 + 22, JSON.stringify(cell)).toBeLessThanOrEqual(half);
  // Six-figure prices, and 320px, may not: one column then (CSS), never a wrapped cell.
  expect(cellWidthEm({ day: '12/19', weekday: '六', price: 'HK$168,800', cheap: true }) * 14 + 22).toBeGreaterThan((320 - 24 - 6) / 2);
});

it('one tour: its page, with the way back to its region, its facts, the route as the heading and the operator\'s button', async () => {
  mocks.loadSharedPage.mockResolvedValue(one());
  await renderPage('zh-Hant', { tours: 'egl:KIX5' });
  expect(mocks.loadSharedPage.mock.calls[0][1]).toEqual({ tours: 'egl:KIX5' });
  expect(mocks.loadSavedPage).not.toHaveBeenCalled();
  expect(screen.getByRole('link', { name: '日本關西旅行團' })).toHaveAttribute('href', '/tours/japan-kansai'); // its ‹ is not read out
  // Each place once (task 80).
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^大阪 → 京都$/);
  expect(screen.getByText('東瀛遊')).toBeInTheDocument();
  const go = screen.getByRole('link', { name: '去東瀛遊網站報名 ↗' });
  expect(go).toHaveAttribute('href', KIX.url);
  expect(go).toHaveAttribute('rel', 'noopener noreferrer');
  expect(screen.getByRole('button', { name: /^收藏「東瀛遊：大阪、京都，5天4夜」$/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '分享' })).toBeInTheDocument();
  // Never the tour's own name: nothing the database did not give for a valid key.
  expect(document.body.textContent).not.toMatch(/NAME|undefined/);
});

it('全部出發日期: every date in order, the cheapest in green, the first three rows shown (6 on a phone, 12 wide), the rest behind 顯示全部', async () => {
  mocks.loadSharedPage.mockResolvedValue(one());
  await renderPage('zh-Hant', { tours: 'egl:KIX5' });
  const dates = screen.getByRole('list', { name: '出發日期' });
  const cells = within(dates).getAllByRole('listitem');
  expect(cells).toHaveLength(14);
  expect(cells[0]).toHaveTextContent(/^12\/3 四 HK\$7,999$/); // as the owner's drawing writes it, no brackets
  expect(cells.map(c => c.getAttribute('data-later'))).toEqual([...Array(6).fill(null), ...Array(6).fill('phone'), 'wide', 'wide']);
  expect(cells.map(c => c.querySelector(`.${styles.cheap}`) !== null)).toEqual(
    [true, false, false, false, true, true, false, false, false, false, false, false, false, true]);
  expect(screen.getByText('14 個 · 綠色是最平')).toBeInTheDocument();
  const summary = document.querySelector(`.${styles.more} summary`)!;
  expect(summary).toHaveTextContent('顯示全部 14 個出發日期 ▾只顯示頭 6 個 ▴只顯示頭 12 個 ▴');
  expect(document.querySelector(`.${styles.more}`)).toHaveAttribute('data-wide');
  // No cell ever wraps: one line each, and the grid knows how wide its widest cell is.
  const css = readFileSync(join(__dirname, 'shared-view.module.css'), 'utf8').replace(/\s+/g, ' ');
  expect(css).toMatch(/\.cell \{[^}]*white-space: nowrap;/);
  expect(dates.getAttribute('style')).toMatch(/--dates-cell: \d+(\.\d+)?em/);
  expect(css).toContain('.datesBlock:not(:has(.more[open])) .cell[data-later] { display: none; }');
  // Task 82b: one short line (the operator pages keep their longer sentence).
  expect(screen.getByText(/^資料日期 12月2日 · 並非東瀛遊官方網站$/)).toBeInTheDocument();
  // No date without a price of its own here: no 起 line.
  expect(screen.queryByText(/^「起」/)).toBeNull();
});

it('a date without a price of its own: the tour\'s lowest marked 起, never green, and a line saying what that means', async () => {
  mocks.loadSharedPage.mockResolvedValue(one(row('egl:KIX5', [7999, null])));
  await renderPage('zh-Hant', { tours: 'egl:KIX5' });
  const cells = within(screen.getByRole('list', { name: '出發日期' })).getAllByRole('listitem');
  expect(cells[1]).toHaveTextContent('HK$7,999 起');
  expect(cells[1].querySelector(`.${styles.cheap}`)).toBeNull();
  const note = screen.getByText('「起」＝該日未列價錢，顯示此團最低價');
  expect(note).toHaveClass(styles.fromNote);
  // Shown only while a date marked 起 is in sight (the first six or twelve, or all once 顯示全部 is open): CSS.
  expect(cells[1]).toHaveAttribute('data-unpriced');
  const css = readFileSync(join(__dirname, 'shared-view.module.css'), 'utf8').replace(/\s+/g, ' ');
  expect(css).toContain(".datesSection:not(:has(.more[open])):not(:has(.cell[data-unpriced]:not([data-later='wide']))) .fromNote { display: none; }");
  expect(css).toContain('.datesSection:not(:has(.more[open])):not(:has(.cell[data-unpriced]:not([data-later]))) .fromNote { display: none; }');
  // Six or fewer: no 顯示全部.
  expect(document.querySelector(`.${styles.more}`)).toBeNull();
});

it('類似的旅行團: the rule in its key, the site\'s rows, and the box to all of that destination\'s tours', async () => {
  mocks.loadSharedPage.mockResolvedValue(one());
  await renderPage('zh-Hant', { tours: 'egl:KIX5' });
  expect(screen.getByRole('heading', { level: 2, name: '類似的旅行團' })).toBeInTheDocument();
  expect(screen.getByText('關西 · 4 至 6 天 · 由平至貴')).toBeInTheDocument();
  expect(screen.getAllByRole('table')).toHaveLength(1);
  expect(screen.getByRole('link', { name: '全部 28 個關西旅行團 ›' })).toHaveAttribute('href', '/tours/japan-kansai');
});

it('English at its own addresses', async () => {
  mocks.loadSharedPage.mockResolvedValue(one());
  await renderPage('en', { tours: 'egl:KIX5' });
  expect(screen.getByRole('link', { name: 'Group tours to Kansai, Japan' })).toHaveAttribute('href', '/en/tours/japan-kansai');
  expect(screen.getByRole('link', { name: 'Book on the EGL Tours site ↗' })).toBeInTheDocument();
  expect(screen.getByText('14 · cheapest in green')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'All 28 tours to Kansai ›' })).toHaveAttribute('href', '/en/tours/japan-kansai');
});

it('several tours: 分享給你的清單, the count, ＋ 全部加入我的收藏, the rows, and how many are no longer listed', async () => {
  mocks.loadSharedPage.mockResolvedValue({ asked: ['egl:KIX5', 'egl:GONE', 'jetour:A'], tours: [KIX, SIMILAR[0]], operators });
  await renderPage('zh-Hant', { tours: 'egl:KIX5,egl:GONE,jetour:A' });
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('分享給你的清單');
  expect(screen.getByText('2 個旅行團 · 日期和價錢是現時的資料')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '＋ 全部加入我的收藏' })).toBeInTheDocument();
  expect(screen.getAllByRole('row').filter(r => within(r).queryAllByRole('cell').length > 0)).toHaveLength(2);
  expect(screen.getByText('連結內有 1 個旅行團已不再列出。')).toBeInTheDocument();
});

it('nothing listed: says so plainly, with a link to the search; one tour no longer listed says that', async () => {
  mocks.loadSharedPage.mockResolvedValue({ asked: ['egl:A', 'egl:B'], tours: [], operators });
  const { unmount } = await renderPage('zh-Hant', { tours: 'egl:A,egl:B' });
  expect(screen.getByText('連結內的旅行團現已不再列出。')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '搜尋旅行團' })).toHaveAttribute('href', '/');
  unmount();
  mocks.loadSharedPage.mockResolvedValue({ asked: ['egl:A'], tours: [], operators });
  await renderPage('zh-Hant', { tours: 'egl:A' });
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('這個旅行團已不再列出');
  expect(screen.getByText(/^這個旅行團現已不再列出/)).toBeInTheDocument();
  expect((await savedPageMetadata('zh-Hant', Promise.resolve({ tours: 'egl:A' }))).title).toBe('這個旅行團已不再列出');
});

it('nothing from the address is ever drawn', async () => {
  mocks.loadSharedPage.mockResolvedValue({ asked: [], tours: [], operators: [] });
  await renderPage('zh-Hant', { tours: '<img src=x onerror=alert(1)>' });
  expect(document.body.innerHTML).not.toContain('onerror');
  expect(document.querySelector('img')).toBeNull();
});

it.each(['zh-Hant', 'zh-Hans', 'en'] as const)('%s: noindex, canonical to the saved page; titled by the tour (operator, places, length) or as a shared list', async locale => {
  mocks.loadSharedPage.mockResolvedValue(one());
  const metadata = await savedPageMetadata(locale, Promise.resolve({ tours: 'egl:KIX5' }));
  expect(metadata.robots).toEqual({ index: false });
  expect(metadata.alternates?.canonical).toBe(siteUrl(localeHref(locale, '/saved')));
  expect(metadata.title).toBe({ 'zh-Hant': '東瀛遊：大阪、京都，5天4夜', 'zh-Hans': '東瀛遊：大阪、京都，5天4晚', en: 'EGL Tours: Osaka, Kyoto, 5 days, 4 nights' }[locale]);
  mocks.loadSharedPage.mockResolvedValue({ asked: ['egl:A', 'egl:B'], tours: [KIX, SIMILAR[0]], operators });
  const list = await savedPageMetadata(locale, Promise.resolve({ tours: 'egl:A,egl:B' }));
  expect(list.title).toBe({ 'zh-Hant': '分享給你的清單', 'zh-Hans': '分享给你的清单', en: 'A list shared with you' }[locale]);
});
