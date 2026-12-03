import { it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { isIsoDate, MAX_CHAIN_LEGS, type ChainState } from '@hktours/core';
import type { Db, TourCardData } from '@hktours/db/read';
import styles from './chain-page.module.css';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WIDE_MEDIA } from '../../lib/breakpoints';
import { I18nProvider } from '../../lib/i18n-client';
import { resolveChain } from '../../lib/chain';
import { makeT } from '../../lib/i18n';
import { shareImage } from '../../lib/share-images';
import type { ChainPageData } from '../../lib/chain-page-data';
import { cachedReads } from '../../lib/search-page-data';

/** The tour rows of the list (an ARIA table): the rows with cells, not its visually hidden header row. */
const tourRows = () => screen.queryAllByRole('row').filter(row => within(row).queryAllByRole('cell').length > 0);
/** The one tour row on the page. */
const oneRow = () => { const rows = tourRows(); expect(rows).toHaveLength(1); return rows[0]; };


const mocks = vi.hoisted(() => ({
  requestDb: vi.fn<() => Promise<Db>>(),
  loadChainPage: vi.fn<(db: Db, raw: Record<string, string | string[] | undefined>, today: string, locale?: string, reads?: unknown) => Promise<ChainPageData>>(),
  push: vi.fn<(href: string, opts?: { scroll?: boolean }) => void>(),
  replace: vi.fn<(href: string, opts?: { scroll?: boolean }) => void>(),
  /** The raw address the browser shows; the page must never build a link from it. */
  query: { value: '' },
}));
vi.mock('../../lib/db', () => ({ requestDb: mocks.requestDb }));
vi.mock('../../lib/chain-page-data', () => ({ loadChainPage: mocks.loadChainPage }));
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()), // the real unstable_rethrow
  useRouter: () => ({ push: mocks.push, replace: mocks.replace }),
  usePathname: () => '/chain',
  useSearchParams: () => new URLSearchParams(mocks.query.value),
}));

const { ChainPage, chainPageMetadata } = await import('./chain-page');

const fakeDb = {} as Db;
const ERROR = '暫時未能載入資料，請稍後再試。';
const today = '2026-11-12';
// The page takes today from the clock (todayInHongKong()), so the clock is pinned to that day:
// otherwise the December 2026 fixture dates would fall in the past and the expectations with them.
beforeAll(() => { vi.setSystemTime(new Date('2026-11-12T04:00:00Z')); }); // 12:00 in Hong Kong
afterAll(() => { vi.useRealTimers(); });

const card = (key: string, operatorId: TourCardData['operatorId'], days: number, departures: TourCardData['departures'], price: number): TourCardData => ({
  key, operatorId, url: `https://example.test/${key}`, title: key, days, nights: days - 1,
  stops: [{ countryId: 'japan', regionId: 'japan-kansai', cityId: 'japan-kansai-osaka' }],
  start: { kind: 'hk', label: null }, end: { kind: 'hk', label: null },
  fromPriceHkd: price, windowPriceHkd: price, fallbackPriceHkd: price,
  departures, priceChange: null, lastUpdated: '2026-11-11T19:10:00Z',
});
const A = card('egl:KIX5', 'egl', 5, [{ date: '2026-12-18', priceHkd: 7999 }], 7999);
const B = card('texpert:SEL5', 'texpert', 5, [{ date: '2026-12-24', priceHkd: 5699 }, { date: '2026-12-25', priceHkd: 5899 }], 5699);
const C = card('bigline:TPE4', 'bigline', 4, [{ date: '2026-12-24', priceHkd: 3980 }], 3980);

const operators: ChainPageData['operators'] = [
  { id: 'egl', nameZh: '東瀛遊', nameEn: 'EGL Tours', color: '#d62839', lastGoodRunAt: null },
  { id: 'jetour', nameZh: '捷旅', nameEn: 'Jetour', color: '#ee7b06', lastGoodRunAt: null },
  { id: 'texpert', nameZh: '專業旅運', nameEn: 'Travel Expert', color: '#7d3cc8', lastGoodRunAt: null },
  { id: 'bigline', nameZh: '大航假期', nameEn: 'Big Line Holiday', color: '#2a9d4b', lastGoodRunAt: null },
];

