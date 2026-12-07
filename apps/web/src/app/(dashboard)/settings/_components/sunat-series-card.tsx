"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@restai/ui/components/card";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Button } from "@restai/ui/components/button";
import { RefreshCw, Hash } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useSunatSeries, useSaveSunatSeries, type SunatSeries } from "@/hooks/use-settings";

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />;
}

/** Serie válida: la letra del tipo de comprobante + 3 alfanuméricos en mayúscula. */
const SERIE_B = /^B[A-Z0-9]{3}$/;
const SERIE_F = /^F[A-Z0-9]{3}$/;

const CAMPOS: {
  key: keyof SunatSeries;
  label: string;
  ayuda: string;
  regla: RegExp;
  error: string;
  placeholder: string;
}[] = [
  {
    key: "boleta",
    label: "Sales receipts (Boletas)",
    ayuda: "Receipt for end consumers (with or without DNI).",
    regla: SERIE_B,
    error: "Boleta series starts with B and has 4 characters (e.g. B001).",
    placeholder: "B001",
  },
  {
    key: "factura",
    label: "Invoices (Facturas)",
    ayuda: "Invoice for businesses with a RUC.",
    regla: SERIE_F,
    error: "Factura series starts with F and has 4 characters (e.g. F001).",
    placeholder: "F001",
  },
  {
    key: "nota_credito_boleta",
    label: "Boleta credit notes",
    ayuda: "Used when voiding or correcting an already accepted boleta.",
    regla: SERIE_B,
    error: "Starts with B and has 4 characters (e.g. BC01).",
    placeholder: "BC01",
  },
  {
    key: "nota_credito_factura",
    label: "Factura credit notes",
    ayuda: "Used when voiding or correcting an already accepted factura.",
    regla: SERIE_F,
    error: "Starts with F and has 4 characters (e.g. FC01).",
    placeholder: "FC01",
  },
];

const VACIO: SunatSeries = {
  boleta: "",
  factura: "",
  nota_credito_boleta: "",
  nota_credito_factura: "",
};

/**
 * Series de numeración de la SEDE activa.
 *
 * Van por sede porque cada establecimiento numera de forma independiente: dos
 * locales emitiendo con la misma serie acabarían con correlativos duplicados y
 * un rechazo de SUNAT. Cambiar una serie no renumera lo ya emitido.
 */
export function SunatSeriesCard({ canWrite }: { canWrite: boolean }) {
  const { data, isLoading, error, refetch, isFetching } = useSunatSeries();
  const guardar = useSaveSunatSeries();

  const [form, setForm] = useState<SunatSeries>(VACIO);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  const errores = CAMPOS.filter((campo) => !campo.regla.test(form[campo.key] ?? ""));
  const cambios = data
    ? CAMPOS.filter((campo) => form[campo.key] !== data[campo.key])
    : [];
  const hayCambios = cambios.length > 0;

  const persistir = async () => {
    try {
      await guardar.mutateAsync(form);
      setConfirmOpen(false);
      toast.success("Numbering series saved");
    } catch (err: any) {
      setConfirmOpen(false);
      toast.error(err?.message || "Could not save series");
    }
  };

  // Cambiar una serie parte la numeración fiscal de la sede en dos: lo emitido
  // se queda en la serie vieja y el correlativo de la nueva arranca donde esté.
  // Es irreversible de hecho, así que se confirma enseñando el cambio exacto.
  const handleGuardar = () => {
    if (errores.length > 0) {
      toast.error("Fix the series marked in red before saving");
      return;
    }
    if (!hayCambios) return;
    setConfirmOpen(true);
  };

  const resumenCambios = cambios
    .map((campo) => `${campo.label}: ${data?.[campo.key]} → ${form[campo.key]}`)
    .join(". ");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Hash className="h-4 w-4" />
          Numbering series
        </CardTitle>
        <CardDescription>
          Prefix for this branch&apos;s documents. Changing it does NOT renumber
          already issued documents: numbering continues from the last used number
          in each series.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/5 p-4"
          >
            <p className="text-sm text-destructive">
              Could not load series: {(error as Error).message}
            </p>
            <Button variant="outline" size="sm" className="h-10" onClick={() => void refetch()}>
              <RefreshCw className={`h-4 w-4 mr-2 ${isFetching ? "animate-spin" : ""}`} />
              Retry
            </Button>
          </div>
        ) : isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {CAMPOS.map((campo) => {
                const valor = form[campo.key] ?? "";
                const invalido = !campo.regla.test(valor);
                return (
                  <div key={campo.key} className="space-y-2">
                    <Label htmlFor={`serie-${campo.key}`}>{campo.label}</Label>
                    <Input
                      id={`serie-${campo.key}`}
                      className="h-10 font-mono uppercase"
                      maxLength={4}
                      disabled={!canWrite}
                      placeholder={campo.placeholder}
                      value={valor}
                      aria-invalid={invalido}
                      aria-describedby={`serie-${campo.key}-help`}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          [campo.key]: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4),
                        })
                      }
                    />
                    {invalido ? (
                      <p id={`serie-${campo.key}-help`} role="alert" className="text-xs text-destructive">
                        {campo.error}
                      </p>
                    ) : (
                      <p id={`serie-${campo.key}-help`} className="text-xs text-muted-foreground">
                        {campo.ayuda}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {canWrite ? (
              <Button
                className="h-10"
                onClick={handleGuardar}
                disabled={guardar.isPending || errores.length > 0 || !hayCambios}
              >
                {guardar.isPending ? "Saving..." : "Save series"}
              </Button>
            ) : (
              <p className="text-xs text-muted-foreground">
                Only the organization administrator can change numbering series.
              </p>
            )}
          </>
        )}
      </CardContent>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="You are about to change this branch's numbering"
        description={`${resumenCambios}. Already issued documents keep their series and number: nothing is renumbered. From now on, new documents will be issued with the selected series, continuing from its last sequence number. Continue?`}
        confirmLabel="Yes, change series"
        variant="destructive"
        loading={guardar.isPending}
        onConfirm={() => void persistir()}
      />
    </Card>
  );
}
