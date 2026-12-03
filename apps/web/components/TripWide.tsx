'use client';

import { Fragment, useEffect, useId, useRef, useState, useSyncExternalStore, type MouseEvent } from 'react';
import type { IsoDate, PlacesIndex } from '@hktours/core';
import type { OperatorInfo } from '@hktours/db/read';
import type { T } from '../lib/i18n';
import { WIDE_MEDIA } from '../lib/breakpoints';
import { chainTotals, type ResolvedLeg } from '../lib/chain';
import { regionParts, routeNames } from '../lib/card-text';
import { operatorTagStyle } from '../lib/contrast';
import { formatChipDate, formatLength, formatPrice, formatTripDay } from '../lib/format';
import { operatorName } from '../lib/place-names';
import { useRouteDisclosure } from '../lib/open-routes';
import { recordOpened } from '../lib/opened-tours';
import { useOperatorLinkTarget } from '../lib/link-target';
import { getTripUndo, setTripUndo, takeTripAdded, takeTripFocus, useTripUndo, type TripUndo } from '../lib/trip-undo';
import { GapSelector } from './GapSelector';
import { PriceWithFrom } from './PriceWithFrom';
import { useRouteCut } from './TourCard';
import { tripTourName } from './TripPhone';
import styles from './TripWide.module.css';

// The trip from 1024px (task 85, the owner's drawing WideTripRows): one box the page's width, an ordered list with a
// row per tour whose columns line up down the rows, the rest between two tours as a band of its own, the row for the
// next tour with the rest control, and the gold total closing the box. Under 1024px none of it is drawn (CSS): the
// phone shows components/TripPhone instead.

/** From this many tours, the earlier ones fold into one line at the top of the box (open on request)… */
export const FOLD_FROM = 5;
/** … leaving the last this many shown. */
export const SHOWN_WHEN_FOLDED = 3;
/** How long the row of a tour just added stays marked (it blinks gold twice in its first 1.2s; with reduced motion, a still tint). */
export const ADDED_MS = 2000;

/**
 * Whether the visitor opened a folded trip in this tab: kept for the rest of the visit (sessionStorage, as the routes'
 * 全部 N 站 are: lib/open-routes), so adding or removing a tour, which loads a new address, leaves it open. Folded by
 * default, on the server and wherever the browser keeps nothing.
 */
export const TRIP_OPEN_KEY = 'hktours.tripOpen';
const foldListeners = new Set<() => void>();
function readOpen(): boolean {
  try { return window.sessionStorage.getItem(TRIP_OPEN_KEY) === '1'; } catch { return false; }
}
let openInMemory: boolean | null = null;
function getOpen(): boolean {
  return openInMemory ?? readOpen();
}
function setOpen(open: boolean): void {
  try {
    if (open) window.sessionStorage.setItem(TRIP_OPEN_KEY, '1'); else window.sessionStorage.removeItem(TRIP_OPEN_KEY);
    openInMemory = null;
  } catch {
    openInMemory = open; // storage blocked: kept while the page stays open
  }
  for (const listener of foldListeners) listener();
}
function subscribeOpen(listener: () => void): () => void {
  foldListeners.add(listener);
  return () => { foldListeners.delete(listener); };
}

const legKey = (leg: ResolvedLeg) => `${leg.tour.key}@${leg.departure}`;

/** The tour's name as the phone's × and the saved list say it: '東瀛遊：大阪 → 京都，5天4夜'. */
function tourLabel(leg: ResolvedLeg, operator: OperatorInfo | undefined, places: PlacesIndex, t: T): string {
  return t('save.tour', {
    operator: operator ? operatorName(operator, t.locale) : leg.tour.operatorId,
    route: routeNames(leg.tour.stops, places, t.locale).join(t('dest.listSeparator')),
    length: formatLength(leg.tour.days, leg.tour.nights, t),
  });
}

export interface TripWideProps {
  legs: ResolvedLeg[];
  operators: OperatorInfo[]; places: PlacesIndex; today: IsoDate; t: T;
  /** This trip's address (lib/chain-href's, without a language): a tour the visitor just added is shown on arrival. */
  here: string;
  /** The rest wanted before the next tour. */
  gap: { min: number; max: number };
  /** Where the next tour can depart; null (a full trip) leaves out the row for the next tour. */
  departWindow: { from: IsoDate; to: IsoDate } | null;
  onGapChange: (gap: { min: number; max: number }) => void;
  /** The ✕ on the first or the last tour (the phone's rule: components/TripPhone useTripEdits), with the tour's name. */
  onRemove: (what: 'first' | 'last', label: string) => void;
  /** 清空行程 in the gold total. */
  onClear: () => void;
}

