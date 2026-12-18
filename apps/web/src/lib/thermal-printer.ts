"use client";

import { formatCurrency } from "@/lib/utils";

/**
 * Direct 80mm / 58mm Thermal Receipt & KOT Printer Bridge.
 * Supports:
 * 1. QZ Tray WebSocket bridge (zero-dialog raw ESC/POS printing to USB/LAN thermal printers)
 * 2. Exact 80mm CSS thermal print-slip fallback when QZ Tray is not installed
 */

export interface ThermalPrinterConfig {
  kotPrinterName: string;
  receiptPrinterName: string;
  paperWidth: "80mm" | "58mm";
  autoOpenDrawer: boolean;
  autoPrintKot: boolean;
  headerTitle: string;
  headerSubtitle: string;
  footerNote: string;
}

const CONFIG_KEY = "restai_thermal_printer_config_v1";

export const DEFAULT_PRINTER_CONFIG: ThermalPrinterConfig = {
  kotPrinterName: "",
  receiptPrinterName: "",
  paperWidth: "80mm",
  autoOpenDrawer: true,
  autoPrintKot: false,
  headerTitle: "RestAI Kitchen",
  headerSubtitle: "Freshly Prepared · Thank You",
  footerNote: "Powered by RestAI",
};

export function loadPrinterConfig(): ThermalPrinterConfig {
  if (typeof window === "undefined") return DEFAULT_PRINTER_CONFIG;
  try {
    return { ...DEFAULT_PRINTER_CONFIG, ...JSON.parse(localStorage.getItem(CONFIG_KEY) || "{}") };
  } catch {
    return DEFAULT_PRINTER_CONFIG;
  }
}

export function savePrinterConfig(cfg: ThermalPrinterConfig) {
  if (typeof window === "undefined") return;
  localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
}

// ESC/POS control sequences
const ESC = "\x1B";
const GS = "\x1D";
const INIT = `${ESC}@`;
const ALIGN_CENTER = `${ESC}a\x01`;
const ALIGN_LEFT = `${ESC}a\x00`;
const BOLD_ON = `${ESC}E\x01`;
const BOLD_OFF = `${ESC}E\x00`;
const DOUBLE_SIZE = `${GS}!\x11`;
const NORMAL_SIZE = `${GS}!\x00`;
const CUT_PAPER = `${GS}V\x42\x03`;
const KICK_DRAWER = `${ESC}p\x00\x19\xFA`;

export interface PrintableOrderItem {
  name: string;
  quantity: number;
  unitPriceCents?: number;
  modifiers?: string[];
  notes?: string | null;
}

export interface PrintableOrder {
  orderNumber: string;
  type: string;
  tableName?: string | null;
  customerName?: string | null;
  createdAt?: string;
  items: PrintableOrderItem[];
  subtotalCents?: number;
  deliveryFeeCents?: number;
  taxCents?: number;
  totalCents?: number;
}

function lineDivider(width: "80mm" | "58mm", char = "-") {
  return char.repeat(width === "80mm" ? 42 : 30);
}

function padRow(left: string, right: string, width: "80mm" | "58mm") {
  const max = width === "80mm" ? 42 : 30;
  const space = Math.max(1, max - left.length - right.length);
  return `${left}${" ".repeat(space)}${right}`;
}

export function buildKotEscPos(order: PrintableOrder, cfg: ThermalPrinterConfig): string[] {
  const div = lineDivider(cfg.paperWidth, "=");
  const out: string[] = [
    INIT,
    ALIGN_CENTER,
    BOLD_ON,
    DOUBLE_SIZE,
    `KOT #${order.orderNumber}\n`,
    NORMAL_SIZE,
    `${order.type.toUpperCase()}${order.tableName ? ` — ${order.tableName}` : ""}\n`,
    BOLD_OFF,
    `${new Date(order.createdAt || Date.now()).toLocaleTimeString()}\n`,
    `${div}\n`,
    ALIGN_LEFT,
  ];

  for (const it of order.items) {
    out.push(BOLD_ON, DOUBLE_SIZE, `${it.quantity}x ${it.name}\n`, NORMAL_SIZE, BOLD_OFF);
    if (it.modifiers?.length) {
      out.push(`   + ${it.modifiers.join(", ")}\n`);
    }
    if (it.notes) {
      out.push(`   NOTE: ${it.notes}\n`);
    }
  }

  out.push(`${div}\n`);
  if (order.customerName) out.push(`Guest: ${order.customerName}\n`);
  out.push("\n\n\n", CUT_PAPER);
  return out;
}

