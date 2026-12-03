import { it, expect, vi, afterEach } from 'vitest';
import { act, render } from '@testing-library/react';
import { DepartureGrid } from './SharedParts';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/**
 * A shared tour's date grid where the cells' words are `need` px wide: each cell is 150px, less its sides (14px drawn,
 * 8px tightened); in one column, 300px.
 */
function renderGrid(need: number) {
  let notify = () => {};
  vi.stubGlobal('ResizeObserver', class { constructor(cb: () => void) { notify = cb; } observe() {} disconnect() {} });
  const { container } = render(
    <DepartureGrid tourKey="egl:A" count={2} more={null}>
      <ul>{[0, 1].map(i => <li key={i} data-cell="">12/19 六 HK$7,999</li>)}</ul>
    </DepartureGrid>,
  );
  const dates = container.querySelector('[data-cell]')!.closest('ul')!.parentElement!;
  Object.defineProperty(dates, 'clientWidth', { get: () => 306, configurable: true });
  for (const cell of container.querySelectorAll<HTMLElement>('[data-cell]')) {
    vi.spyOn(cell, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    const box = () => (dates.hasAttribute('data-one-column') ? 300 : 150) - (dates.hasAttribute('data-compact') ? 8 : 14);
    Object.defineProperty(cell, 'clientWidth', { get: box, configurable: true });
    Object.defineProperty(cell, 'scrollWidth', { get: () => Math.max(box(), need), configurable: true });
  }
  act(() => notify());
  return dates;
}

it('task 82b: cells that fit stay as drawn, two to a row', () => {
  const dates = renderGrid(130);
  expect(dates).not.toHaveAttribute('data-compact');
  expect(dates).not.toHaveAttribute('data-one-column');
});

it('task 82b: a font a little wider than the estimate: the cells tighten and two columns hold', () => {
  const dates = renderGrid(140);
  expect(dates).toHaveAttribute('data-compact');
  expect(dates).not.toHaveAttribute('data-one-column');
});

it('task 82b: only when tightening is not enough does the grid drop to one column; no cell ever overflows', () => {
  const dates = renderGrid(160);
  expect(dates).toHaveAttribute('data-one-column');
});
