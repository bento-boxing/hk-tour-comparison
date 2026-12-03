import { it, expect, vi, afterEach } from 'vitest';
import { isSharedLink, parseSharedKeys, shareLink, sharedHref, SHARE_CAP, SHARE_PARAM } from './share-link';
import { parseSavedKeys } from './saved-list';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('a shared link is the saved page with its tours in `tours`, written as they are (readable in a message)', () => {
  expect(SHARE_PARAM).toBe('tours');
  expect(sharedHref(['egl:KIX5'])).toBe('/saved?tours=egl:KIX5');
  expect(sharedHref(['egl:KIX5', 'jetour:THB-2_x'])).toBe('/saved?tours=egl:KIX5,jetour:THB-2_x');
  // Never the visitor's own list's `t`, so the saved page never takes it for theirs.
  expect(parseSavedKeys(Object.fromEntries(new URLSearchParams(sharedHref(['egl:KIX5']).split('?')[1])))).toEqual({ keys: [], dropped: 0 });
});

it(`holds at most ${SHARE_CAP} tours, each once; anything that is not a tour key is never written`, () => {
  const keys = Array.from({ length: SHARE_CAP + 10 }, (_, i) => `egl:T${i}`);
  expect(sharedHref(keys).split('=')[1].split(',')).toEqual(keys.slice(0, SHARE_CAP));
  expect(sharedHref(['egl:A', 'egl:A', '<b>', 'nobody:X', 'jetour:B'])).toBe('/saved?tours=egl:A,jetour:B');
});

it('reads the keys in order, each once, at most SHARE_CAP; anything else is ignored; never throws', () => {
  expect(parseSharedKeys({ tours: 'jetour:THB,egl:KIX5' })).toEqual(['jetour:THB', 'egl:KIX5']);
  expect(parseSharedKeys({ tours: 'egl:KIX5,<script>alert(1)</script>,egl:KIX5,,nobody:X,jetour:THB' })).toEqual(['egl:KIX5', 'jetour:THB']);
  expect(parseSharedKeys({ tours: ['egl:A', 'egl:B'] })).toEqual(['egl:A']);
  expect(parseSharedKeys({ tours: Array.from({ length: 80 }, (_, i) => `egl:T${i}`).join(',') })).toHaveLength(SHARE_CAP);
  expect(parseSharedKeys({})).toEqual([]);
  expect(parseSharedKeys({ tours: '' })).toEqual([]);
});

it('is a shared link whenever `tours` is there, readable or not', () => {
  expect(isSharedLink({ tours: 'egl:KIX5' })).toBe(true);
  expect(isSharedLink({ tours: 'garbage' })).toBe(true);
  expect(isSharedLink({ tours: '' })).toBe(true);
  expect(isSharedLink({ t: 'egl:KIX5' })).toBe(false);
});

it('the device\'s share menu when asked for and there is one; cancelling it is not a failure, and nothing is copied', async () => {
  const share = vi.fn(async () => {});
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, share, clipboard: { writeText } });
  expect(await shareLink('https://example.invalid/saved?tours=egl:A', true)).toBe('shared');
  expect(share).toHaveBeenCalledWith({ url: 'https://example.invalid/saved?tours=egl:A' });
  share.mockRejectedValueOnce(Object.assign(new Error('no'), { name: 'AbortError' }));
  expect(await shareLink('https://example.invalid/x', true)).toBe('cancelled');
  expect(writeText).not.toHaveBeenCalled();
});

it('otherwise (the wide layout, no share menu, or a share menu that fails) the link is copied; neither working is a failure', async () => {
  const share = vi.fn(async () => { throw new Error('not allowed'); });
  const writeText = vi.fn(async () => {});
  vi.stubGlobal('navigator', { ...navigator, share, clipboard: { writeText } });
  expect(await shareLink('https://example.invalid/a', false)).toBe('copied');
  expect(share).not.toHaveBeenCalled();
  expect(await shareLink('https://example.invalid/b', true)).toBe('copied');
  expect(writeText).toHaveBeenLastCalledWith('https://example.invalid/b');
  vi.stubGlobal('navigator', { ...navigator, share: undefined, clipboard: undefined });
  expect(await shareLink('https://example.invalid/c', true)).toBe('failed');
});
