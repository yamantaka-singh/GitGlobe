import { formatDay } from '../data/activity';
import { PEOPLE } from '../people';
import { group } from '../ui/num';
import { html } from './escape';
import { renderPage } from './template';
import type { World } from './world';

const SOURCE = 'https://github.com/yamantaka-singh/GitGlobe';

interface Question {
  question: string;
  /** Plain text, the same on the page and in the structured data. The first sentence answers. */
  answer: string;
  link?: { name: string; url: string };
}

function questions({ repositories, checked }: World): Question[] {
  const from = formatDay(checked.from);
  const to = formatDay(checked.to);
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
      answer: `The projects were last checked on GitHub ${from === to ? `on ${to}` : `between ${from} and ${to}`}. A scheduled job checks them again in parts, starting with those checked longest ago. It updates facts such as stars, descriptions and last pushes, but not a project’s place on the map.`,
    },
    {
      question: 'What do the lines mean?',
      answer: 'A line joins two related projects: one depends on the other, or the same people star both. An open project lists the two kinds apart, and most projects have no lines.',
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

export function aboutPage(world: World): string {
  const path = '/about/';
  const list = questions(world);
  const repositories = group(world.repositories);
  const places = `${group(world.topics.length)} named neighbourhoods in ${new Set(world.regions).size} regions`;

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
<h1>About GitGlobe</h1>
<p>A map of open-source projects on GitHub. Find a project you know, and see which others do similar work.</p>
<p class="actions"><a class="btn btn--primary" href="/">Open the map</a><a class="btn" href="/topics/">Browse the topics</a></p>

<section class="split">
<h2>How it is made</h2>
<div>
<ol class="bullets">
<li>Projects, their descriptions and their READMEs were collected from GitHub.</li>
<li>Each README was stripped of badges and other boilerplate. Google’s gemini-embedding-001 model then turned it into numbers, together with the project’s name, description, language and topics.</li>
<li>A method called UMAP laid those numbers out on a sphere.</li>
<li>The sphere has ${places}. A neighbourhood is named after the topics that owners put on their projects.</li>
<li>Dependencies from deps.dev and shared stars from GH Archive became the lines between projects.</li>
<li>The result is published as plain files, with no server of its own.</li>
</ol>
</div>
</section>

<section class="split">
<h2>Limits</h2>
<div>
<ul class="bullets">
<li>Search matches words, not meaning. Use the words a project would use about itself.</li>
<li>A project’s position is a hint. A sphere cannot hold every kind of likeness, so some projects sit near others they have little to do with.</li>
<li>New repositories are not added automatically. The map holds ${repositories} repositories, and GitHub no longer has ${group(world.gone)} of them.</li>
<li>A dependency is there only if deps.dev knows it, so the lists of an open project are not complete. Two projects that use each other can show up as starred by the same people.</li>
<li>Summaries and beginner ratings come from AI and may be wrong. Read the README before you rely on one.</li>
</ul>
</div>
</section>

<section class="split">
<h2>Questions and answers</h2>
<div class="qa">
${list.map(({ question, answer, link }) => html`<h3>${question}</h3>
<p>${answer}</p>
${link ? html`<ul class="links"><li><a href="${link.url}">${link.name}</a></li></ul>` : ''}
`)}</div>
</section>

<section class="split">
<h2>Privacy</h2>
<div>
<ul class="bullets">
<li>No accounts and no sign-in.</li>
<li>No analytics and no tracking scripts.</li>
<li>Your browser keeps one note, that you have seen the introduction, so that it does not open again.</li>
<li>Fonts come from Google Fonts, so your browser asks Google for them.</li>
<li>The site’s files come from Cloudflare, which sees your requests as any web host does.</li>
</ul>
</div>
</section>

<section class="split">
<h2>Who made it</h2>
<div>
<ul class="people">
${PEOPLE.map(({ name, photo, github, linkedin }) => html`<li>
<img src="${photo}" alt="" width="56" height="56">
<div>${name}<br><a href="${github}" aria-label="${name} on GitHub">GitHub</a><a href="${linkedin}" aria-label="${name} on LinkedIn">LinkedIn</a></div>
</li>
`)}</ul>
<ul class="links"><li><a href="${SOURCE}">Source code on GitHub</a></li></ul>
</div>
</section>
</main>`,
  });
}
