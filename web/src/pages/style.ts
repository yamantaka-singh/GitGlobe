import { html } from './escape';
import { rift } from './rift';

/**
 * Inline, so that a page needs no other file and no header to look right. The
 * colours, type and surfaces are those of `:root` in `src/index.css`, and the first
 * words of a page lie over the planet as they do on the first screen of the map.
 */
export const STYLE = html`<style>
:root {
  --space: #050706;
  --base: #1b1f1e;
  --text: #f6f2ea;
  --text-2: #b3bab6;
  --edge: #7f8985;
  --hair: rgb(255 255 255 / 0.1);
  --accent: #ff9152;
  --accent-press: #ffa873;
  --on-accent: #1e0f06;
  --heat: #ffd27a;
  --lit: #2d3331;
  --shade: #0b0d0c;
  --sunken: inset 3px 3px 7px var(--shade), inset -2px -2px 6px var(--lit);
  --float: inset 1px 1px 1px rgb(255 255 255 / 0.1), inset -1px -1px 2px rgb(0 0 0 / 0.4), 0 10px 30px rgb(0 0 0 / 0.5);
  --head: Poppins, Arial, sans-serif;
  --body: Lora, Georgia, serif;
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
  --bar: calc(max(12px, env(safe-area-inset-top)) + 60px);
  --left: max(20px, env(safe-area-inset-left), 50vw - 38rem);
  --right: max(20px, env(safe-area-inset-right), 50vw - 38rem);
  --apart: clamp(64px, 9vw, 112px);
  color-scheme: dark;
}
* { box-sizing: border-box; }
html { scroll-padding-top: 24px; -webkit-text-size-adjust: 100%; }
body {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  margin: 0;
  background: var(--space);
  color: var(--text);
  font: 400 17px/1.6 var(--body);
  font-variant-numeric: lining-nums;
  overflow-wrap: break-word;
  -webkit-font-smoothing: antialiased;
}
header, main, footer { padding-right: var(--right); padding-left: var(--left); }
main { flex: 1; }
h1, h2, h3 { margin: 0; font-family: var(--head); font-weight: 500; text-wrap: balance; }
h1 { max-width: 11em; font-size: clamp(32px, 9vw, 64px); line-height: 1.06; letter-spacing: -0.025em; overflow-wrap: anywhere; }
h1 .rest { display: block; margin-top: 0.4em; font-size: clamp(20px, 0.45em, 28px); line-height: 1.25; letter-spacing: -0.01em; }
h2 { font-size: clamp(24px, 4vw, 34px); line-height: 1.2; letter-spacing: -0.015em; }
h3 { font-size: 17px; line-height: 1.4; }
p { max-width: 40rem; margin: 12px 0 0; text-wrap: pretty; }
ol, ul, dl, dd { margin: 0; padding: 0; list-style: none; }
img { display: block; }
a { color: inherit; text-underline-offset: 3px; }
:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; border-radius: 4px; }
.muted { color: var(--text-2); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

/* The frame: the name of the site, and the two pages beside the map. */
.bar { position: relative; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 12px; height: var(--bar); padding-top: max(12px, env(safe-area-inset-top)); }
.home { padding: 12px 0; font: 500 18px/24px var(--head); letter-spacing: -0.01em; text-decoration: none; }
.places { display: flex; padding: 4px; background: var(--base); border: 1px solid transparent; border-radius: 26px; box-shadow: var(--float); }
.places a { min-height: 44px; padding: 0 18px; font: 400 15px/44px var(--head); text-decoration: none; border-radius: 22px; }
.places [aria-current] { color: var(--accent); box-shadow: var(--sunken); }
footer { display: flex; flex-wrap: wrap; column-gap: 28px; margin-top: var(--apart); padding-top: 40px; padding-bottom: max(28px, env(safe-area-inset-bottom)); font: 400 15px/20px var(--head); color: var(--text-2); background: ${rift('across')} 0 0 repeat-x; }
footer a, .trail a, .trail [aria-current] { display: inline-block; padding: 12px 0; }

/* The first words, over the planet. */
.hero { position: relative; display: grid; overflow: hidden; overflow: clip; align-content: center; min-height: min(78vh, 720px); margin: calc(-1 * var(--bar)) calc(-1 * var(--right)) 0 calc(-1 * var(--left)); padding: calc(var(--bar) + 40px) var(--right) 96px var(--left); }
.hero > * { position: relative; }
.hero p { max-width: 34ch; font-size: clamp(17px, 1.6vw, 20px); line-height: 1.5; color: var(--text-2); }
.hero h1 + p { margin-top: 20px; }
.hero .sky, .hero > .globe { position: absolute; }
.sky { inset: 0; -webkit-mask-image: linear-gradient(#000 72%, transparent); mask-image: linear-gradient(#000 72%, transparent); }
.sky img { width: 100%; height: 100%; object-fit: cover; object-position: 100% 24%; }
.sky::after { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, rgb(5 7 6 / 0.92) 26%, transparent 60%); }
.trail ol { display: flex; flex-wrap: wrap; column-gap: 10px; font: 400 15px/20px var(--head); color: var(--text-2); }
/* The slash follows its step, so that no wrapped line starts with one. */
.trail li:not(:last-child)::after { content: "/"; margin-left: 10px; }
.actions, .hero .actions { display: flex; flex-wrap: wrap; gap: 12px; max-width: none; margin-top: 28px; }
.btn { display: inline-flex; align-items: center; min-height: 52px; padding: 0 26px; font: 400 16px/20px var(--head); color: var(--text); text-decoration: none; background: var(--base); border: 1px solid transparent; border-radius: 18px; box-shadow: var(--float); }
.btn--primary { color: var(--on-accent); background: var(--accent); font-weight: 500; }
.btn:active { scale: 0.97; }

.card { background: var(--base); border: 1px solid transparent; border-radius: 24px; box-shadow: var(--float); }
.figures { position: relative; display: grid; grid-template-columns: 1fr 1fr; gap: 20px 24px; margin-top: -48px; padding: 24px; }
.figures dt { font: 400 14px/20px var(--head); color: var(--text-2); }
.figures dd { margin-top: 4px; font: 500 clamp(22px, 2.6vw, 30px)/1.25 var(--head); letter-spacing: -0.01em; }
.figures a { display: inline-block; margin: -12px 0; padding: 12px 0; }
.figures .words { grid-column: 1 / -1; }
.figures .words dd { font: 400 17px/1.45 var(--body); letter-spacing: 0; }

section, .lands { margin-top: var(--apart); }
.globe { width: 100%; height: auto; }

/* Twelve small planets, each turned to its own land. */
.lands ul { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px 12px; margin-top: 28px; }
.lands a { display: block; height: 100%; font: 500 14px/1.3 var(--head); text-align: center; text-decoration: none; }
.lands .globe { margin-bottom: 8px; }
.lands a .muted { display: block; margin-top: 2px; font-weight: 400; font-size: 13px; }
.region { display: grid; gap: 20px; }
.region__head { display: grid; grid-template-columns: 96px minmax(0, 1fr); align-items: center; column-gap: 16px; }
.region__head .globe { grid-row: span 3; }
.region__head p { margin-top: 4px; font-size: 16px; }
.region__head a { justify-self: start; padding: 12px 0; margin-bottom: -12px; font: 400 14px/20px var(--head); }

/* A topic is a town on the ground, so it is a light here too. Its area follows its size. */
.topics { columns: 15rem 3; column-gap: 36px; }
p + .topics { margin-top: 16px; }
.topics li { break-inside: avoid; border-bottom: 1px solid var(--hair); }
.topics a { display: grid; grid-template-columns: 18px minmax(0, 1fr) auto; align-items: center; column-gap: 10px; min-height: 46px; padding: 10px 0; font: 400 16px/22px var(--head); text-decoration: none; }
.topics a::before { content: ""; justify-self: center; width: var(--size); height: var(--size); background: var(--light); border-radius: 50%; }
.topics .muted { font: 400 15px/22px var(--body); font-variant-numeric: lining-nums tabular-nums; }

/* One topic: the globe turned to its land, running off the edge. */
.hero--land > .globe { top: 50%; left: min(60vw, 50vw + 10rem); width: min(58vw, 760px); translate: 0 -50%; }
.projects { margin-top: 24px; padding: 8px 24px; }
.project { min-width: 0; padding: 18px 0; border-top: 1px solid var(--hair); }
.project:first-child { border-top: 0; }
.project p { margin-top: 2px; overflow-wrap: anywhere; }
.project p + p { font-size: 15px; }
/* 20px of text and 12px above and below make a target of 44px. */
.project h3 a, .onmap, .links a, .people a { display: inline-block; padding: 12px 0; line-height: 20px; }
.project h3 a { max-width: 100%; margin: -8px 0; overflow-wrap: anywhere; }
.onmap { margin-bottom: -12px; font: 400 14px/20px var(--head); }

/* How it is made runs down along a rift. */
.steps { counter-reset: step; margin-top: 28px; padding-left: 44px; background: ${rift('down')} 0 0 repeat-y; }
.steps li { counter-increment: step; display: grid; grid-template-columns: 2.2em minmax(0, 1fr); padding-bottom: 32px; }
.steps li:last-child { padding-bottom: 0; }
.steps li::before { content: counter(step); font: 500 28px/1.1 var(--head); color: var(--text-2); }
.steps h3 { font-size: 19px; line-height: 1.3; }
.steps p { grid-column: 2; margin-top: 6px; }

.fresh { padding: 28px 24px; }
.days { display: grid; gap: 4px; margin-top: 20px; }
.days li { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: 2px 16px; padding: 6px 0; font: 400 15px/20px var(--head); }
.days .bar-line { grid-column: 1 / -1; grid-row: 2; height: 12px; }
.days .bar-line::before { content: ""; display: block; width: max(3px, var(--part)); height: 100%; background: var(--heat); border-radius: 0 4px 4px 0; }
.days .count { font-variant-numeric: lining-nums tabular-nums; }

.limits { display: grid; gap: 28px 40px; margin-top: 28px; }
.limits li { padding-top: 16px; border-top: 1px solid var(--hair); }
.limits strong { display: block; margin-bottom: 4px; font: 500 17px/1.4 var(--head); }

.qa { display: grid; gap: 12px; margin-top: 28px; }
.qa summary { display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 60px; padding: 14px 24px; font: 500 17px/1.4 var(--head); list-style: none; cursor: pointer; border-radius: 24px; }
.qa summary h3 { font: inherit; }
.qa summary::-webkit-details-marker { display: none; }
/* A plus while there is more to read, and a minus once it is open. */
.qa summary::after { content: ""; flex: none; width: 16px; height: 16px; background: linear-gradient(currentcolor 0 0) center / 100% 2px no-repeat, linear-gradient(currentcolor 0 0) center / 2px 100% no-repeat; }
.qa [open] > summary { color: var(--accent); }
.qa [open] > summary::after { background-size: 100% 2px, 0 0; }
.qa .answer { padding: 0 24px 24px; }
.qa .answer > :first-child { margin-top: 0; }
.lines { display: grid; gap: 10px; margin-top: 18px; }
.lines li { display: grid; grid-template-columns: 56px minmax(0, 1fr); align-items: center; gap: 14px; }
.lines svg { display: block; width: 56px; height: 12px; }

.bullets { max-width: 40rem; margin-top: 20px; }
.bullets li { padding: 12px 0; border-top: 1px solid var(--hair); }
.people { display: grid; gap: 16px; margin-top: 24px; }
.people li { display: flex; align-items: center; gap: 18px; padding: 18px; font: 500 18px/24px var(--head); }
.people img { border-radius: 50%; outline: 1px solid rgb(255 255 255 / 0.14); outline-offset: -1px; }
.people a { margin: 0 18px -12px 0; font-weight: 400; font-size: 15px; color: var(--text-2); }
.links { margin-top: 12px; }

.lost { display: grid; align-items: center; gap: 24px; padding-top: 32px; }
.lost svg { display: block; width: 100%; max-width: 560px; margin: 0 auto; }

@media (orientation: portrait) {
  /* Upright: the planet's horizon comes up under the words. */
  .hero { align-content: start; min-height: 0; padding-bottom: 82vw; }
  .sky { top: auto; aspect-ratio: 840 / 1080; -webkit-mask-image: linear-gradient(transparent, #000 20% 78%, transparent); mask-image: linear-gradient(transparent, #000 20% 78%, transparent); }
  .sky img { object-position: 50% 100%; }
  .sky::after { background: linear-gradient(rgb(5 7 6 / 0.8) 20%, transparent 44%); }
  .hero--land > .globe { top: auto; right: -12vw; bottom: 0; left: auto; width: 92vw; translate: none; -webkit-mask-image: linear-gradient(#000 62%, transparent 92%); mask-image: linear-gradient(#000 62%, transparent 92%); }
  .hero--land { padding-bottom: 92vw; }
}
@media (orientation: landscape) {
  /* Clear of the planet, which starts in the middle. */
  .hero h1 { max-width: calc(46vw - var(--left) - 8px); font-size: clamp(30px, 4.5vw, 64px); }
  .hero p { max-width: min(34ch, 46vw - var(--left) - 8px); }
}
@media (min-width: 640px) {
  .figures { grid-template-columns: repeat(var(--across, 4), auto); gap: 24px 40px; padding: 28px 32px; }
  .figures .words { grid-column: auto; }
  .lands ul { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 40px 24px; }
  .lands a { font-size: 16px; }
  .lands a .muted { font-size: 14px; }
  .limits { grid-template-columns: 1fr 1fr; }
  .people { grid-template-columns: 1fr 1fr; }
  .days li { grid-template-columns: 9.5rem minmax(0, 1fr) 7.5rem; }
  .days .bar-line { grid-column: auto; grid-row: auto; }
  .days .count { text-align: right; }
  .fresh { padding: 36px 40px; }
}
@media (min-width: 960px) {
  .lands ul { grid-template-columns: repeat(6, minmax(0, 1fr)); }
  .region { grid-template-columns: 15rem minmax(0, 1fr); gap: 48px; }
  .region__head { position: sticky; top: 24px; display: block; align-self: start; }
  .region__head .globe { width: 200px; margin: -8px 0 12px -12px; }
  .side { display: grid; grid-template-columns: 19rem minmax(0, 1fr); column-gap: 48px; }
  .side > h2 { position: sticky; top: 32px; align-self: start; }
  .side > :not(h2) { margin-top: 0; }
  .limits { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .projects { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 56px; padding: 12px 40px; }
  .project:nth-child(2) { border-top: 0; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 64px; }
  .pair > section { margin-top: 0; }
  .pair { margin-top: var(--apart); }
  .pair .people { grid-template-columns: 1fr; }
}
@media (min-width: 720px) {
  .lost { grid-template-columns: 1fr 1.1fr; }
}
@media (orientation: landscape) and (max-height: 520px) {
  .hero { min-height: 0; padding-bottom: 80px; }
  h1, .hero h1 { font-size: 30px; }
  .lost svg { max-width: 300px; }
}
@media (hover: hover) {
  .places a:hover, .btn:not(.btn--primary):hover, .topics a:hover, .lands a:hover, .qa summary:hover, .project h3 a:hover { color: var(--accent); }
  .btn--primary:hover { background: var(--accent-press); }
  .lands a:hover .globe { scale: 1.05; }
}
@media (prefers-contrast: more) {
  .btn, .card, .places { border-color: var(--edge); }
}
@media (forced-colors: active) {
  .topics a::before, .days .bar-line::before { forced-color-adjust: none; background: CanvasText; }
  .qa summary::after { forced-color-adjust: none; color: CanvasText; }
}
@media (prefers-reduced-motion: no-preference) {
  html { interpolate-size: allow-keywords; }
  a, summary, .lands .globe { transition: color 150ms var(--ease), background-color 150ms var(--ease), scale 300ms var(--ease); }
  .words-in > * { animation: rise 800ms var(--ease) backwards; }
  .words-in > :nth-child(n + 3) { animation-delay: 150ms; }
  .qa ::details-content { height: 0; overflow: clip; transition: height 300ms var(--ease), content-visibility 300ms allow-discrete; }
  .qa [open]::details-content { height: auto; }
}
/* Not on a phone, where a region can lie seventeen thousand pixels further down. */
@media (prefers-reduced-motion: no-preference) and (min-width: 960px) {
  html { scroll-behavior: smooth; }
}
@keyframes rise { from { opacity: 0; transform: translateY(16px); } }
</style>`;
