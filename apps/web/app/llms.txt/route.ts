import { llmsTxt } from '../../lib/llms-txt';

/**
 * /llms.txt (task 84): what the site is and its main addresses, for AI assistants and search engines, in the llms.txt
 * convention (lib/llms-txt.ts). A static route, as /robots.txt: built once, at build time, with the SITE_URL and
 * CONTACT_EMAIL the build had. Linked from nowhere and not in the sitemap; robots.txt allows it (it has no query string).
 */
export const dynamic = 'force-static';

export function GET(): Response {
  return new Response(llmsTxt(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
