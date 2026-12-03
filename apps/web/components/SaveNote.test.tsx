import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makeT } from '../lib/i18n';
import { I18nProvider } from '../lib/i18n-client';
import { resetSavedCache, saveTour } from '../lib/saved-tours';
import { getNote, resetNote } from '../lib/save-note';
import { SaveButton } from './SaveButton';
import { NOTE_MS } from './SaveNote';
import { TabBar } from './TabBar';
import { NavBar } from './NavBar';

const where = vi.hoisted(() => ({ pathname: '/' }));
vi.mock('next/navigation', () => ({
  usePathname: () => where.pathname, useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock('next/link', () => ({
  default: ({ href, prefetch: _p, children, ...rest }: { href: string; prefetch?: boolean | null; children?: React.ReactNode }) =>
    <a href={href} {...rest}>{children}</a>,
}));

const t = makeT('zh-Hant');
let user: ReturnType<typeof userEvent.setup>;
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  window.localStorage.clear(); resetSavedCache(); resetNote();
});
afterEach(() => { act(() => resetNote()); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

function Two() {
  return (
    <I18nProvider locale="zh-Hant">
      <SaveButton tourKey="egl:KIX5" tour="東瀛遊：大阪，5天4夜" t={t} />
      <button type="button">next on the page</button>
      <SaveButton tourKey="jetour:THB" tour="捷旅：曼谷，4天3夜" t={t} />
    </I18nProvider>
  );
}
const saveA = () => screen.getByRole('button', { name: '收藏「東瀛遊：大阪，5天4夜」' });
const saveB = () => screen.getByRole('button', { name: '收藏「捷旅：曼谷，4天3夜」' });
const notes = () => [...document.querySelectorAll('[data-save-note]')] as HTMLElement[];

it('a save brings up one note, ★ 已收藏 and 分享這個團, right after the button in the page\'s order; focus stays; it is announced', async () => {
  render(<Two />);
  await user.click(saveA());
  expect(notes()).toHaveLength(1);
  const note = notes()[0];
  expect(note).toHaveTextContent('★已收藏分享這個團');
  // jsdom has no top layer: the note is then fixed above the page, without the popover attribute (a browser's is 'manual').
  expect(note).not.toHaveAttribute('popover');
  expect(note.getAttribute('role')).toBeNull(); // no dialog: nothing traps the keyboard or a screen reader
  expect(document.activeElement).toBe(saveA());
  // The status line beside the button says it, politely.
  expect(saveA().parentElement!.querySelector('[aria-live="polite"]')).toHaveTextContent('已收藏');
  // The keyboard's next stop is the note's button, before anything after the save button.
  await user.tab();
  expect(document.activeElement).toBe(within(note).getByRole('button', { name: '分享這個團' }));
});

it('un-saving shows no note, and takes away the note of that tour', async () => {
  render(<Two />);
  await user.click(saveA());
  await user.click(saveA());
  expect(notes()).toHaveLength(0);
  expect(getNote()).toBeNull();
  act(() => { saveTour('jetour:THB'); });
  expect(notes()).toHaveLength(0); // a save made elsewhere (another tab) is no save here
});

it('one note only: a newer save replaces it (no slide) and restarts its time', async () => {
  render(<Two />);
  await user.click(saveA());
  act(() => { vi.advanceTimersByTime(NOTE_MS - 1000); });
  await user.click(saveB());
  expect(notes()).toHaveLength(1);
  expect(saveB().parentElement).toContainElement(notes()[0]);
  expect(notes()[0]).toHaveAttribute('data-replaced');
  act(() => { vi.advanceTimersByTime(NOTE_MS - 500); });
  expect(notes()).toHaveLength(1);
  act(() => { vi.advanceTimersByTime(600); });
  expect(notes()).toHaveLength(0);
});

it(`stays ${NOTE_MS / 1000} seconds, never while the pointer or focus is on it; Escape or a swipe takes it away`, async () => {
  render(<Two />);
  await user.click(saveA());
  const note = notes()[0];
  fireEvent.pointerEnter(note, { pointerType: 'mouse' });
  act(() => { vi.advanceTimersByTime(NOTE_MS * 3); });
  expect(notes()).toHaveLength(1);
  fireEvent.pointerLeave(note, { pointerType: 'mouse' });
  act(() => { vi.advanceTimersByTime(1900); });
  expect(notes()).toHaveLength(1); // at least two seconds after the pointer leaves
  act(() => { vi.advanceTimersByTime(200); });
  expect(notes()).toHaveLength(0);

  await user.click(saveB());
  await user.click(saveB()); // un-save
  await user.click(saveB());
  within(notes()[0]).getByRole('button').focus();
  act(() => { vi.advanceTimersByTime(NOTE_MS * 2); });
  expect(notes()).toHaveLength(1);
  await user.keyboard('{Escape}');
  expect(notes()).toHaveLength(0);
  expect(document.activeElement).toBe(saveB()); // focus was in it: back to its save button, never lost

  await user.click(saveA());
  await user.click(saveA());
  const swiped = notes()[0];
  fireEvent.pointerDown(swiped, { pointerType: 'touch', clientX: 100, clientY: 10 });
  fireEvent.pointerUp(swiped, { pointerType: 'touch', clientX: 200, clientY: 12 });
  expect(notes()).toHaveLength(0);
});

it('分享這個團 copies the tour\'s own link on the wide layout and says ✓ 已複製連結 in the same button (focus stays)', async () => {
  const writeText = vi.fn(async () => {});
  const share = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText }, share });
  render(<Two />);
  await user.click(saveA());
  const button = within(notes()[0]).getByRole('button');
  await user.click(button);
  expect(share).not.toHaveBeenCalled();
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/saved?tours=egl:KIX5`);
  expect(button).toHaveTextContent('✓ 已複製連結');
  expect(notes()[0]).toHaveAttribute('data-copied');
  expect(document.activeElement).toBe(button);
  expect(saveA().parentElement!.querySelector('[aria-live="polite"]')).toHaveTextContent('已複製連結');
});

it('on the phone layout the device\'s share menu, where there is one', async () => {
  const share = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, share, clipboard: { writeText: vi.fn() } });
  window.matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener() {}, removeEventListener() {} }) as unknown as typeof window.matchMedia;
  try {
    render(<Two />);
    await user.click(saveA());
    await user.click(within(notes()[0]).getByRole('button'));
    expect(share).toHaveBeenCalledWith({ url: `${window.location.origin}/saved?tours=egl:KIX5` });
  } finally {
    delete (window as Partial<Window>).matchMedia;
  }
});

it('the bottom bar\'s 已收藏 flashes gold and its number pulses with each save; the header\'s badge pulses and its word is gold while the note is up', async () => {
  render(<><Two /><TabBar t={t} /><NavBar t={t} /></>);
  const tab = document.querySelector('[data-saved-tab]')!;
  expect(tab.querySelector('[class*="flash"]')).toBeNull();
  await user.click(saveA());
  expect(tab.querySelectorAll('[class*="flash"]')).toHaveLength(2); // the icon and the name
  expect(tab.querySelector('[class*="pop"]')).toHaveTextContent('1');
  const word = document.querySelector('[data-saved-link]')!;
  expect(word.closest('nav')).toHaveAttribute('data-note');
  expect(word.closest('a')!.querySelector('[class*="pop"]')).toHaveTextContent(/^1$/);
  act(() => { vi.advanceTimersByTime(NOTE_MS + 100); });
  expect(word.closest('nav')).not.toHaveAttribute('data-note');
});

it('the wide layout, its header scrolled away: the same header comes down over the page while the note is up, its slot keeping its place', async () => {
  render(<><NavBar t={t} /><Two /></>);
  const nav = document.querySelector('nav')!;
  const link = nav.querySelector('[data-saved-link]')!.closest('a')!;
  vi.spyOn(link, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  vi.spyOn(nav, 'getBoundingClientRect').mockReturnValue({ top: -400, bottom: -340 } as DOMRect);
  Object.defineProperty(nav, 'offsetHeight', { value: 60, configurable: true });
  await user.click(saveA());
  expect(nav).toHaveAttribute('data-revealed');
  // The note under it, at the top of the window.
  expect(notes()[0].style.top).toBe('72px');
  expect(nav.parentElement!.style.height).toBe('60px');
  expect(document.querySelectorAll('nav')).toHaveLength(1); // one header, never a copy
  act(() => { vi.advanceTimersByTime(NOTE_MS + 100); });
  expect(notes()).toHaveLength(0);
  // It slides away with the note, then is back in its place.
  expect(nav).toHaveAttribute('data-leaving');
  act(() => { vi.advanceTimersByTime(300); });
  expect(nav).not.toHaveAttribute('data-revealed');
  expect(nav.parentElement!.style.height).toBe('');
});

it('following a link in the header brought down: the next page has it in its place at once, with no slide', async () => {
  where.pathname = '/';
  const { rerender } = render(<><NavBar t={t} /><Two /></>);
  const nav = document.querySelector('nav')!;
  vi.spyOn(nav.querySelector('[data-saved-link]')!.closest('a')!, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
  vi.spyOn(nav, 'getBoundingClientRect').mockReturnValue({ top: -400, bottom: -340 } as DOMRect);
  await user.click(saveA());
  expect(nav).toHaveAttribute('data-revealed');
  where.pathname = '/chain';
  rerender(<NavBar t={t} />); // the page changed: the rows (and the note's button) are gone
  act(() => { vi.advanceTimersByTime(50); });
  expect(notes()).toHaveLength(0);
  expect(nav).not.toHaveAttribute('data-revealed');
  expect(nav).not.toHaveAttribute('data-leaving');
  expect(nav.parentElement!.style.height).toBe('');
  where.pathname = '/';
});

it('nothing moves with reduced motion: no slide, nudge, flash or pulse', () => {
  const read = (file: string) => readFileSync(join(__dirname, file), 'utf8').replace(/\s+/g, ' ');
  expect(read('SaveNote.module.css')).toContain('@media (prefers-reduced-motion: reduce) { .note, .note .arrow { animation: none; } }');
  expect(read('TabBar.module.css')).toContain('@media (prefers-reduced-motion: reduce) { .flash, .pop { animation: none; } }');
  expect(read('NavBar.module.css')).toContain('@media (prefers-reduced-motion: reduce) { .pop, .bar[data-revealed], .bar[data-leaving] { animation: none; } }');
});
