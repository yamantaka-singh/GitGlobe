import { group } from '../ui/num';
import { html } from './escape';
import { renderPage } from './template';
import { regionId, topicLink } from './topicPage';
import type { World } from './world';

/** Every topic, under its region, in the order of the map's regions. */
export function topicIndex({ topics, regions }: World): string {
  const path = '/topics/';
  const groups = [...new Set(regions)]
    .map((region) => ({
      region,
      id: regionId(region),
      own: topics.filter((topic) => topic.region === region).sort((a, b) => a.label.localeCompare(b.label, 'en')),
    }))
    .filter(({ own }) => own.length > 0);
  const counts = `${group(topics.length)} topics in ${groups.length} regions`;

  return renderPage({
    path,
    title: 'Open-source projects on GitHub by topic | GitGlobe',
    description: `${counts}: every named neighbourhood of the GitGlobe map, with the number of GitHub projects in each.`,
    crumbs: [
      { name: 'GitGlobe', path: '/' },
      { name: 'Topics', path },
    ],
    data: [],
    body: html`<main>
<h1>Open-source projects on GitHub by topic</h1>
<p>${counts}. Each topic is a neighbourhood of the map: projects that do similar work, placed by what their READMEs and descriptions say. The number under a topic is how many projects it holds.</p>
<nav aria-label="Regions"><ul class="links">${groups.map(({ region, id }) => html`<li><a href="#${id}">${region}</a></li>`)}</ul></nav>
${groups.map(({ region, id, own }) => html`<section id="${id}" class="split">
<h2>${region}</h2>
<ul class="links">${own.map(topicLink)}</ul>
</section>
`)}</main>`,
  });
}
