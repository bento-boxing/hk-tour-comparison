'use client';

import { useEffect, useRef, useState } from 'react';
import type { T } from '../lib/i18n';
import { PHONE_MEDIA } from '../lib/breakpoints';
import { localeHref } from '../lib/locale-path';
import { shareLink, sharedHref } from '../lib/share-link';
import { SiteLink } from './SiteLink';
import styles from './ShareButton.module.css';

/** How long ✓ 已複製連結 stays on the button, in ms. */
const COPIED_MS = 4000;

/** The share icon (the owner's drawings): three dots joined by two lines. */
export function ShareIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className}>
      <circle cx="18" cy="5" r="2.6" /><circle cx="6" cy="12" r="2.6" /><circle cx="18" cy="19" r="2.6" />
      <path d="M8.3 10.7 15.7 6.3M8.3 13.3l7.4 4.4" />
    </svg>
  );
}

/**
 * A button that shares a link to these tours (task 82: lib/share-link.ts): the saved page's 分享整個清單 and a shared
 * tour page's 分享. On the phone layout the device's share menu where the browser has one; otherwise the link is
 * copied and the button says ✓ 已複製連結 for a few seconds (announced politely). Where neither works, the link is
 * opened in this tab, so the visitor has it in the address bar. The look is the caller's (`className`).
 */
export function ShareButton({ keys, label, t, className }: { keys: readonly string[]; label: string; t: T; className?: string }) {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const share = async () => {
    const url = new URL(localeHref(t.locale, sharedHref(keys)), window.location.origin).href;
    const phone = typeof window.matchMedia === 'function' && window.matchMedia(PHONE_MEDIA).matches;
    const outcome = await shareLink(url, phone);
    if (outcome === 'copied') {
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), COPIED_MS);
    } else if (outcome === 'failed') {
      linkRef.current?.click();
    }
  };

  return (
    <>
      <button type="button" className={className} onClick={share} data-copied={copied ? '' : undefined}>
        {!copied && <ShareIcon className={styles.icon} />}
        {copied ? t('note.copiedShort') : label}
      </button>
      <span aria-live="polite" className={styles.visuallyHidden}>{copied ? t('note.copied') : ''}</span>
      {/* Where neither sharing nor copying works: the link's own page, opened by script (never shown, never a tab stop). */}
      <SiteLink ref={linkRef} href={localeHref(t.locale, sharedHref(keys))} hidden tabIndex={-1} aria-hidden="true" />
    </>
  );
}