const chain: ChainState = { legs: [{ tourKey: 'egl:KIX5', departure: '2026-12-18' }], gap: { min: 1, max: 3 } };
const legs = resolveChain(chain, new Map([[A.key, A]]), today).legs;

const data: ChainPageData = {
  address: { chain, search: { filters: { excludeCountryIds: ['japan'] }, sort: 'price', page: 1 } },
  legs, droppedCount: 0, departWindow: { from: '2026-12-24', to: '2026-12-26' },
  next: { tours: [B, C], total: 30 }, full: false, operators, bare: false, requested: chain,
  filterOperators: [operators[1], operators[2]], // jetour and texpert
};

async function renderPage(params: Record<string, string | string[] | undefined>, locale: 'zh-Hant' | 'zh-Hans' | 'en' = 'zh-Hant') {
  const element = await ChainPage({ locale, searchParams: Promise.resolve(params) });
  return render(<I18nProvider locale={locale}>{element}</I18nProvider>);
}

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  mocks.requestDb.mockReset();
  mocks.loadChainPage.mockReset();
  mocks.push.mockReset();
  mocks.replace.mockReset();
  mocks.requestDb.mockResolvedValue(fakeDb);
  mocks.query.value = 'legs=egl%3AKIX5%402026-12-18&gap=1-3&ex=japan';
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { consoleError.mockRestore(); });

it.each(['zh-Hant', 'zh-Hans', 'en'] as const)('passes the language (%s) to the loader, for the destination sort', async locale => {
  mocks.loadChainPage.mockResolvedValue(data);
  await renderPage({ legs: 'egl:KIX5@2026-12-18', gap: '1-3', sort: 'destination' }, locale);
  expect(mocks.loadChainPage.mock.calls[0][3]).toBe(locale);
});

it('reads the database through the cached reads', async () => {
  mocks.loadChainPage.mockResolvedValue(data);
  await renderPage({ legs: 'egl:KIX5@2026-12-18', gap: '1-3' });
  expect(mocks.loadChainPage.mock.calls[0][4]).toBe(cachedReads);
});

it.each([
  ['zh-Hans', '可接续的旅行团（12/24 – 12/26 出发）', '東瀛遊5天日本 · 关西日本 · 关西大阪12/18 (五) – 12/22 (二)HK$7,999网站 ↗', '可出发日期：12/24 – 12/26'],
  ['en', 'Tours that can follow (departing 24 Dec – 26 Dec)', 'EGL Tours5 daysJapan · KansaiJapan · KansaiOsaka18 Dec Fri – 22 Dec TueHK$7,999Site ↗', 'Departing 24 Dec – 26 Dec'],
] as const)('in %s, the server heading and the wide trip give dates the language\'s way', async (locale, heading, leg, window) => {
  mocks.loadChainPage.mockResolvedValue(data);
  await renderPage({ legs: 'egl:KIX5@2026-12-18', gap: '1-3', ex: 'japan' }, locale);
  expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
  expect(document.querySelector('[data-trip-wide] [data-leg]')).toHaveTextContent(`1${leg}×`);
  expect(screen.getByText(window)).toBeInTheDocument();
});

