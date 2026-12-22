/**
 * Point-cloud shaders. GLSL ES 1.00 (three.js ShaderMaterial default).
 *
 * Two decisions worth knowing before editing:
 *
 * 1. **The quantised angles ride in `position`.** three.js derives the draw
 *    count from `geometry.attributes.position`, so the geometry must have one.
 *    Rather than pay 12 MB for a dummy Float32 xyz alongside our real data, we
 *    pack (thetaQ, phiQ, sizeQ) into a single Uint16 `position` attribute —
 *    all three fit in 16 bits, and three.js declares `attribute vec3 position`
 *    for us. 6 bytes per point, no waste.
 *
 * 2. **No `gl_VertexID`.** It would save the 4 MB index attribute but requires
 *    glslVersion: GLSL3, which changes every keyword in both shaders. 4 MB of
 *    VRAM is cheaper than a class of silent compile differences.
 *
 * The vertex preamble is shared between the display and pick passes so the two
 * can never disagree about where a point is. A picking bug caused by drifting
 * position maths is close to undebuggable.
 */

/**
 * How far a patch of the globe has formed, 0-1. The regions press out of the
 * blank ball in one sweep that starts at the lit corner.
 */
export const REVEAL = /* glsl */ `
  float reveal(vec3 normalView, float t) {
    float along = dot(normalView, normalize(vec3(-0.52, 0.58, 0.3))) * 0.5 + 0.5;
    return smoothstep(0.0, 0.45, t * 1.5 - (1.0 - along));
  }
`;

/**
 * A project's colour: its land's light, shifted a little for its cluster so that
 * two clusters side by side do not read as one.
 */
export const TINT = /* glsl */ `
  vec3 clusterTint(vec3 light, float cluster) {
    float a = fract(sin(cluster * 12.9898) * 43758.5453);
    float b = fract(sin(cluster * 78.233) * 12543.123);
    vec3 warm = vec3(1.0, 0.80, 0.55);
    vec3 cool = vec3(0.72, 0.88, 1.0);
    return mix(light, light * 0.35 + 0.65 * mix(warm, cool, b), 0.55 * a);
  }
`;

/** Reconstructs world position and the facing term from quantised angles. */
const VERTEX_COMMON = /* glsl */ `
  // position = (thetaQ, phiQ, sizeQ), Uint16, declared by three.js
  //   thetaQ  theta / PI   * 32767
  //   phiQ    phi   / TAU  * 65535
  //   sizeQ   size         * 65535
  attribute float aDomain;   // Uint8
  attribute float aFlags;    // Uint8   bit0 low-signal, bit1 archived
  attribute float aIndex;    // Float32 index within this tile

  uniform float uRadius;
  uniform float uSizeScale;
  uniform float uPixelRatio;
  uniform float uCullBias;
  uniform float uView;       // magnification of the framing, see motion.ts

  const float PI  = 3.141592653589793;
  const float TAU = 6.283185307179586;

  // The smallest dot drawn, in device pixels. Below about three, the soft edge
  // no longer spans the pixel grid and the dot blinks as it moves.
  const float MIN_PX = 3.0;

  struct Placed {
    vec4  clip;
    float pointSize;
    float facing;
    float size;
    float fade;     // <1 when the point wanted to be smaller than MIN_PX
    vec3  normal;   // in view space
  };

  Placed placePoint() {
    float theta = position.x * (PI  / 32767.0);
    float phi   = position.y * (TAU / 65535.0);
    float st    = sin(theta);

    // three.js is Y-up: theta from +Y, phi around the XZ plane.
    vec3 dir = vec3(st * cos(phi), cos(theta), st * sin(phi));

    vec3 worldPos = (modelMatrix * vec4(dir * uRadius, 1.0)).xyz;
    vec3 worldNrm = normalize(mat3(modelMatrix) * dir);
    vec3 toCamera = normalize(cameraPosition - worldPos);

    Placed p;
    p.facing = dot(worldNrm, toCamera);
    p.size = position.z / 65535.0;
    p.normal = mat3(viewMatrix) * worldNrm;

    // Cull the far hemisphere here rather than on the CPU: no index rebuild,
    // no per-frame JS, and it removes ~half the fragment work for free.
    if (p.facing < uCullBias) {
      p.clip = vec4(2.0, 2.0, 2.0, 1.0);   // outside the clip volume
      p.pointSize = 0.0;
      return p;
    }

    vec4 mv = viewMatrix * vec4(worldPos, 1.0);

    // Perspective-correct: -mv.z is view-space depth.
    // Squared in part, so the big projects stand out from the many.
    float ideal = p.size * (0.45 + 1.1 * p.size) * uSizeScale * uPixelRatio * uView / max(-mv.z, 0.001);
    p.pointSize = clamp(ideal, MIN_PX, 44.0);

    // Pinning a dot at MIN_PX with full brightness makes the field twinkle when
    // the globe turns or zooms. Carrying the shortfall into alpha instead keeps
    // the light it gives off right: it stays MIN_PX wide but dims by the area it
    // was denied. Squared because the shortfall is a length and coverage goes as
    // area.
    float shortfall = clamp(ideal / MIN_PX, 0.0, 1.0);
    p.fade = shortfall * shortfall;
    p.clip = projectionMatrix * mv;
    return p;
  }
`;

