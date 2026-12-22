import { formatDay } from '../data/activity';
import { ARC_KIND_COLOR } from '../globe/palette';
import { PEOPLE } from '../people';
import { group } from '../ui/num';
import { checkedOn, checkedOnly } from './dates';
import { html, type Html } from './escape';
import { sky } from './pictures';
import { renderPage } from './template';
import { projectCount } from './topicPage';
import type { World } from './world';

const SOURCE = 'https://github.com/yamantaka-singh/GitGlobe';

interface Question {
  question: string;
  /** Plain text, the same on the page and in the structured data. The first sentence answers. */
  answer: string;
  link?: { name: string; url: string };
  /** For the page only, under the answer. */
  more?: Html;
}

/** The three lines of the map, drawn as the map draws them. */
const LINES: readonly { name: string; says: string; colour: string; isDashed?: boolean }[] = [
  { name: 'Dependents', says: 'the projects that use the open one', colour: ARC_KIND_COLOR[3] },
  { name: 'Dependencies', says: 'the projects that the open one uses', colour: ARC_KIND_COLOR[0] },
  {
    name: 'Starred by the same people',
    says: 'not a dependency, so a project can have these lines and no others',
    colour: ARC_KIND_COLOR[2],
    isDashed: true,
  },
];

const LINE_KEY = html`<ul class="lines">${LINES.map(({ name, says, colour, isDashed }) => html`<li><svg viewBox="0 0 56 12" aria-hidden="true"><path d="M1 6H55" stroke="${colour}" stroke-width="2.5"${isDashed ? html` stroke-dasharray="5 5"` : html``}/></svg><span>${name}: ${says}</span></li>`)}</ul>`;

function questions({ repositories, checked }: World): Question[] {
  return [
    {
      question: 'What is GitGlobe?',
      answer: `GitGlobe is a map of open-source projects on GitHub, drawn as a planet that you can turn, zoom and search. It holds ${group(repositories)} repositories, and projects that do similar work sit near each other.`,
    },
    {
      question: 'How are projects placed?',
      answer: 'Projects are placed by what their READMEs and descriptions say, so projects that do similar work sit near each other. A language model turns the name, description, language, topics and README of each project into a list of numbers, and those numbers are laid out on the surface of a sphere. A place on the map is a hint, not a label.',
    },
    {
      question: 'Where does the data come from?',
      answer: 'The data comes from GitHub, deps.dev and GH Archive. GitHub gives the names, descriptions, topics, READMEs, stars, languages, licences and dates. deps.dev, a service run by Google, gives the dependencies between projects. GH Archive, a public record of activity on GitHub, shows which projects the same people star.',
    },
    {
      question: 'How fresh is the data?',
      answer: `The projects were last checked on GitHub ${checkedOn(checked)}. A scheduled job checks them again in parts, starting with those checked longest ago. It updates facts such as stars, descriptions and last pushes, but not a project’s place on the map.`,
    },
    {
      question: 'What do the lines mean?',
      answer: 'A line joins two related projects: one depends on the other, or the same people star both. An open project lists them apart, and most projects have no lines.',
      more: LINE_KEY,
    },
    {
      question: 'Why is my project missing?',
      answer: 'Most likely because new repositories are not added automatically: the list of projects was collected once. A renamed project keeps its old name here. You can ask for yours in an issue on GitHub, though adding it is not promised.',
      link: { name: 'Open an issue on GitHub', url: `${SOURCE}/issues` },
    },
    {
      question: 'Is it free?',
      answer: 'Yes, GitGlobe is free to use and needs no account. Its code is open source under the MIT licence.',
    },
  ];
}

const faqData = (list: readonly Question[]): object => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: list.map(({ question, answer }) => ({
    '@type': 'Question',
    name: question,
    acceptedAnswer: { '@type': 'Answer', text: answer },
  })),
});

/** Days with a row of their own. A full round of checks takes seven days. */
const MAX_DAYS = 8;

/** One bar for each day, newest first, and the days before those added together. */
function checkedDays(checks: World['checks']): Html {
  const legend = checks.length > MAX_DAYS ? 'Each bar is a day, and the last one adds up all days before.' : 'Each bar is a day.';
  const shown = checks.slice(0, MAX_DAYS);
  const older = checks.slice(MAX_DAYS).reduce((sum, { projects }) => sum + projects, 0);
  const rows = [
    ...shown.map(({ day, projects }) => ({ name: formatDay(day), projects })),
    ...(older > 0 ? [{ name: `Before ${formatDay(shown[shown.length - 1].day)}`, projects: older }] : []),
  ];
  const most = Math.max(...rows.map(({ projects }) => projects));
  const part = (projects: number): number => Math.round((projects / most) * 10_000) / 100;
  return html`<p class="muted">A check brings a project’s stars, description and last push up to date. ${legend}</p>
<ol class="days">${rows.map(({ name, projects }) => html`<li><span>${name}</span><span class="bar-line" style="--part:${part(projects)}%"></span><span class="count">${projectCount(projects)}</span></li>`)}</ol>`;
}

