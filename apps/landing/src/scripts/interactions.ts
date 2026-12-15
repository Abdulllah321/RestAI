/**
 * RestAI Landing Interactions — Connected Full-Workflow Command Console,
 * Interactive Sculta Service Bell, Hero & Console Shaders, ThinkingOrb,
 * Mobile Bottom Sheet & transitions.dev Orchestrators.
 */

import { initHeroShader } from "./hero-shader";
import { initConsoleShader, type ConsoleShaderHandle } from "./console-shader";
import { initScultaViewer } from "./sculta-viewer";
import { initThinkingOrb, type ThinkingOrbHandle } from "./thinking-orb";

const prefersReducedMotion = (): boolean =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const hasFineHover = (): boolean =>
  window.matchMedia("(hover: hover) and (pointer: fine)").matches;

/** Apple progressive boundary resistance (rubber-banding). */
function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

function readCssMs(name: string, fallback: number): number {
  const str = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const num = parseFloat(str);
  if (!Number.isFinite(num)) return fallback;
  return str.endsWith("ms") ? num : str.endsWith("s") ? num * 1000 : num;
}

interface SpringOptions {
  damping: number;
  response: number;
}

/**
 * Interruptible 1D damped harmonic oscillator driven by requestAnimationFrame.
 */
class SpringDriver {
  private rafId = 0;
  private running = false;
  private value = 0;
  private velocity = 0;
  private target = 0;
  private lastTime = 0;
  private stiffness = 0;
  private dampingCoeff = 0;
  private onUpdate: ((value: number) => void) | null = null;
  private onComplete: (() => void) | null = null;

  get isRunning(): boolean {
    return this.running;
  }

  start(
    from: number,
    to: number,
    initialVelocity: number,
    options: SpringOptions,
    onUpdate: (value: number) => void,
    onComplete?: () => void,
  ): void {
    this.stop();
    this.value = from;
    this.target = to;
    this.velocity = initialVelocity;
    this.onUpdate = onUpdate;
    this.onComplete = onComplete ?? null;

    if (Math.abs(to - from) < 0.5 && Math.abs(initialVelocity) < 5) {
      this.value = to;
      onUpdate(to);
      onComplete?.();
      return;
    }

    const omega = (2 * Math.PI) / Math.max(0.08, options.response);
    this.stiffness = omega * omega;
    this.dampingCoeff = 2 * options.damping * omega;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): { value: number; velocity: number } {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.running = false;
    return { value: this.value, velocity: this.velocity };
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    const dt = Math.min((now - this.lastTime) / 1000, 0.032);
    this.lastTime = now;

    const steps = dt > 0.016 ? 2 : 1;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const displacement = this.value - this.target;
      const force = -this.stiffness * displacement - this.dampingCoeff * this.velocity;
      this.velocity += force * h;
      this.value += this.velocity * h;
    }

    if (Math.abs(this.value - this.target) < 0.35 && Math.abs(this.velocity) < 8) {
      this.value = this.target;
      this.velocity = 0;
      this.running = false;
      this.rafId = 0;
      this.onUpdate?.(this.target);
      this.onComplete?.();
      return;
    }

    this.onUpdate?.(this.value);
    this.rafId = requestAnimationFrame(this.tick);
  };
}

interface PointerSample {
  pos: number;
  time: number;
}

function computeVelocity(samples: PointerSample[]): number {
  if (samples.length < 2) return 0;
  const newest = samples[samples.length - 1];
  let oldest = samples[0];
  for (let i = samples.length - 2; i >= 0; i--) {
    if (newest.time - samples[i].time <= 95) {
      oldest = samples[i];
    } else {
      break;
    }
  }
  const dt = newest.time - oldest.time;
  if (dt <= 1) return 0;
  return ((newest.pos - oldest.pos) / dt) * 1000;
}

function safeSetPointerCapture(el: HTMLElement, pointerId: number): void {
  try {
    el.setPointerCapture(pointerId);
  } catch {
    // Ignore NotFoundError on synthetic/inactive pointers
  }
}

