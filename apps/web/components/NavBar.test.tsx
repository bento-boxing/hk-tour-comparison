import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { NavBar } from './NavBar';
import { makeT } from '../lib/i18n';
import { resetSavedCache, saveTour, SAVED_KEY } from '../lib/saved-tours';
import { rememberTrip, resetTripCache } from '../lib/remembered-trip';

// The language switch inside reads the address.
const address = vi.hoisted(() => ({ pathname: '/', search: '' }));
vi.mock('next/navigation', () => ({ usePathname: () => address.pathname, useSearchParams: () => new URLSearchParams(address.search) }));
// next/link as a plain <a> that shows the prefetch setting it was given (data-prefetch), so the tests can check it.
vi.mock('next/link', () => ({
  default: ({ href, prefetch, children, ...rest }: { href: string; prefetch?: boolean | null; children: React.ReactNode }) =>
    <a href={href} data-prefetch={prefetch === undefined ? 'default' : String(prefetch)} {...rest}>{children}</a>,
}));

const tZh = makeT('zh-Hant');
/** The page links (the brand's link home and the language switch's links are not among them). */
const pageLinks = () => screen.getAllByRole('link').filter(link => !link.closest('[role="group"]') && link.textContent !== '跟邊團');
beforeEach(() => { window.localStorage.clear(); resetSavedCache(); resetTripCache(); });
afterEach(() => { vi.restoreAllMocks(); });
const savedLink = () => screen.getByRole('link', { name: /^已收藏|^Saved/ });
/** What a link shows as words: its text without the saved link's badge (drawn) and its spoken count (read out only). */
const shown = (link: Element) => {
  const copy = link.cloneNode(true) as Element;
  copy.querySelectorAll('[aria-hidden="true"], [class*="visuallyHidden"]').forEach(hidden => hidden.remove());
  return copy.textContent?.trim();
};
/** The saved link's badge, if any. */
const badge = () => savedLink().querySelector('[class*="badge"]');
const css = () => readFileSync(join(__dirname, 'NavBar.module.css'), 'utf8').replace(/\s+/g, ' ');

it('shows the site name, linking to the search page, the two page links and 已收藏 with its number', () => {
  render(<NavBar current="search" t={tZh} />);
  expect(screen.getByRole('link', { name: '跟邊團' })).toHaveAttribute('href', '/');
  expect(pageLinks().map(l => [shown(l), l.getAttribute('href')])).toEqual([
    ['搜尋旅行團', '/'], ['連續行程', '/chain'], ['已收藏', '/saved'],
  ]);
  // Nothing saved: no badge and no number, as the bottom bar's tab.
  expect(savedLink()).toHaveAccessibleName('已收藏');
  expect(badge()).toBeNull();
});

// Task 71: the header's link has the bottom bar's fault fixed too (wide screens).
it('連續行程 goes to the trip this browser remembers, once there is one', () => {
  render(<NavBar current="search" t={makeT('en')} />);
  expect(screen.getByRole('link', { name: 'Plan a trip' })).toHaveAttribute('href', '/en/chain');
  act(() => { rememberTrip({ legs: [{ tourKey: 'egl:KIX5', departure: '2026-12-18' }], gap: { min: 1, max: 3 } }); });
  expect(screen.getByRole('link', { name: 'Plan a trip' })).toHaveAttribute('href', '/en/chain?legs=egl%3AKIX5%402026-12-18&gap=1-3');
});

it.each([
  ['zh-Hans', ['/zh-hans', '/zh-hans/chain', '/zh-hans/saved'], '/zh-hans'],
  ['en', ['/en', '/en/chain', '/en/saved'], '/en'],
] as const)('in %s, every link stays in the language', (locale, hrefs, home) => {
  render(<NavBar current="search" t={makeT(locale)} />);
  expect(pageLinks().map(l => l.getAttribute('href'))).toEqual(hrefs);
  expect(screen.getByRole('link', { name: '跟邊團' })).toHaveAttribute('href', home);
});

it.each(['zh-Hant', 'zh-Hans', 'en'] as const)('in %s, no link to the destinations index (所有目的地): the footer and the band have it', locale => {
  const { container } = render(<NavBar current="search" t={makeT(locale)} />);
  expect([...container.querySelectorAll('a')].filter(a => /\/tours$/.test(a.getAttribute('href') ?? ''))).toEqual([]);
  expect(container.textContent).not.toMatch(/所有目的地|Destinations/);
});