it('loads the page from the address and lays it out: the trip, then the next-leg heading, filters, rows, the count and paging', async () => {
  mocks.loadChainPage.mockResolvedValue(data);
  const { container } = await renderPage({ legs: 'egl:KIX5@2026-12-18', gap: '1-3', ex: 'japan' });

  expect(mocks.loadChainPage).toHaveBeenCalledTimes(1);
  const [db, raw, day] = mocks.loadChainPage.mock.calls[0];
  expect(db).toBe(fakeDb);
  expect(raw).toEqual({ legs: 'egl:KIX5@2026-12-18', gap: '1-3', ex: 'japan' });
  expect(isIsoDate(day)).toBe(true);

  const yours = screen.getByRole('heading', { name: '你的行程' });
  const leg = document.querySelector<HTMLElement>('[data-trip-wide] [data-leg]')!;
  expect(leg).toHaveTextContent('1東瀛遊5天日本 · 關西日本 · 關西大阪12/18 (五) – 12/22 (二)HK$7,999');
  const gapMin = screen.getByRole('textbox', { name: '最少' });
  const placeholder = screen.getByText('可出發日：12/24 – 12/26');
  const heading = screen.getByRole('heading', { name: '可接續的旅行團（12/24 – 12/26 出發）' });
  const search = screen.getByRole('button', { name: '想去邊？輸入國家、地區或城市' });
  const exclude = screen.getByRole('button', { name: '排除：日本' });
  const count = screen.getByText('第 1–24 個，共 30 個旅行團');
  const cards = tourRows();
  const next = screen.getByRole('link', { name: '下一頁' });
  // The count is under the rows now, with the rows-per-page choice and the pager.
  const inOrder = [yours, leg, placeholder, gapMin, heading, search, exclude, cards[0], count, next];
  for (let i = 1; i < inOrder.length; i++) {
    expect(inOrder[i - 1].compareDocumentPosition(inOrder[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  // The chain page sets the departure window itself, so there is no date pill.
  expect(screen.queryByRole('button', { name: /出發日期/ })).toBeNull();
  expect(screen.queryByText('部分旅行團已下架或日期已不適用，已從行程中移除。')).toBeNull();
  expect(container.textContent).not.toContain(ERROR);
  expect(consoleError).not.toHaveBeenCalled();
});

it('paging links keep the chain and the filters', async () => {
  mocks.loadChainPage.mockResolvedValue(data);
  await renderPage({});
  expect(screen.getByRole('link', { name: '下一頁' })).toHaveAttribute('href', '/chain?legs=egl%3AKIX5%402026-12-18&gap=1-3&ex=japan&page=2');
});

it('each card says how many days of rest come before it', async () => {
  mocks.loadChainPage.mockResolvedValue(data);
  await renderPage({});
  const [sel, tpe] = tourRows();
  // 12/24 and 12/25 after a tour ending 12/22: under the region, and on a phone among the notes under the dates.
  expect(within(sel).getAllByText('休息 1–2 天後出發')).toHaveLength(2);
  expect(within(tpe).getAllByText('休息 1 天後出發')).toHaveLength(2);
});

it('adding a card appends the leg and navigates, keeping the gap and filters', async () => {
  mocks.loadChainPage.mockResolvedValue(data);
  await renderPage({});
  const user = userEvent.setup();
  const [sel] = tourRows();
  await user.click(within(sel).getByRole('button', { name: '加入行程 +' }));
  await user.click(screen.getByRole('button', { name: /2026年12月25日/ }));
  // Without jumping to the top: from 1024px the trip brings itself into view, with the tour just added (TripWide).
  expect(mocks.push).toHaveBeenCalledWith('/chain?legs=egl%3AKIX5%402026-12-18%2Ctexpert%3ASEL5%402026-12-25&gap=1-3&ex=japan', { scroll: false });
});

it('changing the gap, removing a tour (×) and 清空行程 navigate to the new address', async () => {
  mocks.loadChainPage.mockResolvedValue({ ...data, address: { ...data.address, search: { ...data.address.search, page: 2 } } });
  await renderPage({});
  const user = userEvent.setup();
  const gapMax = screen.getByRole('textbox', { name: '最多' });
  await user.clear(gapMax);
  await user.type(gapMax, '5{Enter}');
  expect(mocks.push).toHaveBeenLastCalledWith('/chain?legs=egl%3AKIX5%402026-12-18&gap=1-5&ex=japan', { scroll: false });
  const wide = () => within(document.querySelector<HTMLElement>('[data-trip-wide]')!);
  await user.click(wide().getByRole('button', { name: '移除「東瀛遊：大阪，5天4夜」' }));
  expect(mocks.push).toHaveBeenLastCalledWith('/chain?gap=1-3&ex=japan', { scroll: false });
  await user.click(wide().getByRole('button', { name: '清空行程' }));
  expect(mocks.push).toHaveBeenLastCalledWith('/chain?gap=1-3&ex=japan', { scroll: false });
  expect(mocks.push).toHaveBeenCalledTimes(3);
});

it('changing a filter keeps the legs and gap and goes back to page 1', async () => {
  mocks.loadChainPage.mockResolvedValue({ ...data, address: { ...data.address, search: { ...data.address.search, page: 2 } } });
  await renderPage({});
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: '排除：日本' }));
  await user.click(screen.getByRole('checkbox', { name: '韓國' }));
  expect(mocks.push).toHaveBeenLastCalledWith('/chain?legs=egl%3AKIX5%402026-12-18&gap=1-3&ex=japan%2Ckorea', { scroll: false });
});

it('no legs: the message with a link to the search page, and no list', async () => {
  mocks.loadChainPage.mockResolvedValue({ ...data, address: { ...data.address, chain: { ...chain, legs: [] } }, legs: [], departWindow: null, next: null });
  await renderPage({});
  expect(screen.getByText('先在「搜尋旅行團」選擇第一個旅行團，再回來加入下一程。')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: '搜尋旅行團' })).toHaveAttribute('href', '/');
  expect(tourRows()).toHaveLength(0);
  // The heading is the phone's only (task 71: its empty trip shows the button for the first tour under it).
  expect(screen.getByRole('heading', { name: '你的行程' }).parentElement).toHaveClass(styles.phoneOnly);
  expect(screen.queryByText('部分旅行團已下架或日期已不適用，已從行程中移除。')).toBeNull();
});