/** One tour's row: its number, operator, days, region, route (cut at two lines: 全部 N 站), dates, price and maybe ×. */
function TourRowWide({ leg, n, operator, places, today, t, added, removable, onRemove }: {
  leg: ResolvedLeg; n: number; operator: OperatorInfo | undefined; places: PlacesIndex; today: IsoDate; t: T;
  added: boolean; removable: boolean; onRemove: (label: string) => void;
}) {
  const linkTarget = useOperatorLinkTarget();
  const routeRef = useRef<HTMLParagraphElement>(null);
  const cut = useRouteCut(routeRef);
  // The phone's step for the same tour uses the same key: 全部 N 站 is open in both or neither.
  const allStops = useRouteDisclosure(`trip:${legKey(leg)}`);
  const { tour } = leg;
  const route = routeNames(tour.stops, places, t.locale);
  const region = regionParts(tour.stops, places, t);
  // As on the list's rows (TourCard): each name one unit with its dot glued on, so lines break between names only.
  const regionText = region.names.map((name, i) => (
    <Fragment key={i}>
      {i > 0 && ' '}
      <span className={styles.place}>
        {name}
        {i < region.names.length - 1 ? '\u00a0·' : region.more > 0 ? `\u00a0${t('card.moreRegions', { n: region.more })}` : ''}
      </span>
    </Fragment>
  ));
  const { style, dark } = operatorTagStyle(operator?.color);
  const price = formatPrice(leg.priceHkd);
  const oneDay = leg.endDate === leg.departure;
  // The operator's page opens from the row's own 網站 ↗ (the phone's cards' words), named by the tour as the phone's
  // step is, in this tab or a new one as the site decides (lib/link-target); the rest of the row is not a link (the
  // owner: nothing would show it without a pointer). Without a link (an address that is not https), the row itself
  // takes the focus a press asks for.
  const name = tripTourName(leg, operator, t);
  const label = tourLabel(leg, operator, places, t);
  const linkable = /^https:\/\//i.test(tour.url);
  const noteOpened = (e: MouseEvent) => { if (e.button <= 1) recordOpened(tour.key); };
  const focusTarget = linkable ? {} : { tabIndex: -1, 'aria-label': name, role: 'group', 'data-focus-tour': '' };
  return (
    <div className={styles.row} data-leg="" data-added={added ? '' : undefined} style={style} {...focusTarget}>
      <span className={styles.num}>{n}</span>
      <span className={dark ? `${styles.op} ${styles.opDark}` : styles.op}>{operator ? operatorName(operator, t.locale) : tour.operatorId}</span>
      <span className={styles.days}>{formatLength(tour.days, null, t)}</span>
      <span className={styles.region}>{regionText}</span>
      <div className={styles.routeCell}>
        <span className={styles.regionAbove}>{regionText}</span>
        <div className={styles.routeBox}>
          {/* Each place one unit (as on the list's rows): a line breaks at an arrow, never inside a name. */}
          <p ref={routeRef} className={styles.route}>
            {route.map((name, i) => (
              <Fragment key={i}>
                {i > 0 && ' → '}
                <span className={styles.stop}>{name}</span>
              </Fragment>
            ))}
          </p>
          {route.length > 1 && (
            <details className={styles.allStops} hidden={cut === false} {...allStops}>
              <summary className={styles.allStopsToggle}>
                {t('card.allStops', { n: route.length })}
                <span aria-hidden="true" className={styles.caret} />
              </summary>
            </details>
          )}
        </div>
      </div>
      {/* Wraps only at the dash: a date never breaks inside. A one-day tour has one date. */}
      <span className={styles.dates}>
        <span className={styles.date}>{formatTripDay(leg.departure, today, t)}</span>
        {!oneDay && <>{' – '}<span className={styles.date}>{formatTripDay(leg.endDate, today, t)}</span></>}
      </span>
      <span className={styles.price}>{leg.priceIsExact ? price : <PriceWithFrom price={price} t={t} fromClassName={styles.from} />}</span>
      {linkable ? (
        <a
          href={tour.url} target={linkTarget} rel="noopener noreferrer" className={styles.site} aria-label={name}
          data-focus-tour="" onClick={noteOpened} onAuxClick={noteOpened}
        >
          {t('card.site')}
        </a>
      ) : <span />}
      {removable ? (
        <button type="button" className={styles.remove} aria-label={t('trip.remove', { tour: label })} onClick={() => onRemove(label)}>
          <span aria-hidden="true">×</span>
        </button>
      ) : <span />}
    </div>
  );
}

