"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Bike, Download, Phone, ShieldCheck } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001";
const STORAGE_KEY = "restai_rider_id";

export default function RiderLoginPage() {
  const router = useRouter();
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (saved) {
      router.replace(`/${saved}`);
    }
  }, [router]);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstall = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_URL}/api/delivery/public/rider/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.error?.message || "Rider account not found");
      }
      localStorage.setItem(STORAGE_KEY, json.data.riderId);
      router.push(`/${json.data.riderId}`);
    } catch (err: any) {
      setError(err?.message || "Unable to sign in");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col justify-between p-6">
      <div className="max-w-sm w-full mx-auto pt-10 space-y-8">
        {/* Brand Header */}
        <div className="text-center space-y-3">
          <div className="h-16 w-16 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/10">
            <Bike className="h-9 w-9" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">RestAI Rider</h1>
            <p className="text-sm text-zinc-400 mt-1">
              Sign in with your registered phone number to start receiving live deliveries.
            </p>
          </div>
        </div>

        {/* Install PWA Banner */}
        {installPrompt && (
          <button
            type="button"
            onClick={handleInstall}
            className="w-full rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 flex items-center justify-between text-left hover:bg-emerald-500/15 transition"
          >
            <div className="flex items-center gap-3">
              <Download className="h-5 w-5 text-emerald-400 shrink-0" />
              <div>
                <div className="text-xs font-semibold text-emerald-300">Install RestAI Rider App</div>
                <div className="text-[11px] text-zinc-400">Add to Home Screen for full-screen GPS mode</div>
              </div>
            </div>
            <span className="text-xs font-bold text-emerald-400">Install</span>
          </button>
        )}

        {/* Phone Login Form */}
        <form onSubmit={handleLogin} className="rounded-3xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-400">Rider Phone Number</label>
            <div className="relative">
              <Phone className="h-4 w-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+92 300 1234567"
                required
                className="w-full rounded-xl border border-zinc-800 bg-zinc-950 pl-10 pr-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500/70"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-zinc-950 font-bold py-3.5 text-sm flex items-center justify-center gap-2 transition"
          >
            {loading ? "Signing in..." : "Sign In to Rider App"}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>

      <footer className="max-w-sm w-full mx-auto pb-4 text-center space-y-1">
        <div className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500/70" />
          Live GPS syncs directly to customer WhatsApp tracking
        </div>
      </footer>
    </div>
  );
}
