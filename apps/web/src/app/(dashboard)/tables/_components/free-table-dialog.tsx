"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@restai/ui/components/dialog";
import { Button } from "@restai/ui/components/button";
import { AlertTriangle, Loader2, Receipt } from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import { useFreeTable, pendingAmountFromError, type TableRow } from "@/hooks/use-tables";
import { useAuthStore } from "@/stores/auth-store";
import { hasPermission } from "@/lib/permissions";

interface FreeTableDialogProps {
  table: TableRow | null;
  onClose: () => void;
  /** Abre el cobro de esta mesa: la salida correcta cuando queda saldo. */
  onGoCharge: (table: TableRow) => void;
}

/**
 * Liberar mesa con guard de saldo.
 *
 * Liberar convierte los pedidos abiertos en venta cerrada (con puntos e
 * inventario descontados). Si la cuenta no está saldada eso es, literalmente,
 * regalar dinero, así que el servidor responde 409 con el importe pendiente y
 * aquí se muestra en grande. Perdonarlo exige `payments:void`, un aviso
 * explícito y queda registrado a nombre de quien lo hace.
 */
export function FreeTableDialog({ table, onClose, onGoCharge }: FreeTableDialogProps) {
  const freeTable = useFreeTable();
  const role = useAuthStore((s) => s.user?.role);
  const canForce = hasPermission(role, "payments:void");

  const [pendingAmount, setPendingAmount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acceptedForce, setAcceptedForce] = useState(false);

  // Cada mesa arranca su propio diálogo limpio: arrastrar el saldo de la mesa
  // anterior sería mostrar una cifra que no es de esta cuenta.
  useEffect(() => {
    if (table) {
      setPendingAmount(null);
      setError(null);
      setAcceptedForce(false);
    }
  }, [table]);

  if (!table) return null;

  const run = async (force: boolean) => {
    setError(null);
    try {
      const result = await freeTable.mutateAsync({ tableId: table.id, force });
      if (force && result.forgivenAmount > 0) {
        toast.warning(
          `Table ${table.number} freed, writing off ${formatCurrency(result.forgivenAmount)}. Recorded in audit log.`,
        );
      } else {
        toast.success(`Table ${table.number} freed`);
      }
      onClose();
    } catch (err) {
      const pending = pendingAmountFromError(err);
      if (pending !== null) {
        setPendingAmount(pending);
        return;
      }
      const message = err instanceof Error ? err.message : "Could not free table";
      setError(message);
      toast.error(message);
    }
  };

  const hasBalance = pendingAmount !== null;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Free table {table.number}</DialogTitle>
          <DialogDescription>
            {hasBalance
              ? "This table still has an unpaid balance."
              : "This will close the visit and complete open orders."}
          </DialogDescription>
        </DialogHeader>

        {hasBalance ? (
          <div className="space-y-4">
            <div className="rounded-xl border-2 border-destructive/40 bg-destructive/5 p-4 text-center">
              <p className="text-sm text-muted-foreground">Pending balance</p>
              <p className="text-4xl font-black tabular-nums text-destructive">
                {formatCurrency(pendingAmount)}
              </p>
            </div>

            {canForce ? (
              <div className="space-y-3 rounded-lg border border-amber-400/60 bg-amber-50 p-3 dark:bg-amber-950/20">
                <div className="flex gap-2">
                  <AlertTriangle
                    className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <p className="text-sm text-amber-900 dark:text-amber-200">
                    Freeing without payment closes the sale and{" "}
                    <strong>writes off {formatCurrency(pendingAmount)}</strong>. This
                    action is logged in the audit trail under your name.
                  </p>
                </div>
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-destructive"
                    checked={acceptedForce}
                    onChange={(e) => setAcceptedForce(e.target.checked)}
                  />
                  <span>
                    I understand that this amount will be written off and logged under my
                    name.
                  </span>
                </label>
              </div>
            ) : (
              <p
                className="rounded-lg border border-amber-400/60 bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/20 dark:text-amber-200"
                role="alert"
              >
                Collect payment before freeing. If the balance must be written off, ask a
                cashier supervisor: voiding payments permission is required.
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Make sure payment has been collected. If a balance remains, we will alert you
            before closing.
          </p>
        )}

        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}

        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button
            variant="outline"
            className="h-10 w-full sm:w-auto"
            onClick={onClose}
            disabled={freeTable.isPending}
          >
            Cancel
          </Button>

          {hasBalance && (
            <Button
              variant="outline"
              className="h-10 w-full sm:w-auto"
              onClick={() => {
                onClose();
                onGoCharge(table);
              }}
              disabled={freeTable.isPending}
            >
              <Receipt className="mr-2 h-4 w-4" aria-hidden="true" />
              Go to payment
            </Button>
          )}

          {hasBalance ? (
            canForce && (
              <Button
                variant="destructive"
                className="h-10 w-full sm:w-auto"
                disabled={!acceptedForce || freeTable.isPending}
                onClick={() => run(true)}
              >
                {freeTable.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Free &amp; write off {formatCurrency(pendingAmount)}
              </Button>
            )
          ) : (
            <Button
              className="h-10 w-full sm:w-auto"
              disabled={freeTable.isPending}
              onClick={() => run(false)}
            >
              {freeTable.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Free table
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