function safeReleasePointerCapture(el: HTMLElement, pointerId: number): void {
  try {
    if (el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
  } catch {
    // Ignore when pointer capture is not active
  }
}

function getLiveTranslateY(el: HTMLElement): number {
  const transform = window.getComputedStyle(el).transform;
  if (!transform || transform === "none") return 0;
  const matrix = new DOMMatrixReadOnly(transform);
  return matrix.m42;
}

/* ==========================================================================
   1. Connected Obsidian Full-Workflow Command Console
   ========================================================================== */
function initWorkflowConsole(consoleShader: ConsoleShaderHandle | null): void {
  const root = document.querySelector<HTMLElement>("[data-workflow-console]");
  if (!root) return;

  const rail = root.querySelector<HTMLElement>("[data-workflow-rail]");
  const stageBtns = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-stage-btn]"));
  const connectors = Array.from(root.querySelectorAll<HTMLElement>("[data-rail-connector]"));
  const panels = Array.from(root.querySelectorAll<HTMLElement>("[data-workflow-panel]"));
  const streamText = root.querySelector<HTMLElement>("[data-wf-stream-text]");
  const streamMeta = root.querySelector<HTMLElement>("[data-wf-stream-meta]");

  if (!rail || stageBtns.length === 0 || panels.length === 0) return;

  const STAGE_TELEMETRY: { text: string; meta: string }[] = [
    {
      text: "Table T-04 check open \u00b7 Shared QR cart synced across 3 stations",
      meta: "WebSocket < 40ms",
    },
    {
      text: "Kitchen Pass live \u00b7 Grill #1084 & Saut\u00e9 #1085 active",
      meta: "3 stations online",
    },
    {
      text: "Northlight Design Dinner \u00b7 64 guests \u00b7 Deposit $4,200 received",
      meta: "Private Terrace",
    },
    {
      text: "Recipe inventory synced \u00b7 Cash drawer balanced ($0.00 variance)",
      meta: "Audit trail ready",
    },
  ];

  let activeStage = Number(root.dataset.activeStage ?? "0") || 0;
  let isScallops86 = false;

  const updateStream = (text: string, meta?: string): void => {
    if (streamText) {
      streamText.textContent = text;
      if (!prefersReducedMotion()) {
        streamText.classList.remove("is-updating");
        void streamText.offsetWidth;
        streamText.classList.add("is-updating");
      }
    }
    if (streamMeta && meta) {
      streamMeta.textContent = meta;
    }
  };

  const pulseConnector = (idx: number): void => {
    if (prefersReducedMotion()) return;
    const conn = connectors[idx];
    if (!conn) return;
    conn.setAttribute("data-active", "true");
    conn.classList.remove("is-pulsing");
    void conn.offsetWidth;
    conn.classList.add("is-pulsing");
  };

  const setStage = (nextStage: number, options: { updateTelemetry?: boolean } = {}): void => {
    const clamped = Math.max(0, Math.min(stageBtns.length - 1, nextStage));
    const changed = clamped !== activeStage;
    activeStage = clamped;
    root.dataset.activeStage = String(clamped);

    stageBtns.forEach((btn, i) => {
      const selected = i === clamped;
      btn.setAttribute("aria-selected", String(selected));
      btn.setAttribute("tabindex", selected ? "0" : "-1");
    });

    connectors.forEach((conn, i) => {
      conn.setAttribute("data-active", String(i < clamped));
    });

    panels.forEach((panel, i) => {
      const isCurrent = i === clamped;
      panel.dataset.active = String(isCurrent);
      panel.hidden = !isCurrent;
      if (isCurrent && changed && !prefersReducedMotion()) {
        panel.classList.remove("is-entering");
        void panel.offsetWidth;
        panel.classList.add("is-entering");
      }
    });

    consoleShader?.setStage(clamped);

    if (options.updateTelemetry !== false && STAGE_TELEMETRY[clamped]) {
      updateStream(STAGE_TELEMETRY[clamped].text, STAGE_TELEMETRY[clamped].meta);
    }
  };

  // Stage node clicks
  stageBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.stage ?? "0");
      setStage(idx);
    });
  });

  // Keyboard navigation on pipeline rail
  rail.addEventListener("keydown", (e: KeyboardEvent) => {
    let next: number | null = null;
    if (e.key === "ArrowRight") next = (activeStage + 1) % stageBtns.length;
    else if (e.key === "ArrowLeft") next = (activeStage - 1 + stageBtns.length) % stageBtns.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = stageBtns.length - 1;

    if (next !== null) {
      e.preventDefault();
      stageBtns[next]?.focus();
      setStage(next);
    }
  });

  // Interactive workflow actions inside the 4 stages
  const fireBtn = root.querySelector<HTMLButtonElement>('[data-wf-action="fire-order"]');
  const t04Badge = root.querySelector<HTMLElement>('[data-wf-badge="t04"]');
  fireBtn?.addEventListener("click", () => {
    fireBtn.dataset.completed = "true";
    fireBtn.textContent = "Fired to Grill \u00b7 Check #1084";
    if (t04Badge) {
      t04Badge.textContent = "Fired to Grill";
      t04Badge.classList.add("ws-badge--emerald");
    }
    pulseConnector(0);
    consoleShader?.pulse();
    updateStream("Table T-04 fired to Grill & Bar \u00b7 Ticket #1084 routed", "Synced 34ms");
  });

  const toggle86Btn = root.querySelector<HTMLButtonElement>('[data-wf-action="toggle-86"]');
  const badge86 = root.querySelector<HTMLElement>('[data-wf-badge="86-status"]');
  const scallopsState = root.querySelector<HTMLElement>('[data-wf-item-state="scallops"]');
  toggle86Btn?.addEventListener("click", () => {
    isScallops86 = !isScallops86;
    if (isScallops86) {
      toggle86Btn.dataset.completed = "true";
      toggle86Btn.textContent = "Restore Scallops Crudo";
      if (badge86) {
        badge86.textContent = "1 item 86'd";
        badge86.classList.add("ws-badge--danger");
      }
      if (scallopsState) scallopsState.textContent = "86'd \u00b7 Hidden";
      pulseConnector(1);
      consoleShader?.pulse();
      updateStream(
        "Scallops Crudo 86'd \u00b7 Removed from POS & Guest QR menus",
        "Reason logged",
      );
    } else {
      delete toggle86Btn.dataset.completed;
      toggle86Btn.textContent = "86 Scallops Crudo";
      if (badge86) {
        badge86.textContent = "In stock";
        badge86.classList.remove("ws-badge--danger");
      }
      if (scallopsState) scallopsState.textContent = "Available";
      consoleShader?.pulse();
      updateStream("Scallops Crudo restored to POS & Guest QR menus", "Synced 28ms");
    }
  });

  const eventPrepBtn = root.querySelector<HTMLButtonElement>('[data-wf-action="send-event-prep"]');
  const eventBadge = root.querySelector<HTMLElement>('[data-wf-badge="event-prep"]');
  eventPrepBtn?.addEventListener("click", () => {
    eventPrepBtn.dataset.completed = "true";
    eventPrepBtn.textContent = "Banquet Prep Sent \u00b7 64 Guests";
    if (eventBadge) {
      eventBadge.textContent = "Queued in Kitchen";
      eventBadge.classList.add("ws-badge--emerald");
    }
    pulseConnector(2);
    consoleShader?.pulse();
    updateStream(
      "Northlight banquet courses converted to station tickets (64 guests)",
      "4 courses queued",
    );
  });

  const closeShiftBtn = root.querySelector<HTMLButtonElement>('[data-wf-action="close-shift"]');
  const closeBadge = root.querySelector<HTMLElement>('[data-wf-badge="shift-close"]');
  closeShiftBtn?.addEventListener("click", () => {
    closeShiftBtn.dataset.completed = "true";
    closeShiftBtn.textContent = "Shift Closed \u00b7 Audit Logged";
    if (closeBadge) {
      closeBadge.textContent = "Reconciled \u00b7 $0.00 var";
      closeBadge.classList.add("ws-badge--emerald");
    }
    connectors.forEach((_, idx) => pulseConnector(idx));
    consoleShader?.pulse();
    updateStream(
      "Shift drawer reconciled ($3,842.00) \u00b7 Stock deductions committed",
      "Audit #4812",
    );
  });
}

