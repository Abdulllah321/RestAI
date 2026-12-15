/**
 * Framework-Agnostic ThinkingOrb Controller (thinking-orbs/engine)
 *
 * Renders the real `thinking-orbs` 2D canvas engine on `[data-thinking-orb]`
 * with zero React overhead, DPR <= 2, IntersectionObserver + visibilitychange
 * pausing, reduced-motion static frame, and live state switching.
 */

import {
  MODE_FRAMES,
  paintFrame,
  resolvePreset,
  type OrbSize,
  type OrbState,
} from "thinking-orbs/engine";

const VALID_STATES = new Set<OrbState>([
  "working",
  "searching",
  "solving",
  "listening",
  "connecting",
  "weaving",
  "composing",
  "breathing",
  "shaping",
]);

const STATE_LABELS: Record<OrbState, string> = {
  working: "AI Voice Waiter working",
  searching: "AI Voice Waiter checking kitchen stock",
  solving: "AI Voice Waiter solving",
  listening: "AI Voice Waiter listening",
  connecting: "AI Voice Waiter connecting",
  weaving: "AI Voice Waiter weaving",
  composing: "AI Voice Waiter composing order",
  breathing: "AI Voice Waiter ready",
  shaping: "AI Voice Waiter shaping response",
};

export interface ThinkingOrbHandle {
  setState: (state: string) => void;
}

export function initThinkingOrb(reducedMotion: boolean): ThinkingOrbHandle | null {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-thinking-orb]");
  if (!canvas) return null;

  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const rawSize = Number(canvas.dataset.orbSize ?? "64");
  const size: OrbSize = rawSize <= 24 ? 20 : 64;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  canvas.width = Math.round(size * dpr);
  canvas.height = Math.round(size * dpr);

  const normalizeState = (s: string | undefined): OrbState =>
    s && VALID_STATES.has(s as OrbState) ? (s as OrbState) : "listening";

  let currentState: OrbState = normalizeState(canvas.dataset.orbState);
  let preset = resolvePreset(currentState, size);
  let frameFn = MODE_FRAMES[preset.mode];

  const drawFrame = (tSec: number): void => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    paintFrame(ctx, frameFn(size, tSec, preset.opts), true);
  };

  const applyState = (next: string): void => {
    const resolved = normalizeState(next);
    if (resolved === currentState) return;
    currentState = resolved;
    preset = resolvePreset(currentState, size);
    frameFn = MODE_FRAMES[preset.mode];
    canvas.dataset.orbState = currentState;
    canvas.setAttribute("aria-label", STATE_LABELS[currentState]);
    if (reducedMotion) {
      drawFrame(0.6);
    }
  };

  if (reducedMotion) {
    drawFrame(0.6);
    return { setState: applyState };
  }

  let rafId = 0;
  let running = false;
  let visible = true;

  const loop = (): void => {
    if (!running) return;
    drawFrame((performance.now() / 1000) * preset.speed);
    rafId = requestAnimationFrame(loop);
  };

  const start = (): void => {
    if (running || !visible || document.hidden) return;
    running = true;
    rafId = requestAnimationFrame(loop);
  };

  const stop = (): void => {
    running = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  // Render first frame immediately
  drawFrame((performance.now() / 1000) * preset.speed);

  if (typeof IntersectionObserver !== "undefined") {
    const io = new IntersectionObserver(
      (entries) => {
        visible = Boolean(entries[0]?.isIntersecting);
        if (visible && !document.hidden) start();
        else stop();
      },
      { threshold: 0.05 },
    );
    io.observe(canvas);
  } else {
    start();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else if (visible) start();
  });

  return { setState: applyState };
}
