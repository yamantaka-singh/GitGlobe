# GitGlobe design system

GitGlobe is dark and neumorphic. The page, the panels, the controls and the globe
are one material, and only light and shade separate them. The globe is the one
rich element: a ball moulded from the page, carrying the region colours.

The values live in code. This file records the rules behind them.

| What | Where |
|---|---|
| Interface colours, shadows, type, spacing | `web/src/index.css`, `:root` |
| Region colours, line colours, globe body | `web/src/globe/palette.ts` |
| The globe's light and the shadows around it | `web/src/globe/Backdrop.tsx` |

## Light and shade

- The light sits above the top left corner, for every surface and for the globe. It stays put while the globe turns.
- **Raised** (`--raised`, `--raised-lg`) means it can be pressed, or it floats above the globe.
- **Sunken** (`--sunken`) means it is switched on, takes input, or holds a list, an error or a disabled control.
- Surfaces keep the base colour. Only the main button has a fill of its own.
- Shade alone is a weak signal, so it never works alone. A control that is on also turns orange, every control has a text label or an icon with a name, and keyboard focus has a cream outline.
- With "increase contrast" on, controls and panels get a visible outline. In forced-colours mode a clear border takes the place of the shadows.

## Colour

- **Base** `#262624` is every surface. **Text** is `#faf9f5`, secondary text `#b0aea5`, and shade `#141413`.
- **Orange** `#d97757` fills the main button, with dark text, and marks whatever is switched on. It is 4.9:1 on the base.
- Every other colour is a region, a dependency line, or a good or bad result. A region has one colour, and its dot appears wherever the region is named.
- Region colours were found by search, not by eye. Do not swap one by hand: read the comment on `DOMAIN_PALETTE` first.
- All text meets WCAG AA (4.5:1) on its own background. Text never sits directly on the globe.

## Type

- **Poppins** for names, labels and controls. **Lora** for sentences and values.
- Weights 400 and 500. Sentence case. No tracked capitals, no monospace.

## Layout

- Spacing sits on a 4px grid. Radius is 12 for controls and rows, 16 for the first screen's button and 20 for cards.
- Raised controls sit at least 8px apart, so their shadows do not run together.
- Region list: a legend beside the globe above 1024px, a strip under the bar below that.
- Project details: a panel on the right, and a bottom sheet at 860px and narrower.
- Touch targets are at least 44px high on touch screens.

## Motion

- Motion explains something: a control sinks when pressed, the camera travels to a project, and arrowheads show which way a dependency points.
- The globe turns only on the first screen, unless the visitor turns it on in Stats.
- With reduced motion, transitions are off, the globe does not turn, the camera jumps instead of flying, and arrowheads stay still.

## Not allowed

Coloured glows, blur, gradients on controls, additive blending, starfields, arrows or symbols as decoration, and claims the site cannot back up.

The colours and typefaces come from a public palette. The site is not affiliated with its owner: use no names, logos or wording that suggest it.