export function buildReceiptEscPos(order: PrintableOrder, cfg: ThermalPrinterConfig): string[] {
  const div = lineDivider(cfg.paperWidth, "-");
  const out: string[] = [
    INIT,
    ALIGN_CENTER,
    BOLD_ON,
    DOUBLE_SIZE,
    `${cfg.headerTitle}\n`,
    NORMAL_SIZE,
    BOLD_OFF,
    `${cfg.headerSubtitle}\n`,
    `${div}\n`,
    ALIGN_LEFT,
    `Order: #${order.orderNumber} (${order.type.toUpperCase()})\n`,
    `Date:  ${new Date(order.createdAt || Date.now()).toLocaleString()}\n`,
    order.customerName ? `Guest: ${order.customerName}\n` : "",
    `${div}\n`,
  ];

  for (const it of order.items) {
    const price = it.unitPriceCents !== undefined ? formatCurrency(it.unitPriceCents * it.quantity) : "";
    out.push(`${padRow(`${it.quantity}x ${it.name.slice(0, 26)}`, price, cfg.paperWidth)}\n`);
    if (it.modifiers?.length) out.push(`  + ${it.modifiers.join(", ")}\n`);
  }

  out.push(`${div}\n`);
  if (order.subtotalCents !== undefined) {
    out.push(`${padRow("Subtotal", formatCurrency(order.subtotalCents), cfg.paperWidth)}\n`);
  }
  if (order.deliveryFeeCents) {
    out.push(`${padRow("Delivery Fee", formatCurrency(order.deliveryFeeCents), cfg.paperWidth)}\n`);
  }
  if (order.taxCents) {
    out.push(`${padRow("Tax", formatCurrency(order.taxCents), cfg.paperWidth)}\n`);
  }
  if (order.totalCents !== undefined) {
    out.push(BOLD_ON, `${padRow("TOTAL", formatCurrency(order.totalCents), cfg.paperWidth)}\n`, BOLD_OFF);
  }
  out.push(`${div}\n`, ALIGN_CENTER, `${cfg.footerNote}\n\n\n\n`);
  if (cfg.autoOpenDrawer) out.push(KICK_DRAWER);
  out.push(CUT_PAPER);
  return out;
}

async function getQzInstance(): Promise<any | null> {
  const qz = (window as any).qz;
  if (!qz) return null;
  if (!qz.websocket.isActive()) {
    await qz.websocket.connect();
  }
  return qz;
}

export async function listQzPrinters(): Promise<string[]> {
  const qz = await getQzInstance();
  if (!qz) return [];
  const res = await qz.printers.find();
  return Array.isArray(res) ? res : [];
}

export function buildPlainTextSlip(escPosChunks: string[]): string {
  // Strip raw ESC/POS control sequences so Out-Printer / 80mm preview prints crisp text
  return escPosChunks
    .join("")
    .replace(/\x1B[@aE!pV].?/g, "")
    .replace(/\x1D[V!].?/g, "")
    .replace(/[\x00-\x09\x0B-\x1F\x7F]/g, "")
    .trimEnd();
}

function printHtmlSlipFallback(title: string, textBody: string, width: "80mm" | "58mm") {
  const win = window.open("", "_blank", "width=360,height=640");
  if (!win) throw new Error("Allow pop-ups to print thermal slip");
  const clean = buildPlainTextSlip([textBody]);
  win.document.write(`<!DOCTYPE html><html><head><title>${title}</title>
    <style>
      @page { size: ${width} auto; margin: 0; }
      body { font-family: 'Courier New', monospace; font-size: 12px; width: ${width}; margin: 0 auto; padding: 8px; white-space: pre-wrap; color: #000; }
    </style></head><body>${clean.replace(/</g, "&lt;")}
    <script>window.onload = () => { window.print(); setTimeout(() => window.close(), 300); };</script>
    </body></html>`);
  win.document.close();
}

export async function sendRawThermal(params: {
  printerName: string;
  escPosChunks: string[];
  fallbackTitle: string;
  paperWidth: "80mm" | "58mm";
  apiFetchFn?: (path: string, init?: RequestInit) => Promise<any>;
}): Promise<{ mode: "qz-tray" | "os-spooler" | "browser-80mm" }> {
  // 1. Prefer QZ Tray for raw ESC/POS + RJ11 cash drawer kick
  if (params.printerName) {
    try {
      const qz = await getQzInstance();
      if (qz) {
        const config = qz.configs.create(params.printerName);
        await qz.print(config, params.escPosChunks);
        return { mode: "qz-tray" };
      }
    } catch {
      // fall through to OS spooler
    }
  }

  // 2. Direct Local OS Printer Spooler (Windows Out-Printer / Linux lp) — no browser dialog!
  if (params.printerName && params.apiFetchFn) {
    try {
      await params.apiFetchFn("/api/printers/print", {
        method: "POST",
        body: JSON.stringify({
          printerName: params.printerName,
          text: buildPlainTextSlip(params.escPosChunks),
        }),
      });
      return { mode: "os-spooler" };
    } catch {
      // fall through to 80mm browser slip preview
    }
  }

  // 3. Exact 80mm thermal slip fallback
  printHtmlSlipFallback(params.fallbackTitle, params.escPosChunks.join(""), params.paperWidth);
  return { mode: "browser-80mm" };
}

export async function kickCashDrawer(printerName: string): Promise<boolean> {
  const qz = await getQzInstance();
  if (!qz || !printerName) return false;
  const config = qz.configs.create(printerName);
  await qz.print(config, [KICK_DRAWER]);
  return true;
}
