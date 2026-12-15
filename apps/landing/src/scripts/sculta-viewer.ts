/**
 * Zero-Dependency WebGL2 Sculta 3D Service Bell + Web Audio Chime
 *
 * - Loads binary glTF 2.0 (`/models/restai-emblem.glb`) and renders with
 *   3-point studio Cook-Torrance GGX PBR + hemisphere IBL + ACES tonemap.
 * - Click/tap (< 6px travel) or Enter/Space rings a synthesized warm brass
 *   service bell ("ding!") via Web Audio API, triggers a damped 3D spring
 *   plunger dip + wobble + specular flash + ripple + ephemeral service cue.
 * - Drag (>= 6px travel) orbits the 3D bell smoothly without ringing it.
 * - Falls back silently to the static studio PNG (.sculta-fallback) when WebGL2
 *   is unavailable or prefers-reduced-motion is active (while keeping bell
 *   audio + service cue functional!).
 */

const VERT_SRC = `#version 300 es
precision highp float;

layout(location = 0) in vec3 a_position;
layout(location = 1) in vec3 a_normal;

uniform mat4 u_mvp;
uniform mat4 u_model;

out vec3 v_worldPos;
out vec3 v_normal;

void main() {
  vec4 worldPos = u_model * vec4(a_position, 1.0);
  v_worldPos = worldPos.xyz;
  v_normal = normalize(mat3(u_model) * a_normal);
  gl_Position = u_mvp * vec4(a_position, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec3 v_worldPos;
in vec3 v_normal;

uniform vec3 u_cameraPos;
uniform vec4 u_baseColor;
uniform float u_metallic;
uniform float u_roughness;
uniform float u_ringGlow;

out vec4 fragColor;

const float PI = 3.14159265359;

float distributionGGX(vec3 N, vec3 H, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float NdotH = max(dot(N, H), 0.0);
  float NdotH2 = NdotH * NdotH;
  float denom = NdotH2 * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 0.0001);
}

float geometrySchlickGGX(float NdotV, float roughness) {
  float r = roughness + 1.0;
  float k = (r * r) / 8.0;
  return NdotV / max(NdotV * (1.0 - k) + k, 0.0001);
}

float geometrySmith(vec3 N, vec3 V, vec3 L, float roughness) {
  return geometrySchlickGGX(max(dot(N, V), 0.0), roughness) *
         geometrySchlickGGX(max(dot(N, L), 0.0), roughness);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 evalLight(vec3 N, vec3 V, vec3 L, vec3 lightColor, vec3 albedo, float metallic, float roughness, vec3 F0) {
  vec3 H = normalize(V + L);
  float NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 0.0) return vec3(0.0);

  float NDF = distributionGGX(N, H, roughness);
  float G = geometrySmith(N, V, L, roughness);
  vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);

  vec3 spec = (NDF * G * F) / max(4.0 * max(dot(N, V), 0.0) * NdotL, 0.001);
  vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
  return (kD * albedo / PI + spec) * lightColor * NdotL;
}

vec3 tonemapACES(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 N = normalize(v_normal);
  vec3 V = normalize(u_cameraPos - v_worldPos);

  vec3 albedo = u_baseColor.rgb;
  float metallic = clamp(u_metallic, 0.0, 1.0);
  float roughness = clamp(u_roughness, 0.08, 1.0);
  vec3 F0 = mix(vec3(0.04), albedo, metallic);

  // 3-point warm studio lighting rig + subtle specular pulse on chime
  float boost = 1.0 + u_ringGlow * 0.48;
  vec3 keyL  = normalize(vec3(2.4, 3.6, 2.8));
  vec3 fillL = normalize(vec3(-3.0, 1.4, 2.0));
  vec3 rimL  = normalize(vec3(-0.8, 2.2, -3.2));

  vec3 Lo = vec3(0.0);
  Lo += evalLight(N, V, keyL,  vec3(2.55, 2.45, 2.32) * boost, albedo, metallic, roughness, F0);
  Lo += evalLight(N, V, fillL, vec3(0.95, 1.02, 1.15), albedo, metallic, roughness, F0);
  Lo += evalLight(N, V, rimL,  vec3(1.45, 1.18, 0.92) * boost, albedo, metallic, roughness, F0);

  vec3 R = reflect(-V, N);
  float up = N.y * 0.5 + 0.5;
  vec3 envDiffuse = mix(vec3(0.18, 0.16, 0.15), vec3(0.62, 0.60, 0.58), up);
  float specUp = smoothstep(-0.25, 0.85, R.y);
  vec3 envSpec = mix(vec3(0.22, 0.20, 0.20), vec3(1.15, 1.08, 0.98), specUp);
  vec3 F = fresnelSchlick(max(dot(N, V), 0.0), F0);
  vec3 ambient = (1.0 - F) * (1.0 - metallic) * albedo * envDiffuse * 0.72
               + F * envSpec * (1.0 - roughness * 0.65) * (0.85 + u_ringGlow * 0.25);

  vec3 color = tonemapACES(Lo + ambient);
  color = pow(max(color, vec3(0.0)), vec3(1.0 / 2.2));
  fragColor = vec4(color, 1.0);
}
`;