it('dropped legs: the notice above the strip, and the page goes on with the legs that remain', async () => {
  mocks.loadChainPage.mockResolvedValue({ ...data, droppedCount: 2 });
  await renderPage({});
  const notice = screen.getByText('部分旅行團已下架或日期已不適用，已從行程中移除。');
  const yours = screen.getByRole('heading', { name: '你的行程' });
  expect(notice.compareDocumentPosition(yours) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(tourRows()).toHaveLength(2);
});

it('every leg dropped: the notice and the no-legs message', async () => {
  mocks.loadChainPage.mockResolvedValue({ ...data, legs: [], droppedCount: 1, departWindow: null, next: null });
  await renderPage({});
  expect(screen.getByText('部分旅行團已下架或日期已不適用，已從行程中移除。')).toBeInTheDocument();
  expect(screen.getByText('先在「搜尋旅行團」選擇第一個旅行團，再回來加入下一程。')).toBeInTheDocument();
});

it(`a full chain (${MAX_CHAIN_LEGS} legs) shows the limit message instead of the list`, async () => {
  mocks.loadChainPage.mockResolvedValue({ ...data, full: true, departWindow: null, next: null });
  await renderPage({});
  expect(MAX_CHAIN_LEGS).toBe(8); // the message spells the limit out
  expect(screen.getByText('行程已達上限（8 程）。')).toBeInTheDocument();
  expect(tourRows()).toHaveLength(0);
  expect(screen.queryByRole('heading', { name: /可接續的旅行團/ })).toBeNull();
  expect(screen.queryByRole('textbox', { name: '最少' })).toBeNull();
  const wide = within(document.querySelector<HTMLElement>('[data-trip-wide]')!);
  expect(wide.getByRole('button', { name: '清空行程' })).toBeInTheDocument();
  expect(wide.getByRole('button', { name: /^移除「/ })).toBeInTheDocument();
});

it('an empty list says to try a longer rest', async () => {
  mocks.loadChainPage.mockResolvedValue({ ...data, next: { tours: [], total: 0 } });
  await renderPage({});
  expect(screen.getByText('這段休息期內沒有可接續的旅行團，可嘗試延長休息天數。')).toBeInTheDocument();
  expect(screen.queryByText('找不到符合條件的旅行團')).toBeNull();
  expect(screen.queryByRole('link', { name: '清除所有篩選' })).toBeNull(); // that link would go to the search page and lose the chain
  expect(screen.getByRole('textbox', { name: '最多' })).toBeInTheDocument();
});

it('shows the error message, and logs the cause, when DATABASE_URL is missing', async () => {
  mocks.requestDb.mockRejectedValue(new Error('DATABASE_URL is not set: the website needs it to read tours from the database.'));
  await renderPage({ legs: 'egl:KIX5@2026-12-18' });
  expect(screen.getByText(ERROR)).toBeInTheDocument();
  expect(mocks.loadChainPage).not.toHaveBeenCalled();
  expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('chain page'), expect.objectContaining({ message: expect.stringContaining('DATABASE_URL') }));
});

