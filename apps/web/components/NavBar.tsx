'use client';

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { SiteLink } from './SiteLink';
import type { T } from '../lib/i18n';
import { localeHref } from '../lib/locale-path';
import { SAVED_CAP } from '../lib/saved-list';
import { getNoSavedTours, getSavedTours, subscribeSaved } from '../lib/saved-tours';
import { useRememberedTrip } from '../lib/remembered-trip';
import { getNoNote, getNoSaveCount, getNote, getSaveCount, headerAway, noticeHeight, subscribeNote } from '../lib/save-note';
import { LanguageSwitch } from './LanguageSwitch';
import { Mark } from './Mark';
import { ThemeSwitch } from './ThemeSwitch';
import styles from './NavBar.module.css';

export type NavPage = 'search' | 'chain' | 'saved';

/**
 * The pages' paths without a language; each link gets the bar's language (localeHref). The destinations index has no
 * link here (task 58): people choose with the picker and the band's shortcuts; the footer and the band link to it.
 */
const links: { page: NavPage; path: string; label: 'nav.search' | 'nav.chain' }[] = [
  { page: 'search', path: '/', label: 'nav.search' },
  { page: 'chain', path: '/chain', label: 'nav.chain' },
];

/**
 * 已收藏 (N): the saved page, with the number of tours this browser has saved. The link is always plain /saved and is
 * never prefetched: the list stays in the browser until the visitor opens that page (which then reads it). The server
 * cannot know the number, so it renders the link without one and the number appears after hydration. Nothing moves
 * when it does: the link is laid out as wide as '已收藏 (100)' (the most a browser saves; a hidden copy stacked under
 * the text), while the visible text, and with it the hover and current-page underline, is only as wide as itself.
 */
function SavedLink({ current, t }: { current: boolean; t: T }) {
  const saved = useSyncExternalStore(subscribeSaved, getSavedTours, getNoSavedTours);
  const count = saved?.available ? saved.tours.length : null;
  // Task 82: after each save the word turns gold for a moment and its number pulses three times (keyed by the count of
  // saves, so it runs again for each); while the header is shown over the page (NavBar) the word stays gold. No box or
  // outline; nothing moves with reduced motion. The note after saving finds the header by this text (data-saved-link).
  const saves = useSyncExternalStore(subscribeNote, getSaveCount, getNoSaveCount);
  return (
    <SiteLink
      href={localeHref(t.locale, '/saved')}
      prefetch={false}
      className={`${styles.link} ${styles.savedLink}${current ? ` ${styles.current}` : ''}`}
      data-page="saved"
      aria-current={current ? 'page' : undefined}
    >
      <span className={styles.savedStack}>
        <span className={styles.savedText}>
          <span key={`w${saves}`} data-saved-link="" className={saves > 0 ? styles.flash : undefined}>
            {t('nav.saved')}
            {count !== null && <> <span key={saves} className={saves > 0 ? `${styles.count} ${styles.pop}` : styles.count}>{t('nav.savedCount', { n: count })}</span></>}
          </span>
        </span>
        <span className={styles.savedRoom} aria-hidden="true">{t('nav.saved')} {t('nav.savedCount', { n: SAVED_CAP })}</span>
      </span>
    </SiteLink>
  );
}

/**
 * The site's header bar (mock-up Rows; the saved link from RowsB13): the mark and name (a link to the search page), the
 * two page links and 已收藏 (N) (in the bar's language, the current one bold with a gold underline), then the
 * language and theme switches at the right. The bar is ink in the light theme and near-black in the dark one. On a
 * phone the name and the switches come first, then the three links on one line.
 * `current` is the page whose link is highlighted, if any. 連續行程 goes to the trip this browser remembers (task 71:
 * lib/remembered-trip), once hydrated; before that, and with none, to /chain, which then goes to it.
 */
