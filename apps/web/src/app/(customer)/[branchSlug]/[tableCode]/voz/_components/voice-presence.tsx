"use client";

import { motion, useReducedMotion } from "motion/react";
import type { VoiceState } from "@/hooks/use-voice-agent";
import FluidOrb from "./fluid-orb";

/**
 * Quién está hablando, sin decirlo con palabras.
 *
 * Las dos voces se turnan en esta pantalla y ahora comparten un solo elemento:
 * el orbe. Antes eran una línea de luz en el borde inferior —luz para el
 * mesero, aliento para el comensal—, pero la señal vivía donde nadie mira: el
 * comensal habla a la mesa, no al borde de la pantalla, y el orbe se ve desde
 * cualquier ángulo de la tablet.
 *
 * La materia vuelve a decir quién tiene el turno, sin cambiar de forma:
 *
 * - El mesero es ÁMBAR PLENO: cuando habla, el fluido corre rápido y el color
 *   llena el orbe con su propia amplitud.
 * - El comensal es BRASA: mismo orbe, más quieto y tenue, que crece apenas con
 *   su voz. Nadie necesita saber cuál de los dos es; solo que la pantalla
 *   escucha y responde.
 *
 * El nivel llega suavizado desde los transports (ataque rápido, caída lenta) y
 * el orbe lo re-suaviza: dos capas de calma antes de mover un píxel.
 */

interface VoicePresenceProps {
  state: VoiceState;
  /** Amplitud de la voz del MESERO, 0–1. */
  level: number;
  /** Amplitud de la voz del COMENSAL, 0–1. */
  inputLevel?: number;
}

const STATE_LABEL: Record<VoiceState, string | null> = {
  idle: null,
  connecting: "Conectando",
  listening: "Te escucho",
  thinking: null,
  speaking: null,
  error: null,
};

/**
 * Suelo de ruido.
 *
 * Un comedor nunca está en silencio: cubiertos, música, la mesa de al lado. Sin
 * este umbral el orbe hierve solo toda la noche, y una señal que está siempre
 * encendida deja de ser una señal. Por debajo de esto, quieta.
 */
export const SUELO_DE_RUIDO = 0.08;

/**
 * Convierte la amplitud cruda del micro en "cuánta voz hay", 0–1.
 *
 * Reescala en vez de recortar: si se limitara a ignorar lo bajo, la señal
 * arrancaría de golpe en 0,08 y el orbe saltaría en la primera sílaba en vez de
 * encenderse con ella.
 */
export function vozDelComensal(nivel: number): number {
  if (!Number.isFinite(nivel) || nivel <= SUELO_DE_RUIDO) return 0;
  return Math.min(1, (nivel - SUELO_DE_RUIDO) / (1 - SUELO_DE_RUIDO));
}

/** El ámbar del local, como hex: el shader no lee variables CSS. */
const AJI = "#F2A71B";

export function VoicePresence({ state, level, inputLevel = 0 }: VoicePresenceProps) {
  const reduceMotion = useReducedMotion();
  const label = STATE_LABEL[state];

  const speaking = state === "speaking";
  const listening = state === "listening";
  const thinking = state === "thinking";
  const connecting = state === "connecting";
  const apagado = state === "error";

  // Solo cuenta mientras le toca hablar al comensal: durante la respuesta del
  // mesero, el micro sigue abierto y capta su propia voz por el altavoz.
  const voz = listening ? vozDelComensal(inputLevel) : 0;
  // El mesero manda: su nivel entra tal cual, ya viene suavizado del transport.
  const nivelOrbe = speaking ? Math.min(1, Math.max(0, level)) : voz;

  const brillo = apagado ? 0.22 : connecting ? 0.4 : thinking ? 0.6 : 1;

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
      className="pointer-events-none absolute bottom-[7%] left-1/2 z-10 flex flex-col items-center gap-3"
      style={{ x: "-50%" }}
    >
      {/*
        Mientras piensa no hay ni voz ni transcripción, y un orbe quieto parecería
        colgado: respira despacio, como quien busca la respuesta.
      */}
      <motion.div
        aria-hidden="true"
        animate={
          reduceMotion
            ? { scale: 1 }
            : thinking
              ? { scale: [1, 1.05, 1] }
              : listening && voz === 0
                ? { scale: [1, 1.03, 1] }
                : { scale: 1 }
        }
        transition={
          reduceMotion
            ? { duration: 0 }
            : { duration: thinking ? 1.6 : 3.2, repeat: Infinity, ease: "easeInOut" }
        }
        style={{ opacity: brillo }}
      >
        <FluidOrb size={124} color={AJI} level={nivelOrbe} />
      </motion.div>

      {label && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="flex items-center gap-2.5"
        >
          {/*
            El punto. Late mientras el micro está abierto y nadie habla —eso ya
            dice "estoy encendido"— y se agranda con la voz en cuanto la hay.
          */}
          {listening && (
            <motion.span
              className="h-1.5 w-1.5 rounded-full bg-[var(--aji)]"
              animate={
                voz > 0
                  ? { scale: 1 + voz * 1.6, opacity: 0.55 + voz * 0.45 }
                  : reduceMotion
                    ? { scale: 1, opacity: 0.5 }
                    : { scale: [1, 1.25, 1], opacity: [0.35, 0.6, 0.35] }
              }
              transition={
                voz > 0
                  ? { type: "spring", stiffness: 400, damping: 22 }
                  : reduceMotion
                    ? { duration: 0 }
                    : { duration: 2.4, repeat: Infinity, ease: "easeInOut" }
              }
            />
          )}
          <span className="text-[0.65rem] uppercase tracking-[0.35em] text-[var(--hueso)]/35">
            {label}
          </span>
        </motion.div>
      )}
    </motion.div>
  );
}
