/**
 * Mouse-Reactive Hero Shader Background (WebGL2 / GLSL ES 3.00)
 *
 * Conventions from shader-art-coding:
 * - #version 300 es, precision highp float, float literals throughout
 * - Integer/bit PCG hash12 (zero sine hashes)
 * - 1.0 - smoothstep(lo, hi, x) for falling ramps
 * - Linear color space lighting -> linearToSrgb -> ditherTPDF anti-banding
 * - Capped DPR <= 2, IntersectionObserver + visibilitychange pause,
 *   single static frame under prefers-reduced-motion, silent CSS fallback.
 */

const VERT_SRC = `#version 300 es
precision highp float;

const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2(3.0, -1.0),
  vec2(-1.0, 3.0)
);

void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_mouse;
uniform float u_hover;

out vec4 fragColor;

// Integer PCG-style hash (no sine hashes)
uint pcgHash(uint v) {
  uint state = v * 747796405u + 2891336453u;
  uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}

float hash12(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p)) + ivec2(16384, 16384));
  uint h = pcgHash(q.x ^ pcgHash(q.y));
  return float(h) * (1.0 / 4294967295.0);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

const mat2 FBM_ROT = mat2(0.80, -0.60, 0.60, 0.80);

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    value += amp * valueNoise(p);
    p = FBM_ROT * p * 2.03 + vec2(11.3, 7.1);
    amp *= 0.5;
  }
  return value;
}

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

vec3 linearToSrgb(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}

// Triangular PDF dither to prevent 8-bit gradient banding
float ditherTPDF(vec2 fragCoord) {
  float r1 = hash12(fragCoord);
  float r2 = hash12(fragCoord + vec2(17.0, 31.0));
  return (r1 - r2) / 255.0;
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = (gl_FragCoord.xy - 0.5 * u_resolution) / max(u_resolution.y, 1.0);

  // Damped pointer coordinates in aspect-corrected space
  vec2 mouseP = (u_mouse - 0.5) * vec2(aspect, 1.0);
  vec2 toMouse = p - mouseP;
  float mouseDist = length(toMouse);

  // Soft pointer swirl + radial glow
  float mouseInfluence = (1.0 - smoothstep(0.0, 0.68, mouseDist)) * u_hover;
  vec2 warpOffset = vec2(-toMouse.y, toMouse.x) * (0.14 * mouseInfluence)
                  - toMouse * (0.08 * mouseInfluence);

  float t = u_time * 0.085;

  // Two-stage domain-warped organic silk field
  vec2 q = vec2(
    fbm(p * 1.45 + warpOffset + vec2(t, -t * 0.6)),
    fbm(p * 1.45 + warpOffset + vec2(-t * 0.7 + 4.2, t * 0.5 + 1.8))
  );

  float r = fbm(p * 1.85 + 1.35 * q + vec2(t * 0.5, t * 0.35));

  // Palette decoded to linear (warm editorial alabaster + stone + soft coral/amber ribbons)
  vec3 cAlabaster = srgbToLinear(vec3(0.980, 0.973, 0.961)); // #FAF8F5
  vec3 cStone     = srgbToLinear(vec3(0.937, 0.914, 0.875)); // #EFE9DF
  vec3 cCoral     = srgbToLinear(vec3(1.000, 0.420, 0.239)); // #FF6B3D
  vec3 cAmber     = srgbToLinear(vec3(0.961, 0.651, 0.137)); // #F5A623

  // Keep headline readability high (WCAG AA+) by keeping accent ribbons luminous & restrained
  float stoneMask = smoothstep(0.25, 0.82, r);
  float coralBand = smoothstep(0.46, 0.86, q.x * 0.65 + r * 0.55) * (1.0 - smoothstep(0.05, 1.15, uv.y));
  float amberBand = smoothstep(0.42, 0.84, q.y * 0.70 + (1.0 - r) * 0.40);

  // Favor upper-right hero aura (behind Sculta stage) and subtle lower-left warmth
  float topRightBias = 1.0 - smoothstep(0.15, 1.15, length(p - vec2(0.42 * aspect * 0.5, 0.20)));
  float bottomFade = smoothstep(0.0, 0.22, uv.y);

  vec3 col = mix(cAlabaster, cStone, stoneMask * 0.55);
  col = mix(col, cCoral, clamp((coralBand * 0.14 + topRightBias * 0.08 + mouseInfluence * 0.11) * bottomFade, 0.0, 0.22));
  col = mix(col, cAmber, clamp((amberBand * 0.11 + mouseInfluence * 0.06) * bottomFade, 0.0, 0.16));

  // Blend smoothly into #FAF8F5 at bottom edge so hero transitions seamlessly into page
  col = mix(cAlabaster, col, bottomFade);

  vec3 srgb = linearToSrgb(col) + vec3(ditherTPDF(gl_FragCoord.xy));
  fragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function initHeroShader(reducedMotion: boolean): void {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-hero-shader]");
  if (!canvas) return;

  const hero = canvas.closest<HTMLElement>(".hero");
  if (!hero) return;

  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) return;

  const program = gl.createProgram();
  if (!program) return;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return;
  }

  const uRes = gl.getUniformLocation(program, "u_resolution");
  const uTime = gl.getUniformLocation(program, "u_time");
  const uMouse = gl.getUniformLocation(program, "u_mouse");
  const uHover = gl.getUniformLocation(program, "u_hover");

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.useProgram(program);

  let width = 1;
  let height = 1;

  const resize = (): void => {
    const rect = hero.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, Math.round(rect.width * dpr));
    height = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
  };

  resize();

  let targetMouseX = 0.62;
  let targetMouseY = 0.68;
  let mouseX = targetMouseX;
  let mouseY = targetMouseY;
  let targetHover = 0.35;
  let hover = targetHover;

  const onPointerMove = (e: PointerEvent): void => {
    const rect = hero.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    targetMouseX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    targetMouseY = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    targetHover = 1.0;
  };

  const onPointerLeave = (): void => {
    targetMouseX = 0.62;
    targetMouseY = 0.68;
    targetHover = 0.35;
  };

  if (!reducedMotion) {
    hero.addEventListener("pointermove", onPointerMove, { passive: true });
    hero.addEventListener("pointerleave", onPointerLeave, { passive: true });
  }

  let rafId = 0;
  let isVisible = true;
  let elapsed = 2.4;
  let lastNow = performance.now();

  const renderFrame = (timeSec: number): void => {
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.uniform2f(uRes, width, height);
    gl.uniform1f(uTime, timeSec);
    gl.uniform2f(uMouse, mouseX, mouseY);
    gl.uniform1f(uHover, hover);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  // Initial paint
  renderFrame(elapsed);
  canvas.dataset.shaderReady = "true";

  if (reducedMotion) {
    window.addEventListener("resize", () => {
      resize();
      renderFrame(elapsed);
    });
    return;
  }

  const loop = (now: number): void => {
    if (!isVisible || document.hidden) {
      rafId = 0;
      return;
    }
    const dt = Math.min((now - lastNow) / 1000, 0.05);
    lastNow = now;
    elapsed += dt;

    // Frame-rate independent exponential damping for smooth pointer tracking
    const k = 1 - Math.exp(-5.5 * dt);
    mouseX += (targetMouseX - mouseX) * k;
    mouseY += (targetMouseY - mouseY) * k;
    hover += (targetHover - hover) * k;

    renderFrame(elapsed);
    rafId = requestAnimationFrame(loop);
  };

  const startLoop = (): void => {
    if (rafId || !isVisible || document.hidden) return;
    lastNow = performance.now();
    rafId = requestAnimationFrame(loop);
  };

  const stopLoop = (): void => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(() => {
      resize();
      renderFrame(elapsed);
    });
    ro.observe(hero);
  } else {
    window.addEventListener("resize", resize);
  }

  if (typeof IntersectionObserver !== "undefined") {
    const io = new IntersectionObserver(
      (entries) => {
        isVisible = Boolean(entries[0]?.isIntersecting);
        if (isVisible) startLoop();
        else stopLoop();
      },
      { threshold: 0.02 },
    );
    io.observe(hero);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopLoop();
    else startLoop();
  });

  startLoop();
}
