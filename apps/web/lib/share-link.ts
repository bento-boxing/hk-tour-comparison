import { isTourKey } from './saved-list';
import { first, type RawParams } from './raw-params';

// A shared link (task 82): tours someone sends to someone else, or to their own other device. It is the saved page's
// address with the tours in `tours` ('/saved?tours=egl:KIX5,jetour:THB', in each language under its prefix), apart
// from the saved page's own `t` (lib/saved-list.ts): `t` is how this browser's own list reaches the server and is kept
// in step with it, while a shared link is never compared with the visitor's list or replaced by it, and never changes
// it unless the visitor asks. One tour opens that tour's page, several the shared list (app/_site/shared-view.tsx).
// The query string keeps crawlers away (robots.txt: `/*?`); the page is noindex and canonical to the saved page.

/** The query parameter holding a shared link's tours. */
export const SHARE_PARAM = 'tours';
/** At most this many tours go into one shared link, and at most this many are read from one. */
export const SHARE_CAP = 50;

/**
 * The shared link's address for these keys, without a language (the caller adds it with localeHref): the first
 * SHARE_CAP valid keys, each once, in their order. A key is `<operator>:<code>` with a code of letters, digits, `_` and
 * `-` only (isTourKey), so the address is written as it is ('?tours=egl:KIX5,jetour:THB'), readable in a message.
 */
export function sharedHref(keys: readonly string[]): string {
  const kept = [...new Set(keys.filter(isTourKey))].slice(0, SHARE_CAP);
  return `/saved?${SHARE_PARAM}=${kept.join(',')}`;
}

/** Whether the address is a shared link at all (it has `tours`, readable or not). */
export function isSharedLink(raw: RawParams): boolean {
  return first(raw, SHARE_PARAM) !== undefined;
}

/**
 * The tour keys a shared link holds, in its order: each a valid key, each once, at most SHARE_CAP; anything else is
 * ignored. Only the first `tours` counts. Never throws.
 */
export function parseSharedKeys(raw: RawParams): string[] {
  const text = first(raw, SHARE_PARAM);
  if (text === undefined || text === '') return [];
  const keys: string[] = [];
  for (const part of text.split(',').slice(0, SHARE_CAP * 2)) {
    if (keys.length === SHARE_CAP) break;
    if (isTourKey(part) && !keys.includes(part)) keys.push(part);
  }
  return keys;
}

/** What became of a share: the device's share menu took it, the link was copied, the visitor cancelled, or neither worked. */
export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';

/**
 * Shares an absolute link: through the device's share menu when `useShareMenu` (the phone layout) and the browser has
 * one (navigator.share), otherwise by copying it (navigator.clipboard). A share menu that fails for any reason but the
 * visitor's own cancelling falls back to copying. 'failed' when neither works: the caller then opens the link itself,
 * so the visitor has it in the address bar. Nothing is recorded or sent anywhere by the site.
 */
export async function shareLink(url: string, useShareMenu: boolean): Promise<ShareOutcome> {
  if (useShareMenu && typeof navigator.share === 'function') {
    try {
      await navigator.share({ url });
      return 'shared';
    } catch (err) {
      if ((err as { name?: unknown } | null)?.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}
