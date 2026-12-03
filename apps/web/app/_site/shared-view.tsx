import type { CSSProperties } from 'react';
import { places, type IsoDate } from '@hktours/core';
import type { OperatorInfo } from '@hktours/db/read';
import { makeT, type Locale, type T } from '../../lib/i18n';
import type { TourRow } from '../../lib/tour-row';
import { departurePrice, regionParts, routeNames } from '../../lib/card-text';
import { chipDay, formatHkDay, formatLength, formatPrice, WEEKDAY_KEYS } from '../../lib/format';
import { operatorTagStyle } from '../../lib/contrast';
import { operatorName, placeName } from '../../lib/place-names';
import { destinationName, destinationPath } from '../../lib/destinations';
import { localeHref } from '../../lib/locale-path';
import type { SharedPageData, SimilarTours } from '../../lib/shared-page-data';
import { SiteLink } from '../../components/SiteLink';
import { PriceWithFrom } from '../../components/PriceWithFrom';
import { MarkTab } from '../../components/TabBar';
import { UpdatedNote } from '../../components/ListFooter';
import { DepartureGrid, SharedListAdd, SharedRows, SharedTourActions } from '../../components/SharedParts';
import { loadShared } from './page-data';
import frame from './site-frame.module.css';
import styles from './shared-view.module.css';

/** The dates shown before 顯示全部: three rows, of two on the phone layout and of four on the wide one. */
export const DATES_PHONE = 6;
export const DATES_WIDE = 12;

/** An operator missing from the operators list: its id as the name, the fallback grey (as Results). */
const unknownOperator = (id: string): OperatorInfo => ({ id: id as OperatorInfo['id'], nameZh: id, nameEn: id, color: '', lastGoodRunAt: null });

/** A tour's label as a save keeps it (TourCard's): '東瀛遊：大阪、京都，5天4夜'. */
export function tourLabel(tour: TourRow, operator: OperatorInfo, t: T): string {
  const route = routeNames(tour.stops, places, t.locale).join(t('dest.listSeparator'));
  return t('save.tour', { operator: operatorName(operator, t.locale), route, length: formatLength(tour.days, tour.nights, t) });
}

/**
 * Character widths (em) in Noto Sans CJK, the CJK font phones carry, measured in this site's bold (700/900) and medium
 * (500) weights: a digit 0.59 / 0.555, '/' 0.39, a space 0.23, ',' 0.33 / 0.28, 'H' 0.76 / 0.73, 'K' 0.69 / 0.65; a CJK
 * character 1. Letters not listed: a lower-case 0.6, a capital 0.76 (English month and weekday names).
 */
const BOLD_EM: Record<string, number> = { ' ': 0.23, ',': 0.33, '.': 0.33, '/': 0.39, '$': 0.59, H: 0.76, K: 0.69 };
const MEDIUM_EM: Record<string, number> = { ' ': 0.23, ',': 0.28, '.': 0.28, '/': 0.39, '$': 0.555, H: 0.73, K: 0.65 };
function textEm(text: string, bold: boolean): number {
  const table = bold ? BOLD_EM : MEDIUM_EM;
  return [...text].reduce((sum, ch) => sum + (ch.codePointAt(0)! >= 0x2e80 ? 1
    : table[ch] ?? (/[0-9]/.test(ch) ? (bold ? 0.59 : 0.555) : /[a-z]/.test(ch) ? 0.6 : 0.76)), 0);
}
/** The date cell's text-size safety margin over the measured widths (fonts differ a little: PingFang, Roboto). */
export const CELL_MARGIN = 1.03;

/**
 * How wide (em of the cell's text) a date cell's words are, on one line: the day in bold and its weekday ('12/19 六'),
 * and the price in bold when it is the cheapest, else medium, with a smaller 起 / from (13/14 of the text) when the date
 * has no price of its own; CELL_MARGIN more. The cell's padding, border and the gap between the two are added by the
 * stylesheet (--dates-pad, in px, per layout). In em, so larger text makes the cells wider and the grid has fewer
 * columns before any cell would wrap; a device whose font is wider still is caught in the browser (components/
 * SharedParts DepartureGrid: one column).
 */
export function cellWidthEm({ day, weekday, price, marker, cheap }: { day: string; weekday: string; price: string; marker?: string; cheap: boolean }): number {
  const date = textEm(day, true) + BOLD_EM[' '] + textEm(weekday, false);
  const amount = textEm(price, cheap) + (marker ? MEDIUM_EM[' '] + textEm(marker, false) * (13 / 14) : 0);
  return Math.ceil((date + amount) * CELL_MARGIN * 100) / 100;
}

/**
 * The page a shared link opens (task 82), in the saved page's address (`/saved?tours=…`: lib/share-link.ts): one tour
 * listed now, that tour's page; several, the shared list; none listed (or nothing readable), a short message and a
 * link to the search. Rendered per request from the cached reads (lib/shared-page-data.ts); noindex, canonical to the
 * saved page (saved-page.tsx). Nothing from the address is drawn but the tours the database lists for valid keys.
 */
