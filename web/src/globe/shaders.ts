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

  const float PI  = 3.141592653589793;
  const float TAU = 6.283185307179586;

  struct Placed {
    vec4  clip;
    float pointSize;
    float facing;
    float size;
    float fade;     // <1 when the point wanted to be smaller than one pixel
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

    // Cull the far hemisphere here rather than on the CPU: no index rebuild,
    // no per-frame JS, and it removes ~half the fragment work for free.
    if (p.facing < uCullBias) {
      p.clip = vec4(2.0, 2.0, 2.0, 1.0);   // outside the clip volume
      p.pointSize = 0.0;
      return p;
    }

    vec4 mv = viewMatrix * vec4(worldPos, 1.0);

    // Perspective-correct: -mv.z is view-space depth.
    float ideal = p.size * uSizeScale * uPixelRatio / max(-mv.z, 0.001);
    p.pointSize = clamp(ideal, 1.0, 72.0);

    // A point cannot be drawn smaller than one pixel, but pinning it there at
    // full brightness is what makes the field twinkle when the globe is zoomed
    // out or turning: every sub-pixel node keeps its full intensity while its
    // centre crosses the pixel grid, so the rasteriser flickers it on and off.
    //
    // Carrying the shortfall into alpha instead is the standard fix — the point
    // stays one pixel wide but dims by the area it was denied, so shrinking past
    // a pixel fades smoothly rather than scintillating. Squared because the
    // shortfall is a length and coverage goes as area.
    float shortfall = clamp(ideal, 0.0, 1.0);
    p.fade = shortfall * shortfall;
    p.clip = projectionMatrix * mv;
    return p;
  }
`;

export const POINTS_VERT = /* glsl */ `
${VERTEX_COMMON}

  uniform vec3  uPalette[12];
  uniform float uHoverIndex;
  uniform float uDimLowSignal;
  uniform float uDomainFilter;   // -1 = show everything
  uniform vec3  uInk;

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
    vColor = uPalette[di];

    // Fade points in as they rotate over the limb instead of popping.
    float limb = smoothstep(uCullBias, uCullBias + 0.18, p.facing);

    float lowSignal = mod(aFlags, 2.0);              // bit 0
    float archived  = mod(floor(aFlags / 2.0), 2.0); // bit 1
    float dim = mix(1.0, uDimLowSignal, lowSignal) * mix(1.0, 0.55, archived);

    // Domain filter. Dim rather than hide, so filtering reads as "the rest is
    // still there, just quiet" — which preserves the sense of a whole map.
    float matches = step(uDomainFilter, -0.5) + step(abs(aDomain - uDomainFilter), 0.5);
    dim *= mix(0.10, 1.0, min(matches, 1.0));

    vAlpha = limb * dim * p.fade;
    vHover = step(abs(aIndex - uHoverIndex), 0.5);

    if (vHover > 0.5) {
      vColor = uInk;
      vAlpha = 1.0;
      vPx = max(p.pointSize * 1.8, 16.0 * uPixelRatio);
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
   * A dot of ink: flat colour with an edge about one pixel wide at any size.
   * The hovered or selected project becomes a dot inside a ring, like a marked
   * town on a map.
   */
  void main() {
    float r = length(gl_PointCoord * 2.0 - 1.0);
    if (r > 1.0) discard;

    float edge = min(3.0 / vPx, 1.0);
    float a = (1.0 - smoothstep(1.0 - edge, 1.0, r)) * vAlpha;

    if (vHover > 0.5) {
      float inner = 1.0 - min(9.0 / vPx, 0.3);
      float ring = smoothstep(inner - edge, inner, r) * (1.0 - smoothstep(1.0 - edge, 1.0, r));
      a = max(1.0 - smoothstep(0.34, 0.34 + edge, r), ring);
    }

    if (a < 0.004) discard;
    gl_FragColor = vec4(vColor, a);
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
