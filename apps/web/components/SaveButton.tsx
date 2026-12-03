'use client';

import { useId, useState, useSyncExternalStore } from 'react';
import type { T } from '../lib/i18n';
import { getNoSavedTours, getSavedTours, saveTour, subscribeSaved, unsaveTour } from '../lib/saved-tours';
import { announceSaved, dismissNote, getNoNote, getNote, subscribeNote } from '../lib/save-note';
import { SaveNote } from './SaveNote';
import styles from './SaveNote.module.css';

/** The star (the owner's drawing, RowsB13): an outline, filled once the tour is saved (CSS: --saved-star). */
const STAR = 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8Z';

/**
 * 收藏 / 已收藏 (Save / Saved): a toggle that keeps the tour in this browser's list (lib/saved-tours), with `tour` as
 * its label there, or takes it out. A star and a word, never the star alone. Its accessible name is the same in both
 * states and says which tour (收藏「東瀛遊：大阪、京都，5日4夜」); aria-pressed carries the state. It never navigates and
 * is drawn above the stretched row link, so a press on it never opens the operator's page. The server renders it
 * unpressed (it cannot know); after hydration it shows what this browser holds.
 * Where the browser keeps nothing at all (site data blocked) it is not shown: the saved page says why. Where a change
 * cannot be written (storage full), the press changes nothing and the button says so in the same box (空間已滿, no
 * star), with a status line for screen readers saying why; the next press tries again.
 *
 * A save (never an un-save, nor a failed one) brings up the note (task 82: SaveNote), drawn by this button right
 * after itself in the page's order, so a keyboard's next Tab reaches its 分享這個團; the status line says 已收藏 for
 * screen readers. Un-saving takes the note away if it is this tour's.
 * The look is the caller's (`className`, `starClassName`): a row's (TourCard) or the shared tour page's.
 */
export function SaveButton({ tourKey, tour, t, className, starClassName, hiddenClassName = styles.visuallyHidden }: {
  tourKey: string; tour: string; t: T; className?: string; starClassName?: string;
  /** The status line's class: out of the layout, read by screen readers only. */
  hiddenClassName?: string;
}) {
  const owner = useId();
  const saved = useSyncExternalStore(subscribeSaved, getSavedTours, getNoSavedTours);
  const note = useSyncExternalStore(subscribeNote, getNote, getNoNote);
  const [failed, setFailed] = useState(false);
  if (saved?.available === false) return null;
  const pressed = saved?.tours.some(s => s.key === tourKey) ?? false;
  const press = () => {
    if (pressed) {
      const ok = unsaveTour(tourKey);
      setFailed(!ok);
      if (ok && note?.key === tourKey) dismissNote(note.seq);
      return;
    }
    const ok = saveTour(tourKey, { label: tour });
    setFailed(!ok);
    if (ok) announceSaved(tourKey, owner);
  };
  const mine = note !== null && note.owner === owner && pressed;
  const status = failed ? t('save.failedLong') : mine ? t(note.copied ? 'note.copied' : 'note.saved') : '';
  return (
    <>
      <button
        type="button"
        className={className}
        aria-pressed={pressed}
        aria-label={t('save.name', { tour })}
        title={failed ? t('save.failedLong') : undefined}
        data-failed={failed ? '' : undefined}
        onClick={press}
      >
        {!failed && <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={starClassName}><path d={STAR} /></svg>}
        {t(failed ? 'save.failed' : pressed ? 'save.saved' : 'save.save')}
      </button>
      {/* Out of the layout (absolute): announces a failed change or the note, takes no column of the pair. */}
      <span aria-live="polite" className={hiddenClassName}>{status}</span>
      {mine && <SaveNote note={note} t={t} />}
    </>
  );
}