export async function SharedView({ locale, query }: { locale: Locale; query: string }) {
  const t = makeT(locale);
  const load = await loadShared(locale, query);
  if (!load.ok) {
    return (
      <div className={`${frame.wrap} ${frame.page}`}>
        <h1 className={styles.listHeading}>{t('shared.listTitle')}</h1>
        <p className={styles.message} role="alert">{t('search.error')}</p>
      </div>
    );
  }
  const { asked, tours, operators, single } = load.data;
  if (tours.length === 0) {
    return (
      <div className={`${frame.wrap} ${frame.page}`}>
        <h1 className={styles.listHeading}>{t(asked.length === 1 ? 'shared.goneTitle' : 'shared.listTitle')}</h1>
        <div className={styles.message}>
          <p className={styles.messageText}>{t(asked.length === 1 ? 'shared.goneOne' : 'shared.noneListed')}</p>
          <SiteLink href={localeHref(locale, '/')} className={styles.messageLink}>{t('nav.search')}</SiteLink>
        </div>
      </div>
    );
  }
  const byId = new Map(operators.map(o => [o.id, o]));
  const operatorOf = (tour: TourRow) => byId.get(tour.operatorId) ?? unknownOperator(tour.operatorId);
  if (single) {
    return <TourPage tour={tours[0]} operator={operatorOf(tours[0])} operators={operators} single={single} today={load.today} now={load.now} t={t} />;
  }
  return (
    <div className={`${frame.wrap} ${frame.page}`}>
      <h1 className={styles.listHeading}>{t('shared.listTitle')}</h1>
      <p className={styles.listCount}>{t('shared.count', { n: tours.length })}</p>
      <SharedListAdd entries={tours.map(tour => ({ key: tour.key, label: tourLabel(tour, operatorOf(tour), t) }))} />
      <SharedRows tours={tours} operators={operators} today={load.today} now={load.now} />
      {asked.length > tours.length && <p className={styles.gone}>{t('saved.goneCount', { n: asked.length - tours.length })}</p>}
      <UpdatedNote operators={operators} t={t} />
    </div>
  );
}

