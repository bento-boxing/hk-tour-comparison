'use client';

import { useEffect, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import type { Destination, PlacesIndex } from '@hktours/core';
import type { T } from '../lib/i18n';
import { formatCount } from '../lib/format';
import { WIDE_MEDIA } from '../lib/breakpoints';
import { choosesWholeCountry, offeredCountryGroups, regionChoices } from '../lib/destination-choices';
import { destinationFromId, destinationId } from '../lib/destinations';
import { placeName } from '../lib/place-names';
import type { ScreenData } from '../lib/search-screen';
import { DestinationSearch } from './DestinationSearch';
import { SiteLink } from './SiteLink';
import styles from './DestinationScreen.module.css';

/** The ids' start: fixed (one screen per page), not useId, so the stored home page and its per-request copy match. */
const SCREEN_ID = 'destination-screen';

/** The mark on the history entry the open screen adds, so the browser's Back closes it. */
const HISTORY_KEY = 'destinationScreen';

const onScreenEntry = () => (window.history.state as Record<string, unknown> | null)?.[HISTORY_KEY] === true;

/** True from 1024px (the wide layout), where the search opens as a panel under the box. */
const isWide = () => window.matchMedia?.(WIDE_MEDIA).matches === true;

/** How the search is open: the phone's full-screen modal view, or the wide layout's panel under the box (task 83). */
type OpenAs = 'screen' | 'panel';

/** The panel's least height for its choices (px), however little of the window is left under the box. */
const PANEL_MIN_PX = 240;

/** A press on one of these gives it the focus: a press outside the panel on one leaves the focus there. */
const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

export interface DestinationScreenProps {
  places: PlacesIndex; t: T;
  value: Destination | null;
  /** A destination chosen. */
  onSelect: (dest: Destination | null) => void;
  /** 熱門目的地 and the counts (lib/search-screen.ts); none: neither (the trip's choosing screen). */
  screen?: ScreenData;
  /** The box's text while nothing is shown in it. */
  placeholder: string;
  /**
   * Where the box leads without JavaScript (the destinations directory, in the page's language); none: until the page
   * runs it is plain text (the trip's choosing screen, whose addresses need JavaScript as all its controls do).
   */
  fallbackHref?: string;
}

/**
 * The destination search (task 73, the owner's drawing Mobile2Search): a search box that opens the text field, then
 * 熱門目的地 (today's top eight, with their counts where the page has them) and 按地區瀏覽 (the parts of the world, each
 * opening its countries, a country opening its regions: lib/destination-choices.ts). Typing replaces them with the
 * suggestions. Choosing goes where the page's controls go (onSelect). One component at both widths (task 83): only
 * how the view is shown differs.
 *
 * Phones (under 1024px): the view is a modal dialog (the browser's own: focus moves in and stays in, the page behind
 * is inert, Escape closes it) over the whole window, with ← to close it, and the page behind does not scroll. Opening
 * it adds a history entry for the same address, so the browser's Back (a phone's back gesture) closes it; closing it
 * any other way goes back over that entry, and only then does a choice navigate (one navigation, and the entry is
 * never left behind). It is not in the address: a shared link never opens it. The text field is focused in the press
 * itself, so a phone shows its keyboard.
 *
 * Wide screens (task 83, in place of the old text box and its 按國家選擇 popover): the same dialog, not modal, as a
 * panel anchored to the box: its text field lies exactly over the box (drawn as a text field) and its choices hang
 * under it, as wide as the box, scrolling inside when taller than the window under the box; the page behind stays as
 * it is, unscrolled, and can still be used. It opens when the box is pressed or takes the focus from another element (Tab),
 * or when a key that types (or ↓) is pressed on it, that key going into the field. Escape closes it; so does a press
 * anywhere outside it, or the focus leaving it (Tab past its last choice, Shift+Tab before its field). No history entry.
 *
 * The box says whether the view is open (aria-expanded). Focus returns to the box when the view closes, unless the
 * visitor has moved it elsewhere (Tab, or a press on another control).
 *
 * Without JavaScript (and until the page runs) the box is a link to the destinations directory (fallbackHref), where
 * every destination is a link.
 */
export function DestinationScreen({ places, t, value, onSelect, screen, placeholder, fallbackHref }: DestinationScreenProps) {
  const id = SCREEN_ID;
  const rootRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const boxRef = useRef<HTMLButtonElement>(null);
  const pending = useRef<{ dest: Destination | null } | null>(null);
  const waitingForBack = useRef(false);
  // Whether the view, closing, gives the focus back to the box (not when the visitor has moved it elsewhere).
  const refocus = useRef(true);
  // Set while the focus is given back to the box, which then does not open the panel again.
  const quietFocus = useRef(false);
  const selectRef = useRef(onSelect);
  useEffect(() => { selectRef.current = onSelect; });

  const [hydrated, setHydrated] = useState(false);
  const [openAs, setOpenAs] = useState<OpenAs | null>(null);
  // A fresh text field for each opening (counted at each closing, so the next one is already there to focus).
  const [round, setRound] = useState(0);
  const [text, setText] = useState('');
  const [part, setPart] = useState<string | null>(null);
  const [country, setCountry] = useState<string | null>(null);

  useEffect(() => { setHydrated(true); }, []);

  const focusBox = () => {
    quietFocus.current = true;
    boxRef.current?.focus({ preventScroll: true });
    quietFocus.current = false;
  };

  // Closes the open view. The browser itself gives the focus back to the box as the dialog closes (when it was in the
  // dialog): that focus must not open the panel again.
  const closeView = () => {
    const dialog = dialogRef.current;
    if (!dialog?.open) return;
    quietFocus.current = true;
    try { dialog.close(); } finally { quietFocus.current = false; }
  };

  useEffect(() => {
    if (!hydrated) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    const finish = () => {
      const next = pending.current;
      pending.current = null;
      if (next) selectRef.current(next.dest);
    };
    // From 1024px the full-screen view is not opened (nor left open, unseen, over a page it makes inert: a phone turned
    // sideways closes it); below it, the panel is closed. Either way a change of layout closes the open view.
    const wide = window.matchMedia?.(WIDE_MEDIA);
    const openFromHistory = () => {
      if (!dialog.open && !wide?.matches) { dialog.showModal(); setOpenAs('screen'); }
    };
    // Reloaded on the screen's entry: open it again.
    if (onScreenEntry()) openFromHistory();
    const onPopState = () => {
      // After every other listener of this event: Next.js restores the page it went back to, and only then may the
      // choice's address be pushed (the filter sheet does the same).
      if (waitingForBack.current) { waitingForBack.current = false; setTimeout(finish, 0); return; }
      if (onScreenEntry()) openFromHistory(); else closeView();
    };
    window.addEventListener('popstate', onPopState);
    const onLayout = () => closeView();
    wide?.addEventListener?.('change', onLayout);
    return () => {
      window.removeEventListener('popstate', onPopState);
      wide?.removeEventListener?.('change', onLayout);
    };
  }, [hydrated]);

  // The panel (wide) closes on Escape, on a press outside it, and when the focus leaves it.
  useEffect(() => {
    if (openAs !== 'panel') return;
    const dialog = dialogRef.current;
    const root = rootRef.current;
    if (!dialog || !root) return;
    const outside = (target: EventTarget | null) => target instanceof Node && !root.contains(target);
    const onKeyDown = (e: KeyboardEvent) => {
      // Keys pressed while an input method is composing belong to it (Escape cancels the composition).
      if (e.key !== 'Escape' || e.isComposing || !dialog.open) return;
      e.preventDefault();
      closeView();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!outside(e.target) || !dialog.open) return;
      refocus.current = false;
      closeView();
      // A press on another control gives it the focus. A press anywhere else takes the focus off the page as it ends:
      // the box takes it back after that.
      if (!(e.target instanceof Element && e.target.closest(FOCUSABLE))) setTimeout(focusBox, 0);
    };
    const onFocusIn = (e: FocusEvent) => {
      if (!outside(e.target) || !dialog.open) return;
      refocus.current = false;
      closeView();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn);
    };
  }, [openAs]);

  const openScreen = () => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    refocus.current = true;
    if (isWide()) {
      // The panel: its choices fill the window under the box at most (never less than PANEL_MIN_PX), then scroll.
      const below = window.innerHeight - (boxRef.current?.getBoundingClientRect().bottom ?? 0) - 24;
      dialog.style.setProperty('--panel-max', `${Math.max(PANEL_MIN_PX, Math.round(below))}px`);
      dialog.show();
      setOpenAs('panel');
      dialog.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
      return;
    }
    if (!onScreenEntry()) window.history.pushState({ ...(window.history.state as object | null), [HISTORY_KEY]: true }, '');
    dialog.showModal();
    setOpenAs('screen');
    const body = dialog.querySelector<HTMLElement>('[data-screen-body]');
    if (body) body.scrollTop = 0;
    // In the press itself, so a phone shows its keyboard.
    dialog.querySelector<HTMLInputElement>('input')?.focus();
  };

  const onClose = () => {
    setOpenAs(null);
    setRound(r => r + 1);
    setText('');
    setPart(null);
    setCountry(null);
    if (refocus.current) focusBox();
    refocus.current = true;
    if (onScreenEntry()) { waitingForBack.current = true; window.history.back(); } else {
      const next = pending.current;
      pending.current = null;
      if (next) selectRef.current(next.dest);
    }
  };

  const choose = (dest: Destination) => {
    pending.current = { dest };
    closeView();
  };

  // Wide: the box opens the panel when it takes the focus from another element of the page (Tab): not when the
  // browser gives it back the focus it kept as the window or tab is returned to (no element before it then), as
  // after Escape or a choice; a press opens it through onClick. Given the focus while the panel is open (Shift+Tab from
  // the field, in a browser that lets the box under the panel take it) it closes the panel instead.
  const onBoxFocus = (e: ReactFocusEvent<HTMLButtonElement>) => {
    if (quietFocus.current || !isWide()) return;
    if (dialogRef.current?.open) { refocus.current = false; closeView(); } else if (e.relatedTarget instanceof Element) openScreen();
  };
  // Wide: a key that types, or ↓, opens the panel; the typed key goes into the field, focused in this keydown.
  const onBoxKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (!isWide() || dialogRef.current?.open || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); openScreen(); } else if (e.key.length === 1 && e.key !== ' ') openScreen();
  };

  const tours = screen?.tours ?? null;
  const countText = (destId: string) => (tours === null ? null : t('dest.tours', { n: formatCount(tours[destId] ?? 0) }));
  const isCurrent = (dest: Destination) =>
    value !== null && value.countryId === dest.countryId && value.regionId === dest.regionId ? 'true' : undefined;

  // The box keeps its placeholder: the chosen destination is shown, and cleared, by the chips under it on phones (tasks
  // 77, 78), and on wide screens by the band's chosen box and the filter bar's pill.
  const boxContent = (
    <>
      <span className={styles.icon} aria-hidden="true">⌕</span>
      <span className={styles.placeholder}>{placeholder}</span>
    </>
  );
  let box: ReactNode;
  if (hydrated) {
    box = (
      <button
        ref={boxRef} type="button" className={styles.box} aria-haspopup="dialog" aria-expanded={openAs !== null}
        aria-controls={openAs !== null ? `${id}-dialog` : undefined}
        onClick={openScreen} onFocus={onBoxFocus} onKeyDown={onBoxKeyDown}
      >
        {boxContent}
      </button>
    );
  } else if (fallbackHref !== undefined) {
    box = <SiteLink className={styles.box} href={fallbackHref}>{boxContent}</SiteLink>;
  } else {
    box = <span className={styles.box}>{boxContent}</span>;
  }

  const titleId = `${id}-title`;
  const groups = offeredCountryGroups(places);
  const blank = text.trim() === '';

  return (
    <div ref={rootRef} className={styles.searchBox}>
      {box}
      {hydrated && (
        // tabIndex -1: the dialog itself is no stop of its own for Tab (Firefox makes an open one one).
        <dialog ref={dialogRef} id={`${id}-dialog`} tabIndex={-1} className={styles.screen} aria-labelledby={titleId} onClose={onClose}>
          <h2 id={titleId} className={styles.title}>{t('screen.title')}</h2>
          <div className={styles.head}>
            <button type="button" className={styles.back} aria-label={t('screen.close')} onClick={closeView}>
              <span aria-hidden="true">←</span>
            </button>
            <div className={styles.field}>
              <DestinationSearch
                // Over the box (wide), the box's own words, so nothing moves as the panel opens.
                key={round} places={places} t={t} placeholder={openAs === 'panel' ? placeholder : t('dest.placeholder')}
                onSelect={choose} onTextChange={setText}
              />
            </div>
          </div>
          <div className={styles.body} data-screen-body="">
            {blank && screen && screen.popular.length > 0 && (
              <section className={styles.section} aria-labelledby={`${id}-popular`}>
                <h3 id={`${id}-popular`} className={styles.sectionTitle}>{t('band.popular')}</h3>
                <ul className={styles.popular}>
                  {screen.popular.flatMap(destId => {
                    const dest = destinationFromId(destId, places);
                    if (!dest) return [];
                    const count = countText(destId);
                    const none = tours !== null && (tours[destId] ?? 0) === 0;
                    const place = places.country(dest.countryId);
                    return [(
                      <li key={destId}>
                        <button
                          type="button" className={styles.pop} disabled={none} aria-current={isCurrent(dest)}
                          onClick={() => choose(dest)}
                        >
                          <span className={styles.popName}>{place ? placeName(place, t.locale) : destId}</span>
                          {count !== null && <>{' '}<span className={styles.popCount}>{count}</span></>}
                        </button>
                      </li>
                    )];
                  })}
                </ul>
              </section>
            )}
            {blank && (
              <section className={styles.section} aria-labelledby={`${id}-browse`}>
                <h3 id={`${id}-browse`} className={styles.sectionTitle}>{t('screen.browse')}</h3>
                <ul className={styles.parts}>
                  {groups.map(g => {
                    const open = part === g.id;
                    const listId = `${id}-part-${g.id}`;
                    return (
                      <li key={g.id}>
                        <button
                          type="button" className={styles.partRow} aria-expanded={open} aria-controls={open ? listId : undefined}
                          onClick={() => { setPart(open ? null : g.id); setCountry(null); }}
                        >
                          <span className={styles.rowName}>{t(`countryGroup.${g.id}`)}</span>
                          <span className={styles.mark} aria-hidden="true">{open ? '▴' : '▾'}</span>
                        </button>
                        {open && (
                          <ul id={listId} className={styles.countries}>
                            {g.countries.map(c => {
                              const whole = choosesWholeCountry(places, c.id);
                              const countryDest: Destination = { countryId: c.id, regionId: null };
                              const countryOpen = country === c.id;
                              const regionsId = `${id}-regions-${c.id}`;
                              const count = countText(c.id);
                              return (
                                <li key={c.id}>
                                  <button
                                    type="button" className={styles.countryRow}
                                    aria-expanded={whole ? undefined : countryOpen}
                                    aria-controls={!whole && countryOpen ? regionsId : undefined}
                                    aria-current={whole ? isCurrent(countryDest) : value?.countryId === c.id ? 'true' : undefined}
                                    onClick={() => (whole ? choose(countryDest) : setCountry(countryOpen ? null : c.id))}
                                  >
                                    <span className={styles.rowName}>{placeName(c, t.locale)}</span>
                                    {count !== null && <>{' '}<span className={styles.rowCount}>{count}</span></>}
                                    <span className={styles.mark} aria-hidden="true">{whole ? '›' : countryOpen ? '▴' : '▾'}</span>
                                  </button>
                                  {countryOpen && (
                                    <ul id={regionsId} className={styles.regions}>
                                      {regionChoices(places, c.id, t).map(choice => {
                                        const regionCount = countText(destinationId(choice.dest));
                                        return (
                                          <li key={choice.key}>
                                            <button
                                              type="button" className={styles.region} aria-current={isCurrent(choice.dest)}
                                              onClick={() => choose(choice.dest)}
                                            >
                                              <span>{choice.label}</span>
                                              {regionCount !== null && <>{' '}<span className={styles.regionCount}>{regionCount}</span></>}
                                            </button>
                                          </li>
                                        );
                                      })}
                                    </ul>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>
        </dialog>
      )}
    </div>
  );
}
