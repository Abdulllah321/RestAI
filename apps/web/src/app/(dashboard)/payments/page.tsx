"use client";

import { useMemo, useState } from "react";
import { Button } from "@restai/ui/components/button";
import { Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import {
  usePayments,
  usePaymentSummary,
  type Payment,
  type PaymentBucket,
  type PaymentMethod,
} from "@/hooks/use-payments";
import { useAuthStore } from "@/stores/auth-store";
import { hasPermission } from "@/lib/permissions";
import { downloadCsv, csvMoney } from "@/lib/csv";
import { limaTodayRange, formatCivilDate } from "@/lib/date";
import { formatDate, cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { PaymentSummary } from "./_components/payment-summary";
import { PaymentFilters, METHOD_LABELS } from "./_components/payment-filters";
import { PaymentsTable } from "./_components/payments-table";
import { PaymentDialog } from "./_components/payment-dialog";
import { ReceiptDialog } from "./_components/receipt-dialog";
import { InvoiceDialog } from "./_components/invoice-dialog";
import { VoidPaymentDialog } from "./_components/void-payment-dialog";
import { PaymentSlipsTab } from "./_components/payment-slips-tab";

/** Etiqueta contable de la fila, la misma que ve el usuario en la tabla. */
function estadoLegible(payment: Payment): string {
  if (payment.voided) return "Voided";
  if (payment.status === "pending") return "Pending";
  if (payment.status === "failed") return "Failed";
  return "Collected";
}

export default function PaymentsPage() {
  const user = useAuthStore((s) => s.user);
  const canVoid = hasPermission(user?.role, "payments:void");
  const canCreate = hasPermission(user?.role, "payments:create");
  // Emitir el comprobante exige `invoices:create`: sin esta comprobación el
  // botón se pintaba para todo el mundo y moría en un 403 del servidor.
  const canInvoice = hasPermission(user?.role, "invoices:create");
  const canManageAccounts = hasPermission(user?.role, "branch:update");
  const [activeTab, setActiveTab] = useState<"payments" | "slips">("payments");
  const [pendingSlipsCount, setPendingSlipsCount] = useState(0);

  // El rango arranca en HOY (día civil de Lima, no del dispositivo) para que la
  // lista y el resumen de arriba hablen exactamente del mismo día.
  const [range, setRange] = useState(() => limaTodayRange());
  const [bucket, setBucket] = useState<PaymentBucket>("all");
  const [method, setMethod] = useState<PaymentMethod | "all">("all");
  const [search, setSearch] = useState("");

  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [invoiceDialogOpen, setInvoiceDialogOpen] = useState(false);
  const [receiptDialogOpen, setReceiptDialogOpen] = useState(false);
  const [voidDialogOpen, setVoidDialogOpen] = useState(false);
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);

  const { data, isLoading, isFetching, error, refetch } = usePayments({
    bucket,
    method: method === "all" ? undefined : method,
    startDate: range.start,
    endDate: range.end,
  });
  const {
    data: summary,
    isLoading: summaryLoading,
    error: summaryError,
    refetch: refetchSummary,
  } = usePaymentSummary();

  const payments = useMemo(() => data?.data ?? [], [data]);
  const totals = data?.meta?.totals;

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return payments;
    return payments.filter(
      (p) =>
        (p.order_number ?? "").toLowerCase().includes(term) ||
        (p.reference ?? "").toLowerCase().includes(term) ||
        (p.cashier_name ?? "").toLowerCase().includes(term),
    );
  }, [payments, search]);

  const hasActiveFilters =
    bucket !== "all" || method !== "all" || search.trim().length > 0;

  /**
   * La API devuelve como mucho 100 cobros por consulta. Si el rango tiene más,
   * hay que DECIRLO: exportar 100 filas creyendo que son todas las del mes es
   * un error contable, no un detalle de interfaz.
   */
  const LIMITE_API = 100;
  const listaRecortada = payments.length >= LIMITE_API;

  const openDialog = (payment: Payment, setter: (open: boolean) => void) => {
    setSelectedPayment(payment);
    setter(true);
  };

  const handleExport = () => {
    if (filtered.length === 0) {
      toast.error("No payments to export with the current filters");
      return;
    }
    downloadCsv(
      `payments_${range.start}_${range.end}`,
      [
        { header: "Date", value: (p: Payment) => formatDate(p.created_at) },
        { header: "Order", value: (p: Payment) => p.order_number ?? "" },
        { header: "Method", value: (p: Payment) => METHOD_LABELS[p.method] ?? p.method },
        { header: "Status", value: (p: Payment) => estadoLegible(p) },
        { header: "Amount ($)", value: (p: Payment) => csvMoney(p.amount) },
        { header: "Tip ($)", value: (p: Payment) => csvMoney(p.tip) },
        { header: "Cashier", value: (p: Payment) => p.cashier_name ?? "" },
        { header: "Reference", value: (p: Payment) => p.reference ?? "" },
        { header: "Void reason", value: (p: Payment) => p.void_reason ?? "" },
      ],
      filtered,
    );
    if (listaRecortada) {
      toast.warning(
        `Exported ${filtered.length} payments: these are the ${LIMITE_API} most recent in the range, not all. Shorten the date range to export the rest.`,
      );
    } else {
      toast.success(`${filtered.length} payments exported`);
    }
  };

  if (error) {
    return (
      <div className="space-y-6">
        <PageHeader title="Payments" description="Payments recorded at this branch" />
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-destructive/50 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="font-medium text-destructive">Could not load payments</p>
            <p className="text-sm text-muted-foreground">{(error as Error).message}</p>
          </div>
          <Button variant="outline" className="h-10" onClick={() => refetch()}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payments"
        description={
          isLoading
            ? "Loading..."
            : `${filtered.length} payments from ${formatCivilDate(range.start)} to ${formatCivilDate(range.end)}`
        }
        actions={
          <>
            <Button
              variant="outline"
              className="h-10"
              onClick={() => refetch()}
              disabled={isFetching}
              aria-label="Refresh payments list"
            >
              <RefreshCw className={cn("mr-2 h-4 w-4", isFetching && "animate-spin")} />
              Refresh
            </Button>
            {canCreate && (
              <Button className="h-10" onClick={() => setPaymentDialogOpen(true)}>
                <Plus className="mr-2 h-4 w-4" />
                Record payment
              </Button>
            )}
          </>
        }
      />

      {/* Tab switcher: Payments vs Online Payment Slip Verification */}
      <div className="inline-flex rounded-lg border bg-muted/40 p-1">
        <button
          type="button"
          onClick={() => setActiveTab("payments")}
          className={cn(
            "rounded-md px-3.5 py-1.5 text-xs font-semibold transition",
            activeTab === "payments" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          All Payments
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("slips")}
          className={cn(
            "rounded-md px-3.5 py-1.5 text-xs font-semibold transition inline-flex items-center gap-1.5",
            activeTab === "slips" ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Slip Verification (JazzCash / EasyPaisa / Bank)
          {pendingSlipsCount > 0 && (
            <span className="rounded-full bg-amber-500 text-black px-1.5 py-0.2 text-[10px] font-bold">
              {pendingSlipsCount}
            </span>
          )}
        </button>
      </div>

      {activeTab === "slips" ? (
        <PaymentSlipsTab
          canVerify={canCreate}
          canManageAccounts={canManageAccounts}
          onPendingCountChange={setPendingSlipsCount}
          onVerified={() => {
            void refetch();
            void refetchSummary();
          }}
        />
      ) : (
      <>
      {/* Si el resumen falla NO se pintan ceros: un "Total cobrado S/ 0,00"
          falso es peor que no enseñar nada, porque el cajero se lo cree. */}
      {summaryError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-destructive/50 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="font-medium text-destructive">
              Could not load today's summary
            </p>
            <p className="text-sm text-muted-foreground">
              {(summaryError as Error).message}
            </p>
          </div>
          <Button variant="outline" className="h-10" onClick={() => refetchSummary()}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Retry
          </Button>
        </div>
      ) : (
        <PaymentSummary summary={summary} isLoading={summaryLoading} />
      )}

      <PaymentFilters
        bucket={bucket}
        onBucketChange={setBucket}
        method={method}
        onMethodChange={setMethod}
        startDate={range.start}
        endDate={range.end}
        onRangeChange={setRange}
        search={search}
        onSearchChange={setSearch}
        totals={totals}
        onExport={handleExport}
        exportDisabled={isLoading || filtered.length === 0}
      />

      <PaymentsTable
        payments={filtered}
        isLoading={isLoading}
        canVoid={canVoid}
        canInvoice={canInvoice}
        hasActiveFilters={hasActiveFilters}
        onInvoice={(p) => openDialog(p, setInvoiceDialogOpen)}
        onReceipt={(p) => openDialog(p, setReceiptDialogOpen)}
        onVoid={(p) => openDialog(p, setVoidDialogOpen)}
      />

      {listaRecortada && (
        <p className="text-sm text-muted-foreground">
          Showing the {LIMITE_API} most recent payments in this range. To view
          earlier ones, shorten the date range. Totals above still cover the
          entire range.
        </p>
      )}

      <PaymentDialog open={paymentDialogOpen} onOpenChange={setPaymentDialogOpen} />

      <ReceiptDialog
        open={receiptDialogOpen}
        onOpenChange={setReceiptDialogOpen}
        payment={selectedPayment}
      />

      <InvoiceDialog
        open={invoiceDialogOpen}
        onOpenChange={setInvoiceDialogOpen}
        payment={selectedPayment}
      />

      <VoidPaymentDialog
        open={voidDialogOpen}
        onOpenChange={setVoidDialogOpen}
        payment={selectedPayment}
      />
      </>
      )}
    </div>
  );
}
