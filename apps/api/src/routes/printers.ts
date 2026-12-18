import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { authMiddleware } from "../middleware/auth.js";

const execFileAsync = promisify(execFile);
const printersRoute = new Hono<AppEnv>();

printersRoute.use("*", authMiddleware);

export interface OsPrinter {
  name: string;
  driver?: string;
  port?: string;
  status?: string;
  isDefault?: boolean;
}

async function listOsPrinters(): Promise<OsPrinter[]> {
  if (process.platform === "win32") {
    try {
      const { stdout } = await execFileAsync(
        "powershell.exe",
        [
          "-NoProfile",
          "-Command",
          "Get-Printer | Select-Object Name,DriverName,PortName,@{N='Status';E={$_.PrinterStatus.ToString()}},@{N='IsDefault';E={$_.Name -eq (Get-CimInstance Win32_Printer -Filter 'Default=True' | Select-Object -First 1 -ExpandProperty Name)}} | ConvertTo-Json -Compress",
        ],
        { timeout: 8000 },
      );
      const raw = stdout.trim();
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      return arr
        .filter((p) => p && p.Name)
        .map((p) => ({
          name: String(p.Name),
          driver: p.DriverName ? String(p.DriverName) : undefined,
          port: p.PortName ? String(p.PortName) : undefined,
          status: p.Status ? String(p.Status) : "Ready",
          isDefault: Boolean(p.IsDefault),
        }));
    } catch {
      return [];
    }
  }

  // Linux / macOS fallback via CUPS lpstat
  try {
    const { stdout } = await execFileAsync("lpstat", ["-p"], { timeout: 5000 });
    return stdout
      .split("\n")
      .map((line) => line.match(/^printer\s+(\S+)\s+(.*)$/i))
      .filter((m): m is RegExpMatchArray => Boolean(m))
      .map((m) => ({ name: m[1], status: m[2].trim() }));
  } catch {
    return [];
  }
}

// GET /api/printers — List all available OS-installed printers (USB, LAN, Thermal, PDF)
printersRoute.get("/", async (c) => {
  const printers = await listOsPrinters();
  return c.json({
    success: true,
    data: {
      platform: process.platform,
      printers,
    },
  });
});

// POST /api/printers/print — Spool formatted receipt/KOT directly to the selected OS printer
printersRoute.post(
  "/print",
  zValidator(
    "json",
    z.object({
      printerName: z.string().trim().min(1).max(200),
      text: z.string().min(1).max(50_000),
    }),
  ),
  async (c) => {
    const { printerName, text } = c.req.valid("json");
    const tmpFile = path.join(os.tmpdir(), `restai-print-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.txt`);

    try {
      await fs.writeFile(tmpFile, text, "utf8");

      if (process.platform === "win32") {
        // Safely escape single quotes for PowerShell
        const safePrinter = printerName.replace(/'/g, "''");
        const safeFile = tmpFile.replace(/'/g, "''");
        await execFileAsync(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            `Get-Content -LiteralPath '${safeFile}' -Raw | Out-Printer -Name '${safePrinter}'`,
          ],
          { timeout: 15_000 },
        );
      } else {
        await execFileAsync("lp", ["-d", printerName, tmpFile], { timeout: 15_000 });
      }

      return c.json({ success: true, data: { printed: true, printerName } });
    } catch (err: any) {
      return c.json(
        {
          success: false,
          error: {
            code: "PRINT_FAILED",
            message: err?.stderr?.trim() || err?.message || `Failed to print to "${printerName}"`,
          },
        },
        500,
      );
    } finally {
      await fs.unlink(tmpFile).catch(() => {});
    }
  },
);

export { printersRoute };