it.each(['search', 'chain', 'saved'] as const)('marks the current page (%s) and only it', current => {
  render(<NavBar current={current} t={tZh} />);
  const index = ['search', 'chain', 'saved'].indexOf(current);
  expect(pageLinks().map(l => l.getAttribute('aria-current'))).toEqual([0, 1, 2].map(i => (i === index ? 'page' : null)));
});

it('marks no page on the pages that have no link (the about page, a 404)', () => {
  render(<NavBar t={tZh} />);
  expect(pageLinks().filter(l => l.hasAttribute('aria-current'))).toEqual([]);
});

it('shows the mark immediately before the site name, hidden from assistive technology', () => {
  const { container } = render(<NavBar current="search" t={tZh} />);
  const name = screen.getByRole('link', { name: '跟邊團' });
  // The only drawing outside a button (the theme switch's icons are inside its buttons).
  const svgs = [...container.querySelectorAll('nav svg')].filter(svg => !svg.closest('button'));
  expect(svgs).toHaveLength(1);
  const mark = svgs[0];
  expect(mark).toHaveAttribute('aria-hidden', 'true');
  expect(mark).toHaveAttribute('focusable', 'false');
  // The mark sits inside the brand, as its first child, so it is directly before the name.
  expect(name.firstElementChild).toBe(mark);
  // The brand reads as the site name alone: the mark adds no text and no image to the accessibility tree.
  expect(name.textContent).toBe('跟邊團');
  expect(screen.queryByRole('img')).toBeNull();
});

it('draws the header in ink (near-black in dark), the mark\'s route in the header\'s text colour and its next leg in gold', () => {
  expect(css()).toMatch(/\.bar \{ background: var\(--header-bg\); color: var\(--header-text\); \}/);
  expect(css()).toMatch(/\.mark \{ --mark-primary: var\(--header-text\); --mark-accent: var\(--header-accent\);[^}]*flex: none/);
  // The current page: bold with the gold underline (the weight is a cue that is not colour).
  expect(css()).toMatch(/\.current, \.current:hover \{ font-weight: 700; border-bottom-color: var\(--header-accent\); \}/);
  expect(css()).toMatch(/\.link \{[^}]*min-height: 44px/);
});

it('ends with the language switch, labelled in the current language', () => {
  render(<NavBar current="search" t={makeT('en')} />);
  const nav = screen.getByRole('navigation');
  const group = screen.getByRole('group', { name: 'Language' });
  expect(nav).toContainElement(group);
  const links = pageLinks();
  expect(links.map(shown)).toEqual(['Find tours', 'Plan a trip', 'Saved']);
  expect(links[2].compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(group).getByRole('link', { name: 'English' })).toHaveAttribute('aria-current', 'true');
  expect(screen.getByText('跟邊團')).toBeInTheDocument(); // the brand stays 跟邊團 in English
});