interface GltfAccessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
}

interface GltfBufferView {
  byteOffset?: number;
  byteLength: number;
}

interface GltfMaterial {
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    metallicFactor?: number;
    roughnessFactor?: number;
  };
}

interface GltfPrimitive {
  attributes: { POSITION: number; NORMAL?: number };
  indices: number;
  material?: number;
}

interface GltfJson {
  accessors: GltfAccessor[];
  bufferViews: GltfBufferView[];
  materials?: GltfMaterial[];
  meshes: { primitives: GltfPrimitive[] }[];
}

interface DrawPart {
  vao: WebGLVertexArrayObject;
  count: number;
  indexType: number;
  baseColor: [number, number, number, number];
  metallic: number;
  roughness: number;
}

/* ==========================================================================
   Zero-Dependency Web Audio Brass Service Bell ("ding!")
   ========================================================================== */
let sharedAudioCtx: AudioContext | null = null;

function playServiceBell(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    const ctx = sharedAudioCtx;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.26, now);
    master.connect(ctx.destination);

    // Warm brass counter-bell inharmonic partials (Hz, relative gain, decay seconds)
    const partials: [number, number, number][] = [
      [1046.5, 0.55, 1.85], // C6 fundamental
      [1048.1, 0.28, 1.75], // subtle beating pair for realistic brass shimmer
      [2093.0, 0.24, 1.15], // 2.000x
      [2884.2, 0.16, 0.78], // 2.756x metallic overtone
      [4259.3, 0.09, 0.48], // 4.070x
      [5655.3, 0.05, 0.34], // 5.404x
      [7095.3, 0.03, 0.24], // 6.780x upper shimmer
    ];

    for (const [freq, amp, decay] of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(amp, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + decay);

      osc.connect(gain);
      gain.connect(master);
      osc.start(now);
      osc.stop(now + decay + 0.02);
    }

    // Crisp 12ms band-passed strike transient (metal plunger tap)
    const strikeSamples = Math.max(1, Math.floor(ctx.sampleRate * 0.012));
    const noiseBuf = ctx.createBuffer(1, strikeSamples, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < strikeSamples; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / strikeSamples);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(3400, now);
    filter.Q.setValueAtTime(2.2, now);

    const strikeGain = ctx.createGain();
    strikeGain.gain.setValueAtTime(0.32, now);
    strikeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);

    noise.connect(filter);
    filter.connect(strikeGain);
    strikeGain.connect(master);
    noise.start(now);
  } catch {
    // Audio playback is best-effort
  }
}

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

