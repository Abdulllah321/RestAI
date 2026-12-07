"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@restai/ui/components/button";
import { Label } from "@restai/ui/components/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@restai/ui/components/dialog";
import { AlertTriangle, CheckCircle2, FileWarning, Receipt } from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  useVoidPayment,
  type Payment,
  type VoidPaymentResult,
} from "@/hooks/use-payments";
import { METHOD_LABELS } from "./payment-filters";

/** La API exige 5 caracteres como mínimo; se valida antes de enviar. */
const MIN_REASON = 5;

const INVOICE_TYPE_LABELS: Record<string, string> = {
  boleta: "Receipt (Boleta)",
  factura: "Invoice (Factura)",
  nota_credito: "Credit Note",
  nota_debito: "Debit Note",
};

interface VoidPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  payment: Payment | null;
}

/**
 * Anulación de un cobro mal registrado.
 *
 * Hasta ahora un importe mal tecleado quedaba grabado para siempre y solo se
 * salía tocando la base de datos. El motivo es obligatorio porque es lo único
 * que explica el descuadre cuando alguien revise la caja meses después.
 */
export function VoidPaymentDialog({
  open,
  onOpenChange,
  payment,
}: VoidPaymentDialogProps) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState<VoidPaymentResult | null>(null);

  const voidPayment = useVoidPayment();

  // Cada cobro empieza con el formulario limpio: reutilizar el motivo del
  // anterior es exactamente lo que hace inútil una traza de auditoría.
  useEffect(() => {
    if (open) {
      setReason("");
      setTouched(false);
      setResult(null);
      setConfirmOpen(false);
    }
  }, [open, payment?.id]);

  const trimmedReason = reason.trim();
  const reasonIsValid = trimmedReason.length >= MIN_REASON;

  const handleContinue = () => {
    setTouched(true);
    if (!reasonIsValid) return;
    setConfirmOpen(true);
  };

  const handleConfirm = () => {
    if (!payment || !reasonIsValid) return;
    voidPayment.mutate(
      { id: payment.id, reason: trimmedReason },
      {
        onSuccess: (data) => {
          setConfirmOpen(false);
          setResult(data);
          toast.success(`Payment of ${formatCurrency(data.amount)} voided`);
        },
        onError: (error: any) => {
          setConfirmOpen(false);
          const code = error?.code;
          if (code === "CONFLICT") {
            toast.error("This payment was already voided by someone else");
          } else if (code === "FORBIDDEN") {
            toast.error("You do not have permission to void payments");
          } else {
            toast.error(error?.message || "Could not void payment");
          }
        },
      },
    );
  };

  if (!payment) return null;

  const invoice = result?.invoice ?? null;
  const invoiceLabel = invoice
    ? `${INVOICE_TYPE_LABELS[invoice.type] ?? invoice.type} ${invoice.series}-${String(
        invoice.number,
      ).padStart(8, "0")}`
    : null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          {result ? (
            /* ── Resultado: qué acaba de pasar y qué falta por hacer ───── */
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                  Payment voided
                </DialogTitle>
                <DialogDescription>
                  Voided {formatCurrency(result.amount)} from order{" "}
                  {result.order_number ?? "—"}. The record is not deleted: it remains
                  logged with your name, the date, and the reason.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-sm">
                <div className="rounded-lg border bg-muted/40 p-3">
                  <div className="flex justify-between py-0.5">
                    <span className="text-muted-foreground">Order remaining balance</span>
                    <span className="font-semibold tabular-nums">
                      {formatCurrency(result.remaining)}
                    </span>
                  </div>
                  <div className="flex justify-between py-0.5">
                    <span className="text-muted-foreground">Items released</span>
                    <span className="font-semibold tabular-nums">
                      {result.items_released}
                    </span>
                  </div>
                </div>

                {result.invoice_needs_credit_note && (
                  <div
                    role="alert"
                    className="flex gap-3 rounded-lg border border-red-500/50 bg-red-500/10 p-3"
                  >
                    <FileWarning className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                    <div className="space-y-2">
                      <p className="font-semibold text-red-600">
                        Voiding the payment does NOT void the tax document
                      </p>
                      <p>
                        The payment was voided, but {invoiceLabel} is still active with
                        SUNAT. You must issue a Credit Note—until you do, the branch is
                        still declaring a sale that no longer exists.
                      </p>
                      <Button
                        size="sm"
                        className="h-10"
                        onClick={() => {
                          onOpenChange(false);
                          router.push("/invoices");
                        }}
                      >
                        <Receipt className="mr-2 h-4 w-4" />
                        Go to invoices
                      </Button>
                    </div>
                  </div>
                )}

                {result.order_needs_review && (
                  <div
                    role="alert"
                    className="flex gap-3 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3"
                  >
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                    <div>
                      <p className="font-semibold text-amber-600">
                        Order needs review
                      </p>
                      <p>
                        It was already closed and now has a balance due again. Deducted
                        inventory and loyalty points awarded to the customer are NOT
                        reverted automatically: review them manually.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <DialogFooter>
                <Button className="h-10" onClick={() => onOpenChange(false)}>
                  Got it
                </Button>
              </DialogFooter>
            </>
          ) : (
            /* ── Formulario: motivo obligatorio ────────────────────────── */
            <>
              <DialogHeader>
                <DialogTitle>Void payment</DialogTitle>
                <DialogDescription>
                  The payment is not deleted: it is marked as voided and stops counting
                  as collected cash. The order will regain its unpaid balance.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                  <div className="flex justify-between py-0.5">
                    <span className="text-muted-foreground">Order</span>
                    <span className="font-medium">{payment.order_number ?? "—"}</span>
                  </div>
                  <div className="flex justify-between py-0.5">
                    <span className="text-muted-foreground">Method</span>
                    <span className="font-medium">
                      {METHOD_LABELS[payment.method] ?? payment.method}
                    </span>
                  </div>
                  <div className="flex justify-between py-0.5">
                    <span className="text-muted-foreground">Amount</span>
                    <span className="font-semibold tabular-nums">
                      {formatCurrency(payment.amount)}
                    </span>
                  </div>
                  {payment.tip > 0 && (
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Tip</span>
                      <span className="tabular-nums">{formatCurrency(payment.tip)}</span>
                    </div>
                  )}
                  {payment.cashier_name && (
                    <div className="flex justify-between py-0.5">
                      <span className="text-muted-foreground">Collected by</span>
                      <span>{payment.cashier_name}</span>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="void-reason">Void reason</Label>
                  <textarea
                    id="void-reason"
                    rows={3}
                    value={reason}
                    onBlur={() => setTouched(true)}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={500}
                    aria-invalid={touched && !reasonIsValid}
                    aria-describedby="void-reason-help"
                    placeholder="e.g., entered S/ 120 instead of S/ 12 by mistake"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                  <p id="void-reason-help" className="text-xs text-muted-foreground">
                    Minimum {MIN_REASON} characters. Logged in the audit trail with
                    your name. {trimmedReason.length}/500
                  </p>
                  {touched && !reasonIsValid && (
                    <p role="alert" className="text-xs text-destructive">
                      Enter a reason of at least {MIN_REASON} characters.
                    </p>
                  )}
                </div>
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  className="h-10"
                  onClick={() => onOpenChange(false)}
                  disabled={voidPayment.isPending}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  className="h-10"
                  onClick={handleContinue}
                  disabled={voidPayment.isPending}
                >
                  Void payment
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Void this payment?"
        description={
          `${formatCurrency(payment.amount)} will be voided from order ${payment.order_number ?? "—"}. ` +
          "This action is logged under your name and cannot be undone. " +
          "If the sale already has an issued tax document, you will also need to issue a Credit Note."
        }
        confirmLabel="Yes, void payment"
        loading={voidPayment.isPending}
        onConfirm={handleConfirm}
      />
    </>
  );
}
