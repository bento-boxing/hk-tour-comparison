import type { Metadata } from 'next';
import { makeT, type Locale } from '../../lib/i18n';
import { pageMetadata } from '../../lib/site-metadata';
import { SavedConnected } from '../../components/SavedConnected';
import { isSharedLink } from '../../lib/share-link';
import { operatorName } from '../../lib/place-names';
import { loadSaved, loadShared, queryOf, type SearchParams } from './page-data';
import { SharedView, tourLabel } from './shared-view';
import frame from './site-frame.module.css';
import styles from './saved-page.module.css';

/**
 * Titled 已收藏的旅行團 (the layout's pattern adds the site name), and always noindex: the list is the visitor's own
 * (or a link's), not a page for search engines; it is not in the sitemap either.
 * A shared link (`tours`, task 82: shared-view.tsx) is titled by what it opens, for the preview a message app shows:
 * one tour listed, its label as a save keeps it ('東瀛遊：大阪、京都，5天4夜': operator, places, length; never the tour's
 * own name); one tour no longer listed, 這個旅行團已不再列出 (as its heading says); otherwise 分享給你的清單. Canonical to the saved page and noindex all the same.
 */
export async function savedPageMetadata(locale: Locale, searchParams?: Promise<SearchParams>): Promise<Metadata> {
  const t = makeT(locale);
  const params = searchParams ? await searchParams : {};
  if (!isSharedLink(params)) return pageMetadata(t, '/saved', { title: t('saved.title'), noindex: true });
  const load = await loadShared(locale, queryOf(params));
  const one = load.ok && load.data.single ? load.data.tours[0] : undefined;
  const operator = one && load.ok ? load.data.operators.find(o => o.id === one.operatorId) : undefined;
  const gone = load.ok && load.data.asked.length === 1 && load.data.tours.length === 0;
  const title = one && operator ? tourLabel(one, operator, t) : t(gone ? 'shared.goneTitle' : 'shared.listTitle');
  return pageMetadata(t, '/saved', { title, noindex: true });
}

/**
 * The saved page in `locale` (app/(zh-hant)/saved/page.tsx, app/zh-hans/saved/page.tsx, app/en/saved/page.tsx): the
 * tours this browser saved, as the same rows as the search page. The browser keeps the list (lib/saved-tours.ts) and
 * puts it in the address (`t`: lib/saved-list.ts), which is how this server page learns which tours to read (the
 * cached getToursByKeys; nothing about the visitor is stored here). What the browser holds is compared with the
 * address after hydration (SavedConnected). Rendered per request; a result shown is at most an hour old.
 */
export async function SavedPage({ locale, searchParams }: { locale: Locale; searchParams: Promise<SearchParams> }) {
  const t = makeT(locale);
  const params = await searchParams;
  // A shared link (`tours`): the tour or the list it holds, never the visitor's own list (task 82).
  if (isSharedLink(params)) return SharedView({ locale, query: queryOf(params) });
  const load = await loadSaved(queryOf(params));
  return (
    <div className={`${frame.wrap} ${frame.page}`}>
      <h1 className={styles.heading}>{t('saved.title')}</h1>
      <p className={styles.intro}>{t('saved.intro')}</p>
      {load.ok ? (
        <SavedConnected {...load.data} today={load.today} now={load.now} />
      ) : (
        // Missing DATABASE_URL or an unreachable database: the visitor gets a short message, the log gets the cause.
        <p className={styles.error} role="alert">{t('search.error')}</p>
      )}
    </div>
  );
}