/* ==========================================================================
   2. Bento Tile 1 — Thinking States (#28 / #04) synced with ThinkingOrb
   ========================================================================== */
function initThinkingStatus(orb: ThinkingOrbHandle | null): void {
  const host = document.querySelector<HTMLElement>("[data-thinking-status]");
  if (!host) return;

  let states: string[] = [];
  let orbStates: string[] = [];
  try {
    const parsed = JSON.parse(host.dataset.thinkingStates ?? "[]");
    if (Array.isArray(parsed)) states = parsed.filter((s): s is string => typeof s === "string");
    const parsedOrbs = JSON.parse(host.dataset.orbStates ?? "[]");
    if (Array.isArray(parsedOrbs)) {
      orbStates = parsedOrbs.filter((s): s is string => typeof s === "string");
    }
  } catch {
    return;
  }
  if (states.length < 2) return;

  const longest = states.reduce((a, b) => (b.length > a.length ? b : a), states[0]);
  host.textContent = "";

  const sizer = document.createElement("span");
  sizer.className = "t-think-sizer";
  sizer.setAttribute("aria-hidden", "true");
  sizer.textContent = longest;

  let live = document.createElement("span");
  live.className = "t-think-line";
  live.textContent = states[0];
  live.setAttribute("data-text", states[0]);

  host.append(sizer, live);
  if (orb && orbStates[0]) orb.setState(orbStates[0]);

  if (prefersReducedMotion()) return;

  let idx = 0;
  let visible = true;
  let timer = 0;

  const scheduleNext = (): void => {
    window.clearTimeout(timer);
    if (!visible) return;
    timer = window.setTimeout(() => {
      const swap = readCssMs("--think-swap", 150);
      const gap = readCssMs("--think-gap", 40);
      const leaving = live;
      idx = (idx + 1) % states.length;

      if (orb && orbStates[idx]) {
        orb.setState(orbStates[idx]);
      }

      leaving.classList.add("is-exit");

      const next = document.createElement("span");
      next.className = "t-think-line is-enter-start";
      next.textContent = states[idx];
      next.setAttribute("data-text", states[idx]);
      host.appendChild(next);
      live = next;

      const release = () => {
        void next.offsetWidth;
        next.classList.remove("is-enter-start");
      };

      if (gap > 0) window.setTimeout(release, gap);
      else release();

      window.setTimeout(() => {
        leaving.remove();
        scheduleNext();
      }, swap + gap);
    }, readCssMs("--think-hold", 2400));
  };

  if (typeof IntersectionObserver !== "undefined") {
    const io = new IntersectionObserver(
      (entries) => {
        visible = Boolean(entries[0]?.isIntersecting);
        if (visible) scheduleNext();
        else window.clearTimeout(timer);
      },
      { threshold: 0.1 },
    );
    io.observe(host);
  } else {
    scheduleNext();
  }
}