it('shows the error message when the database is unreachable, without the details', async () => {
  mocks.loadChainPage.mockRejectedValue(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' }));
  const { container } = await renderPage({ legs: 'egl:KIX5@2026-12-18' });
  expect(screen.getByText(ERROR)).toBeInTheDocument();
  expect(container.textContent).not.toMatch(/ECONNREFUSED|5432|at /);
  expect(consoleError).toHaveBeenCalledTimes(1);
});

// The visitor arrived with a leg that resolveChain dropped, a broken gap, dates and junk; the page shows the
// removal notice. Whatever they change next, the new address holds only the validated state.
const BROKEN = 'legs=egl%3AKIX5%402026-12-18%2Cegl%3ANOPE%402026-12-30&gap=abc&from=2026-12-01&to=2026-12-31&junk=1&page=2&ex=japan';
const arrived = (filters: ChainPageData['address']['search']['filters']): ChainPageData => ({
  ...data, droppedCount: 1, address: { chain, search: { filters, sort: 'price', page: 2 } },
});

/**
 * A wide window (task 83): the destination search opens as a panel under its box, not modal, with no history entry.
 * jsdom has the dialog element but not its methods: they open and close it as the browser would.
 */
function wideWindow() {
  window.matchMedia = ((query: string) => ({
    matches: query === WIDE_MEDIA, media: query, addEventListener: () => {}, removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  HTMLDialogElement.prototype.show = function show(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}
afterEach(() => { delete (window as { matchMedia?: unknown }).matchMedia; });

it('choosing a destination in the search panel keeps only the resolved legs and the clean gap, and goes back to page 1', async () => {
  wideWindow();
  mocks.query.value = BROKEN;
  mocks.loadChainPage.mockResolvedValue(arrived({ excludeCountryIds: ['japan'] }));
  await renderPage(Object.fromEntries(new URLSearchParams(BROKEN)));
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: '想去邊？輸入國家、地區或城市' }));
  await user.keyboard('大阪{Enter}');
  expect(mocks.push).toHaveBeenCalledTimes(1);
  expect(mocks.push).toHaveBeenCalledWith('/chain?legs=egl%3AKIX5%402026-12-18&gap=1-3&dest=japan-kansai&ex=japan', { scroll: false });
});

it('choosing a destination under 按地區瀏覽 in the panel does the same', async () => {
  wideWindow();
  mocks.query.value = BROKEN;
  mocks.loadChainPage.mockResolvedValue(arrived({ excludeCountryIds: ['japan'] }));
  await renderPage(Object.fromEntries(new URLSearchParams(BROKEN)));
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: '想去邊？輸入國家、地區或城市' }));
  const panel = screen.getByRole('dialog', { name: '選擇目的地' });
  await user.click(within(panel).getByRole('button', { name: '日本及韓國' }));
  await user.click(within(panel).getByRole('button', { name: '韓國' }));
  await user.click(within(panel).getByRole('button', { name: '全部地區' }));
  expect(mocks.push).toHaveBeenCalledTimes(1);
  expect(mocks.push).toHaveBeenCalledWith('/chain?legs=egl%3AKIX5%402026-12-18&gap=1-3&dest=korea&ex=japan', { scroll: false });
});

