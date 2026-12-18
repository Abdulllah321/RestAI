"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, CheckCircle2, Clock, Copy, CreditCard, Upload, XCircle } from "lucide-react";
import { formatMoney } from "../../lib/currency";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001").replace(/\/+$/, "");

interface PaymentAccount {
  id: string;
  provider: string;
  title: string;
  accountNumber: string;
  bankName?: string;
  iban?: string;
  instructions?: string;
}

interface SlipRecord {
  id: string;
  provider: string;
  transaction_ref: string | null;
  amount_cents: number;
  status: "pending" | "verified" | "rejected";
  review_note: string | null;
  created_at: string;
}

const PROVIDERS = [
  { value: "jazzcash", label: "JazzCash" },
  { value: "easypaisa", label: "EasyPaisa" },
  { value: "sadapay", label: "SadaPay" },
  { value: "nayapay", label: "NayaPay" },
  { value: "ibft", label: "Bank IBFT" },
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "other", label: "Other" },
] as const;

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image"));
      img.onload = () => {
        const maxDim = 1100;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function PaymentSlipCard({
  orderId,
  orderTotalCents,
  currency: propCurrency,
  customerName,
  customerPhone,
  variant = "light",
}: {
  orderId: string;
  orderTotalCents: number;
  currency?: string;
  customerName?: string | null;
  customerPhone?: string | null;
  variant?: "light" | "dark";
}) {
  const [accounts, setAccounts] = useState<PaymentAccount[]>([]);
  const [slips, setSlips] = useState<SlipRecord[]>([]);
  const [currency, setCurrency] = useState(propCurrency || "USD");
  const [expanded, setExpanded] = useState(false);

  const [provider, setProvider] = useState("jazzcash");
  const [txRef, setTxRef] = useState("");
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadSlips = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/payment-slips/public/order/${orderId}`);
      const json = await res.json();
      if (json.success && json.data) {
        setAccounts(json.data.accounts || []);
        setSlips(json.data.slips || []);
        if (json.data.currency) setCurrency(json.data.currency);
        if (json.data.accounts?.length > 0) {
          setProvider(json.data.accounts[0].provider);
        }
      }
    } catch {
      // Non-blocking
    }
  }, [orderId]);

  useEffect(() => {
    void loadSlips();
  }, [loadSlips]);

  const latestSlip = slips[0] || null;
  const dark = variant === "dark";

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("Please select an image screenshot (JPG, PNG, or WebP).");
      return;
    }
    try {
      const compressed = await compressImageToDataUrl(file);
      setPreviewUrl(compressed);
    } catch (err: any) {
      setError(err?.message || "Could not process image");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewUrl) {
      setError("Please upload your payment screenshot first.");
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/payment-slips/public/order/${orderId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          senderName: customerName || null,
          senderPhone: customerPhone || null,
          transactionRef: txRef.trim() || null,
          amountCents: orderTotalCents,
          imageDataUrl: previewUrl,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error?.message || "Upload failed");
      }
      setPreviewUrl(null);
      setTxRef("");
      setExpanded(false);
      await loadSlips();
    } catch (err: any) {
      setError(err?.message || "Could not upload slip");
    } finally {
      setUploading(false);
    }
  };

  const cardCls = dark
    ? "rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3 text-zinc-100"
    : "rounded-2xl border border-black/10 bg-white p-4 space-y-3 text-[#1d1d1f]";
  const mutedCls = dark ? "text-zinc-400" : "text-[#6e6e73]";
  const inputCls = dark
    ? "w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-emerald-500"
    : "w-full rounded-xl border border-black/10 bg-[#f5f5f7] px-3 py-2 text-xs text-[#1d1d1f] outline-none focus:border-[#ff7849]";

  if (latestSlip?.status === "verified") {
    return (
      <div
        className={`rounded-2xl border p-3.5 flex items-center gap-2.5 text-xs ${
          dark
            ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
            : "border-emerald-500/30 bg-emerald-50 text-emerald-800"
        }`}
      >
        <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
        <div>
          <div className="font-semibold">Payment Verified ({formatMoney(latestSlip.amount_cents, currency)})</div>
          <div className="opacity-80">
            Paid via {latestSlip.provider.toUpperCase()}
            {latestSlip.transaction_ref ? ` · Ref: ${latestSlip.transaction_ref}` : ""}. No cash needed on delivery.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={cardCls}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CreditCard className="h-4 w-4 text-emerald-500" />
          <div>
            <div className="text-xs font-semibold">Pay Online (JazzCash / EasyPaisa / Bank)</div>
            <div className={`text-[11px] ${mutedCls}`}>
              Send {formatMoney(orderTotalCents, currency)} &amp; upload screenshot — or pay cash on delivery
            </div>
          </div>
        </div>
        {!latestSlip || latestSlip.status === "rejected" ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              dark
                ? "bg-emerald-600 text-white hover:bg-emerald-500"
                : "bg-[#1d1d1f] text-white hover:bg-black/85"
            }`}
          >
            {expanded ? "Hide" : latestSlip?.status === "rejected" ? "Re-upload" : "Upload Slip"}
          </button>
        ) : null}
      </div>

      {latestSlip?.status === "pending" && (
        <div
          className={`rounded-xl border p-3 flex items-center gap-2 text-xs ${
            dark
              ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
              : "border-amber-500/30 bg-amber-50 text-amber-800"
          }`}
        >
          <Clock className="h-4 w-4 text-amber-500 shrink-0" />
          <div>
            <div className="font-semibold">Slip Uploaded — Waiting for Cashier Verification</div>
            <div className="text-[11px] opacity-80">
              {latestSlip.provider.toUpperCase()}
              {latestSlip.transaction_ref ? ` · Ref: ${latestSlip.transaction_ref}` : ""} · We&apos;ll notify you on WhatsApp once confirmed.
            </div>
          </div>
        </div>
      )}

      {latestSlip?.status === "rejected" && (
        <div
          className={`rounded-xl border p-3 flex items-center gap-2 text-xs ${
            dark
              ? "border-red-500/30 bg-red-500/10 text-red-300"
              : "border-red-500/30 bg-red-50 text-red-700"
          }`}
        >
          <XCircle className="h-4 w-4 text-red-500 shrink-0" />
          <div>
            <div className="font-semibold">Previous slip rejected</div>
            <div className="text-[11px] opacity-90">{latestSlip.review_note || "Please upload a clearer screenshot."}</div>
          </div>
        </div>
      )}

      {expanded && (
        <form onSubmit={handleSubmit} className="space-y-3 pt-2 border-t border-current/10">
          {accounts.length > 0 && (
            <div className="space-y-1.5">
              <div className={`text-[11px] font-medium ${mutedCls}`}>Transfer to any account below:</div>
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  className={`rounded-xl border p-2.5 flex items-center justify-between gap-2 text-xs ${
                    dark ? "border-zinc-800 bg-zinc-950/70" : "border-black/10 bg-[#f5f5f7]"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-semibold capitalize">
                      {acc.provider.replace("_", " ")} {acc.bankName ? `— ${acc.bankName}` : ""}
                    </div>
                    <div className={`text-[11px] ${mutedCls}`}>{acc.title}</div>
                    <div className="font-mono text-xs font-medium mt-0.5">{acc.accountNumber}</div>
                    {acc.iban && <div className={`font-mono text-[10px] truncate ${mutedCls}`}>{acc.iban}</div>}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(acc.iban || acc.accountNumber, acc.id)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium inline-flex items-center gap-1 ${
                      dark ? "border-zinc-700 hover:bg-zinc-800" : "border-black/10 bg-white hover:bg-black/5"
                    }`}
                  >
                    {copiedId === acc.id ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    {copiedId === acc.id ? "Copied" : "Copy"}
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className={`text-[11px] ${mutedCls}`}>Method</label>
              <select value={provider} onChange={(e) => setProvider(e.target.value)} className={`mt-1 ${inputCls}`}>
                {PROVIDERS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={`text-[11px] ${mutedCls}`}>TID / Reference (optional)</label>
              <input
                value={txRef}
                onChange={(e) => setTxRef(e.target.value)}
                placeholder="e.g. 092837461"
                className={`mt-1 ${inputCls}`}
              />
            </div>
          </div>

          <label
            className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed p-3.5 cursor-pointer transition ${
              dark
                ? "border-zinc-700 hover:border-emerald-500/50 bg-zinc-950/50"
                : "border-black/20 hover:border-black/40 bg-[#f5f5f7]"
            }`}
          >
            {previewUrl ? (
              <img src={previewUrl} alt="Slip preview" className="max-h-40 rounded-lg object-contain" />
            ) : (
              <>
                <Upload className="h-5 w-5 text-emerald-500" />
                <span className="text-xs font-medium">Tap to choose payment screenshot</span>
                <span className={`text-[10px] ${mutedCls}`}>PNG or JPG · Auto-compressed for fast upload</span>
              </>
            )}
            <input type="file" accept="image/*" onChange={handleFile} className="hidden" />
          </label>

          {error && <div className="text-xs text-red-500">{error}</div>}

          <button
            type="submit"
            disabled={uploading || !previewUrl}
            className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold py-2.5 text-xs transition"
          >
            {uploading ? "Uploading Slip..." : "Submit Payment Slip"}
          </button>
        </form>
      )}
    </div>
  );
}