/* ==========================================================================
   3. Bento Tile 3 — Role Chips Distance-Falloff Lift (transitions.dev #11)
   ========================================================================== */
function initChipGroupHover(): void {
  if (!hasFineHover() || prefersReducedMotion()) return;

  const groups = document.querySelectorAll<HTMLElement>("[data-chip-group]");
  if (!groups.length) return;

  const cs = getComputedStyle(document.documentElement);
  const readNum = (name: string, fb: number): number => {
    const v = parseFloat(cs.getPropertyValue(name));
    return Number.isFinite(v) ? v : fb;
  };
  const readEase = (name: string, fb: string): string =>
    cs.getPropertyValue(name).trim() || fb;

  groups.forEach((group) => {
    const chips = Array.from(group.querySelectorAll<HTMLElement>("[data-chip-item]"));
    if (!chips.length) return;

    const setShifts = (activeIdx: number | null, phase: "in" | "out"): void => {
      const lift = readNum("--avatar-lift", -4);
      const falloff = readNum("--avatar-falloff", 0.45);
      const scale = readNum("--avatar-scale", 1.05);
      const tf =
        phase === "out"
          ? readEase("--avatar-ease-out", "cubic-bezier(0.34, 3.85, 0.64, 1)")
          : readEase("--avatar-ease-in", "cubic-bezier(0.22, 1, 0.36, 1)");

      chips.forEach((chip, i) => {
        chip.style.transitionTimingFunction = tf;
        if (activeIdx === null) {
          chip.style.setProperty("--shift", "0px");
          chip.style.setProperty("--scale-active", "1");
          return;
        }
        const d = Math.abs(i - activeIdx);
        chip.style.setProperty("--shift", `${(lift * Math.pow(falloff, d)).toFixed(3)}px`);
        chip.style.setProperty("--scale-active", i === activeIdx ? String(scale) : "1");
      });
    };

    chips.forEach((chip, i) => {
      chip.addEventListener("mouseenter", () => setShifts(i, "in"));
    });
    group.addEventListener("mouseleave", () => setShifts(null, "out"));
  });
}

