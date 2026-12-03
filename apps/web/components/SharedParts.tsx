'use client';

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { places, type IsoDate } from '@hktours/core';
import type { OperatorInfo } from '@hktours/db/read';
import type { TourRow } from '../lib/tour-row';
import { useT } from '../lib/i18n-client';
import { localeHref } from '../lib/locale-path';
import { chainStartHref } from '../lib/chain-href';
import { markTripAction } from '../lib/remembered-trip';
import { useOperatorLinkTarget } from '../lib/link-target';
import { getNoOpenedTours, getOpenedTours, recordOpened, subscribeOpened } from '../lib/opened-tours';
import { getNoSavedTours, getSavedTours, saveTours, subscribeSaved } from '../lib/saved-tours';
import { SAVED_CAP } from '../lib/saved-list';
import { useRouteDisclosure } from '../lib/open-routes';
import { Results } from './Results';
import { SaveButton } from './SaveButton';
import { ShareButton } from './ShareButton';
import styles from '../app/_site/shared-view.module.css';

// The browser's parts of the pages a shared link opens (task 82: app/_site/shared-view.tsx draws the rest).

/** Only an absolute https address becomes a link (as TourCard's). */
const LINKABLE_URL = /^https:\/\//i;

/**
 * A shared tour page's three buttons (the owner's drawings Mobile35TourPage and WideTourPage): the gold
 * 去{operator}網站報名 ↗, the operator's page for this tour (in this tab on the phone layout, a new tab on the wide one:
 * lib/link-target; opening it marks the tour as opened in this tab, and it then reads 再看{operator}網站 ↗), and under
 * it ☆ 收藏 and 分享 side by side. No gold button for an address that is not https.
 */
export function SharedTourActions({ tourKey, url, operator, label }: { tourKey: string; url: string; operator: string; label: string }) {
  const t = useT();
  const target = useOperatorLinkTarget();
  const opened = useSyncExternalStore(subscribeOpened, getOpenedTours, getNoOpenedTours).includes(tourKey);
  return (
    <div className={styles.actions}>
      {LINKABLE_URL.test(url) && (
        <a
          href={url} target={target} rel="noopener noreferrer" className={styles.go} data-opened={opened ? '' : undefined}
          onClick={e => { if (e.button <= 1) recordOpened(tourKey); }}
          onAuxClick={e => { if (e.button === 1) recordOpened(tourKey); }}
        >
          {t(opened ? 'shared.goAgain' : 'shared.goTo', { operator })}
        </a>
      )}
      <div className={styles.pair}>
        <SaveButton tourKey={tourKey} tour={label} t={t} className={styles.button} starClassName={styles.star} />
        <ShareButton keys={[tourKey]} label={t('share.share')} t={t} className={styles.button} />
      </div>
    </div>
  );
}

/**
 * The shared list's gold ＋ 全部加入我的收藏: adds every listed tour of the link to this browser's saved tours, removing
 * none (lib/saved-tours saveTours), then says so in its place (announced). Not shown where the browser keeps nothing.
 */
export function SharedListAdd({ entries }: { entries: { key: string; label: string }[] }) {
  const t = useT();
  const saved = useSyncExternalStore(subscribeSaved, getSavedTours, getNoSavedTours);
  const [result, setResult] = useState<{ added: number; left: number } | 'failed' | null>(null);
  if (saved?.available === false) return null;
  const all = saved !== null && entries.every(e => saved.tours.some(s => s.key === e.key));
  const message = result === 'failed' ? t('save.failedLong')
    : result && result.left > 0 ? t('shared.addedSome', { added: result.added, left: result.left, cap: SAVED_CAP })
      : result || all ? t('shared.addedAll') : '';
  return (
    <div className={styles.addAll}>
      {result === null && !all ? (
        <button type="button" className={styles.addButton} onClick={() => setResult(saveTours(entries) ?? 'failed')}>
          {t('shared.addAll')}
        </button>
      ) : null}
      <p aria-live="polite" className={result === null && !all ? styles.visuallyHidden : styles.added}>{message}</p>
    </div>
  );
}

/** Tours as the site's ordinary rows (Results), with 加入行程 starting a trip, as on the saved page. */
export function SharedRows({ tours, operators, today, now }: { tours: TourRow[]; operators: OperatorInfo[]; today: IsoDate; now?: string }) {
  const t = useT();
  const router = useRouter();
  return (
    <Results
      tours={tours} total={tours.length} operators={operators} places={places} today={today} now={now} t={t}
      onAdd={(tour, departure) => { markTripAction(); router.push(localeHref(t.locale, chainStartHref(tour.key, departure))); }}
    />
  );
}

/**
 * A shared tour page's 出發日期 (the owner's drawings Mobile41DatesClosed and Mobile42DatesOpen): the grid of every
 * date still to come (`children`, drawn by the server), its first three rows shown (6 dates on the phone layout, 12 on
 * the wide one: CSS), and, when there are more, a box that shows the rest in place and hides them again. A native
 * disclosure: without JavaScript it works the same (CSS shows the rest while it is open); with it, the choice comes
 * back on returning to the page with Back (lib/open-routes, this tab only).
 * A cell never wraps: each is one line, and the grid has fewer columns where its cells' widths (estimated by the
 * server, `--dates-cell`) do not fit. Should a cell still not fit (a font wider than the estimate's), the grid here
 * first tightens its cells (data-compact: narrower sides and gap, a smaller weekday), and only if that is not enough
 * drops to one column; a wider window later starts again from the full cells.
 */
export function DepartureGrid({ tourKey, count, children, more }: { tourKey: string; count: number; children: ReactNode; more: ReactNode }) {
  const disclosure = useRouteDisclosure(`dates:${tourKey}`);
  const gridRef = useRef<HTMLDivElement>(null);
  // 0: as drawn; 1: tightened; 2: one column. `at`: the grid's width when it first had to give way.
  const [fit, setFit] = useState<{ level: 0 | 1 | 2; at: number }>({ level: 0, at: 0 });
  const [measure, setMeasure] = useState(0);
  useEffect(() => {
    const grid = gridRef.current;
    if (!grid || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setMeasure(n => n + 1));
    observer.observe(grid);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || measure === 0) return;
    const width = grid.clientWidth;
    if (fit.level > 0 && width > fit.at) { setFit({ level: 0, at: 0 }); return; }
    const cells = [...grid.querySelectorAll<HTMLElement>('[data-cell]')].filter(c => c.getClientRects().length > 0);
    const over = cells.some(c => c.scrollWidth > c.clientWidth + 1);
    if (over && fit.level < 2) setFit({ level: fit.level === 0 ? 1 : 2, at: fit.level === 0 ? width : fit.at });
  }, [measure, fit]);
  return (
    <div className={styles.datesBlock} data-count={count}>
      <div
        ref={gridRef} className={styles.dates}
        data-compact={fit.level >= 1 ? '' : undefined} data-one-column={fit.level === 2 ? '' : undefined}
      >
        {children}
      </div>
      {more !== null && (
        <details ref={disclosure.ref} onToggle={disclosure.onToggle} className={styles.more} data-wide={count > 12 ? '' : undefined}>
          {more}
        </details>
      )}
    </div>
  );
}
