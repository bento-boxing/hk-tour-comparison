'use client';

import { useSyncExternalStore } from 'react';

// What the trip page carries from one address to the next: on a phone (components/TripPhone) the last removal, which it
// offers to undo, and where focus goes once the next address is shown; from 1024px (components/TripWide) the tour
// just added. Each is made by a press in the browser and lives in memory only (a reload forgets it); the server never
// has any.

/**
 * The last removal: what was removed ('first' or 'last' tour, or 'all' for 清空), the removed tour's name for screen
 * readers (none for 清空), the address it left and the one it went to (lib/chain-href's, without a language).
 */
export interface TripUndo { what: 'first' | 'last' | 'all'; label?: string; from: string; to: string }

/** Where focus goes when the trip or the choosing screen is shown next. */
export type TripFocus = 'first' | 'last' | 'add' | 'undo' | 'rest' | 'pick';

let undo: TripUndo | null = null;
let focus: TripFocus | null = null;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** The removal offered for undoing now. */
export const getTripUndo = () => undo;
const getNoUndo = () => null;

/** Records a removal to offer to undo (replacing any earlier one). */
export function setTripUndo(next: TripUndo | null): void {
  if (next === undo) return;
  undo = next;
  for (const listener of listeners) listener();
}

/** The removal to offer to undo, after hydration. */
export function useTripUndo(): TripUndo | null {
  return useSyncExternalStore(subscribe, getTripUndo, getNoUndo);
}

/** Asks for focus to move to `target` once the next address is shown. */
export function requestTripFocus(target: TripFocus): void {
  focus = target;
}

/** The focus asked for, if it is one of `targets` (once: the caller moves it); otherwise null, and it stays asked for. */
export function takeTripFocus(targets: readonly TripFocus[]): TripFocus | null {
  const target = focus;
  if (target === null || !targets.includes(target)) return null;
  focus = null;
  return target;
}

// Task 85: the visitor's own 加入行程 on the trip page, made by the press just before the page navigates (with
// markTripAction), so that the wide trip shows the tour it added (scrolled into view, its row flashing) once the
// address it leads to is shown; never on a plain load, a reload or Back (memory only, taken once).
let added: string | null = null;

/** Marks the navigation about to happen, to `to` (lib/chain-href's address, without a language), as an added tour. */
export function markTripAdded(to: string): void {
  added = to;
}

/** Whether the visitor's own add led to `here` (lib/chain-href's address). Taken once: any arrival clears the mark. */
export function takeTripAdded(here: string): boolean {
  const was = added;
  added = null;
  return was !== null && was === here;
}