export function NavBar({ current, t }: { current?: NavPage; t: T }) {
  const trip = useRememberedTrip();
  const slotRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLElement>(null);
  useRevealOnSave(navRef, slotRef);
  return (
    <div ref={slotRef} className={styles.slot}>
    <nav ref={navRef} className={styles.bar}>
      <div className={styles.inner}>
        <SiteLink href={localeHref(t.locale, '/')} className={styles.name}><Mark className={styles.mark} />{t('site.name')}</SiteLink>
        <div className={styles.links}>
          {links.map(({ page, path, label }) => (
            <SiteLink
              key={page}
              href={localeHref(t.locale, page === 'chain' ? trip?.path ?? path : path)}
              className={page === current ? `${styles.link} ${styles.current}` : styles.link}
              aria-current={page === current ? 'page' : undefined}
              data-page={page}
            >
              {t(label)}
            </SiteLink>
          ))}
          <SavedLink current={current === 'saved'} t={t} />
        </div>
        <div className={styles.tools}>
          <LanguageSwitch t={t} />
          <ThemeSwitch t={t} />
        </div>
      </div>
    </nav>
    </div>
  );
}

/** How long the header takes to slide away again (ms; NavBar.module.css .bar[data-leaving]). */
const LEAVE_MS = 200;

/**
 * Task 82 (the owner's design WideSaveHeader): on the layout whose header holds 已收藏 (wide, or a phone turned
 * sideways), a save made while the header has scrolled out of view brings the header itself down over the top of the
 * window, under the language notice if there is one, for as long as the note after saving is up (SaveNote keeps the
 * note, and so the header, while the pointer or focus is on either); then it slides away with the note. It is the
 * same header element, moved (position: fixed) while its slot keeps its height in the page, so nothing on the page
 * moves or scrolls, its links work, and assistive technology meets one header, in its place in the page's order.
 * Nothing slides with reduced motion: it appears and goes. A save while the header is in view changes nothing here.
 * Leaving the page through one of its links (or any other way) puts it back in its place at once, with no slide: the
 * next page starts with the header where it always is.
 */
function useRevealOnSave(navRef: { current: HTMLElement | null }, slotRef: { current: HTMLDivElement | null }) {
  const note = useSyncExternalStore(subscribeNote, getNote, getNoNote);
  const up = note !== null;
  const seq = note?.seq ?? 0;
  const pathname = usePathname();
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  // A link in the header brought down was followed: the note goes with the page, and the header must not slide away.
  const followed = useRef(false);

  const settle = () => {
    const nav = navRef.current;
    if (leaving.current) clearTimeout(leaving.current);
    leaving.current = null;
    followed.current = false;
    if (!nav) return;
    nav.removeAttribute('data-revealed');
    nav.removeAttribute('data-leaving');
    nav.style.removeProperty('top');
    slotRef.current?.style.removeProperty('height');
  };

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const onClick = (e: MouseEvent) => {
      if (nav.hasAttribute('data-revealed') && e.target instanceof Element && e.target.closest('a[href]')) followed.current = true;
    };
    nav.addEventListener('click', onClick);
    return () => nav.removeEventListener('click', onClick);
  }, [navRef]);

  // Another page: back in its place at once.
  useLayoutEffect(() => {
    if (navRef.current?.hasAttribute('data-revealed')) settle();
    // settle reads refs only
  }, [pathname]);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const slot = slotRef.current;
    if (!nav || !slot) return;
    if (!up) {
      if (!nav.hasAttribute('data-revealed') || leaving.current) return;
      if (followed.current || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { settle(); return; }
      nav.setAttribute('data-leaving', '');
      leaving.current = setTimeout(settle, LEAVE_MS);
      return;
    }
    if (leaving.current) { clearTimeout(leaving.current); leaving.current = null; nav.removeAttribute('data-leaving'); }
    if (nav.hasAttribute('data-revealed')) return;
    const link = nav.querySelector('[data-saved-link]')?.closest('a');
    if (!link || link.getClientRects().length === 0) return; // the phone layout: the bottom bar holds 已收藏
    if (!headerAway(nav)) return; // in view (at least half of it): nothing slides
    slot.style.height = `${nav.offsetHeight}px`;
    nav.style.top = `${noticeHeight()}px`;
    nav.setAttribute('data-revealed', '');
  }, [up, seq, navRef, slotRef]); // settle reads refs only

  useLayoutEffect(() => () => { if (leaving.current) clearTimeout(leaving.current); }, []);
}
