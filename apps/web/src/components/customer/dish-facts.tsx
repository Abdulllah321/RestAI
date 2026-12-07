"use client";

import { Clock, Flame, Leaf, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Los datos del plato que el comensal necesita ANTES de pedirlo.
 *
 * Todos llegaban ya de la API y ninguno se pintaba en la ficha: el resultado
 * era una pantalla con el nombre, el precio y una línea de descripción, más
 * vacía que la propia fila de la carta. Un plato sin opciones no tenía
 * literalmente nada que enseñar.
 *
 * Cada bloque aparece solo si hay dato. Nada de huecos con guiones: si el local
 * no cargó los alérgenos, no se finge que los tiene.
 */

/** Traducción de alérgenos. Se exporta: la lee también la carta de solo lectura. */
export const ALERGENOS: Record<string, string> = {
  gluten: "gluten",
  crustaceans: "crustaceans",
  eggs: "eggs",
  fish: "fish",
  peanuts: "peanuts",
  soy: "soy",
  milk: "dairy",
  nuts: "tree nuts",
  celery: "celery",
  mustard: "mustard",
  sesame: "sesame",
  sulphites: "sulphites",
  lupin: "lupin",
  molluscs: "molluscs",
  shellfish: "shellfish",
};

export const DIETAS: Record<string, string> = {
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  gluten_free: "Gluten-free",
  dairy_free: "Dairy-free",
  nut_free: "Nut-free",
  halal: "Halal",
  kosher: "Kosher",
  keto: "Keto",
  low_carb: "Low carb",
};

/** Spice level in plain words: "3" means nothing to a guest. */
export const PICANTE = ["", "Mild", "Medium spicy", "Spicy", "Very spicy", "Extra hot"];

export function DishFacts({
  prepTime,
  spiceLevel,
  dietaryTags,
  allergens,
  hasOptions,
}: {
  prepTime?: number | null;
  spiceLevel?: number | null;
  dietaryTags?: string[] | null;
  allergens?: string[] | null;
  /** Sin opciones, conviene decirlo en vez de dejar la ficha en blanco. */
  hasOptions: boolean;
}) {
  const dietas = (dietaryTags ?? []).map((t) => DIETAS[t] ?? t).filter(Boolean);
  const alergenos = (allergens ?? []).map((a) => ALERGENOS[a] ?? a).filter(Boolean);
  const picante = spiceLevel ? PICANTE[Math.min(spiceLevel, 5)] : null;

  const hayChips = !!prepTime || !!picante || dietas.length > 0;
  if (!hayChips && alergenos.length === 0 && hasOptions) return null;

  return (
    <div className="mt-4 space-y-3">
      {hayChips && (
        <div className="flex flex-wrap items-center gap-2">
          {prepTime ? (
            <Chip icon={Clock}>
              Ready in ~{prepTime} min
            </Chip>
          ) : null}
          {picante && (
            <Chip
              icon={Flame}
              className="border-orange-500/40 text-orange-700 dark:text-orange-400"
            >
              {picante}
            </Chip>
          )}
          {dietas.map((d) => (
            <Chip
              key={d}
              icon={Leaf}
              className="border-green-600/40 text-green-700 dark:text-green-400"
            >
              {d}
            </Chip>
          ))}
        </div>
      )}

      {/* Los alérgenos no son un chip más: quien los mira lo hace por salud, y
          tienen que leerse sin buscarlos entre etiquetas de colores. */}
      {alergenos.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <ShieldAlert
            className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400"
            aria-hidden="true"
          />
          <p className="text-[13px] leading-snug text-amber-900 dark:text-amber-200">
            <span className="font-semibold">Contains {alergenos.join(", ")}.</span>{" "}
            If you have any allergies, let your waiter know before ordering.
          </p>
        </div>
      )}

      {!hasOptions && (
        <p className="text-[13px] text-muted-foreground">
          This dish is served as is, with no extra options to choose.
        </p>
      )}
    </div>
  );
}

function Chip({
  icon: Icon,
  children,
  className,
}: {
  icon: typeof Clock;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[12.5px] text-muted-foreground",
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {children}
    </span>
  );
}
