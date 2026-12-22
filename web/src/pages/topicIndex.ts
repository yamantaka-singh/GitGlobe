import { group } from '../ui/num';
import { checkedOnly } from './dates';
import { html } from './escape';
import { globeOf, lightOf, sky } from './pictures';
import { renderPage } from './template';
import { projectCount, regionId, topicCount, topicLink } from './topicPage';
import type { Topic, World } from './world';

const projectsIn = (topics: readonly Topic[]): number => topics.reduce((sum, { projects }) => sum + projects.length, 0);

/** Every topic, under its region, in the order of the map's regions. */
export function topicIndex({ topics, regions, checked }: World): string {
  const path = '/topics/';
  const groups = [...new Set(regions)]
    .map((region) => ({
      region,
      id: regionId(region),
      land: regions.indexOf(region),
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
<div class="hero">
${sky('a')}
<div class="words-in">
<h1>Open-source projects on GitHub by topic</h1>
<p>Each topic is a neighbourhood of the map: projects that do similar work, placed by what their READMEs and descriptions say.</p>
<p class="actions"><a class="btn btn--primary" href="/">Open the map</a></p>
</div>
</div>
<dl class="card figures">
<div><dt>Topics</dt><dd>${group(topics.length)}</dd></div>
<div><dt>Regions</dt><dd>${groups.length}</dd></div>
<div><dt>Projects in these topics</dt><dd>${group(projectsIn(topics))}</dd></div>
<div class="words"><dt>Checked on GitHub</dt><dd>${checkedOnly(checked)}</dd></div>
</dl>
<nav aria-label="Regions" class="lands" id="regions">
<h2>Pick a region</h2>
<p class="muted">Each has its own ground on the planet. In the lists, the number is how many projects a topic holds, and a bigger light holds more.</p>
<ul>${groups.map(({ region, id, land, own }) => html`<li><a href="#${id}">${globeOf(land, 'small')}${region} <span class="muted">${topicCount(own.length)}</span></a></li>`)}</ul>
</nav>
${groups.map(({ region, id, land, own }) => html`<section id="${id}" class="region">
<div class="region__head">${globeOf(land, 'small')}
<h2>${region}</h2>
<p class="muted">${topicCount(own.length)}, ${projectCount(projectsIn(own))}</p>
<a href="#regions">All regions</a></div>
<ul class="topics" style="--light:${lightOf(land)}">${own.map((topic) => topicLink(topic))}</ul>
</section>
`)}</main>`,
  });
}