it('clearing the destination removes only it, keeping the resolved legs and clean gap, back on page 1', async () => {
  mocks.query.value = `${BROKEN}&dest=korea`;
  mocks.loadChainPage.mockResolvedValue(arrived({ destination: { countryId: 'korea', regionId: null }, excludeCountryIds: ['japan'] }));
  await renderPage(Object.fromEntries(new URLSearchParams(mocks.query.value)));
  const user = userEvent.setup();
  // From 1024px the filter bar's pill shows and clears it (task 83: the search box keeps its placeholder).
  await user.click(screen.getByRole('button', { name: '清除目的地：韓國 → 全部地區' }));
  expect(mocks.push).toHaveBeenCalledTimes(1);
  expect(mocks.push).toHaveBeenCalledWith('/chain?legs=egl%3AKIX5%402026-12-18&gap=1-3&ex=japan', { scroll: false });
});

it('a page past the last says so neutrally, with the link back to page 1 that keeps the chain', async () => {
  mocks.loadChainPage.mockResolvedValue({ ...data, address: { ...data.address, search: { ...data.address.search, page: 9 } }, next: { tours: [], total: 30 } });
  await renderPage({});
  expect(screen.getByText('這一頁沒有內容。')).toBeInTheDocument();
  expect(screen.queryByText('這段休息期內沒有可接續的旅行團，可嘗試延長休息天數。')).toBeNull();
  expect(screen.getByRole('link', { name: '回到第 1 頁' })).toHaveAttribute('href', '/chain?legs=egl%3AKIX5%402026-12-18&gap=1-3&ex=japan');
});

it('the filter bar offers filterOperators; the strip and rows look operators up in the full list', async () => {
  mocks.loadChainPage.mockResolvedValue(data);
  await renderPage({});
  expect(document.querySelector('[data-trip-wide] [data-leg]')).toHaveTextContent('東瀛遊'); // egl's leg, from `operators`
  const [, tpe] = tourRows();
  expect(within(tpe).getByText('大航假期')).toBeInTheDocument(); // bigline's card, from `operators`
  await userEvent.setup().click(screen.getByRole('button', { name: '旅行社：全部' }));
  const dialog = screen.getByRole('dialog', { name: '旅行社' });
  expect(within(dialog).getAllByRole('checkbox').map(box => box.parentElement?.textContent)).toEqual(['捷旅', '專業旅運']);
});

// Task 83: one destination search box at both widths (up to 560px from 1024px); no 按國家選擇 button.
it('the next tour\'s destination is chosen with one search box at both widths, and no 按國家選擇 button', async () => {
  mocks.loadChainPage.mockResolvedValue(data);
  const { container } = await renderPage({});
  const boxes = container.querySelectorAll(`.${styles.pickSearch} button[aria-haspopup="dialog"]`);
  expect([...boxes].map(b => b.textContent)).toEqual(['⌕想去邊？輸入國家、地區或城市']);
  expect(boxes[0].closest(`.${styles.phoneOnly}, .${styles.wideOnly}`)).toBeNull();
  expect(screen.queryByRole('button', { name: '按國家選擇' })).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
  const css = readFileSync(join(__dirname, 'chain-page.module.css'), 'utf8').replace(/\s+/g, ' ');
  expect(css).toContain('.pickSearch { max-width: 560px; margin-bottom: 12px; }');
});

const languages = {
  'zh-Hant': 'https://example.invalid/chain',
  'zh-Hans': 'https://example.invalid/zh-hans/chain',
  en: 'https://example.invalid/en/chain',
  'x-default': 'https://example.invalid/chain',
};

