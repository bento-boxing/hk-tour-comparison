import { LOCALES, makeT } from './i18n';
import { localeHref, siteUrl } from './locale-path';
import { TOURS_PATH } from './destinations';
import { OPERATORS_PATH } from './operators';
import { SEASON_IDS, SEASON_NAME_KEYS, seasonPath } from './seasons';
import { siteIdentity } from './site-identity';

// /llms.txt (task 84, the llms.txt convention: Markdown, an H1 with the site's name, a short blockquote, then sections
// of links with one-line notes): what the site is, what its pages hold, how fresh they are and how to quote them, and
// its main addresses, for search engines and AI assistants to read. Every statement is one the about page already
// makes. Never a tour, a price or an operator's own text, and nothing that says or implies an operator agreed to be
// listed. Links are absolute, on SITE_URL, and never carry a query string (robots.txt keeps crawlers off those).

const NAMES: Record<(typeof LOCALES)[number], string> = { 'zh-Hant': 'Traditional Chinese (the default)', 'zh-Hans': 'Simplified Chinese', en: 'English' };

/** The text of /llms.txt, from the site's identity (SITE_URL, CONTACT_EMAIL). */
export function llmsTxt(): string {
  const { contactEmail } = siteIdentity();
  const en = makeT('en');
  const zh = makeT('zh-Hant');
  const page = (path: string) => siteUrl(localeHref('en', path));
  const seasons = SEASON_IDS.map(id => {
    const key = SEASON_NAME_KEYS[id].name;
    return `- [${en(key)} group tours (${zh(key)})](${page(seasonPath(id))}): tours departing in the current or next ${en(key)} holiday, with how many are listed.`;
  });
  return [
    `# ${zh('site.name')}`,
    '',
    '> 跟邊團 is a personal, non-commercial website that compares group tours from several Hong Kong tour operators',
    '> (旅行團) in one place, by departure date, length, destination and price. It has no adverts, takes no commission',
    "> and sells nothing: every booking is made on the operator's own website, through a link. The site is not",
    '> affiliated with any tour operator.',
    '',
    '## What the pages show',
    '',
    "- Facts only, for each tour: the operator's name, the tour's length in days, the places it visits, where it starts and ends, its departure dates and its prices, with a link to the tour's own page on the operator's website.",
    "- Never itinerary text, photos, promotional text or operators' logos.",
    '- List pages (a destination, a season, an operator) begin with one sentence saying how many tours are listed there now, from how many operators, and their lowest price where the page has it.',
    '',
    '## Freshness, and quoting a price',
    '',
    "- The data is updated every second night. Each list says when its operators' data dates from; if one operator's update fails, its tours keep the previous data and show the date they were last updated.",
    "- The operator's own website takes precedence on prices, dates and availability. When you quote a price or a date from this site, please say that it comes from 跟邊團 and when, and that the operator's page is authoritative; link the operator's page for booking.",
    '',
    '## Main pages',
    '',
    `- [Home: find tours (搜尋旅行團)](${page('/')}): every listed tour, filterable by destination, departure date, length, price and operator.`,
    `- [Tour destinations (目的地)](${page(TOURS_PATH)}): every country and region with tours now, each with its own page.`,
    `- [Tour operators (旅行社)](${page(OPERATORS_PATH)}): the operators whose tours are listed, each with its own page.`,
    ...seasons,
    `- [About this site (關於本網站)](${page('/about')}): what the site shows, how its data is collected, and corrections and removal.`,
    '',
    '## Languages',
    '',
    ...LOCALES.map(locale => `- [${NAMES[locale]}](${siteUrl(localeHref(locale, '/'))})`),
    '',
    '## Crawling',
    '',
    `- [Sitemap](${siteUrl('/sitemap.xml')}): every page with its own address, in the three languages.`,
    '- Addresses with a query string (filtered, sorted or paged lists) are the same pages as their own address and are not for crawling (robots.txt).',
    '',
    '## Contact',
    '',
    `- Corrections, and any tour operator wanting its listings removed: ${contactEmail}`,
    '',
  ].join('\n');
}