/** A shared tour's page (the owner's drawings Mobile35TourPage, Mobile41DatesClosed and WideTourPage). */
function TourPage({ tour, operator, operators, single, today, now, t }: {
  tour: TourRow; operator: OperatorInfo; operators: OperatorInfo[]; single: NonNullable<SharedPageData['single']>;
  today: IsoDate; now: string; t: T;
}) {
  const operatorText = operatorName(operator, t.locale);
  const { style: tagStyle, dark } = operatorTagStyle(operator.color);
  const region = regionParts(tour.stops, places, t);
  const route = routeNames(tour.stops, places, t.locale);
  const dataDate = formatHkDay(tour.lastUpdated, t);
  const departures = tour.departures.filter(d => d.date > today);

  // The cheapest of the dates' own prices, green wherever it falls; a date without a price of its own shows the
  // tour's lowest price marked 起 (from), never green, and the line under the grid says what that means.
  const own = departures.flatMap(d => (d.priceHkd === null ? [] : [d.priceHkd]));
  const cheapest = own.length > 0 ? Math.min(...own) : null;
  const unpriced = departures.some(d => d.priceHkd === null);
  // A date as the owner's drawing writes it in a cell: '12/19 六' (English '19 Dec Sat'), the weekday without brackets.
  const marker = t('card.priceFrom', { price: '' }).trim();
  const cells = departures.map(d => {
    const { day } = chipDay(d.date, t);
    const weekday = t(WEEKDAY_KEYS[new Date(`${d.date}T00:00:00Z`).getUTCDay()]);
    const { hkd, from } = departurePrice(d, tour.fallbackPriceHkd);
    return { date: d.date, day, weekday, price: formatPrice(hkd), from, cheap: !from && hkd === cheapest };
  });
  const cellMin = Math.max(0, ...cells.map(c => cellWidthEm({ ...c, marker: c.from ? marker : undefined })));

  return (
    <div className={`${frame.wrap} ${frame.page}`}>
      <MarkTab tab="search" />
      {single.home && (
        <SiteLink href={localeHref(t.locale, destinationPath(single.home))} className={styles.back}>
          <span aria-hidden="true">{'‹\u00a0'}</span>{t('dest.heading', { place: destinationName(single.home, places, t) })}
        </SiteLink>
      )}
      <section className={styles.panel} aria-labelledby="shared-tour">
        <div className={styles.about}>
          <p className={styles.facts}>
            <span className={dark ? `${styles.tag} ${styles.tagDark}` : styles.tag} style={tagStyle}>{operatorText}</span>
            <span className={styles.days}>{formatLength(tour.days, null, t)}</span>
            <span className={styles.region}>
              {region.names.join(' · ')}{region.more > 0 ? ` ${t('card.moreRegions', { n: region.more })}` : ''}
            </span>
          </p>
          <h1 id="shared-tour" className={styles.route}>
            {route.map((name, i) => (
              <span key={i}>{i > 0 && <span className={styles.arrow}>{' → '}</span>}<span className={styles.stop}>{name}</span></span>
            ))}
          </h1>
        </div>
        <div className={styles.side}>
          <p className={styles.price}><PriceWithFrom price={formatPrice(tour.fromPriceHkd)} t={t} fromClassName={styles.from} /></p>
          <SharedTourActions tourKey={tour.key} url={tour.url} operator={operatorText} label={tourLabel(tour, operator, t)} />
        </div>
      </section>

      <section className={`${styles.section} ${styles.datesSection}`} aria-labelledby="shared-dates">
        <div className={styles.sectionHead}>
          <h2 id="shared-dates" className={styles.sectionTitle}>{t('shared.dates')}</h2>
          <span className={styles.key}>{t(cheapest === null ? 'shared.datesCount' : 'shared.datesKey', { n: cells.length })}</span>
        </div>
        <DepartureGrid
          tourKey={tour.key}
          count={cells.length}
          more={cells.length > DATES_PHONE ? (
            <summary className={styles.moreBox}>
              <span className={styles.moreClosed}>{t('shared.datesMore', { n: cells.length })}</span>
              <span className={styles.moreOpenPhone}>{t('shared.datesLess', { k: DATES_PHONE })}</span>
              <span className={styles.moreOpenWide}>{t('shared.datesLess', { k: DATES_WIDE })}</span>
            </summary>
          ) : null}
        >
          <ul className={styles.grid} style={{ '--dates-cell': `${cellMin}em` } as CSSProperties} aria-labelledby="shared-dates">
            {cells.map((c, i) => (
              <li
                key={c.date} data-cell="" className={styles.cell}
                data-later={i >= DATES_WIDE ? 'wide' : i >= DATES_PHONE ? 'phone' : undefined}
                data-unpriced={c.from ? '' : undefined}
              >
                <span className={styles.day}>{c.day} <span className={styles.weekday}>{c.weekday}</span></span>
                {' '}
                <span className={c.cheap ? `${styles.cellPrice} ${styles.cheap}` : c.from ? `${styles.cellPrice} ${styles.unpriced}` : styles.cellPrice}>
                  {c.from ? <PriceWithFrom price={c.price} t={t} fromClassName={styles.from} /> : c.price}
                </span>
              </li>
            ))}
          </ul>
        </DepartureGrid>
        {/*
          Task 82b: at most two short lines. What 起 means, only while a date marked so is in sight (CSS: shown or opened);
          then the data's date and that this is not the operator's site (the operator pages keep their longer sentence).
        */}
        {unpriced && <p className={`${styles.small} ${styles.fromNote}`}>{t('shared.fromNote')}</p>}
        <p className={styles.small}>
          {dataDate ? t('shared.dataShort', { date: dataDate, operator: operatorText }) : t('shared.notOfficialShort', { operator: operatorText })}
        </p>
      </section>

      <Similar similar={single.similar} operators={operators} today={today} now={now} t={t} />
    </div>
  );
}

/** 類似的旅行團: the rule in the heading's key, the site's ordinary rows, then the box to their destination's page. */
function Similar({ similar, operators, today, now, t }: { similar: SimilarTours | null; operators: OperatorInfo[]; today: IsoDate; now: string; t: T }) {
  if (similar === null) return null;
  const { step } = similar;
  const nameOf = (countryId: string, regionId: string | null) => {
    const place = regionId === null ? places.country(countryId) : places.region(regionId);
    return place ? placeName(place, t.locale) : null;
  };
  const where = step.allCountryIds
    ? step.allCountryIds.flatMap(id => nameOf(id, null) ?? []).join(t('dest.listSeparator'))
    : nameOf(step.destination.countryId, step.destination.regionId) ?? '';
  const boxPlace = nameOf(step.destination.countryId, step.destination.regionId) ?? '';
  return (
    <section className={styles.section} aria-labelledby="shared-similar">
      <div className={styles.sectionHead}>
        <h2 id="shared-similar" className={styles.sectionTitle}>{t('shared.similar')}</h2>
        <span className={styles.key}>{t('shared.similarKey', { place: where, min: step.minDays, max: step.maxDays })}</span>
      </div>
      {similar.tours.length > 0
        ? <SharedRows tours={similar.tours} operators={operators} today={today} now={now} />
        : <p className={styles.small}>{t('shared.similarNone')}</p>}
      {similar.listed > 0 && (
        <SiteLink href={localeHref(t.locale, destinationPath(step.destination))} className={styles.allBox}>
          {t('shared.allOf', { n: similar.listed, place: boxPlace })}
        </SiteLink>
      )}
    </section>
  );
}