export function aboutPage(world: World): string {
  const path = '/about/';
  const list = questions(world);
  const repositories = group(world.repositories);
  const topics = group(world.topics.length);
  const regions = new Set(world.regions).size;

  return renderPage({
    path,
    title: 'About GitGlobe: how the map is made and where its data comes from',
    description: `GitGlobe maps ${repositories} GitHub repositories on a planet. How it is made, its limits, answers to common questions, privacy and who made it.`,
    crumbs: [
      { name: 'GitGlobe', path: '/' },
      { name: 'About', path },
    ],
    data: [faqData(list)],
    body: html`<main>
<div class="hero">
${sky('b')}
<div class="words-in">
<h1>About GitGlobe</h1>
<p>A map of open-source projects on GitHub. Find a project you know, and see which others do similar work.</p>
<p class="actions"><a class="btn btn--primary" href="/">Open the map</a><a class="btn" href="/topics/">Browse the topics</a></p>
</div>
</div>
<dl class="card figures" style="--across:5">
<div><dt>Repositories on the map</dt><dd>${repositories}</dd></div>
<div><dt>No longer on GitHub</dt><dd>${group(world.gone)}</dd></div>
<div><dt>Named neighbourhoods</dt><dd>${topics}</dd></div>
<div><dt>Regions</dt><dd>${regions}</dd></div>
<div class="words"><dt>Checked on GitHub</dt><dd>${checkedOnly(world.checked)}</dd></div>
</dl>

<section class="side">
<h2>How it is made</h2>
<ol class="steps">
<li><h3>Collected from GitHub</h3><p>Projects, their descriptions and their READMEs were collected from GitHub.</p></li>
<li><h3>Turned into numbers</h3><p>Each README was stripped of badges and other boilerplate. Google’s gemini-embedding-001 model then turned it into numbers, together with the project’s name, description, language and topics.</p></li>
<li><h3>Laid out on a sphere</h3><p>A method called UMAP laid those numbers out on a sphere.</p></li>
<li><h3>Named</h3><p>The sphere has ${topics} named neighbourhoods in ${regions} regions. A neighbourhood is named after the topics that owners put on their projects.</p></li>
<li><h3>Joined by lines</h3><p>Dependencies from deps.dev and shared stars from GH Archive became the lines between projects.</p></li>
<li><h3>Published as files</h3><p>The result is published as plain files, with no server of its own.</p></li>
</ol>
</section>

<section class="card fresh" id="fresh">
<h2>When the projects were last checked</h2>
${checkedDays(world.checks)}
</section>

<section>
<h2>Where the map falls short</h2>
<ul class="limits">
<li><strong>Search matches words, not meaning.</strong> Use the words a project would use about itself.</li>
<li><strong>A project’s position is a hint.</strong> A sphere cannot hold every kind of likeness, so some projects sit near others they have little to do with.</li>
<li><strong>New repositories are not added automatically.</strong> The map holds ${repositories} repositories, and GitHub no longer has ${group(world.gone)} of them.</li>
<li><strong>Some links are missing.</strong> A dependency is there only if deps.dev knows it, so the lists of an open project are not complete. Two projects that use each other can show up as starred by the same people.</li>
<li><strong>AI wrote some of the words.</strong> Summaries and beginner ratings come from AI and may be wrong. Read the README before you rely on one.</li>
</ul>
</section>

<section class="side">
<h2>Questions and answers</h2>
<div class="qa">
${list.map(({ question, answer, link, more }, i) => html`<details class="card"${i === 0 ? html` open` : html``}><summary><h3>${question}</h3></summary>
<div class="answer"><p>${answer}</p>${more ?? html``}
${link ? html`<p class="links"><a href="${link.url}">${link.name}</a></p>` : html``}</div></details>
`)}</div>
</section>

<div class="pair">
<section>
<h2>Privacy</h2>
<ul class="bullets">
<li>No accounts and no sign-in.</li>
<li>No analytics and no tracking scripts.</li>
<li>Your browser can keep two notes: that you have seen the introduction, so that it does not open again, and that your device needs the map with less detail.</li>
<li>Fonts come from Google Fonts, so your browser asks Google for them.</li>
<li>The site’s files come from Cloudflare, which sees your requests as any web host does.</li>
</ul>
</section>
<section>
<h2>Who made it</h2>
<ul class="people">
${PEOPLE.map(({ name, photo, github, linkedin }) => html`<li class="card">
<img src="${photo}" alt="" width="72" height="72" loading="lazy">
<div>${name}<br><a href="${github}" aria-label="${name} on GitHub">GitHub</a><a href="${linkedin}" aria-label="${name} on LinkedIn">LinkedIn</a></div>
</li>
`)}</ul>
<p class="links"><a href="${SOURCE}">Source code on GitHub</a></p>
</section>
</div>
</main>`,
  });
}
