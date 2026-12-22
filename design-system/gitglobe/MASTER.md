# GitGlobe design system

GitGlobe looks like a page from a printed atlas: paper, ink, and region colours.
The globe is the one rich element. Everything around it stays quiet.

The values live in code. This file records the rules behind them.

| What | Where |
|---|---|
| Interface colours, type, spacing | `web/src/index.css`, `:root` |
| Region inks, line colours, globe body | `web/src/globe/palette.ts` |

## Colour

- **Paper** `#faf9f5` is the page, the panels and the space around the globe. **Ink** `#141413` is text. **Wash** `#e8e6dc` marks hover. A control that is switched on also gets an ink outline.
- **Orange** `#d97757` fills the main button and nothing else. It is too light for text on paper (3:1), so it carries ink text.
- Every other colour is a region or a dependency line. A region has one ink, and its swatch appears wherever the region is named.
- Region inks were found by search, not by eye. Do not swap one by hand: read the comment on `DOMAIN_PALETTE` first.
- All text meets WCAG AA (4.5:1) on its own background. Text never sits directly on the globe.

## Type

- **Poppins** for names, labels and controls. **Lora** for sentences and values.
- Weights 400 and 500. Sentence case. No tracked capitals, no monospace.

## Layout

- Spacing sits on a 4px grid. Radius is 4 for rows, 8 for controls and 12 for cards.
- Region list: a legend beside the globe above 1024px, a strip under the bar below that.
- Project details: a panel on the right, and a bottom sheet at 860px and narrower.
- Touch targets are at least 44px high on touch screens.

## Motion

- Motion explains something: the camera travels to a project, and arrowheads show which way a dependency points.
- The globe turns only on the first screen, unless the visitor turns it on in Stats.
- With reduced motion, transitions are off, the globe does not turn, the camera jumps instead of flying, and arrowheads stay still.

## Not allowed

Glows, blur, gradients on controls, additive blending, starfields, arrows or symbols as decoration, and claims the site cannot back up.

The colours and typefaces come from a public palette. The site is not affiliated with its owner: use no names, logos or wording that suggest it.
