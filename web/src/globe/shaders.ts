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
    float ideal = p.size * uSizeScale * uPixelRatio * uView / max(-mv.z, 0.001);
    p.pointSize = clamp(ideal, MIN_PX, 64.0);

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

  uniform vec3  uPalette[12];
  uniform float uHoverIndex;
  uniform float uDimLowSignal;
  uniform float uDomainFilter;   // the region uRegion applies to
  uniform vec3  uMark;
  uniform float uReveal;
  uniform float uRegion;
  uniform float uQuiet;
  uniform float uNear;
  uniform vec3  uLight;

  varying vec3  vColor;
  varying float vAlpha;
  varying float vHover;
  varying float vPx;

  void main() {
    Placed p = placePoint();
    gl_Position  = p.clip;
    gl_PointSize = p.pointSize;
    vPx = p.pointSize;

    if (p.pointSize == 0.0) {
      vColor = vec3(0.0);
      vAlpha = 0.0;
      vHover = 0.0;
      return;
    }

    // Dynamic indexing into a uniform array is legal in ES 1.00 vertex shaders
    // (it is the *fragment* stage that restricts it).
    int di = int(clamp(aDomain, 0.0, 11.0));
    // Lighter than the plate it stands on.
    vColor = mix(uPalette[di], vec3(1.0), 0.22);

    // Fade points in as they rotate over the limb instead of popping.
    float limb = smoothstep(uCullBias, uCullBias + 0.3, p.facing);

    float lowSignal = mod(aFlags, 2.0);              // bit 0
    float archived  = mod(floor(aFlags / 2.0), 2.0); // bit 1
    float dim = mix(1.0, uDimLowSignal, lowSignal) * mix(1.0, 0.55, archived);

    // Dim rather than hide, so the rest of the map is still there, just quiet.
    float matches = step(abs(aDomain - uDomainFilter), 0.5);
    dim *= mix(1.0, mix(0.06, 1.0, matches), uRegion);
    dim *= mix(1.0, 0.45, uQuiet);

    // From far off only the larger projects show, as lights that carry best on the
    // dark side. Close up every project counts the same.
    float day = smoothstep(-0.3, 0.55, dot(p.normal, uLight));
    float far = smoothstep(0.05, 0.5, p.size) * mix(0.95, 0.35, day);
    dim *= mix(far, 1.0, uNear);
    vColor = mix(vColor, vec3(1.0, 0.74, 0.42), 0.6 * (1.0 - day) * (1.0 - uNear));

    vAlpha = limb * dim * p.fade * reveal(p.normal, uReveal * 1.3 - 0.35);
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

  /**
   * Far away, a soft speck. Close up, a bead lit from the top left like
   * everything else. The ring round the marked one is in Marker.tsx.
   */
  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r = length(uv);
    if (r > 1.0) discard;

    float edge = min(3.0 / vPx, 1.0);
    float a = (1.0 - smoothstep(1.0 - edge, 1.0, r)) * vAlpha;
    vec3 rgb = vColor;

    if (vHover < 0.5) {
      vec3 n = vec3(uv.x, -uv.y, sqrt(max(1.0 - r * r, 0.0)));
      float lit = dot(n, vec3(-0.52, 0.58, 0.63));
      float bead = smoothstep(7.0, 18.0, vPx);
      // Solid up close: a faint dot becomes a darker bead, not a see-through one.
      vec3 solid = vColor * (0.3 + 0.7 * vAlpha) * (0.42 + 0.7 * smoothstep(-0.5, 1.0, lit));
      rgb = mix(rgb, solid, bead);
      a = mix(a, (1.0 - smoothstep(1.0 - edge, 1.0, r)) * min(vAlpha * 6.0, 1.0), bead);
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