/**
 * The trip as rows (from 1024px). Each row's 網站 ↗ opens its operator's page; the first and the last tour each have a ✕ (one ✕
 * for a single tour), and the gold total 清空行程, as on the phone (each offered for undoing: TripWideUndo). From five
 * tours the earlier ones fold into one line at the top (顯示全部 N 個旅行團), leaving the last three; without
 * JavaScript every tour is shown and the line is not. After the visitor adds a tour on this page (lib/trip-undo
 * markTripAdded), the box is scrolled into view, the new row blinks gold twice, the total's price pulses twice, and
 * the addition is read out.
 */
export function TripWide({ legs, operators, places, today, t, here, gap, departWindow, onGapChange, onRemove, onClear }: TripWideProps) {
  const byId = new Map(operators.map(o => [o.id, o]));
  const totals = chainTotals(legs);
  const open = useSyncExternalStore(subscribeOpen, getOpen, () => false);
  const boxRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const restLabelId = useId();
  const [added, setAdded] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const foldable = legs.length >= FOLD_FROM;
  const firstShown = foldable && !open ? legs.length - SHOWN_WHEN_FOLDED : 0;

  // On arriving at a new address: was it the visitor's own add here? Only from 1024px (on a phone this is not drawn).
  // The answer is kept for this address, so an effect run twice (React's development checks) gives the same one.
  const taken = useRef<{ here: string; added: boolean } | null>(null);
  useEffect(() => {
    const last = legs.at(-1);
    const wide = typeof window.matchMedia === 'function' && window.matchMedia(WIDE_MEDIA).matches;
    if (taken.current?.here !== here) taken.current = { here, added: takeTripAdded(here) };
    if (!taken.current.added || !last || !wide) {
      setAdded(null);
      setAnnouncement('');
      return;
    }
    setAdded(legKey(last));
    setAnnouncement(t('trip.added', { n: legs.length, tour: tourLabel(last, byId.get(last.tour.operatorId), places, t) }));
    const timer = setTimeout(() => setAdded(null), ADDED_MS);
    return () => clearTimeout(timer);
    // `here` stands for the trip shown (legs are a new array on every render).
  }, [here]);

  // After an undo, focus on the tour it brought back (the first or the last), as on the phone. Only from 1024px: on a
  // phone the steps (TripPhone) take it. This runs before theirs (earlier in the page).
  useEffect(() => {
    const wide = typeof window.matchMedia === 'function' && window.matchMedia(WIDE_MEDIA).matches;
    if (!wide) return;
    const target = takeTripFocus(['first', 'last']);
    // Only rows that are shown: a folded row is not drawn, and focus on it would be lost to the top of the page.
    const tours = Array.from(boxRef.current?.querySelectorAll<HTMLElement>('[data-focus-tour]') ?? [])
      .filter(el => !el.closest('[data-folded]'));
    if (!target || !tours.length) return;
    (target === 'first' ? tours[0] : tours[tours.length - 1]).focus();
  }, [here]);

  // The new row in view: the whole box when it fits the window (it stops below anything fixed at the top: the page's
  // scroll-padding), otherwise the row itself, centred. Smooth, or at once with reduced motion. Nothing moves when
  // the box is already in view.
  useEffect(() => {
    const box = boxRef.current;
    if (!added || !box) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = reduce ? 'auto' : 'smooth';
    const padding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const margin = Number.parseFloat(getComputedStyle(box).scrollMarginTop) || 0;
    const rect = box.getBoundingClientRect();
    if (rect.top >= padding && rect.bottom <= window.innerHeight) return;
    if (rect.height + padding + margin <= window.innerHeight) box.scrollIntoView({ block: 'start', behavior });
    else box.querySelector('[data-added]')?.scrollIntoView({ block: 'center', behavior });
  }, [added]);

  return (
    <div ref={boxRef} className={styles.box} data-trip-wide="">
      {foldable && (
        <div className={styles.foldLine}>
          <button type="button" className={styles.fold} data-fold="" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
            {open ? t('trip.showLast', { n: SHOWN_WHEN_FOLDED }) : t('trip.showAll', { n: legs.length })}
            <span aria-hidden="true" className={styles.caret} />
          </button>
        </div>
      )}
      <ol id={listId} className={styles.list} role="list">
        {legs.map((leg, i) => {
          const operator = byId.get(leg.tour.operatorId);
          return (
            <li
              key={legKey(leg)} className={styles.item} value={i + 1}
              data-folded={i < firstShown ? '' : undefined} data-first-shown={firstShown > 0 && i === firstShown ? '' : undefined}
            >
              {/*
                The rest before this tour: a band of its own, read as part of this tour's item, never as a tour. Not
                drawn above the first tour shown when the trip is folded (CSS: without JavaScript nothing is folded).
              */}
              {leg.gapBefore !== null && (
                <div className={styles.rest}>
                  <span className={styles.restText}>
                    {leg.gapBefore === 0 ? t('trip.restNone') : t('chain.restDays', { n: leg.gapBefore })}
                  </span>
                </div>
              )}
              <TourRowWide
                leg={leg} n={i + 1} operator={operator} places={places} today={today} t={t}
                added={added === legKey(leg)} removable={i === 0 || i === legs.length - 1}
                onRemove={label => onRemove(i === 0 ? 'first' : 'last', label)}
              />
            </li>
          );
        })}
      </ol>

      {departWindow && (
        <div className={styles.next} data-next="">
          <span className={`${styles.num} ${styles.numNext}`} aria-hidden="true">{legs.length + 1}</span>
          <div className={styles.nextBody}>
            <span className={styles.nextText}>
              <span className={styles.nextTitle}>{t('chain.pickNext')}</span>
              <span className={styles.nextWindow}>
                {t('chain.window', { from: formatChipDate(departWindow.from, today, t), to: formatChipDate(departWindow.to, today, t) })}
              </span>
            </span>
            <span className={styles.restControl}>
              <span id={restLabelId} className={styles.restLabel}>{t('trip.restAfter')}</span>
              <GapSelector gap={gap} onChange={onGapChange} t={t} labelledBy={restLabelId} joiner={t('trip.restTo')} />
            </span>
          </div>
        </div>
      )}

      <div className={styles.total} data-wide-total="">
        <span className={styles.totalCount}>{t('chain.totalCount', { n: legs.length, d: totals.spanDays })}</span>
        <button type="button" className={styles.clear} onClick={onClear}>{t('trip.clearName')}</button>
        <b className={added ? `${styles.totalPrice} ${styles.pulse}` : styles.totalPrice}>
          <span className={styles.visuallyHidden}>{`${t('chain.total')} `}</span>
          {totals.priceIsExact ? formatPrice(totals.priceHkd) : <PriceWithFrom price={formatPrice(totals.priceHkd)} t={t} fromClassName={styles.from} />}
        </b>
      </div>
      <p role="status" className={styles.visuallyHidden}>{announcement}</p>
    </div>
  );
}