it.each([
  ['zh-Hant', 'https://example.invalid/chain', '連續行程', '集合多間香港旅行社的旅行團，可按出發日期、天數、目的地及價錢篩選。報名請到旅行社自己的網站。', 'zh_HK'],
  ['zh-Hans', 'https://example.invalid/zh-hans/chain', '连续行程', '汇集多家香港旅行社的旅行团，可按出发日期、天数、目的地和价格筛选。报名请前往旅行社自己的网站。', 'zh_CN'],
  ['en', 'https://example.invalid/en/chain', 'Plan a trip', "Group tours from several Hong Kong tour operators in one place. Filter by departure date, length, destination and price, then book on the operator's own website.", 'en_GB'],
] as const)('in %s: titled with the nav bar\'s name for it (the layout adds " | 跟邊團"), canonical: its own language\'s address without the query string, the three languages and x-default, Open Graph in that language', async (locale, canonical, name, description, ogLocale) => {
  mocks.requestDb.mockResolvedValue(fakeDb);
  mocks.loadChainPage.mockResolvedValue(data);
  // Every chain address (?legs=…&gap=…) gets this same answer: the query only decides the page's own load.
  expect(await chainPageMetadata(locale, Promise.resolve({ legs: 'egl:KIX5@2026-12-18', gap: '1-3' }))).toEqual({
    title: name,
    alternates: { canonical, languages },
    openGraph: { title: `${name} | 跟邊團`, description, siteName: '跟邊團', locale: ogLocale, type: 'website', images: [shareImage(makeT(locale))] },
    twitter: { card: 'summary_large_image' },
  });
});

it('gives no og:url, so a shared chain plan (/chain?legs=…) keeps its own address on Facebook and LinkedIn', async () => {
  mocks.requestDb.mockResolvedValue(fakeDb);
  mocks.loadChainPage.mockResolvedValue(data);
  const { openGraph } = await chainPageMetadata('zh-Hant', Promise.resolve({}));
  expect(openGraph).toBeDefined();
  expect(openGraph).not.toHaveProperty('url');
});

it('when the tours cannot be read, the page is marked noindex (the visitor still gets the message, with the usual status)', async () => {
  mocks.requestDb.mockResolvedValue(fakeDb);
  mocks.loadChainPage.mockRejectedValue(new Error('connection refused'));
  expect(await chainPageMetadata('en', Promise.resolve({}))).toMatchObject({ robots: { index: false } });
  mocks.loadChainPage.mockResolvedValue(data);
  expect(await chainPageMetadata('en', Promise.resolve({}))).not.toHaveProperty('robots');
});

it('in English every address the page makes stays in English: paging, adding a leg, the gap and removing a leg', async () => {
  mocks.loadChainPage.mockResolvedValue({ ...data, address: { ...data.address, search: { ...data.address.search, page: 2 } } });
  await renderPage({}, 'en');
  const user = userEvent.setup();
  expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute('href', '/en/chain?legs=egl%3AKIX5%402026-12-18&gap=1-3&ex=japan');
  const [sel] = tourRows();
  await user.click(within(sel).getByRole('button', { name: '+ Add to trip' }));
  await user.click(screen.getByRole('button', { name: /25 Dec\w* 2026/ }));
  expect(mocks.push).toHaveBeenLastCalledWith('/en/chain?legs=egl%3AKIX5%402026-12-18%2Ctexpert%3ASEL5%402026-12-25&gap=1-3&ex=japan', { scroll: false });
  const gapMax = screen.getByRole('textbox', { name: 'At most' });
  await user.clear(gapMax);
  await user.type(gapMax, '5{Enter}');
  expect(mocks.push).toHaveBeenLastCalledWith('/en/chain?legs=egl%3AKIX5%402026-12-18&gap=1-5&ex=japan', { scroll: false });
  await user.click(within(document.querySelector<HTMLElement>('[data-trip-wide]')!).getByRole('button', { name: /^Remove / }));
  expect(mocks.push).toHaveBeenLastCalledWith('/en/chain?gap=1-3&ex=japan', { scroll: false });
});

it('in English, no legs: the link to the search page is the English one', async () => {
  mocks.loadChainPage.mockResolvedValue({ ...data, address: { ...data.address, chain: { ...chain, legs: [] } }, legs: [], departWindow: null, next: null });
  await renderPage({}, 'en');
  expect(screen.getByRole('link', { name: 'Find tours' })).toHaveAttribute('href', '/en');
});
