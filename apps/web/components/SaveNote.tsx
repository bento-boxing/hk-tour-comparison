'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { T } from '../lib/i18n';
import { PHONE_MEDIA } from '../lib/breakpoints';
import { localeHref } from '../lib/locale-path';
import { dismissNote, headerAway, markCopied, noticeHeight, type Note } from '../lib/save-note';
import { shareLink, sharedHref } from '../lib/share-link';
import { SiteLink } from './SiteLink';
import styles from './SaveNote.module.css';

/** How long the note stays, in ms, once nothing holds it. */
export const NOTE_MS = 6000;
/** After a finger, the pointer or focus leaves it, it stays at least this long (ms) before going. */
const NOTE_AFTER_HOLD_MS = 2000;
/** A swipe this far (px) sideways, or towards the window's nearest edge, takes the note away. */
const SWIPE_PX = 48;
/** The window's edge the note keeps away from, and its gap to the bar or the header, in px. */
const EDGE = 12;
const GAP = 12;
/** The note's width at most: on the phone layout, and on the wide one (the owner's drawings). */
const PHONE_WIDTH = 440;
const WIDE_WIDTH = 340;
/** The header's inner column's side padding on the wide layout (NavBar.module.css .inner), in px. */
const WIDE_SIDE = 24;

/** Where the note is drawn, in the window: fixed, from its left edge, and from the top or the bottom. */
interface Placement {
  left: number; width: number; top?: number; bottom?: number;
  /** The arrow down at the bottom bar's tab (the phone layout only), at arrowX from the note's left edge. */
  arrow: 'down' | null; arrowX: number;
}

/** Whether the browser has a top layer for popovers (the note is fixed above the page otherwise). */
const hasTopLayer = () => typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;
/** The header (NavBar's nav) holding 已收藏, if any. */
const headerOf = (): HTMLElement | null => document.querySelector('[data-saved-link]')?.closest('nav') ?? null;
const visible = (el: Element | null): el is HTMLElement => el instanceof HTMLElement && el.getClientRects().length > 0;
const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), Math.max(min, max));

/**
 * Where the note goes (measured when it appears). The phone layout's bottom bar shown: just above the bar, its arrow
 * down at the bar's 已收藏 (the bar is kept shown while the note is up: TabBar). Otherwise (the wide layout, or a phone
 * turned sideways, whose header has the links), the owner's choice (WideNoteC, WideSaveHeader): at the top right of
 * the window just under the header, its right edge on the content column's (the header's inner column less its side),
 * without an arrow. A header scrolled out of view has been brought down over the page by then (NavBar, whose layout
 * effect runs first), so the note is under it there; fixed, it stays in place when the page scrolls.
 */
export function placeNote(): Placement {
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const tab = document.querySelector('[data-saved-tab]');
  if (visible(tab)) {
    const bar = tab.closest('nav');
    const width = Math.min(vw - 2 * EDGE, PHONE_WIDTH);
    const rect = tab.getBoundingClientRect();
    const centre = rect.left + rect.width / 2;
    // The arrow near the note's right end (the drawing Mobile39SavePoint), over the tab.
    const left = clamp(centre - width + 54, EDGE, vw - EDGE - width);
    return { left, width, bottom: (bar?.offsetHeight ?? 56) + GAP, arrow: 'down', arrowX: centre - left };
  }
  const width = Math.min(vw - 2 * EDGE, WIDE_WIDTH);
  const header = headerOf();
  const inner = header?.firstElementChild ?? null;
  // Under the header: where it is now, or where it is brought down over the page (NavBar, by the same rule).
  const top = !header ? EDGE
    : headerAway(header) ? noticeHeight() + header.offsetHeight + GAP
      : header.getBoundingClientRect().bottom + GAP;
  const right = inner ? inner.getBoundingClientRect().right - WIDE_SIDE : vw - EDGE;
  return { left: clamp(right - width, EDGE, vw - EDGE - width), width, top, arrow: null, arrowX: 0 };
}

/**
 * The note after saving (task 82; the owner's drawings Mobile39SavePoint and WideNoteC): ★ 已收藏 at the left and
 * 分享這個團 at the right (gold, underlined, 44px tall). Drawn by the save button that saved (SaveButton), right after
 * it in the page's order, so it is the keyboard's next stop; shown in the browser's top layer (a manual popover:
 * nothing on the page covers it, and it covers nothing but its own box) where the browser has one, else fixed above
 * the page. It never takes focus, and is no dialog: nothing traps the keyboard or a screen reader.
 *
 * It slides in once (not when it replaces a note still up) and then stays put: on the phone layout only its arrow
 * nudges, twice. It goes after NOTE_MS, but never while a finger, the pointer or focus is on it or on the header
 * brought down with it (NavBar; then at least NOTE_AFTER_HOLD_MS after it leaves). Escape, or a swipe (sideways; or down on a phone, up on the wide layout), takes
 * it away at once. With reduced motion nothing slides or nudges.
 *
 * 分享這個團 shares the tour's own link (lib/share-link.ts): the device's share menu on the phone layout where there is
 * one, otherwise the link is copied and the note says ✓ 已複製連結 (in the same button, so focus stays). Where neither
 * works, the link's page is opened in this tab, so the visitor has the link in the address bar.
 */