/**
 * From 1024px, after a ✕ or 清空行程: the phone's message with its undo (還原), above the trip (or, after 清空行程, above
 * the empty trip), announced, its button focused. Shown on the address the removal led to only; arriving anywhere
 * else ends the offer (as on the phone).
 */
export function TripWideUndo({ here, t, onRestore }: { here: string; t: T; onRestore: (removed: TripUndo) => void }) {
  const undo = useTripUndo();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const shown = undo && undo.to === here ? undo : null;
  useEffect(() => {
    const offered = getTripUndo();
    if (offered && offered.to !== here) setTripUndo(null);
  }, [here]);
  // Focus on 還原 as the removal asked; only from 1024px (on a phone the steps take it), before the steps' own effect.
  useEffect(() => {
    const wide = typeof window.matchMedia === 'function' && window.matchMedia(WIDE_MEDIA).matches;
    if (wide && buttonRef.current && takeTripFocus(['undo'])) buttonRef.current.focus();
  }, [here]);
  return (
    <div role="status" data-wide-undo="">
      {shown && (
        <p className={styles.undo}>
          {t(shown.what === 'all' ? 'trip.cleared' : 'trip.removed')}
          {shown.label && <span className={styles.visuallyHidden}>{` ${shown.label}`}</span>}
          <span aria-hidden="true">·</span>
          <button ref={buttonRef} type="button" className={styles.undoButton} onClick={() => onRestore(shown)}>{t('trip.undo')}</button>
        </p>
      )}
    </div>
  );
}
