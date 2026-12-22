import { activityLabel } from '../data/activity';
import type { RepoRow } from '../data/repos';
import { describe } from '../repo/describe';
import { slugOf } from '../repo/slug';
import { group } from '../ui/num';
import { checkedOnly } from './dates';
import { html, repoUrl, type Html } from './escape';
import { globeOf, lightOf } from './pictures';
import { SITE_NAME } from './site';
import { renderPage, trail } from './template';
import type { Topic } from './world';

const MAX_LISTED = 50;
const MAX_LANGUAGES = 3;
/** Search results cut a longer title short, so the site's name gives way first. */
const MAX_TITLE = 65;

const percent = (part: number, whole: number): string => `${Math.round((part / whole) * 100)}%`;

export const topicPath = ({ slug }: Topic): string => `/topics/${slug}/`;
/** The anchor of a region in the topic index. */
export const regionId = (region: string): string => `region-${slugOf(region)}`;
export const projectCount = (n: number): string => `${group(n)} ${n === 1 ? 'project' : 'projects'}`;

export const topicCount = (n: number): string => `${group(n)} ${n === 1 ? 'topic' : 'topics'}`;

/** Across a light, in pixels. Its area follows the number of projects, as far as it stays visible and in its row. */
const lightSize = (projects: number): number => Math.min(16, Math.max(2, Math.round(Math.sqrt(projects) * 3.8) / 10));

/** `light` is its colour, for a list that holds topics of several regions. */
export function topicLink(topic: Topic, light?: string): Html {
  const colour = light ? `--light:${light};` : '';
  const [count, unit] = projectCount(topic.projects.length).split(' ');
  return html`<li><a href="${topicPath(topic)}" style="${colour}--size:${lightSize(topic.projects.length)}px"><span>${topic.label}</span> <span class="muted">${count}<span class="sr"> ${unit}</span></span></a></li>`;
}

function languages(projects: readonly RepoRow[]): string {
  const counts = new Map<string, number>();
  for (const { language } of projects) {
    if (language) counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  const top = [...counts].sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1)).slice(0, MAX_LANGUAGES);
  return top.map(([name, count]) => `${name} ${percent(count, projects.length)}`).join(', ') || 'None recorded';
}

const isActive = ({ pushedAt, checkedAt }: RepoRow): boolean =>
  pushedAt !== null && activityLabel(pushedAt, checkedAt) === 'Active';

function licence(license: string | null): string {
  if (license === null) return 'No licence found';
  return license === 'NOASSERTION' ? 'Licence not recognised' : license;
}

function projectItem(project: RepoRow): Html {
  const url = repoUrl(project.name);
  const facts = [
    `${group(project.stars)} stars`,
    project.language,
    licence(project.license),
    project.archived ? 'Archived' : null,
  ].filter(Boolean);
  return html`<li class="project">
<h3>${url ? html`<a href="${url}" rel="nofollow ugc">${project.name}</a>` : project.name}</h3>
<p>${describe(project, '').text}</p>
<p class="muted">${facts.join(' · ')}</p>
${url ? html`<a class="onmap" href="/?project=${project.name}" rel="nofollow" aria-label="Show ${project.name} on the map">Show on the map</a>` : ''}
</li>
`;
}

const listData = (topic: Topic, listed: readonly RepoRow[]): object => ({
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: `Projects with the most stars in the ${topic.label} neighbourhood`,
  numberOfItems: listed.length,
  // Names and links only. Owners' descriptions stay in the body of the page.
  itemListElement: listed.map(({ name }, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name,
    url: repoUrl(name) ?? undefined,
  })),
});

/** Says "projects in this neighbourhood", never "Kubernetes projects": a place on the map is a hint. */
export function topicPage(topic: Topic, near: readonly Topic[]): string {
  const { label, region, land, slug, projects, checked } = topic;
  const path = topicPath(topic);
  const total = `${group(projects.length)} GitHub ${projects.length === 1 ? 'project' : 'projects'}`;
  const listed = projects.slice(0, MAX_LISTED);
  const title = `${label} neighbourhood: ${total}`;
  const titled = `${title} | ${SITE_NAME}`;

  const crumbs = [
    { name: 'GitGlobe', path: '/' },
    { name: 'Topics', path: '/topics/' },
    { name: label, path },
  ];

  return renderPage({
    path,
    title: titled.length > MAX_TITLE ? title : titled,
    description: `${total} in the ${label} neighbourhood of GitGlobe: their most used languages, how many are active, and the ${listed.length} with the most stars.`,
    crumbs,
    data: [listData(topic, listed)],
    body: html`<main>
<div class="hero hero--land">
${globeOf(land, 'large')}
<div class="words-in">
${trail(crumbs)}
<h1>${label}<span class="sr">: </span><span class="rest">open-source projects on GitHub</span></h1>
<p>${total} in this neighbourhood of the map, in the region ${region}. Projects are placed by what their READMEs and descriptions say, so some may be about something other than the name suggests.</p>
<p class="actions"><a class="btn btn--primary" href="/?topic=${slug}" rel="nofollow">See it on the map</a></p>
</div>
</div>
<dl class="card figures">
<div class="words"><dt>Most used languages</dt><dd>${languages(projects)}</dd></div>
<div class="words"><dt>Activity</dt><dd>${percent(projects.filter(isActive).length, projects.length)} had a push in the 60 days before we checked</dd></div>
<div class="words"><dt>Checked on GitHub</dt><dd>${checkedOnly(checked)}</dd></div>
<div class="words"><dt>Region</dt><dd><a href="/topics/#${regionId(region)}">${region}</a></dd></div>
</dl>
<section>
<h2>Projects with the most stars</h2>
<p class="muted">Project owners wrote the descriptions.</p>
<ol class="card projects">
${listed.map(projectItem)}</ol>
</section>
<section>
<h2>Nearby topics</h2>
<p class="muted">The closest neighbourhoods on the map.</p>
<ul class="topics">${near.map((other) => topicLink(other, lightOf(other.land)))}</ul>
</section>
</main>`,
  });
}
