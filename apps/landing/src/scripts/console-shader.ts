/**
 * Dark-Obsidian Ambient Console Shader (WebGL2 / GLSL ES 3.00)
 *
 * Subtle living ambient glow inside `[data-workflow-console]` that shifts its
 * warm coral / emerald / amber hue based on the active workflow stage, tracks
 * damped pointer coordinates, and emits a brief luminous pulse on workflow actions.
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
uniform vec3 u_accent;
uniform float u_pulse;

out vec4 fragColor;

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
  for (int i = 0; i < 3; i++) {
    value += amp * valueNoise(p);
    p = FBM_ROT * p * 2.05 + vec2(7.3, 4.1);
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

float ditherTPDF(vec2 fragCoord) {
  float r1 = hash12(fragCoord);
  float r2 = hash12(fragCoord + vec2(13.0, 29.0));
  return (r1 - r2) / 255.0;
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  vec2 p = (gl_FragCoord.xy - 0.5 * u_resolution) / max(u_resolution.y, 1.0);

  vec2 mouseP = (u_mouse - 0.5) * vec2(aspect, 1.0);
  float mouseDist = length(p - mouseP);
  float mouseGlow = (1.0 - smoothstep(0.0, 0.85, mouseDist)) * u_hover;

  float t = u_time * 0.11;
  float n1 = fbm(p * 1.6 + vec2(t, -t * 0.5));
  float n2 = fbm(p * 2.1 + vec2(-t * 0.6 + 3.1, t * 0.4 + n1 * 0.8));

  vec3 cBase = srgbToLinear(vec3(0.067, 0.071, 0.078)); // #111214
  vec3 cLift = srgbToLinear(vec3(0.115, 0.122, 0.145)); // #1D1F25
  vec3 cAccent = srgbToLinear(u_accent);

  // Top-edge ambient sheen + organic drift + pointer glow + action pulse
  float topGlow = (1.0 - smoothstep(0.0, 0.72, 1.0 - uv.y)) * (0.55 + 0.45 * n2);
  float energy = clamp(topGlow * 0.24 + mouseGlow * 0.22 + u_pulse * 0.28, 0.0, 0.52);

  vec3 col = mix(cBase, cLift, smoothstep(0.25, 0.85, n1) * 0.45);
  col += cAccent * energy * 0.55;

  vec3 srgb = linearToSrgb(col) + vec3(ditherTPDF(gl_FragCoord.xy));
  fragColor = vec4(clamp(srgb, 0.0, 1.0), 1.0);
}
`;

// Stage-mapped linear-friendly sRGB accent targets
const STAGE_COLORS: [number, number, number][] = [
  [1.0, 0.42, 0.239], // Stage 0: Floor & POS — Coral #FF6B3D
  [0.063, 0.725, 0.506], // Stage 1: Kitchen Pass — Emerald #10B981
  [0.961, 0.651, 0.137], // Stage 2: Events & Catering — Amber #F5A623
  [0.92, 0.48, 0.32], // Stage 3: Closeout & Stock — Warm Copper
];

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string,
): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, source);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    gl.deleteShader(s);
    return null;
  }
  return s;
}

export interface ConsoleShaderHandle {
  setStage: (stage: number) => void;
  pulse: () => void;
}

export function initConsoleShader(reducedMotion: boolean): ConsoleShaderHandle | null {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-console-shader]");
  const consoleEl = canvas?.closest<HTMLElement>("[data-workflow-console]");
  if (!canvas || !consoleEl) return null;

  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) return null;

  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const uRes = gl.getUniformLocation(program, "u_resolution");
  const uTime = gl.getUniformLocation(program, "u_time");
  const uMouse = gl.getUniformLocation(program, "u_mouse");
  const uHover = gl.getUniformLocation(program, "u_hover");
  const uAccent = gl.getUniformLocation(program, "u_accent");
  const uPulse = gl.getUniformLocation(program, "u_pulse");

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.useProgram(program);

  let width = 1;
  let height = 1;

  const resize = (): void => {
    const rect = consoleEl.getBoundingClientRect();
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

  let targetColor: [number, number, number] = [...STAGE_COLORS[0]];
  let color: [number, number, number] = [...STAGE_COLORS[0]];
  let targetMouseX = 0.25;
  let targetMouseY = 0.78;
  let mouseX = targetMouseX;
  let mouseY = targetMouseY;
  let targetHover = 0.25;
  let hover = targetHover;
  let pulseVal = 0;

  if (!reducedMotion) {
    consoleEl.addEventListener(
      "pointermove",
      (e: PointerEvent) => {
        const rect = consoleEl.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        targetMouseX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        targetMouseY = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
        targetHover = 0.9;
      },
      { passive: true },
    );
    consoleEl.addEventListener(
      "pointerleave",
      () => {
        targetHover = 0.25;
      },
      { passive: true },
    );
  }

  let elapsed = 1.2;
  let lastNow = performance.now();
  let isVisible = true;
  let rafId = 0;

  const renderFrame = (timeSec: number): void => {
    gl.useProgram(program);
    gl.bindVertexArray(vao);
    gl.uniform2f(uRes, width, height);
    gl.uniform1f(uTime, timeSec);
    gl.uniform2f(uMouse, mouseX, mouseY);
    gl.uniform1f(uHover, hover);
    gl.uniform3f(uAccent, color[0], color[1], color[2]);
    gl.uniform1f(uPulse, pulseVal);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  renderFrame(elapsed);
  canvas.dataset.shaderReady = "true";

  const setStage = (stage: number): void => {
    const idx = Math.max(0, Math.min(STAGE_COLORS.length - 1, stage));
    targetColor = [...STAGE_COLORS[idx]];
    targetMouseX = 0.16 + idx * 0.22;
    targetMouseY = 0.82;
    if (reducedMotion) {
      color = [...targetColor];
      mouseX = targetMouseX;
      mouseY = targetMouseY;
      renderFrame(elapsed);
    }
  };

  const pulse = (): void => {
    if (reducedMotion) return;
    pulseVal = 1.0;
  };

  if (reducedMotion) {
    window.addEventListener("resize", () => {
      resize();
      renderFrame(elapsed);
    });
    return { setStage, pulse };
  }

  const loop = (now: number): void => {
    if (!isVisible || document.hidden) {
      rafId = 0;
      return;
    }
    const dt = Math.min((now - lastNow) / 1000, 0.05);
    lastNow = now;
    elapsed += dt;

    const k = 1 - Math.exp(-5.0 * dt);
    mouseX += (targetMouseX - mouseX) * k;
    mouseY += (targetMouseY - mouseY) * k;
    hover += (targetHover - hover) * k;
    color[0] += (targetColor[0] - color[0]) * k;
    color[1] += (targetColor[1] - color[1]) * k;
    color[2] += (targetColor[2] - color[2]) * k;
    if (pulseVal > 0.002) {
      pulseVal *= Math.exp(-3.8 * dt);
    } else {
      pulseVal = 0;
    }

    renderFrame(elapsed);
    rafId = requestAnimationFrame(loop);
  };

  const start = (): void => {
    if (rafId || !isVisible || document.hidden) return;
    lastNow = performance.now();
    rafId = requestAnimationFrame(loop);
  };

  const stop = (): void => {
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
    ro.observe(consoleEl);
  } else {
    window.addEventListener("resize", resize);
  }

  if (typeof IntersectionObserver !== "undefined") {
    const io = new IntersectionObserver(
      (entries) => {
        isVisible = Boolean(entries[0]?.isIntersecting);
        if (isVisible) start();
        else stop();
      },
      { threshold: 0.02 },
    );
    io.observe(consoleEl);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else start();
  });

  start();

  return { setStage, pulse };
}
