/**
 * Takes the pictures in `src/loading/pictures/` out of the real scene. Run it again when the
 * planet, the sky or the tiles change, or the picture and the map no longer meet:
 *
 *   npm run dev                                   in one terminal
 *   npx -p playwright node scripts/take-poster.mjs    in another
 *
 * Playwright is not a dependency of the project. If it has no browser yet:
 * `npx playwright install chromium`.
 */
import { writeFileSync } from 'node:fs';

const { chromium } = await import('playwright').catch(() => {
  throw new Error('This needs Playwright: npx -p playwright node scripts/take-poster.mjs');
});

const SITE = process.argv[2] ?? 'http://localhost:5173/';
const OUT = new URL('../src/loading/pictures/', import.meta.url);

/** The ball's radius as a share of the short side while its picture is taken. */
const RADIUS = 0.4;
/** The picture reaches this many radii from the middle: `.poster__planet` in `index.html`. */
const EXTENT = 1.2;
/** How far the rifts have opened, 0 to 1. */
const HALF_OPEN = 0.42;

/** An upright screen has its camera further back, so it sees a little more of the ball. */
const PLANETS = [
  { screen: [1000, 1000], shots: [['bare', 0, 440, 0.7], ['rifts-wide', HALF_OPEN, 760, 0.6], ['full-wide', 1, 1600, 0.68]] },
  { screen: [1000, 1920], shots: [['rifts-tall', HALF_OPEN, 640, 0.6], ['full-tall', 1, 900, 0.68]] },
];
const SKIES = [
  { name: 'wide', screen: [2000, 1000], height: 1000 },
  { name: 'tall', screen: [900, 1200], height: 1300 },
];

const browser = await chromium.launch({ args: ['--enable-gpu', '--ignore-gpu-blocklist'] });

/** The page with the map in it, and `window.draw(parts, reveal, isCentred)` to draw some of it. */
async function open([width, height], deviceScaleFactor) {
  // Someone who wants no motion gets a planet that stands still.
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(SITE);
  await page.waitForSelector('.poster--off', { state: 'attached', timeout: 60_000 });
  await page.evaluate(async (radius) => {
    const fiber = performance.getEntriesByType('resource').map((e) => e.name).find((name) => /@react-three_fiber/.test(name));
    const { _roots } = await import(fiber);
    const { applyFrame, frame, live } = await import('/src/globe/motion.ts');
    const { camera, gl, scene, setFrameloop, size } = [..._roots.values()][0].store.getState();
    setFrameloop('never');

    /** Which part of the scene an object is. The smallest dots come after the picture is gone. */
    const partOf = (object) => {
      const uniforms = object.material?.uniforms ?? {};
      if (object.renderOrder < -1) return 'sky';
      if (uniforms.uGround) return 'planet';
      if (uniforms.uRadius && uniforms.uRim) return 'air';
      if (object.isPoints && object.geometry.attributes.position.count < 100_000) return 'dots';
      return 'rest';
    };
    const parts = [];
    scene.traverse((object) => {
      if (object.isMesh || object.isPoints || object.isLine) parts.push([partOf(object), object, object.visible]);
    });

    window.draw = (wanted, reveal, isCentred) => {
      for (const [part, object, wasVisible] of parts) object.visible = wasVisible && wanted.includes(part);
      live.uReveal.value = reveal;
      if (isCentred) {
        const { width: w, height: h } = size;
        frame.scale = radius / frame.seen;
        frame.x = w / 2 - w / 2 / frame.scale;
        frame.y = h / 2 - h / 2 / frame.scale;
        live.uView.value = frame.scale * Math.min(1, h / 850);
        applyFrame(camera, w, h);
        camera.updateProjectionMatrix();
      }
      gl.render(scene, camera);
      return gl.domElement;
    };
  }, RADIUS);
  return page;
}

/** The ball, with nothing round it but its air, which turns into transparency. */
function planet({ reveal, side, quality, radius, extent }) {
  const map = window.draw(['planet', 'air', 'dots'], reveal, true);
  const from = Math.min(map.width, map.height) * radius * 2 * extent;
  const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side });
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.drawImage(map, (map.width - from) / 2, (map.height - from) / 2, from, from, 0, 0, side, side);

  const image = context.getImageData(0, 0, side, side);
  const { data } = image;
  const space = [5, 7, 6]; // SPACE in `globe/palette.ts`
  const middle = (side - 1) / 2;
  const clamp = (n) => Math.min(1, Math.max(0, n));
  for (let i = 0; i < data.length; i += 4) {
    const at = i / 4;
    const far = (Math.hypot((at % side) - middle, Math.floor(at / side) - middle) / side) * 2 * extent;
    if (far <= 0.997) continue;
    const light = space.map((dark, c) => Math.max(0, data[i + c] - dark));
    const brightest = Math.max(...light);
    const solid = clamp((1.004 - far) / 0.007);
    const alpha = Math.max(solid, (brightest / 255) * clamp((extent - far) / 0.12));
    for (let c = 0; c < 3; c++) data[i + c] = solid * data[i + c] + (1 - solid) * (brightest ? (light[c] / brightest) * 255 : 0);
    data[i + 3] = Math.round(alpha * 255);
  }
  context.putImageData(image, 0, 0);
  return canvas.toDataURL('image/webp', quality);
}

function sky({ height, quality }) {
  const map = window.draw(['sky'], 1, false);
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round((map.width * height) / map.height), height });
  canvas.getContext('2d').drawImage(map, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/webp', quality);
}

function save(name, url) {
  const file = Buffer.from(url.split(',')[1], 'base64');
  writeFileSync(new URL(`${name}.webp`, OUT), file);
  console.log(`${name}.webp, ${Math.round(file.length / 1024)} KB`);
}

for (const { screen, shots } of PLANETS) {
  const page = await open(screen, 2);
  for (const [name, reveal, side, quality] of shots) {
    save(`planet-${name}`, await page.evaluate(planet, { reveal, side, quality, radius: RADIUS, extent: EXTENT }));
  }
  await page.context().close();
}
for (const { name, screen, height } of SKIES) {
  const page = await open(screen, 1);
  save(`sky-${name}`, await page.evaluate(sky, { height, quality: 0.72 }));
  await page.context().close();
}
await browser.close();
