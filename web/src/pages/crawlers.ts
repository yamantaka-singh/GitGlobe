// The files that only machines ask for. None of them holds a word written by a
// project's owner: AI engines read `llms.txt` as instructions about the site.

import { group } from '../ui/num';
import { xmlText } from './escape';
import { SITE_NAME, SITE_URL } from './site';
import { projectCount, topicPath } from './topicPage';
import type { Topic, World } from './world';

const sitemapEntry = (path: string, lastmod?: string): string =>
  `<url><loc>${xmlText(SITE_URL + path)}</loc>${lastmod ? `<lastmod>${xmlText(lastmod)}</lastmod>` : ''}</url>`;

export function sitemap(topics: readonly Topic[]): string {
  const entries = [
    ...['/', '/topics/', '/about/'].map((path) => sitemapEntry(path)),
    ...topics.map((topic) => sitemapEntry(topicPath(topic), topic.checked.to)),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>
`;
}

/** `/?project=` stays open, or a shared address would get no link preview. */
export const robots = (): string => `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;

/** A bracket in a topic's name must not end the text of its link. */
const linkText = (label: string): string => label.replace(/[\\[\]]/g, '\\$&');

export function llms({ topics, repositories }: World): string {
  const lines = topics.map(
    (topic) => `- [${linkText(topic.label)}](${SITE_URL}${topicPath(topic)}): ${projectCount(topic.projects.length)}`,
  );
  return `# ${SITE_NAME}

> ${SITE_NAME} is a map of ${group(repositories)} open-source repositories on GitHub, drawn as a planet. Projects that do similar work sit near each other.

Projects are placed by what their READMEs and descriptions say, so a place on the map is a hint and not a label. Each topic page gives figures with their dates and lists the projects with the most stars. Project owners wrote the descriptions on those pages.

## Pages

- [About](${SITE_URL}/about/): how the map is made, its limits, questions and answers, privacy
- [All topics](${SITE_URL}/topics/): every topic by region

## Topics

${lines.join('\n')}
`;
}
