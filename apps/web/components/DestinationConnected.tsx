'use client';

import { useRouter } from 'next/navigation';
import { places, type Destination } from '@hktours/core';
import { useT } from '../lib/i18n-client';
import { localeHref } from '../lib/locale-path';
import { withFilters, type SearchState } from '../lib/search-params';
import { useSearchHref } from '../lib/search-address';
import type { ScreenData } from '../lib/search-screen';
import { TOURS_PATH } from '../lib/destinations';
import { DestinationScreen } from './DestinationScreen';

// Server pages cannot pass functions (t, onSelect) to client components, so this wrapper takes the page's search
// state (validated on the server) and records a choice in the address instead.

/**
 * Goes to the chosen destination's page ('/tours/<id>'), or to the search page ('/') when cleared, in the page's
 * language, with the other filters and the sort kept and back on page 1 (searchHref). On an operator's page the
 * choice is a filter of that page instead: it stays there, with the destination in the query (lib/search-address.tsx).
 */
function useSelectDestinationInAddress(state: SearchState): (dest: Destination | null) => void {
  const router = useRouter();
  const { locale } = useT();
  const hrefFor = useSearchHref();
  return dest => router.push(localeHref(locale, hrefFor(withFilters(state, { destination: dest ?? undefined }))));
}

/**
 * The band's destination search box (task 73; at both widths since task 83: the full-screen search on phones, a panel
 * under the box on wide screens): it keeps its placeholder (the band's chosen box, the phones' chips and the filter
 * bar's pill show and clear the destination). Without JavaScript it is a link to the destinations directory.
 */
export function DestinationScreenConnected({ state, screen, placeholder }: { state: SearchState; screen?: ScreenData; placeholder: string }) {
  const t = useT();
  const onSelect = useSelectDestinationInAddress(state);
  return (
    <DestinationScreen
      places={places} t={t} value={state.filters.destination ?? null} onSelect={onSelect} screen={screen}
      placeholder={placeholder} fallbackHref={localeHref(t.locale, TOURS_PATH)}
    />
  );
}