/* ==========================================================================
   4. Bento Tile 5 — Subtle Live Number Cross-Fade (transitions.dev #36)
   ========================================================================== */
function initLiveNumbers(): void {
  const els = document.querySelectorAll<HTMLElement>("[data-live-number]");
  if (!els.length || prefersReducedMotion()) return;

  els.forEach((el) => {
    let values: string[] = [];
    try {
      const parsed = JSON.parse(el.dataset.values ?? "[]");
      if (Array.isArray(parsed)) values = parsed.filter((v): v is string => typeof v === "string");
    } catch {
      return;
    }
    if (values.length < 2) return;

    let idx = 0;
    let visible = true;
    let timer = 0;

    const renderSwap = (prevStr: string, nextStr: string, dir: 1 | -1): void => {
      const sameLength = prevStr.length === nextStr.length;
      el.style.setProperty("--subtle-dir", String(dir));
      el.setAttribute("aria-label", nextStr);
      el.classList.remove("is-animating");
      el.replaceChildren();

      [...nextStr].forEach((ch, i) => {
        if (sameLength && prevStr[i] === ch) {
          el.append(ch);
          return;
        }
        const slot = document.createElement("span");
        slot.className = "t-subtle-slot";
        if (sameLength) {
          const oldSpan = document.createElement("span");
          oldSpan.className = "t-subtle-old";
          oldSpan.setAttribute("aria-hidden", "true");
          oldSpan.textContent = prevStr[i];
          slot.appendChild(oldSpan);
        }
        const newSpan = document.createElement("span");
        newSpan.className = "t-subtle-new";
        newSpan.textContent = ch;
        slot.appendChild(newSpan);
        el.appendChild(slot);
      });

      void el.offsetHeight;
      el.classList.add("is-animating");
    };

    const tick = (): void => {
      window.clearTimeout(timer);
      if (!visible) return;
      timer = window.setTimeout(() => {
        const prev = values[idx];
        const nextIdx = (idx + 1) % values.length;
        const next = values[nextIdx];
        const dir: 1 | -1 = nextIdx > idx ? 1 : -1;
        idx = nextIdx;
        renderSwap(prev, next, dir);
        tick();
      }, 3400);
    };

    if (typeof IntersectionObserver !== "undefined") {
      const io = new IntersectionObserver(
        (entries) => {
          visible = Boolean(entries[0]?.isIntersecting);
          if (visible) tick();
          else window.clearTimeout(timer);
        },
        { threshold: 0.1 },
      );
      io.observe(el);
    } else {
      tick();
    }
  });
}

