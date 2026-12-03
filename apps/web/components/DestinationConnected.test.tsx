import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import userEvent from '@testing-library/user-event';
import { places } from '@hktours/core';
import { WIDE_MEDIA } from '../lib/breakpoints';
import { I18nProvider } from '../lib/i18n-client';
import type { Locale } from '../lib/i18n';
import { parseSearchParams } from '../lib/search-params';
import { FixedOperatorProvider, FixedSeasonProvider } from '../lib/search-address';
import { seasonWindow } from '../lib/seasons';
import { DestinationScreenConnected } from './DestinationConnected';

const push = vi.fn<(href: string) => void>();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

/** The window's width as the search reads it: wide (from 1024px) or a phone's. */
let wide = true;
const realMatchMedia = window.matchMedia;

beforeEach(() => {
  push.mockReset();
  wide = true;
  window.matchMedia = ((query: string) => ({
    matches: query === WIDE_MEDIA ? wide : false, media: query, addEventListener: () => {}, removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  // jsdom has the element but not its methods: open and close it as the browser would (close fires 'close').
  HTMLDialogElement.prototype.show = function show(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    if (!this.hasAttribute('open')) return;
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
  window.history.replaceState(null, '');
});
afterEach(() => {
  window.matchMedia = realMatchMedia;
  window.history.replaceState(null, '');
});

/** The page's validated state, as the server hands it over. */
const state = (query: string) => parseSearchParams(Object.fromEntries(new URLSearchParams(query)), places);
const PLACEHOLDER = '想去邊？';

function renderBox(query: string, locale: Locale = 'zh-Hant') {
  return render(<I18nProvider locale={locale}><DestinationScreenConnected state={state(query)} placeholder={PLACEHOLDER} /></I18nProvider>);
}
/** Opens the search (a panel on a wide screen), types into its field and takes the first suggestion. */
async function typeAndChoose(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.click(screen.getByRole('button', { name: PLACEHOLDER }));
  await user.keyboard(`${text}{Enter}`);
  await act(() => new Promise(r => setTimeout(r, 60)));
}

it('the band\'s search goes to the chosen region\'s page, keeping the other filters, back on page 1', async () => {
  const user = userEvent.setup();
  renderBox('sort=days&page=3&dmin=5');
  await typeAndChoose(user, '大阪');
  expect(push).toHaveBeenCalledWith('/tours/japan-kansai?dmin=5&sort=days');
});

it('changing the destination on a destination\'s page goes to the other one\'s page with the same filters', async () => {
  const user = userEvent.setup();
  renderBox('dest=korea&pmax=9000&page=2');
  await typeAndChoose(user, '大阪');
  expect(push).toHaveBeenCalledWith('/tours/japan-kansai?pmax=9000');
});

it('按地區瀏覽 goes to a whole country\'s page, and a country not divided into regions straight away', async () => {
  const user = userEvent.setup();
  renderBox('');
  await user.click(screen.getByRole('button', { name: PLACEHOLDER }));
  const view = screen.getByRole('dialog', { name: '選擇目的地' });
  await user.click(within(view).getByRole('button', { name: '日本及韓國' }));
  await user.click(within(view).getByRole('button', { name: '日本' }));
  await user.click(within(view).getByRole('button', { name: '全部地區' }));
  expect(push).toHaveBeenLastCalledWith('/tours/japan');
  await user.click(screen.getByRole('button', { name: PLACEHOLDER }));
  await user.click(within(view).getByRole('button', { name: '歐洲' }));
  await user.click(within(view).getByRole('button', { name: '法國' }));
  expect(push).toHaveBeenLastCalledWith('/tours/france');
});

it.each([
  ['en', 'dmin=5', '/en/tours/japan-kansai?dmin=5'],
  ['zh-Hans', 'dmin=5', '/zh-hans/tours/japan-kansai?dmin=5'],
  ['zh-Hant', 'dmin=5', '/tours/japan-kansai?dmin=5'],
] as const)('in %s the choice stays in the page\'s language: %s → %s', async (locale, query, href) => {
  const user = userEvent.setup();
  renderBox(query, locale);
  await typeAndChoose(user, 'Osaka');
  expect(push).toHaveBeenCalledWith(href);
});

it.each([
  ['zh-Hant', '/operators/texpert?dest=japan-kansai&dmin=5'],
  ['zh-Hans', '/zh-hans/operators/texpert?dest=japan-kansai&dmin=5'],
  ['en', '/en/operators/texpert?dest=japan-kansai&dmin=5'],
] as const)('in %s on an operator\'s page, choosing a destination stays on that page, the destination in the query', async (locale, chosen) => {
  const user = userEvent.setup();
  render(
    <I18nProvider locale={locale}>
      <FixedOperatorProvider operator="texpert">
        <DestinationScreenConnected state={state('op=texpert&dmin=5&page=2')} placeholder={PLACEHOLDER} />
      </FixedOperatorProvider>
    </I18nProvider>,
  );
  await typeAndChoose(user, 'Osaka');
  expect(push).toHaveBeenLastCalledWith(chosen);
});

it('on a season\'s page a destination is a filter of that page', async () => {
  const user = userEvent.setup();
  const easter = seasonWindow('easter', 2027)!;
  render(
    <I18nProvider locale="en">
      <FixedSeasonProvider season={easter}>
        <DestinationScreenConnected state={state(`dmin=5&page=2&from=${easter.from}&to=${easter.to}`)} placeholder={PLACEHOLDER} />
      </FixedSeasonProvider>
    </I18nProvider>,
  );
  await typeAndChoose(user, 'Osaka');
  expect(push).toHaveBeenLastCalledWith('/en/seasons/easter?dest=japan-kansai&dmin=5');
});

// Task 73: on a phone, the full-screen search, its choice made once its history entry is gone.
it('on a phone the search screen goes to the same address; without JavaScript the box is the directory', async () => {
  const user = userEvent.setup();
  wide = false;
  const html = renderToString(
    <I18nProvider locale="en"><DestinationScreenConnected state={state('sort=days')} placeholder="Where to?" /></I18nProvider>,
  );
  expect(html).toContain('href="/en/tours"');
  renderBox('sort=days&page=3&dmin=5');
  await typeAndChoose(user, '大阪');
  expect(push).toHaveBeenCalledWith('/tours/japan-kansai?dmin=5&sort=days');
});
