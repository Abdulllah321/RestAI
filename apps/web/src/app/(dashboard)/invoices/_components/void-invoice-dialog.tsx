"use client";

import { useEffect, useState } from "react";
import { Button } from "@restai/ui/components/button";
import { Label } from "@restai/ui/components/label";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@restai/ui/components/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@restai/ui/components/dialog";
import { CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { formatCurrency } from "@/lib/utils";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  useVoidInvoice,
  INVOICE_TYPE_LABELS,
  type Invoice,
  type SunatActionResult,
} from "@/hooks/use-invoices";
import { SunatStatusBadge } from "./sunat-status-badge";

/** La API exige entre 3 y 250 caracteres. */
const MIN_MOTIVO = 3;
const MAX_MOTIVO = 250;

type Via = "auto" | "baja" | "nota_credito";

const VIA_LABELS: Record<string, string> = {
  baja: "void notice (Comunicación de baja)",
  nota_credito: "Credit Note",
  local: "local void (never sent to SUNAT)",
};

interface VoidInvoiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice | null;
}

/**
 * Anulación de un comprobante ya emitido.
 *
 * El servidor decide la vía correcta: comunicación de baja para una factura
 * aceptada dentro de plazo, nota de crédito para una boleta o una factura
 * fuera de plazo, y anulación local si nunca llegó a SUNAT. Aquí solo se pide
 * el motivo y, para quien sepa lo que hace, se permite forzar la vía.
 */
export function VoidInvoiceDialog({ open, onOpenChange, invoice }: VoidInvoiceDialogProps) {
  const [motivo, setMotivo] = useState("");
  const [via, setVia] = useState<Via>("auto");
  const [touched, setTouched] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [result, setResult] = useState<SunatActionResult | null>(null);

  const voidInvoice = useVoidInvoice();

  useEffect(() => {
    if (open) {
      setMotivo("");
      setVia("auto");
      setTouched(false);
      setConfirmOpen(false);
      setResult(null);
    }
  }, [open, invoice?.id]);

  const trimmed = motivo.trim();
  const motivoIsValid = trimmed.length >= MIN_MOTIVO;

  const handleContinue = () => {
    setTouched(true);
    if (!motivoIsValid) return;
    setConfirmOpen(true);
  };

  const handleConfirm = () => {
    if (!invoice || !motivoIsValid) return;
    voidInvoice.mutate(
      { id: invoice.id, motivo: trimmed, via: via === "auto" ? undefined : via },
      {
        onSuccess: (data) => {
          setConfirmOpen(false);
          setResult(data);
          toast.success(`${invoice.numero_completo} voided`);
        },
        onError: (error: any) => {
          setConfirmOpen(false);
          if (error?.code === "INVOICE_ALREADY_VOIDED") {
            toast.error("This document was already voided");
            return;
          }
          if (error?.code === "INVOICE_NOT_DECLARED") {
            toast.error(
              "SUNAT has not accepted this document: submit it or retry sending before voiding",
            );
            return;
          }
          // Un 422 trae la descripción literal del rechazo de SUNAT.
          toast.error(error?.message || "SUNAT did not accept the void request");
        },
      },
    );
  };

  if (!invoice) return null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          {result ? (
            /* ── Resultado ───────────────────────────────────────────── */
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                  Document voided
                </DialogTitle>
                <DialogDescription>
                  Voided {invoice.numero_completo} via{" "}
                  {VIA_LABELS[result.via ?? ""] ?? "the appropriate method"}.
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3 text-sm">
                {result.motivo_via && (
                  <p className="text-muted-foreground">{result.motivo_via}</p>
                )}

                {result.nota && (
                  <div className="rounded-lg border bg-muted/40 p-3">
                    <p className="text-xs uppercase tracking-wider text-muted-foreground">
                      Credit Note issued
                    </p>
                    <p className="mt-1 text-xl font-bold tabular-nums">
                      {result.nota.numero_completo}
                    </p>
                    <div className="mt-2">
                      <SunatStatusBadge
                        status={result.nota.sunat_status}
                        label={result.nota.sunat_status_label}
                      />
                    </div>
                  </div>
                )}

                {result.invoice && (
                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <span className="text-muted-foreground">Document status</span>
                    <SunatStatusBadge
                      status={result.invoice.sunat_status}
                      label={result.invoice.sunat_status_label}
                    />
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
            /* ── Formulario ──────────────────────────────────────────── */
            <>
              <DialogHeader>
                <DialogTitle>Void document</DialogTitle>
                <DialogDescription>
                  {INVOICE_TYPE_LABELS[invoice.type]} {invoice.numero_completo} ·{" "}
                  {invoice.customer_name} · {formatCurrency(invoice.total)}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="invoice-motivo">Void reason</Label>
                  <textarea
                    id="invoice-motivo"
                    rows={3}
                    value={motivo}
                    maxLength={MAX_MOTIVO}
                    onBlur={() => setTouched(true)}
                    onChange={(e) => setMotivo(e.target.value)}
                    aria-invalid={touched && !motivoIsValid}
                    aria-describedby="invoice-motivo-help"
                    placeholder="e.g., customer provided an incorrect RUC"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                  <p id="invoice-motivo-help" className="text-xs text-muted-foreground">
                    Minimum {MIN_MOTIVO} characters. Sent to SUNAT inside the void
                    notice or Credit Note. {trimmed.length}/{MAX_MOTIVO}
                  </p>
                  {touched && !motivoIsValid && (
                    <p role="alert" className="text-xs text-destructive">
                      Enter a reason of at least {MIN_MOTIVO} characters.
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="invoice-via">Void method</Label>
                  <Select value={via} onValueChange={(value) => setVia(value as Via)}>
                    <SelectTrigger id="invoice-via" className="h-10">
                      <SelectValue placeholder="Automatic" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">Automatic (recommended)</SelectItem>
                      <SelectItem value="baja">Void Notice (Comunicación de baja)</SelectItem>
                      <SelectItem value="nota_credito">Credit Note</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Automatic chooses the method required by SUNAT based on document
                    type, status, and deadline. Only change this if you know why.
                  </p>
                </div>
              </div>

              <DialogFooter>
                <Button
                  variant="outline"
                  className="h-10"
                  onClick={() => onOpenChange(false)}
                  disabled={voidInvoice.isPending}
                >
                  Cancel
                </Button>
                <Button
                  variant="destructive"
                  className="h-10"
                  onClick={handleContinue}
                  disabled={voidInvoice.isPending}
                >
                  Void document
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Void ${invoice.numero_completo}?`}
        description={
          "Voiding is reported to SUNAT and cannot be undone. " +
          "If the document was already accepted, a Credit Note or Void Notice will be issued, " +
          "which consumes its own sequential number."
        }
        confirmLabel="Yes, void"
        loading={voidInvoice.isPending}
        onConfirm={handleConfirm}
      />
    </>
  );
}