export function SaveNote({ note, t }: { note: Note; t: T }) {
  const ref = useRef<HTMLDivElement>(null);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [place, setPlace] = useState<Placement | null>(null);
  const holds = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endsAt = useRef(0);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const { seq } = note;

  // Measured and shown before the browser paints, so it never appears in the wrong place.
  useLayoutEffect(() => {
    setPlace(placeNote());
    try { ref.current?.showPopover?.(); } catch { /* already shown; or no top layer: fixed above the page instead */ }
  }, [seq]);

  // The time: NOTE_MS from each new note; held, it waits; let go, it goes after what was left (at least the minimum).
  const arm = (ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    endsAt.current = Date.now() + ms;
    timer.current = setTimeout(() => { if (holds.current.size === 0) dismissNote(seq); }, ms);
  };
  useEffect(() => {
    holds.current.clear();
    arm(NOTE_MS);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [seq]); // arm reads refs only
  const hold = (why: string) => {
    holds.current.add(why);
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
  };
  const release = (why: string) => {
    if (!holds.current.delete(why) || holds.current.size > 0) return;
    arm(Math.max(endsAt.current - Date.now(), NOTE_AFTER_HOLD_MS));
  };

  // The header brought down with the note (NavBar) stays as long as the note: the pointer or focus on it holds both.
  useEffect(() => {
    const header = place?.arrow === null ? headerOf() : null;
    if (!header) return;
    const enter = (e: globalThis.PointerEvent) => { if (e.pointerType === 'mouse') hold('header-pointer'); };
    const leave = (e: globalThis.PointerEvent) => { if (e.pointerType === 'mouse') release('header-pointer'); };
    const focusIn = () => hold('header-focus');
    const focusOut = (e: FocusEvent) => { if (!header.contains(e.relatedTarget as Node | null)) release('header-focus'); };
    header.addEventListener('pointerenter', enter);
    header.addEventListener('pointerleave', leave);
    header.addEventListener('focusin', focusIn);
    header.addEventListener('focusout', focusOut);
    return () => {
      header.removeEventListener('pointerenter', enter);
      header.removeEventListener('pointerleave', leave);
      header.removeEventListener('focusin', focusIn);
      header.removeEventListener('focusout', focusOut);
    };
  }, [place?.arrow, seq]); // hold and release read refs only

  // Escape anywhere takes it away (unless something else on the page used the key).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) dismissNote(seq); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [seq]);

  // Going while focus is in it (Escape, or its time after focus moved on and back): focus goes back to its save button,
  // never lost to the page's start.
  useLayoutEffect(() => {
    const el = ref.current;
    return () => {
      if (!el?.contains(document.activeElement)) return;
      let button = el.previousElementSibling;
      while (button && !button.matches('button[aria-pressed]')) button = button.previousElementSibling;
      (button as HTMLElement | null)?.focus();
    };
  }, []);

  // Gone with its button (the row left the page): the note goes too. Checked a moment later, so an effect run twice
  // in development (the node stays in the page) does not count.
  useEffect(() => {
    const el = ref.current;
    return () => { setTimeout(() => { if (!el?.isConnected) dismissNote(seq); }, 0); };
  }, [seq]);

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') hold('finger');
    swipe.current = { x: e.clientX, y: e.clientY };
  };
  const onPointerEnd = (e: PointerEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (e.pointerType !== 'mouse') release('finger');
    if (!start || e.type !== 'pointerup') return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > SWIPE_PX || (place?.arrow === 'down' ? dy > SWIPE_PX : dy < -SWIPE_PX)) dismissNote(seq);
  };

  const share = async () => {
    const url = new URL(localeHref(t.locale, sharedHref([note.key])), window.location.origin).href;
    const phone = typeof window.matchMedia === 'function' && window.matchMedia(PHONE_MEDIA).matches;
    const outcome = await shareLink(url, phone);
    if (outcome === 'copied') {
      markCopied(seq);
      arm(Math.max(endsAt.current - Date.now(), NOTE_MS / 2));
    } else if (outcome === 'failed') {
      linkRef.current?.click();
    }
  };

  const style = place === null ? undefined : {
    left: `${place.left}px`, width: `${place.width}px`,
    top: place.top === undefined ? 'auto' : `${place.top}px`,
    bottom: place.bottom === undefined ? 'auto' : `${place.bottom}px`,
    '--arrow-x': `${place.arrowX}px`,
  } as CSSProperties;

  return (
    <div
      ref={ref}
      popover={hasTopLayer() ? 'manual' : undefined}
      className={styles.note}
      style={style}
      data-save-note=""
      data-arrow={place?.arrow ?? undefined}
      data-replaced={note.replaced ? '' : undefined}
      data-copied={note.copied ? '' : undefined}
      onPointerEnter={e => { if (e.pointerType === 'mouse') hold('pointer'); }}
      onPointerLeave={e => { if (e.pointerType === 'mouse') release('pointer'); }}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onFocus={() => hold('focus')}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) release('focus'); }}
    >
      <span className={styles.saved}><span aria-hidden="true" className={styles.star}>★</span>{t('note.saved')}</span>
      <button type="button" className={styles.share} onClick={share}>
        {note.copied ? t('note.copiedShort') : t('note.share')}
      </button>
      {place?.arrow && <span aria-hidden="true" className={styles.arrow} />}
      {/* Where neither sharing nor copying works: the link's own page, opened by script (never shown, never a tab stop). */}
      <SiteLink ref={linkRef} href={localeHref(t.locale, sharedHref([note.key]))} hidden tabIndex={-1} aria-hidden="true" />
    </div>
  );
}
