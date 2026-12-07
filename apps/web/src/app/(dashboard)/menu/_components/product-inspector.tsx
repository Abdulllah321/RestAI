"use client";

import { useState } from "react";
import { Button } from "@restai/ui/components/button";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@restai/ui/components/select";
import {
  Check,
  Copy,
  Link2,
  Pencil,
  Trash2,
  Unlink,
  UtensilsCrossed,
  X,
  Star,
} from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import {
  useCreateMenuItem,
  useItemModifierGroups,
  useLinkModifierGroup,
  useUnlinkModifierGroup,
  useUpdateMenuItem,
} from "@/hooks/use-menu";
import { Interruptor } from "./controls";
import { ImageUploadButton } from "./image-upload-button";
import { describirRegla, type Producto } from "./menu-filters";

/**
 * La ficha del producto, a la derecha y sin modal.
 *
 * El modal tapaba la lista, así que comparar el precio de este plato con el del
 * de al lado obligaba a cerrarlo, mirar y volver a abrirlo. Aquí la lista sigue
 * visible y el editor cambia con ella.
 *
 * IMPORTANTE: este componente siembra su estado UNA vez, en los inicializadores
 * de `useState`. Quien lo monte debe darle `key={producto.id}` para que React lo
 * remonte al cambiar de plato; sin esa clave, seleccionar otro producto dejaría
 * los campos del anterior.
 */

