'use client';

import { usePathname } from 'next/navigation';
import { useT } from '../lib/i18n-client';
import { splitLocalePath } from '../lib/locale-path';
import { NavBar, type NavPage } from './NavBar';
import { useMarkedTab } from './TabBar';

/**
 * The page a path shows, whatever its language ('/en/chain' is the chaining page). A destination's page
 * ('/tours/japan') is the search page with the destination chosen, so 搜尋旅行團 is current there; the index
 * ('/tours') has no link in the header, so none is current there.
 */
export function pageFor(pathname: string): NavPage | undefined {
  const { path } = splitLocalePath(pathname);
  if (path === '/' || path.startsWith('/tours/')) return 'search';
  if (path === '/chain' || path.startsWith('/chain/')) return 'chain';
  if (path === '/saved') return 'saved';
  return undefined;
}

/** The nav bar for the root layout, which cannot know the current path on the server. */
export function SiteNav() {
  // A page that marks another tab than its address's (MarkTab: a shared tour's page) marks the same link here.
  const marked = useMarkedTab();
  const fromPath = pageFor(usePathname());
  return <NavBar current={marked ?? fromPath} t={useT()} />;
}
