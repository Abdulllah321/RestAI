"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { apiFetch } from "@/lib/fetcher";
import { useAuthStore } from "@/stores/auth-store";

interface ConvSummary {
  phone_number: string;
  customer_name: string | null;
  needs_human_attention: boolean;
  handoff_reason: string | null;
  last_message_preview: string | null;
  last_message_at: string;
}

function playAlertBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.32);
  } catch {
    // ignore autoplay restriction
  }
}

/**
 * Global background listener across all dashboard pages:
 * fires a Browser Desktop Notification + toast whenever WhatsApp AI escalates a customer to human staff.
 */
export function WhatsAppHandoffNotifier() {
  const router = useRouter();
  const { accessToken, selectedBranchId } = useAuthStore();
  const seenRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!accessToken || !selectedBranchId) return;

    const poll = async () => {
      try {
        const res: { conversations: ConvSummary[] } = await apiFetch("/api/whatsapp/conversations");
        const needing = (res?.conversations || []).filter((c) => c.needs_human_attention);

        if (!initializedRef.current) {
          for (const c of needing) seenRef.current.add(`${c.phone_number}:${c.last_message_at}`);
          initializedRef.current = true;
          return;
        }

        for (const c of needing) {
          const sig = `${c.phone_number}:${c.last_message_at}`;
          if (seenRef.current.has(sig)) continue;
          seenRef.current.add(sig);

          playAlertBeep();
          const guest = c.customer_name || `+${c.phone_number}`;
          const reason = c.handoff_reason || c.last_message_preview || "Customer needs manual help";

          toast.warning(`WhatsApp Handoff: ${guest}`, {
            description: reason,
            action: {
              label: "Open Chat",
              onClick: () => router.push(`/whatsapp?tab=inbox&phone=${encodeURIComponent(c.phone_number)}`),
            },
          });

          if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
            const n = new Notification(`WhatsApp: ${guest} needs help`, { body: reason });
            n.onclick = () => {
              window.focus();
              router.push(`/whatsapp?tab=inbox&phone=${encodeURIComponent(c.phone_number)}`);
            };
          }
        }
      } catch {
        // silent poll failure
      }
    };

    poll();
    const id = setInterval(poll, 12_000);
    return () => clearInterval(id);
  }, [accessToken, selectedBranchId, router]);

  return null;
}