export const POINTS_VERT = /* glsl */ `
${VERTEX_COMMON}
${REVEAL}
${TINT}

  attribute float aCluster;
  uniform vec3  uPalette[12];
  uniform float uHoverIndex;
  uniform float uDimLowSignal;
  uniform float uDomainFilter;   // the region uRegion applies to
  uniform vec3  uMark;
  uniform float uReveal;
  uniform float uRegion;
  uniform float uQuiet;
  uniform float uNear;
  uniform float uArrive;

  varying vec3  vColor;
  varying float vAlpha;
  varying float vHover;
  varying float vPx;
  varying float vMajor;

  void main() {
    Placed p = placePoint();
    gl_Position  = p.clip;
    // Room around the light for its glow.
    vPx = p.pointSize * mix(1.0, 2.3, smoothstep(4.0, 12.0, p.pointSize));
    gl_PointSize = vPx;
    vMajor = smoothstep(0.6, 0.7, p.size);

    if (p.pointSize == 0.0) {
      vColor = vec3(0.0);
      vAlpha = 0.0;
      vHover = 0.0;
      return;
    }

    // Dynamic indexing into a uniform array is legal in ES 1.00 vertex shaders
    // (it is the *fragment* stage that restricts it).
    int di = int(clamp(aDomain, 0.0, 11.0));
    vColor = clusterTint(uPalette[di], aCluster);

    // Fade points in as they rotate over the limb instead of popping.
    float limb = smoothstep(uCullBias, uCullBias + 0.3, p.facing);

    float lowSignal = mod(aFlags, 2.0);              // bit 0
    float archived  = mod(floor(aFlags / 2.0), 2.0); // bit 1
    float dim = mix(1.0, uDimLowSignal, lowSignal) * mix(1.0, 0.55, archived);

    // Dim rather than hide, so the rest of the map is still there, just quiet.
    float matches = step(abs(aDomain - uDomainFilter), 0.5);
    dim *= mix(1.0, mix(0.06, 1.0, matches), uRegion);
    dim *= mix(1.0, 0.45, uQuiet);

    // From far off the planet's own town lights stand in for these.
    dim *= smoothstep(0.02, 0.5, uNear);

    vAlpha = limb * dim * p.fade * uArrive * reveal(p.normal, uReveal * 1.3 - 0.35);
    vHover = step(abs(aIndex - uHoverIndex), 0.5);

    if (vHover > 0.5) {
      vColor = uMark;
      vAlpha = 1.0;
      vPx = 9.0 * uPixelRatio;
      gl_PointSize = vPx;
    }
  }
`;

export const POINTS_FRAG = /* glsl */ `
  precision mediump float;

  varying vec3  vColor;
  varying float vAlpha;
  varying float vHover;
  varying float vPx;
  varying float vMajor;

  /**
   * A light on the ground: a small hot core, a soft glow, and a thin ring around
   * the biggest projects, the way a map marks a city.
   */
  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    if (r > 1.0) discard;

    float close = smoothstep(8.0, 22.0, vPx);
    float edge = min(2.5 / vPx, 1.0);
    float size = mix(1.0, 0.26, close);
    float core = 1.0 - smoothstep(max(size - max(edge, 1.0 - close), 0.0), size, r);
    float glow = close * 0.5 * (1.0 - r) * (1.0 - r) * (1.0 - r);
    float ring = close * vMajor * 0.6 * smoothstep(0.5 - edge, 0.5, r) * (1.0 - smoothstep(0.5 + 0.5 * edge, 0.5 + 1.5 * edge, r));

    // Hot in the middle, its own colour at the rim.
    vec3 rgb = mix(vColor, vec3(1.0, 0.97, 0.92), core * close * (1.0 - r / size) * 0.6);
    float a = max(max(core, glow), ring) * vAlpha;
    if (vHover > 0.5) {
      rgb = vColor;
      a = core;
    }
    if (a < 0.004) discard;
    gl_FragColor = vec4(rgb, a);
  }
`;

export const PICK_VERT = /* glsl */ `
${VERTEX_COMMON}

  uniform float uPickPadding;
  uniform float uIdOffset;
  uniform float uSizeBias;

  varying vec3 vPickColor;

  void main() {
    Placed p = placePoint();
    gl_Position = p.clip;

    // Bias depth toward the camera in proportion to node size, so when two
    // points overlap the more significant one wins. Without this, picking in a
    // dense cluster resolves to whichever speck happens to be nearer by a
    // fraction of a millimetre, and hovering feels arbitrary.
    gl_Position.z -= p.size * uSizeBias * gl_Position.w;

    // Inflate slightly (+4px margin, min 6px) so points are easy to hit without
    // giant fixed boxes swallowing neighboring nodes in dense clusters when zoomed in.
    gl_PointSize = p.pointSize > 0.0 ? max(p.pointSize + 4.0, uPickPadding) : 0.0;

    // Global id + 1, so a cleared black buffer decodes to "nothing".
    float id = aIndex + uIdOffset + 1.0;
    vPickColor = vec3(
      mod(id, 256.0),
      mod(floor(id / 256.0), 256.0),
      mod(floor(id / 65536.0), 256.0)
    ) / 255.0;
  }
`;

export const PICK_FRAG = /* glsl */ `
  precision highp float;

  varying vec3 vPickColor;

  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    if (dot(uv, uv) > 1.0) discard;
    gl_FragColor = vec4(vPickColor, 1.0);
  }
`;
