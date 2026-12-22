import { html } from './escape';
import { renderPage } from './template';

/**
 * The planet, broken along one of its own rifts. Both halves and the loose
 * pieces are cut from the same picture, `public/planet.jpg` (960 by 960).
 */
const BROKEN_PLANET = html`<svg viewBox="0 0 1080 1040" aria-hidden="true">
<defs>
<clipPath id="ball"><circle cx="479" cy="480" r="419"/></clipPath>
<clipPath id="west"><path d="M860 180 800 228 745 262 700 252 660 275 650 318 605 342 600 400 568 440 565 520 598 560 603 625 555 665 552 715 600 740 545 785 495 828 440 850 372 840 355 870 330 960H0V0H860Z"/></clipPath>
<clipPath id="east"><path d="M860 180 800 228 745 262 700 252 660 275 650 318 605 342 600 400 568 440 565 520 598 560 603 625 555 665 552 715 600 740 545 785 495 828 440 850 372 840 355 870 330 960H960V180Z"/></clipPath>
<clipPath id="chip-1"><path d="M690 420 748 402 770 446 728 486 684 468Z"/></clipPath>
<clipPath id="chip-2"><path d="M640 520 676 506 690 540 652 558Z"/></clipPath>
<clipPath id="chip-3"><path d="M460 740 506 722 540 752 512 790 468 780Z"/></clipPath>
<g id="planet" clip-path="url(#ball)"><image href="/planet.jpg" width="960" height="960"/></g>
</defs>
<g clip-path="url(#west)"><use href="#planet"/></g>
<g transform="translate(74 48) rotate(5 700 600)"><g clip-path="url(#east)"><use href="#planet"/></g></g>
<g transform="translate(180 -270) rotate(24 728 446)"><g clip-path="url(#chip-1)"><use href="#planet"/></g></g>
<g transform="translate(300 -300) rotate(-30 664 532)"><g clip-path="url(#chip-2)"><use href="#planet"/></g></g>
<g transform="translate(-160 190) rotate(-18 500 756)"><g clip-path="url(#chip-3)"><use href="#planet"/></g></g>
</svg>`;

export function notFoundPage(): string {
  return renderPage({
    path: null,
    title: 'Page not found | GitGlobe',
    description: '',
    crumbs: [],
    data: [],
    body: html`<main><div class="lost">
<div>
<h1>This piece broke off the map</h1>
<p>There is no page at this address. It may have moved, or the link may have a typing mistake. The rest of the planet is still here.</p>
<p class="actions"><a class="btn btn--primary" href="/">Open the map</a><a class="btn" href="/topics/">Browse the topics</a></p>
</div>
${BROKEN_PLANET}
</div></main>`,
  });
}
