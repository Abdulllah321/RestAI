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
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { useSeatCustomer, type TableRow } from "@/hooks/use-tables";

interface SeatCustomerDialogProps {
  table: TableRow | null;
  onClose: () => void;
}

/**
 * "Sentar cliente": abre la cuenta de la mesa desde el panel.
 *
 * Antes, "Ocupar" solo pintaba la mesa de azul. No nacía ninguna sesión, así
 * que no había cuenta a la que colgar pedidos ni cobros, y el QR de esa mesa
 * seguía libre para cualquiera que pasara. Este es además el camino del
 * comensal que no puede o no quiere escanear.
 */
export function SeatCustomerDialog({ table, onClose }: SeatCustomerDialogProps) {
  const seatCustomer = useSeatCustomer();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [guests, setGuests] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (table) {
      setName("");
      setPhone("");
      setGuests("");
      setError(null);
    }
  }, [table]);

  if (!table) return null;

  const trimmedName = name.trim();
  // Se acepta vacío: en hora punta nadie va a contar cabezas antes de abrir la
  // cuenta. Un valor fuera de rango se descarta en vez de bloquear el alta.
  const comensalesRaw = Number.parseInt(guests, 10);
  const comensales =
    Number.isFinite(comensalesRaw) && comensalesRaw > 0 && comensalesRaw <= 200
      ? comensalesRaw
      : null;

  const submit = async () => {
    if (!trimmedName) {
      setError("Enter a name to identify the table.");
      return;
    }
    setError(null);
    try {
      await seatCustomer.mutateAsync({
        tableId: table.id,
        customerName: trimmedName,
        customerPhone: phone.trim() || undefined,
        guests: comensales ?? undefined,
      });
      toast.success(`Table ${table.number} opened for ${trimmedName}`);
      onClose();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not open table tab";
      setError(message);
      toast.error(message);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserPlus className="h-5 w-5" aria-hidden="true" />
            Seat guest at table {table.number}
          </DialogTitle>
          <DialogDescription>
            Opens the table&apos;s tab. From here you can take orders and collect payment
            from this panel.
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="seat-name">Guest name</Label>
            <Input
              id="seat-name"
              className="h-10"
              autoFocus
              maxLength={255}
              placeholder="e.g., Smith Family"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              This is the name shown in kitchen, orders, and payments.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="seat-guests">Guests (optional)</Label>
            <Input
              id="seat-guests"
              className="h-10"
              inputMode="numeric"
              min={1}
              max={200}
              type="number"
              placeholder={String(table.capacity)}
              value={guests}
              onChange={(e) => setGuests(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              How many guests are actually seated. Keeps floor occupancy accurate instead
              of counting chairs.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="seat-phone">Phone (optional)</Label>
            <Input
              id="seat-phone"
              className="h-10"
              inputMode="tel"
              maxLength={20}
              placeholder="999 999 999"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>

          {table.short_code && (
            <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
              If the guest wants to order from their phone, they can scan the table QR or
              enter code{" "}
              <span className="font-bold tracking-widest text-foreground">
                {table.short_code}
              </span>
              .
            </p>
          )}

          {error && (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          )}

          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              variant="outline"
              className="h-10 w-full sm:w-auto"
              onClick={onClose}
              disabled={seatCustomer.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="h-10 w-full sm:w-auto"
              disabled={seatCustomer.isPending || !trimmedName}
            >
              {seatCustomer.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Open tab
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