it('ends with the theme switch, after the language switch, named in the current language', () => {
  render(<NavBar current="search" t={makeT('en')} />);
  const nav = screen.getByRole('navigation');
  const group = screen.getByRole('group', { name: 'Language' });
  // One button with a face per theme; CSS shows one (no CSS here, so both faces' names count: ThemeSwitch.test.tsx).
  const toggle = screen.getByRole('button', { name: /^Switch to dark theme\s*Switch to light theme$/ });
  expect(nav).toContainElement(toggle);
  expect(group.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('on a phone: one 48px row, the name and the switches; the three links are in the bottom bar (components/TabBar)', () => {
  expect(css()).toMatch(/@media \(max-width: 1023px\) \{ \.inner \{ [^}]*min-height: 48px; flex-wrap: nowrap;[^}]*\}.*\.links \{ display: none; \}/);
});

it('on a phone turned sideways with a short screen (no bottom bar): the name and the switches, then the three links on a line of their own, one line down to 320px', () => {
  expect(css()).toMatch(/\.inner \{[^}]*flex-wrap: wrap/);
  expect(css()).toMatch(/@media \(max-width: 1023px\) and \(orientation: landscape\) and \(max-height: 500px\) \{.*\.tools \{ order: 2;[^}]*\}.*\.links \{ display: flex; order: 3; flex-basis: 100%;/);
  // The two-by-two layout four links needed (Chinese below 360px, English below 430px) is gone with the fourth link.
  expect(css()).not.toMatch(/grid-template-columns: repeat\(2, max-content\)|@media \(max-width: (359|429|479)px\)/);
});

it('the saved link is always plain /saved in the page\'s language and never prefetched: the list never leaves the browser from here', () => {
  saveTour('egl:KIX5');
  saveTour('jetour:THB');
  for (const [locale, href] of [['zh-Hant', '/saved'], ['zh-Hans', '/zh-hans/saved'], ['en', '/en/saved']] as const) {
    const { unmount } = render(<NavBar current="search" t={makeT(locale)} />);
    expect(savedLink()).toHaveAttribute('href', href);
    expect(savedLink().getAttribute('href')).not.toMatch(/\?|KIX5|THB/);
    expect(savedLink()).toHaveAttribute('data-prefetch', 'false');
    unmount();
  }
});

it('no header link pre-loads its page (each is made per request): the name, the two page links and the saved link', () => {
  render(<NavBar current="search" t={tZh} />);
  const links = [screen.getByRole('link', { name: '跟邊團' }), ...pageLinks()];
  expect(links).toHaveLength(4);
  for (const link of links) expect(link, link.getAttribute('href') ?? '').toHaveAttribute('data-prefetch', 'false');
});

it('the number is this browser\'s saved tours; it follows a save at once, and the link stays plain', () => {
  saveTour('egl:KIX5');
  saveTour('jetour:THB');
  render(<NavBar current="search" t={tZh} />);
  expect(savedLink()).toHaveAccessibleName('已收藏 (2)');
  // Drawn as the bottom bar's badge: the number alone, no brackets, hidden from assistive technology (the name says it).
  expect(badge()).toHaveTextContent(/^2$/);
  expect(badge()).toHaveAttribute('aria-hidden', 'true');
  expect(shown(savedLink())).toBe('已收藏');
  act(() => { saveTour('bigline:X1'); });
  expect(savedLink()).toHaveAccessibleName('已收藏 (3)');
  expect(badge()).toHaveTextContent(/^3$/);
  expect(savedLink()).toHaveAttribute('href', '/saved');
});

it('follows another tab: a save there changes the number here', () => {
  render(<NavBar current="search" t={makeT('en')} />);
  expect(savedLink()).toHaveAccessibleName('Saved');
  act(() => {
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([{ key: 'egl:KIX5', savedAt: 1 }]));
    window.dispatchEvent(new StorageEvent('storage', { key: SAVED_KEY }));
  });
  expect(savedLink()).toHaveAccessibleName('Saved (1)');
  expect(savedLink()).toHaveAttribute('href', '/en/saved');
});

it('where the browser keeps nothing: the link without a number', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('blocked', 'SecurityError'); });
  render(<NavBar current="search" t={tZh} />);
  expect(savedLink()).toHaveAccessibleName('已收藏');
  expect(savedLink()).toHaveAttribute('href', '/saved');
});

it('the badge is out of the layout, in room the link always keeps, so nothing moves when it appears or grows; the underline is the word\'s own', () => {
  saveTour('egl:KIX5');
  render(<NavBar current="saved" t={tZh} />);
  expect(css()).toMatch(/\.savedLink \{ padding-right: 26px; \}/);
  // After the word, growing rightwards when it pulses, so the word is never covered.
  expect(css()).toMatch(/\.badge \{ position: absolute; top: -5px; left: 100%; transform-origin: left center;/);
  // The bottom bar's badge: the same tokens and proportions.
  const tab = readFileSync(join(__dirname, 'TabBar.module.css'), 'utf8').replace(/\s+/g, ' ');
  for (const part of ['min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px;', 'background: var(--header-accent); color: var(--on-gold);',
    'font-size: 11px; font-weight: 900; line-height: 18px; text-align: center; font-variant-numeric: tabular-nums;']) {
    expect(css()).toContain(part);
    expect(tab).toContain(part);
  }
  // The link draws no underline of its own; the word does, so it is as long as the word.
  expect(css()).toMatch(/\.savedLink, \.savedLink:hover, \.savedLink\.current, \.savedLink\.current:hover \{ border-bottom-color: transparent; \}/);
  expect(css()).toMatch(/\.savedLink\.current \.savedText \{ border-bottom-color: var\(--header-accent\); \}/);
});

it('the server renders the link without a number; the number appears after hydration with no mismatch warning', async () => {
  saveTour('egl:KIX5');
  const html = renderToString(<NavBar current="search" t={tZh} />);
  expect(html).toContain('href="/saved"');
  expect(html).not.toMatch(/badge/);
  const container = document.createElement('div');
  container.innerHTML = html;
  document.body.append(container);
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  let root: ReturnType<typeof hydrateRoot> | undefined;
  await act(async () => { root = hydrateRoot(container, <NavBar current="search" t={tZh} />); });
  expect(errors).not.toHaveBeenCalled();
  const link = container.querySelector('a[href="/saved"]')!;
  expect(link.querySelector('[class*="badge"]')).toHaveTextContent('1');
  act(() => root!.unmount());
  container.remove();
});