export function ProductInspector({
  producto,
  categorias,
  gruposDisponibles,
  puedeEditar,
  puedeBorrar,
  puedeCrear,
  puedeAlternar,
  alternandoDisponible,
  alternandoDestacado,
  onAlternarDestacado,
  onCerrar,
  onAlternarDisponible,
  onPedirBorrado,
  onDuplicado,
}: {
  producto: Producto;
  categorias: { id: string; name: string }[];
  gruposDisponibles: any[];
  puedeEditar: boolean;
  puedeBorrar: boolean;
  puedeCrear: boolean;
  puedeAlternar: boolean;
  alternandoDisponible: boolean;
  /** Hay un cambio de "destacado" en vuelo para este plato. */
  alternandoDestacado?: boolean;
  onAlternarDestacado?: () => void;
  onCerrar: () => void;
  onAlternarDisponible: () => void;
  onPedirBorrado: () => void;
  onDuplicado: (nuevoId: string) => void;
}) {
  const actualizar = useUpdateMenuItem();
  const crear = useCreateMenuItem();
  const vincular = useLinkModifierGroup();
  const desvincular = useUnlinkModifierGroup();
  const { data: gruposDelPlato, isLoading: cargandoGrupos } = useItemModifierGroups(
    producto.id,
  );

  const [editando, setEditando] = useState(false);
  const [nombre, setNombre] = useState(producto.name);
  const [descripcion, setDescripcion] = useState(producto.description);
  const [precioSoles, setPrecioSoles] = useState((producto.price / 100).toFixed(2));
  const [categoryId, setCategoryId] = useState(producto.categoryId);
  const [prepMin, setPrepMin] = useState(
    producto.prepMin === null ? "" : String(producto.prepMin),
  );
  const [vinculando, setVinculando] = useState(false);
  const [claveSelect, setClaveSelect] = useState(0);

  const grupos: any[] = gruposDelPlato ?? [];
  const idsVinculados = grupos.map((g) => g.id);
  const sinVincular = gruposDisponibles.filter((g: any) => !idsVinculados.includes(g.id));
  const nombreCategoria =
    categorias.find((c) => c.id === producto.categoryId)?.name ?? "Uncategorized";

  const guardar = async () => {
    const centimos = Math.round(parseFloat(precioSoles) * 100);
    if (!nombre.trim()) {
      toast.error("Product needs a name");
      return;
    }
    if (!Number.isFinite(centimos) || centimos < 0) {
      toast.error("Invalid price amount");
      return;
    }

    try {
      await actualizar.mutateAsync({
        id: producto.id,
        name: nombre.trim(),
        // `null` explícito, no `undefined`: vaciar la descripción tiene que
        // borrarla de verdad, y `undefined` se omite del envío.
        description: descripcion.trim() || null,
        price: centimos,
        categoryId,
        preparationTimeMin: prepMin === "" ? null : parseInt(prepMin, 10),
      });
      toast.success("Product saved");
      setEditando(false);
    } catch (err: any) {
      toast.error("Could not save", { description: err?.message });
    }
  };

  const duplicar = async () => {
    try {
      const creado = await crear.mutateAsync({
        name: `${producto.name} (copy)`,
        description: producto.description || undefined,
        price: producto.price,
        categoryId: producto.categoryId,
        imageUrl: producto.imageUrl || undefined,
        preparationTimeMin: producto.prepMin ?? undefined,
        allergens: producto.allergens,
        dietaryTags: producto.dietaryTags,
        spiceLevel: producto.spiceLevel ?? undefined,
      });
      // La copia nace AGOTADA a propósito: un duplicado con el nombre "(copia)"
      // y el precio del original no debe poder venderse por accidente antes de
      // que alguien lo revise.
      await actualizar.mutateAsync({ id: creado.id, isAvailable: false });
      toast.success("Copy created", {
        description: "Created as sold out so you can review it before selling.",
      });
      onDuplicado(creado.id);
    } catch (err: any) {
      toast.error("Could not duplicate", { description: err?.message });
    }
  };

  const cambiarFoto = async (url: string) => {
    try {
      await actualizar.mutateAsync({ id: producto.id, imageUrl: url });
      toast.success("Photo updated");
    } catch (err: any) {
      toast.error("Could not save photo", { description: err?.message });
    }
  };

  const quitarFoto = async () => {
    try {
      await actualizar.mutateAsync({ id: producto.id, imageUrl: null });
      toast.success("Photo removed");
    } catch (err: any) {
      toast.error("Could not remove photo", { description: err?.message });
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl bg-muted/35">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="p-4">
          {/* Foto
              El plato se ve ENTERO (`object-contain`): esta foto es lo que el
              comensal verá en la carta, así que recortarla aquí escondía
              justo lo que hay que revisar. Los botones van debajo, fuera de
              la imagen, porque flotando encima tapaban el plato. */}
          <div className="space-y-2">
            <div className="relative flex h-40 items-center justify-center overflow-hidden rounded-xl bg-muted">
              {producto.imageUrl ? (
                <>
                  {/* Copia difuminada para rellenar los lados en vez de dejar
                      dos franjas muertas cuando la foto no es apaisada. */}
                  <img
                    src={producto.imageUrl}
                    alt=""
                    aria-hidden
                    className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-xl"
                  />
                  <img
                    src={producto.imageUrl}
                    alt=""
                    className="relative h-full w-full object-contain"
                  />
                </>
              ) : (
                <UtensilsCrossed className="h-8 w-8 text-muted-foreground/40" />
              )}
            </div>
            {puedeEditar && (
              <div className="flex items-center gap-3">
                <ImageUploadButton
                  currentUrl={producto.imageUrl}
                  onUploaded={cambiarFoto}
                  showPreview={false}
                />
                {producto.imageUrl && (
                  <button
                    type="button"
                    onClick={quitarFoto}
                    className="text-[11.5px] font-semibold text-muted-foreground transition-colors hover:text-destructive"
                  >
                    Remove
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Cabecera */}
          {editando ? (
            <div className="mt-4 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="insp-nombre">Name</Label>
                <Input
                  id="insp-nombre"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="insp-desc">Description</Label>
                <textarea
                  id="insp-desc"
                  rows={2}
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="What diners read below the dish name"
                  className="w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="insp-precio">Price (S/)</Label>
                  <Input
                    id="insp-precio"
                    type="number"
                    step="0.01"
                    min="0"
                    value={precioSoles}
                    onChange={(e) => setPrecioSoles(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="insp-prep">Prep (min)</Label>
                  <Input
                    id="insp-prep"
                    type="number"
                    min="0"
                    value={prepMin}
                    onChange={(e) => setPrepMin(e.target.value)}
                    placeholder="Not set"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select value={categoryId} onValueChange={setCategoryId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select category" />
                  </SelectTrigger>
                  <SelectContent>
                    {categorias.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={guardar} disabled={actualizar.isPending}>
                  <Check className="mr-1.5 h-3.5 w-3.5" />
                  {actualizar.isPending ? "Saving…" : "Save"}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditando(false)}
                  disabled={actualizar.isPending}
                >
                  Discard
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="mt-3.5 flex items-start gap-2.5">
                <div className="min-w-0 flex-1">
                  <h3 className="text-[22px] font-extrabold leading-tight tracking-tight">
                    {producto.name}
                  </h3>
                  <p className="mt-1 text-[12.5px] leading-snug text-muted-foreground">
                    {producto.description || "No description. Diners will only see the name."}
                  </p>
                </div>
                {puedeEditar && (
                  <button
                    type="button"
                    onClick={() => setEditando(true)}
                    aria-label="Edit product"
                    className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] bg-muted text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCerrar}
                  aria-label="Close panel"
                  className="flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[9px] bg-muted text-muted-foreground transition-colors hover:text-foreground xl:hidden"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-3.5 grid grid-cols-3 gap-2">
                <Dato titulo="Price" valor={formatCurrency(producto.price)} />
                <Dato
                  titulo="Prep"
                  valor={producto.prepMin === null ? "—" : `${producto.prepMin} min`}
                  alerta={producto.prepMin === null}
                />
                <Dato titulo="Category" valor={nombreCategoria} />
              </div>
            </>
          )}

          {/* Disponibilidad */}
          <div
            className={`mt-2.5 flex items-center gap-2.5 rounded-xl px-3 py-2.5 ${
              producto.isAvailable ? "bg-emerald-500/10" : "bg-amber-500/10"
            }`}
          >
            <Interruptor
              activo={producto.isAvailable}
              disabled={!puedeAlternar || alternandoDisponible}
              etiqueta={
                producto.isAvailable
                  ? `Mark "${producto.name}" as sold out`
                  : `Return "${producto.name}" to the menu`
              }
              onChange={onAlternarDisponible}
            />
            <span
              className={`flex-1 text-[12.5px] font-semibold ${
                producto.isAvailable
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              {producto.isAvailable ? "On the menu" : "Sold out"}
            </span>
            <span className="text-[11px] text-muted-foreground">
              {producto.isAvailable ? "Orderable" : "Not orderable"}
            </span>
          </div>

          {/*
            Anclado en la caja.

            Es lo ÚNICO de esta ficha que no toca la carta del comensal: no cambia
            qué se vende ni a qué precio, solo dónde lo encuentra quien cobra. Por
            eso lo dice en voz alta —"solo en el punto de venta"— en vez de dejar
            que alguien crea que está destacando el plato de cara al cliente.
          */}
          {puedeEditar && onAlternarDestacado && (
            <button
              type="button"
              onClick={onAlternarDestacado}
              disabled={alternandoDestacado}
              aria-pressed={producto.isFeatured}
              className={`mt-2 flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors disabled:opacity-60 ${
                producto.isFeatured
                  ? "bg-amber-500/10 hover:bg-amber-500/[0.15]"
                  : "bg-muted/60 hover:bg-muted"
              }`}
            >
              <Star
                className={`h-4 w-4 shrink-0 ${
                  producto.isFeatured ? "fill-amber-500 text-amber-500" : "text-muted-foreground"
                }`}
              />
              <span className="min-w-0 flex-1">
                <span
                  className={`block text-[12.5px] font-semibold ${
                    producto.isFeatured ? "text-amber-600 dark:text-amber-400" : ""
                  }`}
                >
                  {producto.isFeatured ? "Pinned on POS" : "Pin on POS"}
                </span>
                <span className="block text-[11px] text-muted-foreground">
                  POS only · does not change the diner menu
                </span>
              </span>
            </button>
          )}
        </div>

        {/* Modificadores */}
        <div className="px-4 pb-4">
          <div className="mb-2.5 flex items-center justify-between">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.2em] text-muted-foreground">
              Modifiers
            </p>
            {puedeEditar && sinVincular.length > 0 && (
              <button
                type="button"
                onClick={() => setVinculando((v) => !v)}
                className="flex h-[26px] items-center gap-1.5 rounded-lg bg-muted px-2.5 text-[11.5px] font-semibold text-foreground/80 transition-colors hover:text-foreground"
              >
                <Link2 className="h-3 w-3" />
                Link
              </button>
            )}
          </div>

          {vinculando && (
            <div className="mb-2.5">
              <Select
                key={claveSelect}
                onValueChange={async (groupId) => {
                  try {
                    await vincular.mutateAsync({ itemId: producto.id, groupId });
                    toast.success("Group linked", {
                      description: "The change is saved immediately.",
                    });
                  } catch (err: any) {
                    toast.error("Could not link group", { description: err?.message });
                  }
                  setClaveSelect((k) => k + 1);
                  setVinculando(false);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Choose a group…" />
                </SelectTrigger>
                <SelectContent>
                  {sinVincular.map((g: any) => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.name} · {g.modifiers?.length ?? 0} options
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Linking and unlinking save immediately, without pressing Save above.
              </p>
            </div>
          )}

          {cargandoGrupos ? (
            <div className="h-16 animate-pulse rounded-xl bg-muted" />
          ) : grupos.length === 0 ? (
            <p className="rounded-xl bg-muted/50 px-3 py-4 text-center text-[12px] text-muted-foreground">
              No modifiers. This dish is ordered as-is.
            </p>
          ) : (
            <div className="flex flex-col gap-[7px]">
              {grupos.map((g: any) => (
                <div key={g.id} className="rounded-xl bg-muted/60 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">
                      {g.name}
                    </span>
                    <span className="flex h-[19px] items-center rounded-md bg-violet-500/15 px-1.5 text-[11px] font-bold text-violet-500 dark:text-violet-300">
                      {describirRegla(g)}
                    </span>
                    {puedeEditar && (
                      <button
                        type="button"
                        aria-label={`Unlink ${g.name}`}
                        disabled={desvincular.isPending}
                        onClick={async () => {
                          try {
                            await desvincular.mutateAsync({
                              itemId: producto.id,
                              groupId: g.id,
                            });
                            toast.success("Group unlinked");
                          } catch (err: any) {
                            toast.error("Could not unlink", {
                              description: err?.message,
                            });
                          }
                        }}
                        className="text-muted-foreground transition-colors hover:text-destructive"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="mt-1.5 text-[11.5px] leading-snug text-muted-foreground">
                    {(g.modifiers ?? []).length === 0
                      ? "This group has no options: diners won't be able to complete it."
                      : (g.modifiers ?? [])
                          .map((m: any) =>
                            m.price > 0 ? `${m.name} +${formatCurrency(m.price)}` : m.name,
                          )
                          .join(" · ")}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Pie */}
      <div className="flex shrink-0 items-center gap-2 border-t border-border/60 px-4 py-3">
        <span className="flex-1 text-[11.5px] text-muted-foreground">
          {actualizar.isPending ? "Saving…" : "Changes are saved when you click Save"}
        </span>
        {puedeCrear && (
          <Button size="sm" variant="ghost" onClick={duplicar} disabled={crear.isPending}>
            <Copy className="mr-1.5 h-3.5 w-3.5" />
            Duplicate
          </Button>
        )}
        {puedeBorrar && (
          <button
            type="button"
            onClick={onPedirBorrado}
            aria-label={`Delete ${producto.name}`}
            className="flex h-8 w-8 items-center justify-center rounded-[9px] bg-destructive/10 text-destructive transition-colors hover:bg-destructive/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function Dato({
  titulo,
  valor,
  alerta,
}: {
  titulo: string;
  valor: string;
  alerta?: boolean;
}) {
  return (
    <div className="rounded-xl bg-muted/70 px-2.5 py-2">
      <p className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
        {titulo}
      </p>
      <p
        className={`mt-1 truncate text-base font-bold tabular-nums ${
          alerta ? "text-amber-500" : ""
        }`}
      >
        {valor}
      </p>
    </div>
  );
}
