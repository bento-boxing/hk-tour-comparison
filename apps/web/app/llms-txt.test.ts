// @vitest-environment node
import { it, expect } from 'vitest';
import { dynamic, GET } from './llms.txt/route';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import robots from './robots';

// Task 84: /llms.txt. The tests run with SITE_URL https://example.invalid and CONTACT_EMAIL bot@example.invalid.

const text = async () => (await GET()).text();

it('is a static route served as UTF-8 text', async () => {
  expect(dynamic).toBe('force-static');
  expect(GET().headers.get('content-type')).toBe('text/plain; charset=utf-8');
});

it('follows the llms.txt convention: an H1 with the site\'s name, a blockquote summary, then sections of links', async () => {
  const lines = (await text()).split('\n');
  expect(lines[0]).toBe('# 跟邊團');
  expect(lines[2]).toMatch(/^> 跟邊團 is a personal, non-commercial website/);
  expect(lines.filter(l => l.startsWith('## '))).toEqual([
    '## What the pages show', '## Freshness, and quoting a price', '## Main pages', '## Languages', '## Crawling', '## Contact',
  ]);
});

it('every link is absolute on SITE_URL and none carries a query string', async () => {
  const links = [...(await text()).matchAll(/\]\(([^)]+)\)/g)].map(m => m[1]);
  expect(links).toEqual([
    'https://example.invalid/en', 'https://example.invalid/en/tours', 'https://example.invalid/en/operators',
    'https://example.invalid/en/seasons/christmas', 'https://example.invalid/en/seasons/lunar-new-year', 'https://example.invalid/en/seasons/easter',
    'https://example.invalid/en/about',
    'https://example.invalid', 'https://example.invalid/zh-hans', 'https://example.invalid/en',
    'https://example.invalid/sitemap.xml',
  ]);
  for (const link of links) expect(link).not.toContain('?');
});

it('says what the site is and is not, how fresh it is, how to quote it, and whom to write to', async () => {
  const body = await text();
  for (const fact of [
    'no adverts, takes no commission', 'sells nothing', 'not', 'affiliated with any tour operator', "operator's own website",
    'updated every second night', 'takes precedence on prices, dates and availability', 'link the operator\'s page for booking',
    'not for crawling (robots.txt)', 'bot@example.invalid',
  ]) expect(body).toContain(fact);
  expect(body).not.toMatch(/made by an individual/i);
});

it('lists no tour, price or operator, and never says an operator agreed to anything', async () => {
  const body = await text();
  expect(body).not.toMatch(/HK\$|\d{3,}/);
  expect(body).not.toMatch(/egl|east ?land|jetour|bigline|charming|yummy|sunflower|taste|東瀛遊|捷旅|永安|新華/i);
  expect(body).not.toMatch(/\b(approv|agree|endors|partner|consent|permission)/i);
});

it('is in nothing else: not in the sitemap, and robots.txt needs no line for it', () => {
  expect(readFileSync(join(__dirname, 'sitemap.ts'), 'utf8')).not.toContain('llms');
  const { rules } = robots();
  const disallow = Array.isArray(rules) ? [] : [rules.disallow ?? []].flat();
  // Only query strings and the per-request copies are disallowed: /llms.txt is readable as it is.
  expect(disallow.every(rule => rule === '/*?' || /^(\/[a-z-]+)?\/q$/.test(rule))).toBe(true);
});