function mat4Multiply(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[0 * 4 + row] * b[col * 4 + 0] +
        a[1 * 4 + row] * b[col * 4 + 1] +
        a[2 * 4 + row] * b[col * 4 + 2] +
        a[3 * 4 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function mat4Perspective(fovRad: number, aspect: number, near: number, far: number): Float32Array {
  const f = 1 / Math.tan(fovRad / 2);
  const nf = 1 / (near - far);
  const out = new Float32Array(16);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4LookAt(eye: [number, number, number], center: [number, number, number]): Float32Array {
  let zx = eye[0] - center[0];
  let zy = eye[1] - center[1];
  let zz = eye[2] - center[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len;
  zy /= len;
  zz /= len;

  let xx = zz;
  let xy = 0;
  let xz = -zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len;
  xy /= len;
  xz /= len;

  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  return new Float32Array([
    xx,
    yx,
    zx,
    0,
    xy,
    yy,
    zy,
    0,
    xz,
    yz,
    zz,
    0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ]);
}

function mat4Model(
  rx: number,
  ry: number,
  rz: number,
  scale: number,
  center: [number, number, number],
  offsetY: number,
): Float32Array {
  const cx = Math.cos(rx);
  const sx = Math.sin(rx);
  const cy = Math.cos(ry);
  const sy = Math.sin(ry);
  const cz = Math.cos(rz);
  const sz = Math.sin(rz);

  const rotZ = new Float32Array([cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const rotY = new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]);
  const rotX = new Float32Array([1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1]);
  const norm = new Float32Array([
    scale,
    0,
    0,
    0,
    0,
    scale,
    0,
    0,
    0,
    0,
    scale,
    0,
    -center[0] * scale,
    -center[1] * scale + offsetY,
    -center[2] * scale,
    1,
  ]);

  return mat4Multiply(mat4Multiply(rotZ, mat4Multiply(rotX, rotY)), norm);
}

function parseGlb(buffer: ArrayBuffer): { json: GltfJson; bin: Uint8Array } | null {
  const dv = new DataView(buffer);
  if (dv.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) return null;

  let offset = 12;
  let json: GltfJson | null = null;
  let bin: Uint8Array | null = null;

  while (offset + 8 <= dv.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (dataStart + chunkLen > dv.byteLength) break;

    if (chunkType === 0x4e4f534a) {
      const text = new TextDecoder("utf-8").decode(new Uint8Array(buffer, dataStart, chunkLen));
      json = JSON.parse(text) as GltfJson;
    } else if (chunkType === 0x004e4942) {
      bin = new Uint8Array(buffer, dataStart, chunkLen);
    }
    offset = dataStart + chunkLen;
  }

  return json && bin ? { json, bin } : null;
}

const BELL_CUES = [
  "Order up \u00b7 Pass ready",
  "Table 4 \u00b7 Fired to Grill",
  "Kitchen Pass \u00b7 Synced",
];

export function initScultaViewer(reducedMotion: boolean): void {
  const stage = document.querySelector<HTMLElement>("[data-sculta-stage]");
  if (!stage) return;

  const canvas = stage.querySelector<HTMLCanvasElement>("[data-sculta-canvas]");
  const ripple = stage.querySelector<HTMLElement>("[data-bell-ripple]");
  const cue = stage.querySelector<HTMLElement>("[data-bell-cue]");
  const glbSrc = canvas?.dataset.glbSrc;

  // Physical bell spring impulse state (consumed by WebGL2 loop if active)
  let ringEnergy = 0;
  let ringElapsed = 10;
  let cueIndex = 0;
  let cueTimer = 0;

  const triggerRing = (): void => {
    playServiceBell();
    ringEnergy = 1.0;
    ringElapsed = 0;

    if (cue) {
      cue.textContent = BELL_CUES[cueIndex % BELL_CUES.length];
      cueIndex++;
      cue.hidden = false;
      cue.classList.remove("is-visible");
      void cue.offsetWidth;
      cue.classList.add("is-visible");

      window.clearTimeout(cueTimer);
      cueTimer = window.setTimeout(() => {
        cue.classList.remove("is-visible");
        cueTimer = window.setTimeout(() => {
          cue.hidden = true;
        }, 220);
      }, 2200);
    }

    if (ripple && !reducedMotion) {
      ripple.classList.remove("is-ringing");
      void ripple.offsetWidth;
      ripple.classList.add("is-ringing");
    }
  };

  // Keyboard activation (Enter / Space) always works, even under reduced motion
  stage.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      triggerRing();
    }
  });

  // If reduced motion or no WebGL2/GLB, still allow click-to-ring on the static fallback
  const bindFallbackClick = (): void => {
    stage.addEventListener("click", () => triggerRing());
  };

  if (reducedMotion || !canvas || !glbSrc) {
    bindFallbackClick();
    return;
  }

  const gl = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    depth: true,
    premultipliedAlpha: true,
    powerPreference: "low-power",
  });
  if (!gl) {
    bindFallbackClick();
    return;
  }

  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
  if (!vs || !fs) {
    bindFallbackClick();
    return;
  }

  const program = gl.createProgram();
  if (!program) {
    bindFallbackClick();
    return;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    bindFallbackClick();
    return;
  }

  const uMvp = gl.getUniformLocation(program, "u_mvp");
  const uModel = gl.getUniformLocation(program, "u_model");
  const uCam = gl.getUniformLocation(program, "u_cameraPos");
  const uBase = gl.getUniformLocation(program, "u_baseColor");
  const uMetal = gl.getUniformLocation(program, "u_metallic");
  const uRough = gl.getUniformLocation(program, "u_roughness");
  const uRingGlow = gl.getUniformLocation(program, "u_ringGlow");

  fetch(glbSrc)
    .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error("GLB fetch failed"))))
    .then((buf) => {
      const parsed = parseGlb(buf);
      if (!parsed) {
        bindFallbackClick();
        return;
      }

      const { json, bin } = parsed;
      const parts: DrawPart[] = [];
      const minB: [number, number, number] = [Infinity, Infinity, Infinity];
      const maxB: [number, number, number] = [-Infinity, -Infinity, -Infinity];

      const getViewSlice = (accessorIdx: number): Uint8Array => {
        const acc = json.accessors[accessorIdx];
        const bv = json.bufferViews[acc.bufferView];
        const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
        return bin.subarray(start, start + bv.byteLength);
      };

      for (const mesh of json.meshes) {
        for (const prim of mesh.primitives) {
          const posAcc = json.accessors[prim.attributes.POSITION];
          const idxAcc = json.accessors[prim.indices];
          if (!posAcc || !idxAcc) continue;

          if (posAcc.min && posAcc.max) {
            for (let i = 0; i < 3; i++) {
              minB[i] = Math.min(minB[i], posAcc.min[i]);
              maxB[i] = Math.max(maxB[i], posAcc.max[i]);
            }
          }

          const vao = gl.createVertexArray();
          if (!vao) continue;
          gl.bindVertexArray(vao);

          const posBuf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
          gl.bufferData(gl.ARRAY_BUFFER, getViewSlice(prim.attributes.POSITION), gl.STATIC_DRAW);
          gl.enableVertexAttribArray(0);
          gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

          if (typeof prim.attributes.NORMAL === "number") {
            const normBuf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, normBuf);
            gl.bufferData(gl.ARRAY_BUFFER, getViewSlice(prim.attributes.NORMAL), gl.STATIC_DRAW);
            gl.enableVertexAttribArray(1);
            gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
          }

          const idxBuf = gl.createBuffer();
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, getViewSlice(prim.indices), gl.STATIC_DRAW);

          const mat =
            typeof prim.material === "number" ? json.materials?.[prim.material] : undefined;
          const pbr = mat?.pbrMetallicRoughness;
          const bc = pbr?.baseColorFactor ?? [0.85, 0.85, 0.85, 1];

          parts.push({
            vao,
            count: idxAcc.count,
            indexType: idxAcc.componentType,
            baseColor: [bc[0] ?? 1, bc[1] ?? 1, bc[2] ?? 1, bc[3] ?? 1],
            metallic: pbr?.metallicFactor ?? 0.2,
            roughness: pbr?.roughnessFactor ?? 0.4,
          });
        }
      }

      if (!parts.length) {
        bindFallbackClick();
        return;
      }

      const center: [number, number, number] = [
        (minB[0] + maxB[0]) * 0.5,
        (minB[1] + maxB[1]) * 0.5,
        (minB[2] + maxB[2]) * 0.5,
      ];
      const radius = Math.max(
        0.001,
        Math.hypot(maxB[0] - minB[0], maxB[1] - minB[1], maxB[2] - minB[2]) * 0.5,
      );
      const normScale = 1.08 / radius;

      const cameraPos: [number, number, number] = [0, 1.05, 3.25];
      const view = mat4LookAt(cameraPos, [0, 0, 0]);
      let proj = mat4Perspective((34 * Math.PI) / 180, 1, 0.1, 20);
      let vp = mat4Multiply(proj, view);

      const resize = (): void => {
        const rect = stage.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(rect.width * dpr));
        const h = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
          gl.viewport(0, 0, w, h);
          proj = mat4Perspective((34 * Math.PI) / 180, w / h, 0.1, 20);
          vp = mat4Multiply(proj, view);
        }
      };

      resize();
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 0);

      // Interactive pointer tilt, drag-to-orbit (>= 6px), and click-to-ring (< 6px)
      let targetTiltX = 0.08;
      let targetTiltY = 0;
      let tiltX = targetTiltX;
      let tiltY = targetTiltY;
      let dragRotY = 0;
      let dragging = false;
      let downX = 0;
      let downY = 0;
      let lastPointerX = 0;
      let maxTravel = 0;
      let activePtrId: number | null = null;

      stage.addEventListener("pointermove", (e: PointerEvent) => {
        if (dragging && e.pointerId === activePtrId) {
          const travel = Math.hypot(e.clientX - downX, e.clientY - downY);
          if (travel > maxTravel) maxTravel = travel;
          if (maxTravel >= 6) {
            dragRotY += (e.clientX - lastPointerX) * 0.012;
          }
          lastPointerX = e.clientX;
          return;
        }
        if (e.pointerType !== "mouse") return;
        const rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const nx = (e.clientX - rect.left) / rect.width - 0.5;
        const ny = (e.clientY - rect.top) / rect.height - 0.5;
        targetTiltY = nx * 0.52;
        targetTiltX = 0.08 + ny * 0.34;
      });

      stage.addEventListener("pointerleave", () => {
        if (!dragging) {
          targetTiltX = 0.08;
          targetTiltY = 0;
        }
      });

      stage.addEventListener("pointerdown", (e: PointerEvent) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        dragging = true;
        activePtrId = e.pointerId;
        downX = e.clientX;
        downY = e.clientY;
        lastPointerX = e.clientX;
        maxTravel = 0;
        try {
          stage.setPointerCapture(e.pointerId);
        } catch {
          // Ignore on synthetic events
        }
      });

      const endPointer = (e: PointerEvent, cancelled: boolean): void => {
        if (e.pointerId !== activePtrId) return;
        const wasClick = !cancelled && maxTravel < 6;
        dragging = false;
        activePtrId = null;
        try {
          if (stage.hasPointerCapture(e.pointerId)) stage.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
        if (wasClick) {
          triggerRing();
        }
      };

      stage.addEventListener("pointerup", (e) => endPointer(e, false));
      stage.addEventListener("pointercancel", (e) => endPointer(e, true));

      let isVisible = true;
      let rafId = 0;
      let idleAngle = 0.55;
      let lastNow = performance.now();

      const draw = (now: number): void => {
        if (!isVisible || document.hidden) {
          rafId = 0;
          return;
        }
        const dt = Math.min((now - lastNow) / 1000, 0.05);
        lastNow = now;
        if (!dragging) idleAngle += dt * 0.28;

        const k = 1 - Math.exp(-6.5 * dt);
        tiltX += (targetTiltX - tiltX) * k;
        tiltY += (targetTiltY - tiltY) * k;

        // Damped harmonic spring bounce & wobble when bell is rung
        let dipY = 0;
        let wobbleX = 0;
        let wobbleZ = 0;
        let glow = 0;
        if (ringEnergy > 0.002) {
          ringElapsed += dt;
          const env = Math.exp(-4.6 * ringElapsed);
          ringEnergy = env;
          // Brief downward plunger tap + playful damped oscillation
          dipY = -0.14 * Math.exp(-14 * ringElapsed) + 0.05 * env * Math.sin(24 * ringElapsed);
          wobbleZ = 0.22 * env * Math.sin(26 * ringElapsed);
          wobbleX = 0.12 * env * Math.cos(20 * ringElapsed);
          glow = Math.exp(-5.5 * ringElapsed);
        }

        const floatY = Math.sin(now * 0.0016) * 0.032 + dipY;
        const model = mat4Model(
          tiltX + wobbleX,
          idleAngle + tiltY + dragRotY,
          wobbleZ,
          normScale,
          center,
          floatY,
        );
        const mvp = mat4Multiply(vp, model);

        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.useProgram(program);
        gl.uniformMatrix4fv(uMvp, false, mvp);
        gl.uniformMatrix4fv(uModel, false, model);
        gl.uniform3f(uCam, cameraPos[0], cameraPos[1], cameraPos[2]);
        gl.uniform1f(uRingGlow, glow);

        for (const part of parts) {
          gl.bindVertexArray(part.vao);
          gl.uniform4f(
            uBase,
            part.baseColor[0],
            part.baseColor[1],
            part.baseColor[2],
            part.baseColor[3],
          );
          gl.uniform1f(uMetal, part.metallic);
          gl.uniform1f(uRough, part.roughness);
          gl.drawElements(gl.TRIANGLES, part.count, part.indexType, 0);
        }

        rafId = requestAnimationFrame(draw);
      };

      const start = (): void => {
        if (rafId || !isVisible || document.hidden) return;
        lastNow = performance.now();
        rafId = requestAnimationFrame(draw);
      };

      const stop = (): void => {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      };

      if (typeof ResizeObserver !== "undefined") {
        const ro = new ResizeObserver(resize);
        ro.observe(stage);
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
          { threshold: 0.05 },
        );
        io.observe(stage);
      }

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) stop();
        else start();
      });

      draw(performance.now());
      stage.dataset.scultaReady = "true";
    })
    .catch(() => {
      bindFallbackClick();
    });
}
