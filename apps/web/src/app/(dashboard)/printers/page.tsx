"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Printer, RefreshCw, Save, UtensilsCrossed, Wallet } from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import {
  buildKotEscPos,
  buildReceiptEscPos,
  kickCashDrawer,
  listQzPrinters,
  loadPrinterConfig,
  savePrinterConfig,
  sendRawThermal,
  type ThermalPrinterConfig,
} from "@/lib/thermal-printer";

interface OsPrinter {
  name: string;
  driver?: string;
  port?: string;
  status?: string;
  isDefault?: boolean;
}

export default function ThermalPrintersPage() {
  const [cfg, setCfg] = useState<ThermalPrinterConfig>(() => loadPrinterConfig());
  const [osPrinters, setOsPrinters] = useState<OsPrinter[]>([]);
  const [qzPrinters, setQzPrinters] = useState<string[]>([]);
  const [qzConnected, setQzConnected] = useState(false);
  const [scanning, setScanning] = useState(false);

  const scanPrinters = useCallback(async (silent = false) => {
    setScanning(true);
    let foundOs: OsPrinter[] = [];
    let foundQz: string[] = [];

    try {
      const res = await apiFetch<{ printers: OsPrinter[] }>("/api/printers", { includeBranchHeader: false });
      foundOs = res?.printers || [];
      setOsPrinters(foundOs);
    } catch {
      setOsPrinters([]);
    }

    try {
      foundQz = await listQzPrinters();
      setQzPrinters(foundQz);
      setQzConnected(foundQz.length > 0 || Boolean((window as any).qz?.websocket?.isActive?.()));
    } catch {
      setQzConnected(false);
      setQzPrinters([]);
    } finally {
      setScanning(false);
    }

    if (!silent) {
      const total = new Set([...foundOs.map((p) => p.name), ...foundQz]).size;
      if (total > 0) {
        toast.success(`Detected ${total} available printer(s)! Select them from the dropdowns below.`);
      } else {
        toast.info("No local printers found — 80mm browser thermal slip fallback is active.");
      }
    }
  }, []);

  useEffect(() => {
    setCfg(loadPrinterConfig());
    scanPrinters(true);
  }, [scanPrinters]);

  const allPrinterNames = useMemo(() => {
    const set = new Set<string>();
    for (const p of osPrinters) set.add(p.name);
    for (const q of qzPrinters) set.add(q);
    if (cfg.kotPrinterName) set.add(cfg.kotPrinterName);
    if (cfg.receiptPrinterName) set.add(cfg.receiptPrinterName);
    return [...set];
  }, [osPrinters, qzPrinters, cfg.kotPrinterName, cfg.receiptPrinterName]);

  const handleSave = () => {
    savePrinterConfig(cfg);
    toast.success("Printer assignments saved for this terminal!");
  };

  const printTestKot = async () => {
    try {
      const res = await sendRawThermal({
        printerName: cfg.kotPrinterName,
        escPosChunks: buildKotEscPos(
          {
            orderNumber: "TEST-101",
            type: "delivery",
            customerName: "Test Kitchen Ticket",
            items: [
              { name: "Chicken Dum Biryani", quantity: 2, modifiers: ["Spicy", "Extra Mint Raita"], notes: "Deg fresh" },
              { name: "Seekh Kabab (4 pcs)", quantity: 1, modifiers: ["Medium"] },
            ],
          },
          cfg,
        ),
        fallbackTitle: "Test KOT",
        paperWidth: cfg.paperWidth,
        apiFetchFn: apiFetch,
      });
      toast.success(
        res.mode === "qz-tray"
          ? `Sent raw ESC/POS KOT to ${cfg.kotPrinterName} (QZ Tray)!`
          : res.mode === "os-spooler"
            ? `Sent KOT directly to ${cfg.kotPrinterName} (Windows Spooler)!`
            : `Opened ${cfg.paperWidth} thermal KOT preview slip.`,
      );
    } catch (err: any) {
      toast.error(err?.message || "Test KOT failed");
    }
  };

  const printTestReceipt = async () => {
    try {
      const res = await sendRawThermal({
        printerName: cfg.receiptPrinterName,
        escPosChunks: buildReceiptEscPos(
          {
            orderNumber: "TEST-101",
            type: "delivery",
            customerName: "Test Customer",
            items: [
              { name: "Chicken Dum Biryani", quantity: 2, unitPriceCents: 1599 },
              { name: "Seekh Kabab", quantity: 1, unitPriceCents: 1299 },
            ],
            subtotalCents: 4497,
            deliveryFeeCents: 200,
            taxCents: 315,
            totalCents: 5012,
          },
          cfg,
        ),
        fallbackTitle: "Test 80mm Receipt",
        paperWidth: cfg.paperWidth,
        apiFetchFn: apiFetch,
      });
      toast.success(
        res.mode === "qz-tray"
          ? `Sent raw ESC/POS Receipt to ${cfg.receiptPrinterName} (QZ Tray)!`
          : res.mode === "os-spooler"
            ? `Sent Receipt directly to ${cfg.receiptPrinterName} (Windows Spooler)!`
            : `Opened ${cfg.paperWidth} thermal Receipt preview slip.`,
      );
    } catch (err: any) {
      toast.error(err?.message || "Test receipt failed");
    }
  };

  const handleKickDrawer = async () => {
    try {
      const ok = await kickCashDrawer(cfg.receiptPrinterName);
      if (ok) toast.success("Cash drawer pulse (ESC p) sent!");
      else toast.info("Run QZ Tray (qz.io) for raw RJ11 cash drawer pulse.");
    } catch (err: any) {
      toast.error(err?.message || "Could not kick drawer");
    }
  };

  const modeLabel = qzConnected
    ? "QZ Tray Connected (Raw ESC/POS + Cash Drawer)"
    : osPrinters.length > 0
      ? `Local OS Printer Bridge Active (${osPrinters.length} printers detected)`
      : "80mm Thermal Slip Fallback Mode";

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Printer className="h-6 w-6 text-emerald-500" />
            Thermal Receipt &amp; KOT Printer Bridge
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Select from all printers installed on this machine (USB, LAN, Thermal, PDF) or QZ Tray for silent direct printing.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => scanPrinters(false)} disabled={scanning}>
          <RefreshCw className={`h-4 w-4 mr-1.5 ${scanning ? "animate-spin" : ""}`} />
          Refresh Available Printers
        </Button>
      </div>

      {/* Status Card */}
      <div className="rounded-xl border bg-card p-4 flex items-center gap-3">
        <CheckCircle2
          className={`h-5 w-5 shrink-0 ${
            qzConnected || osPrinters.length > 0 ? "text-emerald-500" : "text-amber-500"
          }`}
        />
        <div>
          <div className="font-semibold text-sm">{modeLabel}</div>
          <div className="text-xs text-muted-foreground">
            Prints route automatically to your selected Kitchen KOT and Counter Receipt printers without browser dialogs.
          </div>
        </div>
      </div>

      {/* Printer Assignment Dropdowns */}
      <div className="rounded-xl border bg-card p-5 space-y-4">
        <h2 className="font-semibold text-base">Terminal Printer Assignments</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs text-muted-foreground">Kitchen KOT Printer</label>
            <select
              value={cfg.kotPrinterName}
              onChange={(e) => setCfg({ ...cfg, kotPrinterName: e.target.value })}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            >
              <option value="">— Browser 80mm Preview (No printer selected) —</option>
              {allPrinterNames.map((name) => {
                const meta = osPrinters.find((p) => p.name === name);
                return (
                  <option key={name} value={name}>
                    {name}
                    {meta?.isDefault ? " (Default)" : ""}
                    {meta?.port ? ` · ${meta.port}` : ""}
                  </option>
                );
              })}
            </select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Counter Receipt Printer</label>
            <select
              value={cfg.receiptPrinterName}
              onChange={(e) => setCfg({ ...cfg, receiptPrinterName: e.target.value })}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            >
              <option value="">— Browser 80mm Preview (No printer selected) —</option>
              {allPrinterNames.map((name) => {
                const meta = osPrinters.find((p) => p.name === name);
                return (
                  <option key={name} value={name}>
                    {name}
                    {meta?.isDefault ? " (Default)" : ""}
                    {meta?.port ? ` · ${meta.port}` : ""}
                  </option>
                );
              })}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="text-xs text-muted-foreground">Paper Width</label>
            <select
              value={cfg.paperWidth}
              onChange={(e) => setCfg({ ...cfg, paperWidth: e.target.value as any })}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            >
              <option value="80mm">80mm (Standard Thermal)</option>
              <option value="58mm">58mm (Compact / Mobile)</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Receipt Header Title</label>
            <input
              value={cfg.headerTitle}
              onChange={(e) => setCfg({ ...cfg, headerTitle: e.target.value })}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">Receipt Footer Note</label>
            <input
              value={cfg.footerNote}
              onChange={(e) => setCfg({ ...cfg, footerNote: e.target.value })}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-1 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.autoOpenDrawer}
              onChange={(e) => setCfg({ ...cfg, autoOpenDrawer: e.target.checked })}
            />
            <span>Auto-kick RJ11 Cash Drawer on receipt print</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={cfg.autoPrintKot}
              onChange={(e) => setCfg({ ...cfg, autoPrintKot: e.target.checked })}
            />
            <span>Auto-print KOT when new orders arrive</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={printTestKot}>
              <UtensilsCrossed className="h-3.5 w-3.5 mr-1.5" /> Test KOT Ticket
            </Button>
            <Button variant="outline" size="sm" onClick={printTestReceipt}>
              <Printer className="h-3.5 w-3.5 mr-1.5" /> Test 80mm Receipt
            </Button>
            <Button variant="outline" size="sm" onClick={handleKickDrawer}>
              <Wallet className="h-3.5 w-3.5 mr-1.5" /> Kick Cash Drawer
            </Button>
          </div>
          <Button onClick={handleSave} className="bg-emerald-600 hover:bg-emerald-500 text-white">
            <Save className="h-4 w-4 mr-1.5" /> Save Printer Settings
          </Button>
        </div>
      </div>

      {/* Detected Printers Quick-Assign List */}
      {osPrinters.length > 0 && (
        <div className="rounded-xl border bg-card p-5 space-y-3">
          <h2 className="font-semibold text-base">Available Installed Printers ({osPrinters.length})</h2>
          <div className="divide-y">
            {osPrinters.map((p) => (
              <div key={p.name} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                <div>
                  <div className="font-semibold flex items-center gap-2">
                    {p.name}
                    {p.isDefault && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-semibold">
                        Default
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {p.driver || "Standard Driver"} {p.port ? `· ${p.port}` : ""} · {p.status || "Ready"}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant={cfg.kotPrinterName === p.name ? "default" : "outline"}
                    className="h-7 text-xs"
                    onClick={() => {
                      const next = { ...cfg, kotPrinterName: p.name };
                      setCfg(next);
                      savePrinterConfig(next);
                      toast.success(`Assigned "${p.name}" as Kitchen KOT printer`);
                    }}
                  >
                    {cfg.kotPrinterName === p.name ? "✓ KOT" : "Use for KOT"}
                  </Button>
                  <Button
                    size="sm"
                    variant={cfg.receiptPrinterName === p.name ? "default" : "outline"}
                    className="h-7 text-xs"
                    onClick={() => {
                      const next = { ...cfg, receiptPrinterName: p.name };
                      setCfg(next);
                      savePrinterConfig(next);
                      toast.success(`Assigned "${p.name}" as Counter Receipt printer`);
                    }}
                  >
                    {cfg.receiptPrinterName === p.name ? "✓ Receipt" : "Use for Receipt"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
