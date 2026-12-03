// The note after saving a tour (task 82: ★ 已收藏 · 分享這個團), as one store for the whole page: there is only ever one
// note. A save (components/SaveButton) announces itself here; the button that saved draws the note (SaveNote) while
// it is the note's owner, the bottom bar and the header's 已收藏 read it for their brief emphasis, and the bar stays
// shown while a note is up. Browser-only state: nothing is stored or sent anywhere.

export interface Note {
  /** Counts the saves since the page loaded: a newer save is a new note (its content replaced, its time restarted). */
  seq: number;
  /** The saved tour's key. */
  key: string;
  /** Which save button drew it (useId of that button), so only that one draws it. */
  owner: string;
  /** True when it replaced a note that was still up (it then appears without sliding in again). */
  replaced: boolean;
  /** Its link was copied: the note then says ✓ 已複製連結. */
  copied: boolean;
}

let note: Note | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };

/** A tour was saved by the button `owner`: the note shows for it, replacing any note still up. */
export function announceSaved(key: string, owner: string): void {
  seq += 1;
  note = { seq, key, owner, replaced: note !== null, copied: false };
  notify();
}

/** The note `of` (a seq) copied its link. */
export function markCopied(of: number): void {
  if (note?.seq !== of || note.copied) return;
  note = { ...note, copied: true };
  notify();
}

/** Takes the note away: the one numbered `of` only, or whichever is up when none is given. */
export function dismissNote(of?: number): void {
  if (note === null || (of !== undefined && note.seq !== of)) return;
  note = null;
  notify();
}

/** The note up now, if any. */
export function getNote(): Note | null {
  return note;
}

/** How many saves have been announced (the emphasis on 已收藏 runs again for each; 0 before the first). */
export function getSaveCount(): number {
  return seq;
}

/** The height of the language notice fixed over the window's top (Simplified Chinese and English pages), in px; 0 without. */
export function noticeHeight(): number {
  return document.querySelector<HTMLElement>('[data-notice-spacer]')?.offsetHeight ?? 0;
}

/**
 * Whether the header has scrolled away (more than half of it above the window's top, under the notice if any): a save
 * then brings it down over the page with the note (NavBar), and the note goes under it there (SaveNote). Both read
 * this before either has moved anything, so they agree.
 */
export function headerAway(header: HTMLElement): boolean {
  if (header.hasAttribute('data-revealed')) return true;
  const { top, bottom } = header.getBoundingClientRect();
  return bottom - noticeHeight() < (bottom - top) / 2;
}

/** The server knows of no note. */
export const getNoNote = (): null => null;
export const getNoSaveCount = (): number => 0;

export function subscribeNote(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Tests only: no note, no saves. */
export function resetNote(): void {
  note = null;
  seq = 0;
  notify();
}
