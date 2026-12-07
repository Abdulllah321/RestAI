"use client";

import { useState } from "react";
import Image from "next/image";
import { motion, AnimatePresence } from "motion/react";
import { ShoppingBag, ChevronDown, UtensilsCrossed, ArrowRight } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import type { CartItem } from "@restai/types";
import { glassSurface, glassChip, SPRING, EASE_OUT } from "./glass";

/**
 * El pedido vive en una píldora, no en un cartel.
 *
 * Antes había un panel fijo de 19rem clavado en la esquina: en pantallas
 * estrechas se comía el título del plato y chocababa con el botón de salir.
 * Ahora lo permanente es una píldora compacta —icono, cantidad, total— y el
 * detalle solo aparece cuando se le llama, cayendo desde la propia píldora
 * (el origen del gesto ES el origen de la animación).
 *
 * El contenido sigue siendo el mismo contrato de confianza: foto por línea,
 * modificadores siempre visibles y el total estimado abajo.
 */

interface OrderDockProps {
  items: CartItem[];
  total: number;
  /** Foto por id de plato, para la miniatura de cada línea. */
  imageById: Map<string, string | null | undefined>;
  /** Aviso de que la llamada se corta sola por silencio. */
  idleHint?: string;
  /** Salir a revisar el carrito con las manos. */
  onReview: () => void;
}

export function OrderDock({ items, total, imageById, idleHint, onReview }: OrderDockProps) {
  const [open, setOpen] = useState(false);
  const count = items.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <div className="relative">
      {/* ── Píldora cerrada ─────────────────────────────────────────────── */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex items-center gap-2.5 rounded-full py-2.5 pl-4 pr-3 text-sm text-[var(--hueso)] transition-transform duration-150 active:scale-[0.97]"
        style={glassChip}
      >
        <span className="relative">
          <ShoppingBag className="h-4 w-4 text-[var(--aji)]" />
          {count > 0 && (
            <span className="absolute -right-2 -top-2 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--aji)] px-1 text-[0.58rem] font-semibold tabular-nums leading-none text-[#14100E]">
              {count}
            </span>
          )}
        </span>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={total}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SPRING}
            className="tabular-nums"
          >
            {formatCurrency(total)}
          </motion.span>
        </AnimatePresence>
        <motion.span
          aria-hidden="true"
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.2, ease: EASE_OUT }}
        >
          <ChevronDown className="h-3.5 w-3.5 text-[var(--hueso)]/50" />
        </motion.span>
      </button>

      {/* ── Panel desplegado ────────────────────────────────────────────── */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.96, transition: { duration: 0.18, ease: "easeOut" } }}
            transition={{ duration: 0.24, ease: EASE_OUT }}
            /* Nace de la píldora: sin origin correcto, parece un modal huérfano. */
            style={{ ...glassSurface, transformOrigin: "top right" }}
            className="absolute right-0 top-full z-40 mt-3 w-[min(19rem,78vw)] overflow-hidden rounded-[24px]"
          >
            <header className="flex items-baseline justify-between px-5 pb-2 pt-4">
              <h3 className="text-[0.62rem] uppercase tracking-[0.32em] text-[var(--hueso)]/55">
                Your order
              </h3>
              <span className="text-[0.62rem] tabular-nums text-[var(--hueso)]/35">{count}</span>
            </header>

            <ul className="max-h-[38vh] space-y-1 overflow-y-auto px-3 pb-1">
              <AnimatePresence initial={false}>
                {items.map((line) => (
                  <motion.li
                    key={line.lineId}
                    layout
                    initial={{ opacity: 0, x: 20, height: 0 }}
                    animate={{ opacity: 1, x: 0, height: "auto" }}
                    exit={{ opacity: 0, x: 20, height: 0 }}
                    transition={SPRING}
                    className="flex items-center gap-3 rounded-2xl px-2 py-2"
                  >
                    <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-xl bg-[var(--ceniza)]">
                      {imageById.get(line.menuItemId) ? (
                        <Image
                          src={imageById.get(line.menuItemId) as string}
                          alt=""
                          fill
                          unoptimized
                          sizes="44px"
                          className="object-cover"
                        />
                      ) : (
                        <div className="grid h-full w-full place-items-center">
                          <UtensilsCrossed className="h-4 w-4 text-[var(--hueso)]/25" />
                        </div>
                      )}
                      {line.quantity > 1 && (
                        <span className="absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-[var(--aji)] px-1 text-[0.6rem] font-semibold tabular-nums text-[#14100E]">
                          {line.quantity}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[0.82rem] leading-tight text-[var(--hueso)]">
                        {line.name}
                      </p>
                      {line.modifiers.length > 0 && (
                        <p className="truncate text-[0.7rem] leading-tight text-[var(--aji)]/80">
                          {line.modifiers.map((m) => m.name).join(" · ")}
                        </p>
                      )}
                      {line.notes && (
                        <p className="truncate text-[0.7rem] italic leading-tight text-[var(--hueso)]/40">
                          {line.notes}
                        </p>
                      )}
                    </div>

                    <span className="shrink-0 text-[0.78rem] tabular-nums text-[var(--hueso)]/55">
                      {formatCurrency(
                        (line.unitPrice + line.modifiers.reduce((s, m) => s + m.price, 0)) *
                          line.quantity,
                      )}
                    </span>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>

            <footer
              className="flex items-baseline justify-between px-5 py-3.5"
              style={{ boxShadow: "inset 0 1px 0 rgba(247,241,232,0.1)" }}
            >
              {/* "Estimado": esta cuenta la revalida el servidor al confirmar. */}
              <span className="text-[0.62rem] uppercase tracking-[0.3em] text-[var(--hueso)]/45">
                Estimated total
              </span>
              <AnimatePresence mode="popLayout" initial={false}>
                <motion.span
                  key={total}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  transition={SPRING}
                  className="text-lg font-medium tabular-nums text-[var(--hueso)]"
                >
                  {formatCurrency(total)}
                </motion.span>
              </AnimatePresence>
            </footer>

            <button
              type="button"
              onClick={onReview}
              className="flex w-full items-center justify-between border-t border-[var(--hueso)]/10 px-5 py-3.5 text-left text-sm text-[var(--aji)] transition-colors active:bg-[var(--aji)]/10"
            >
              Review &amp; pay
              <ArrowRight className="h-4 w-4" />
            </button>

            {idleHint && (
              <p className="px-5 pb-3.5 pt-2.5 text-[0.68rem] leading-snug text-[var(--hueso)]/35">
                {idleHint}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
