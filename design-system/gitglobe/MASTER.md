# GitGlobe design system

GitGlobe is a broken world in deep space: twelve lands stitched together, with
fire in the rifts between them. The planet is the one rich element. The controls
over it are few, dark and quiet.

The values live in code. This file records the rules behind them.

| What | Where |
|---|---|
| Interface colours, shadows, type, spacing | `web/src/index.css`, `:root` |
| The lands, and every colour in the scene | `web/src/globe/palette.ts` |
| Light, rifts and air | `web/src/globe/Backdrop.tsx` |
| Where the planet sits on each screen, and what eases | `web/src/globe/motion.ts` |

## The planet

- Each region is one land with its own ground: ice, rust canyon, jungle, iron, lava field, obsidian. A region is told apart by its ground, its rift and its name, and never by hue alone.
- Borders come from the clusters themselves. Do not draw them by hand.
- The light sits above the top left corner and stays put while the planet turns. Fire and the lights of the projects show best on the dark side.
- A cluster is a town: a crowded middle, thinner edges, and open ground around it. From far off it is a patch of light. Close up it is its projects.
- A project is a light on the ground, with a hot core and a soft glow. The largest two in a hundred have a thin ring, the way a map marks a city.
- The project under the cursor, or the open one, draws its lines, at most 64. Blue lines come from what depends on it, orange lines go to what it uses.
- The ring under the cursor lies on the ground, so it bends with it.

## Few things on screen

- The map shows a search field and a menu button. Regions, help and stats are in the menu. "Beginner friendly only" is in the search box.
- Names are on the planet, by zoom: regions, then clusters, then projects. A bigger place always names itself first, and a name that would touch another gives way. There is no separate legend.
- The hint on how to move goes away for good at the first touch.

## Surfaces

- One material, `--base`. **Raised** can be pressed. **Sunken** is switched on, takes input, or holds a list or an error. **Float** is for anything directly over the sky.
- Only the main button has a fill of its own.
- Shade alone is a weak signal, so it never works alone. A control that is on also turns orange, every control has a label, and keyboard focus has a cream outline.
- With "increase contrast" on, controls get a visible outline. In forced-colours mode a clear border takes the place of the shadows.

## Colour

- **Ember** `#ff9152` fills the main button and marks whatever is switched on. It is the colour of the rifts.
- All text meets WCAG AA (4.5:1). Text over the sky or the planet has a scrim or a tag behind it, because the ground runs from black to ice white.

## Type

- **Poppins** for names, labels and controls. **Lora** for sentences and values.
- Weights 400 and 500. Sentence case. No tracked capitals, no monospace.

## Layout

- Up to 860px wide, panels are sheets from the bottom edge. Wider than that, or on a phone held sideways, they sit at the sides.
- The first screen puts the planet under the words on an upright screen and beside them on a wide one. In both it runs off the edge.
- Everything clears the notch and rounded corners (`--top`, `--right`, `--bottom`, `--left`).
- Touch targets are at least 44px high on touch screens.

## Motion

- One entrance: the rifts open across the bare planet, the lands come up between them, and the words arrive.
- After that, motion explains something. The camera travels to a project, the ring closes onto it, its lines grow out of it, and panels come from the edge they live on.
- Three things move on their own: the slow turn of the whole globe, the glow of the rifts, and the drifting rubble. Zoomed in, the globe holds still.
- With reduced motion nothing eases, turns, glows or drifts.

## Not allowed

Blur, gradients on controls, additive blending outside the sky and the air, stars that twinkle, arrows or symbols as decoration, and claims the site cannot back up.

The colours and typefaces of the controls started from a public palette, and the planet takes its mood from comic-book worlds. The site is not affiliated with the owners of either: use no names, characters, logos or artwork that suggest it.
