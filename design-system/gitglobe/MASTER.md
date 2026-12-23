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
| The moves of the planet into the first screen, and from there to the map | `web/src/globe/opening.ts` |
| The word on the loading screen and how it dissolves | `web/src/loading/`, and `.loading` in `web/src/index.css` |
| The words and the look of the generated pages | `web/src/pages/` |

## The planet

- Each region is one land with its own ground: ice, rust canyon, jungle, iron, lava field, obsidian. A region is told apart by its ground, its rift and its name, and never by hue alone.
- Borders come from the clusters themselves. Do not draw them by hand.
- The light sits above the top left corner and stays put while the planet turns. Fire and the lights of the projects show best on the dark side.
- A cluster is a town: a crowded middle, thinner edges, and open ground around it. From far off it is a patch of light. Close up it is its projects.
- A project is a light on the ground, with a hot core and a soft glow. The largest two in a hundred have a thin ring, the way a map marks a city.
- The project under the cursor, or the open one, draws its lines, at most 64. Blue lines come from what depends on it, orange lines go to what it uses, and grey lines join projects that the same people star. The panel lists the three apart.
- The ring under the cursor lies on the ground, so it bends with it.

## Few things on screen

- The map shows a search field and a menu button. Regions, help, stats and the links to the topics and the about page are in the menu. "Beginner friendly only" is in the search box.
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

- The loading screen is one word: GLOBE. It stands there from the first moment, like a sign that is not lit, and all round it is dark. The letters light up in their order. On an upright screen the word runs from top to bottom. No number is on the screen.
- Nothing moves while the map is made. The page and the graphics chip are at their busiest then, and whatever moves would stutter. So the whole start, up to the first screen, is a word and a few pictures of the real planet, moved by the browser alone. The map is made afterwards, under the picture that stands still, and takes its place unseen.
- When the word is whole, the O flickers like a sign that fails: unevenly, and never more than three times in a second, because more is not safe for everyone. Then it is quiet for a moment, or the flicker and the shaking run into each other.
- Then the O gives way. It shakes in fits, each stronger than the last, with lulls between them: an even shake is a machine that hums. Cracks open in it, first on the side that will burst, and near the end the whole word shakes along. It swells, and falls in on itself in a tenth of a second.
- Then it bursts, and nothing about that is even either. It leans up and to the right, where no letter stands. There the ring splinters, and across from it one great piece hardly moves. Every bit has its own delay, speed and tumble, and a last small puff goes off late on the other side. The sky is there at once, and the planet is thrown out to the heavy side, past the size of the O.
- The burst is quiet: stone in the colour of the letters, dust in the colours of the sky. Fire is only a thin line where something breaks, as in the rifts. No fireballs. After the bang everything is slow: the planet comes forward with a soft end, and the letters, knocked aside, drift off round it, shrink, and end as stars. The rifts open and the lands come up while it moves, and the words follow.
- A browser sees the word and its burst once. After that the first screen is there at once, with the finished planet: on a refresh, and on the way back from the topics or the about page. Never a dark screen. Only the keys of a hard refresh play the word and its burst again. Someone who wants no motion gets the first screen from the start, always.
- The letters are drawn, not typed, so they do not wait for the typeface. Only light and, on the way out, place and size change: no canvas, no worker, no blur. The bits of the burst are laid out while the O shakes, painted once, and then only moved. `burst.test.ts` holds how much they paint. Keep it that way, because a phone needs its one graphics chip for the planet.
- If the load fails, the first screen says so in the place of its button, over the picture of the planet.
- Opening the map pushes that same globe back into its place. The same side stays toward the visitor, and the globe only gets smaller.
- After that, motion explains something. The camera travels to a project, the ring closes onto it, its lines grow out of it, and panels come from the edge they live on.
- Three things move on their own: the slow turn of the whole globe, the glow of the rifts, and the drifting rubble. Zoomed in, the globe holds still.
- With reduced motion nothing eases, turns, glows or drifts. There is no word and no burst: the first screen is there from the start.

## The generated pages

- They are the same world without the map. The first words lie over the planet as on the first screen: beside it on a wide screen, above its horizon on an upright one, and always clear of the bright ground.
- A region is shown by its own land, lit alone on the dark globe. The pictures are of the real map.
- A topic is a town, so in a list it is a light in the colour of its land. The area of the light follows the number of projects.
- A burning rift runs down beside steps that follow each other, and closes the page above the footer. Use it nowhere else.
- The pages need no JavaScript. Questions open and close by themselves, with a plus or a minus that says which.

## Words on the generated pages

- A topic is a neighbourhood. Write "projects in this neighbourhood", never "Kubernetes projects": a place on the map is a hint, not a label.
- Give figures their dates. The topic index, the topic pages and the about page say when the projects were checked on GitHub.
- Claim nothing that the data cannot back up. The about page says what the map is and how it is made, and does not list faults. An AI summary carries its note in the panel where it is read.
- Say whose words are whose: project owners wrote the descriptions.

## Not allowed

Blur, gradients on controls, additive blending outside the sky and the air, stars that twinkle, arrows or symbols as decoration, and claims the site cannot back up.

The colours and typefaces of the controls started from a public palette, and the planet takes its mood from comic-book worlds. The site is not affiliated with the owners of either: use no names, characters, logos or artwork that suggest it.