/* ==========================================================================
   5. Mobile Bottom Sheet — 1:1 Vertical Drag-to-Dismiss + Linked Backdrop
   ========================================================================== */
function initMobileSheet(): void {
  const root = document.querySelector<HTMLElement>("[data-sheet-root]");
  const openBtn = document.querySelector<HTMLButtonElement>("[data-sheet-open]");
  if (!root || !openBtn) return;

  const backdrop = root.querySelector<HTMLElement>("[data-sheet-backdrop]");
  const panel = root.querySelector<HTMLElement>("[data-sheet-panel]");
  const handle = root.querySelector<HTMLElement>("[data-sheet-handle]");
  const body = root.querySelector<HTMLElement>("[data-sheet-body]");
  const closeEls = Array.from(root.querySelectorAll<HTMLElement>("[data-sheet-close]"));

  if (!backdrop || !panel) return;

  const spring = new SpringDriver();
  let closeTimer = 0;
  let previouslyFocused: HTMLElement | null = null;
  let currentY = 0;

  const getPanelHeight = (): number => Math.max(panel.offsetHeight, 320);

  const applySheetPosition = (y: number): void => {
    currentY = y;
    const height = getPanelHeight();
    panel.style.transform = `translate3d(0, ${y}px, 0)`;
    const progress = Math.max(0, Math.min(1, 1 - Math.max(0, y) / height));
    backdrop.style.opacity = String(progress);
  };

  const clearInlineStyles = (): void => {
    panel.style.transform = "";
    backdrop.style.opacity = "";
    delete root.dataset.animating;
  };

  const finalizeClose = (): void => {
    spring.stop();
    window.clearTimeout(closeTimer);
    root.dataset.state = "closed";
    root.setAttribute("aria-hidden", "true");
    openBtn.setAttribute("aria-expanded", "false");
    document.body.classList.remove("sheet-locked");
    clearInlineStyles();
    currentY = 0;
    previouslyFocused?.focus();
    previouslyFocused = null;
  };

  const openSheet = (): void => {
    spring.stop();
    window.clearTimeout(closeTimer);
    clearInlineStyles();

    previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : openBtn;

    document.body.classList.add("sheet-locked");
    root.dataset.state = "open";
    root.setAttribute("aria-hidden", "false");
    openBtn.setAttribute("aria-expanded", "true");
    currentY = 0;

    const closeBtn = panel.querySelector<HTMLElement>("button[data-sheet-close]");
    requestAnimationFrame(() => {
      closeBtn?.focus();
    });
  };

  const closeSheet = (fromVelocity?: number): void => {
    const state = root.dataset.state;
    if (state === "closed") return;

    spring.stop();
    window.clearTimeout(closeTimer);
    root.dataset.state = "closing";
    root.setAttribute("aria-hidden", "true");
    openBtn.setAttribute("aria-expanded", "false");

    if (prefersReducedMotion()) {
      clearInlineStyles();
      closeTimer = window.setTimeout(finalizeClose, 190);
      return;
    }

    if (typeof fromVelocity === "number") {
      const targetY = getPanelHeight();
      root.dataset.animating = "true";
      spring.start(
        currentY,
        targetY,
        Math.max(0, fromVelocity),
        { damping: 1.0, response: 0.25 },
        (y) => applySheetPosition(y),
        finalizeClose,
      );
      return;
    }

    clearInlineStyles();
    closeTimer = window.setTimeout(finalizeClose, 440);
  };

  openBtn.addEventListener("click", () => {
    if (root.dataset.state === "open") closeSheet();
    else openSheet();
  });

  backdrop.addEventListener("click", () => closeSheet());
  closeEls.forEach((el) => el.addEventListener("click", () => closeSheet()));

  document.addEventListener("keydown", (e: KeyboardEvent) => {
    if (root.dataset.state !== "open" && root.dataset.state !== "dragging") return;

    if (e.key === "Escape") {
      e.preventDefault();
      closeSheet();
      return;
    }

    if (e.key === "Tab") {
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  let activePointerId: number | null = null;
  let dragPhase: "idle" | "pending" | "dragging" = "idle";
  let startY = 0;
  let startX = 0;
  let startSheetY = 0;
  let samples: PointerSample[] = [];
  const HYSTERESIS = 8;

  const startDrag = (e: PointerEvent): void => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (activePointerId !== null) return;

    const state = root.dataset.state;
    if (state !== "open" && state !== "closing") return;

    const target = e.target as HTMLElement | null;
    const isOnHandle = Boolean(handle && target && handle.contains(target));

    if (!isOnHandle && body && target && body.contains(target) && body.scrollTop > 0) {
      return;
    }

    if (state === "closing" || spring.isRunning) {
      spring.stop();
      window.clearTimeout(closeTimer);
      currentY = Math.max(0, getLiveTranslateY(panel));
      applySheetPosition(currentY);
    }

    activePointerId = e.pointerId;
    dragPhase = isOnHandle ? "dragging" : "pending";
    startY = e.clientY;
    startX = e.clientX;
    startSheetY = currentY;
    samples = [{ pos: e.clientY, time: performance.now() }];

    if (isOnHandle) {
      safeSetPointerCapture(panel, e.pointerId);
      root.dataset.state = "dragging";
      delete root.dataset.animating;
      applySheetPosition(startSheetY);
    }
  };

  const moveDrag = (e: PointerEvent): void => {
    if (e.pointerId !== activePointerId) return;

    const dy = e.clientY - startY;
    const dx = e.clientX - startX;

    if (dragPhase === "pending") {
      if (Math.abs(dy) < HYSTERESIS && Math.abs(dx) < HYSTERESIS) return;

      if (dy <= 0 || Math.abs(dx) > Math.abs(dy)) {
        activePointerId = null;
        dragPhase = "idle";
        return;
      }

      dragPhase = "dragging";
      safeSetPointerCapture(panel, e.pointerId);
      root.dataset.state = "dragging";
      delete root.dataset.animating;
      startY = e.clientY;
      startSheetY = currentY;
      samples = [{ pos: e.clientY, time: performance.now() }];
      return;
    }

    if (dragPhase !== "dragging") return;

    const rawY = startSheetY + (e.clientY - startY);
    const height = getPanelHeight();
    const y = rawY >= 0 ? rawY : rubberband(rawY, height, 0.25);

    applySheetPosition(y);

    samples.push({ pos: e.clientY, time: performance.now() });
    if (samples.length > 8) samples.shift();
  };

  const endDrag = (e: PointerEvent, cancelled: boolean): void => {
    if (e.pointerId !== activePointerId) return;
    const wasDragging = dragPhase === "dragging";

    if (wasDragging) {
      safeReleasePointerCapture(panel, e.pointerId);
    }

    activePointerId = null;
    dragPhase = "idle";

    if (!wasDragging) return;

    const height = getPanelHeight();
    const vy = computeVelocity(samples);
    const vyMs = vy / 1000;

    const shouldDismiss =
      !cancelled && (currentY > height * 0.35 || (vyMs > 0.35 && currentY > 20));

    if (shouldDismiss) {
      closeSheet(vy);
      return;
    }

    if (prefersReducedMotion()) {
      root.dataset.state = "open";
      clearInlineStyles();
      currentY = 0;
      return;
    }

    root.dataset.state = "open";
    root.dataset.animating = "true";
    const hasUpwardFlick = vy < -200;
    spring.start(
      currentY,
      0,
      vy,
      hasUpwardFlick ? { damping: 0.88, response: 0.3 } : { damping: 1.0, response: 0.26 },
      (y) => applySheetPosition(y),
      () => {
        clearInlineStyles();
        currentY = 0;
      },
    );
  };

  panel.addEventListener("pointerdown", startDrag);
  panel.addEventListener("pointermove", moveDrag);
  panel.addEventListener("pointerup", (e) => endDrag(e, false));
  panel.addEventListener("pointercancel", (e) => endDrag(e, true));
}

/* ==========================================================================
   6. FAQ Disclosure (transitions.dev #21) & Success Check Calibration (#10)
   ========================================================================== */
function initFaqDisclosure(): void {
  const items = document.querySelectorAll<HTMLElement>("[data-faq-item]");
  if (!items.length) return;

  items.forEach((item) => {
    const trigger = item.querySelector<HTMLButtonElement>("[data-faq-trigger]");
    if (!trigger) return;

    trigger.addEventListener("click", () => {
      const isOpen = item.dataset.open === "true";
      const next = !isOpen;
      item.dataset.open = String(next);
      trigger.setAttribute("aria-expanded", String(next));
    });
  });
}

function initSuccessCheckCalibration(): void {
  const path = document.querySelector<SVGPathElement>("[data-check-path]");
  if (!path || typeof path.getTotalLength !== "function") return;
  const len = Math.ceil(path.getTotalLength()) + 1;
  path.style.strokeDasharray = String(len);
  path.style.strokeDashoffset = String(len);
}

/* ==========================================================================
   7. Footer Interactive Full-Width Wordmark (Damped SVG Spotlight Tracking)
   ========================================================================== */
function initFooterWordmark(reducedMotion: boolean): void {
  if (!hasFineHover()) return;

  const wrap = document.querySelector<HTMLElement>("[data-footer-wordmark]");
  const spot = wrap?.querySelector<SVGRadialGradientElement>("[data-wordmark-spot]");
  if (!wrap || !spot) return;

  let targetX = 50;
  let targetY = 50;
  let curX = 50;
  let curY = 50;
  let hovering = false;
  let rafId = 0;
  let lastNow = 0;

  const applySpot = (x: number, y: number): void => {
    spot.setAttribute("cx", `${x.toFixed(2)}%`);
    spot.setAttribute("cy", `${y.toFixed(2)}%`);
  };

  const tick = (now: number): void => {
    const dt = Math.min((now - lastNow) / 1000, 0.05);
    lastNow = now;

    const k = 1 - Math.exp(-14 * dt);
    curX += (targetX - curX) * k;
    curY += (targetY - curY) * k;
    applySpot(curX, curY);

    if (hovering || Math.hypot(targetX - curX, targetY - curY) > 0.08) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = 0;
    }
  };

  const updatePointer = (e: PointerEvent): void => {
    const rect = wrap.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    targetX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    targetY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));

    if (reducedMotion) {
      curX = targetX;
      curY = targetY;
      applySpot(curX, curY);
      return;
    }

    if (!rafId) {
      lastNow = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  };

  wrap.addEventListener("pointerenter", (e: PointerEvent) => {
    hovering = true;
    wrap.dataset.hovering = "true";
    updatePointer(e);
  });

  wrap.addEventListener("pointermove", updatePointer, { passive: true });

  wrap.addEventListener("pointerleave", () => {
    hovering = false;
    delete wrap.dataset.hovering;
  });
}

/* ==========================================================================
   Bootstrap
   ========================================================================== */
function init(): void {
  const reduced = prefersReducedMotion();
  initHeroShader(reduced);
  const consoleShader = initConsoleShader(reduced);
  initScultaViewer(reduced);
  initWorkflowConsole(consoleShader);
  const orb = initThinkingOrb(reduced);
  initThinkingStatus(orb);
  initChipGroupHover();
  initLiveNumbers();
  initMobileSheet();
  initFaqDisclosure();
  initSuccessCheckCalibration();
  initFooterWordmark(reduced);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
