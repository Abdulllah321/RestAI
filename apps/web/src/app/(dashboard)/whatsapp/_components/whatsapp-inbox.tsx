"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  Bell,
  BellOff,
  Bot,
  CheckCheck,
  Mic,
  MicOff,
  Search,
  Send,
  Sparkles,
  UserCheck,
  Volume2,
} from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";

interface Conversation {
  id: string;
  phone_number: string;
  remote_jid: string | null;
  customer_name: string | null;
  mode: "ai" | "human";
  needs_human_attention: boolean;
  handoff_reason: string | null;
  unread_count: number;
  last_message_preview: string | null;
  last_message_direction: string;
  last_message_at: string;
}

interface ChatMessage {
  id: string;
  phone_number: string;
  customer_name: string | null;
  direction: "inbound" | "outbound";
  message_type: string;
  body: string;
  status: string;
  created_at: string;
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [659.25, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.28);
    });
  } catch {
    // ignore autoplay restriction
  }
}

function formatShortTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function WhatsAppInbox({
  menuUrl,
  onAttentionCountChange,
}: {
  menuUrl?: string;
  onAttentionCountChange?: (count: number) => void;
}) {
  const searchParams = useSearchParams();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [activeConv, setActiveConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [filter, setFilter] = useState<"all" | "attention" | "human" | "ai">("all");
  const [search, setSearch] = useState("");

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [togglingMode, setTogglingMode] = useState(false);
  const [listening, setListening] = useState(false);
  const [notifPerm, setNotifPerm] = useState<string>("default");

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const knownAttentionRef = useRef<Set<string>>(new Set());
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setNotifPerm(Notification.permission);
    }
  }, []);

  useEffect(() => {
    const qPhone = searchParams?.get("phone");
    if (qPhone) setSelectedPhone(qPhone);
  }, [searchParams]);

  const requestBrowserNotifications = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      toast.error("Browser notifications are not supported in this browser");
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifPerm(perm);
    if (perm === "granted") {
      playNotificationChime();
      toast.success("Browser alerts enabled! You'll be notified whenever AI needs human help.");
    } else {
      toast.error("Please allow notifications in your browser address bar");
    }
  };

  const loadConversations = useCallback(async () => {
    try {
      const res: { conversations: Conversation[]; attentionCount: number } = await apiFetch(
        "/api/whatsapp/conversations",
      );
      const list = res?.conversations || [];
      setConversations(list);
      onAttentionCountChange?.(res?.attentionCount || 0);

      // Detect newly escalated customers for chime + browser notification
      const currentAttentionIds = new Set(
        list.filter((c) => c.needs_human_attention).map((c) => `${c.phone_number}:${c.last_message_at}`),
      );
      if (knownAttentionRef.current.size > 0) {
        for (const c of list) {
          const sig = `${c.phone_number}:${c.last_message_at}`;
          if (c.needs_human_attention && !knownAttentionRef.current.has(sig)) {
            playNotificationChime();
            const title = `${c.customer_name || `+${c.phone_number}`} needs human help`;
            const body = c.handoff_reason || c.last_message_preview || "Tap to take over chat";
            toast.warning(title, { description: body });
            if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
              const n = new Notification(title, { body });
              n.onclick = () => {
                window.focus();
                setSelectedPhone(c.phone_number);
              };
            }
          }
        }
      }
      knownAttentionRef.current = currentAttentionIds;

      setSelectedPhone((prev) => prev || list[0]?.phone_number || null);
    } catch {
      // silent retry on next poll
    }
  }, [onAttentionCountChange]);

  const loadMessages = useCallback(async () => {
    if (!selectedPhone) return;
    try {
      const res: { conversation: Conversation | null; messages: ChatMessage[] } = await apiFetch(
        `/api/whatsapp/conversations/${encodeURIComponent(selectedPhone)}/messages`,
      );
      setActiveConv(res?.conversation || null);
      setMessages(res?.messages || []);
    } catch {
      // ignore transient error
    }
  }, [selectedPhone]);

  useEffect(() => {
    loadConversations();
    const id = setInterval(loadConversations, 4000);
    return () => clearInterval(id);
  }, [loadConversations]);

  useEffect(() => {
    loadMessages();
    if (!selectedPhone) return;
    const id = setInterval(loadMessages, 3000);
    return () => clearInterval(id);
  }, [selectedPhone, loadMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, selectedPhone]);

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return conversations.filter((c) => {
      if (filter === "attention" && !c.needs_human_attention) return false;
      if (filter === "human" && c.mode !== "human") return false;
      if (filter === "ai" && c.mode !== "ai") return false;
      if (q && !`${c.customer_name || ""} ${c.phone_number} ${c.last_message_preview || ""}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [conversations, filter, search]);

  const handleSendReply = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedPhone || !draft.trim()) return;
    setSending(true);
    try {
      await apiFetch(`/api/whatsapp/conversations/${encodeURIComponent(selectedPhone)}/reply`, {
        method: "POST",
        body: JSON.stringify({ body: draft.trim(), keepManualMode: true }),
      });
      setDraft("");
      await Promise.all([loadMessages(), loadConversations()]);
    } catch (err: any) {
      toast.error(err?.message || "Failed to send reply");
    } finally {
      setSending(false);
    }
  };

  const handleToggleMode = async (nextMode: "ai" | "human", notifyCustomer = false) => {
    if (!selectedPhone) return;
    setTogglingMode(true);
    try {
      await apiFetch(`/api/whatsapp/conversations/${encodeURIComponent(selectedPhone)}/mode`, {
        method: "PATCH",
        body: JSON.stringify({ mode: nextMode, notifyCustomer }),
      });
      toast.success(
        nextMode === "ai"
          ? "AI Autopilot resumed! The AI Waiter will handle future messages & updates."
          : "Manual Mode active — AI Waiter paused for this customer.",
      );
      await Promise.all([loadMessages(), loadConversations()]);
    } catch (err: any) {
      toast.error(err?.message || "Could not update chat mode");
    } finally {
      setTogglingMode(false);
    }
  };

  const toggleVoiceDictation = () => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast.error("Voice dictation works in Chrome / Edge browsers");
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || "";
      if (transcript) setDraft((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const attentionCount = conversations.filter((c) => c.needs_human_attention).length;

  return (
    <div className="rounded-2xl border border-border bg-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 h-[calc(100vh-14.5rem)] min-h-[580px] shadow-sm">
      {/* LEFT PANE: Customer List */}
      <aside className="lg:col-span-4 border-r border-border flex flex-col min-h-0 bg-background/40">
        <div className="p-3.5 border-b border-border space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-semibold text-sm flex items-center gap-1.5">
              Customer Chats ({conversations.length})
            </h2>
            <button
              type="button"
              onClick={requestBrowserNotifications}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium border transition ${
                notifPerm === "granted"
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20"
              }`}
              title="Enable browser desktop alerts when AI escalates a customer"
            >
              {notifPerm === "granted" ? <Bell className="h-3 w-3" /> : <BellOff className="h-3 w-3" />}
              {notifPerm === "granted" ? "Alerts On" : "Enable Alerts"}
            </button>
          </div>

          <div className="relative">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search guest or phone..."
              className="w-full rounded-lg border border-border bg-background pl-8 pr-3 py-1.5 text-xs focus:outline-none focus:border-emerald-500/60"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {(
              [
                { key: "all", label: "All" },
                { key: "attention", label: `Needs Help (${attentionCount})` },
                { key: "human", label: "Manual" },
                { key: "ai", label: "AI" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                  filter === tab.key
                    ? tab.key === "attention"
                      ? "bg-red-500 text-white"
                      : "bg-foreground text-background"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-border/60">
          {filteredConversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              No conversations in this filter yet.
            </div>
          ) : (
            filteredConversations.map((c) => {
              const selected = c.phone_number === selectedPhone;
              const initials = (c.customer_name || c.phone_number).slice(0, 2).toUpperCase();
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedPhone(c.phone_number)}
                  className={`w-full text-left p-3.5 flex items-start gap-3 transition ${
                    selected ? "bg-emerald-500/10" : "hover:bg-muted/40"
                  }`}
                >
                  <div
                    className={`h-10 w-10 rounded-full shrink-0 flex items-center justify-center text-xs font-bold ${
                      c.needs_human_attention
                        ? "bg-red-500/20 text-red-400 ring-2 ring-red-500/50"
                        : c.mode === "human"
                          ? "bg-amber-500/20 text-amber-400"
                          : "bg-emerald-500/15 text-emerald-400"
                    }`}
                  >
                    {initials}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm truncate">
                        {c.customer_name || `+${c.phone_number}`}
                      </span>
                      <span className="text-[10px] text-muted-foreground shrink-0">
                        {formatShortTime(c.last_message_at)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate mt-0.5">
                      {c.last_message_preview || "No messages yet"}
                    </p>
                    <div className="flex items-center justify-between gap-2 mt-1.5">
                      {c.needs_human_attention ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/30">
                          <AlertTriangle className="h-2.5 w-2.5" /> Needs Human
                        </span>
                      ) : c.mode === "human" ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
                          <UserCheck className="h-2.5 w-2.5" /> Manual Mode
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                          <Bot className="h-2.5 w-2.5" /> AI Autopilot
                        </span>
                      )}

                      {c.unread_count > 0 && (
                        <span className="h-5 min-w-5 px-1.5 rounded-full bg-emerald-500 text-zinc-950 text-[10px] font-bold flex items-center justify-center">
                          {c.unread_count}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* RIGHT PANE: WhatsApp-style Chat Screen */}
      <section className="lg:col-span-8 flex flex-col min-h-0 bg-zinc-950/30">
        {!selectedPhone ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-muted-foreground space-y-2">
            <Bot className="h-10 w-10 opacity-40" />
            <p className="text-sm font-medium">Select a customer chat to review or take over</p>
            <p className="text-xs max-w-sm">
              When AI Autopilot runs into a question it can&apos;t solve, it automatically alerts you here so you can step in and later hand it right back to AI.
            </p>
          </div>
        ) : (
          <>
            {/* Chat Header + Autopilot / Manual Switch */}
            <div className="px-4 py-3 border-b border-border bg-card flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-sm flex items-center gap-2">
                  <span>{activeConv?.customer_name || `+${selectedPhone}`}</span>
                  <span className="text-xs text-muted-foreground font-normal">+{selectedPhone}</span>
                </div>
                <div className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-0.5">
                  {activeConv?.mode === "human" ? (
                    <span className="text-amber-400 font-medium">
                      🧑‍💼 Manual Mode — AI Waiter is paused while you chat
                    </span>
                  ) : (
                    <span className="text-emerald-400 font-medium">
                      🤖 AI Autopilot active — remembers last 20 messages &amp; handles voice notes
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                {activeConv?.mode === "human" ? (
                  <Button
                    size="sm"
                    disabled={togglingMode}
                    onClick={() => handleToggleMode("ai", true)}
                    className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs h-8"
                  >
                    <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                    Resume AI Autopilot
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={togglingMode}
                    onClick={() => handleToggleMode("human", false)}
                    className="border-amber-500/40 text-amber-400 hover:bg-amber-500/10 text-xs h-8"
                  >
                    <UserCheck className="h-3.5 w-3.5 mr-1.5" />
                    Take Over (Manual)
                  </Button>
                )}
              </div>
            </div>

            {/* Handoff Reason Alert Banner */}
            {activeConv?.handoff_reason && activeConv.mode === "human" && (
              <div className="px-4 py-2 bg-red-500/10 border-b border-red-500/25 flex items-center justify-between gap-2 text-xs text-red-300">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <strong>Handoff Note:</strong> {activeConv.handoff_reason}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleMode("ai", true)}
                  className="underline font-medium shrink-0 hover:text-white"
                >
                  Resolve &amp; Resume AI →
                </button>
              </div>
            )}

            {/* Chat Bubbles */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {messages.map((m) => {
                const isOut = m.direction === "outbound";
                const isVoice = m.message_type === "voice_note";
                const isStaff = m.message_type === "staff_reply";
                return (
                  <div key={m.id} className={`flex ${isOut ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm shadow-sm space-y-1 ${
                        isOut
                          ? isStaff
                            ? "bg-amber-500/20 border border-amber-500/30 text-foreground rounded-br-sm"
                            : "bg-emerald-600/20 border border-emerald-500/30 text-foreground rounded-br-sm"
                          : "bg-card border border-border text-foreground rounded-bl-sm"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider opacity-75">
                        {isOut ? (
                          isStaff ? (
                            <span>🧑‍💼 Staff Reply</span>
                          ) : (
                            <span>🤖 AI Waiter</span>
                          )
                        ) : isVoice ? (
                          <span className="text-sky-400 flex items-center gap-1">
                            <Volume2 className="h-3 w-3" /> Transcribed Voice Note
                          </span>
                        ) : (
                          <span>Customer</span>
                        )}
                      </div>
                      <p className="whitespace-pre-wrap leading-relaxed text-[13px]">{m.body}</p>
                      <div className="flex items-center justify-end gap-1 text-[10px] opacity-60">
                        <span>{formatShortTime(m.created_at)}</span>
                        {isOut && <CheckCheck className="h-3 w-3 text-sky-400" />}
                      </div>
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            {/* Quick Reply Chips */}
            <div className="px-3.5 pt-2 pb-1 border-t border-border/60 bg-card/60 flex items-center gap-1.5 overflow-x-auto">
              {[
                {
                  label: "📋 Send Menu Link",
                  text: `Here is our live menu to browse & order in 1 tap: ${menuUrl || "http://localhost:4000/order/main"}`,
                },
                {
                  label: "🔥 Checking Kitchen",
                  text: "Let me check with our kitchen right now and update you in a moment!",
                },
                {
                  label: "🎉 Catering Quote",
                  text: "We'd love to cater your event! Please share your date, guest count, and venue and I'll send a custom contract.",
                },
              ].map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => setDraft(q.text)}
                  className="shrink-0 rounded-full border border-border bg-background px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground hover:border-emerald-500/40 transition"
                >
                  {q.label}
                </button>
              ))}
            </div>

            {/* Reply Composer with Voice Mic Dictation */}
            <form onSubmit={handleSendReply} className="p-3 bg-card flex items-center gap-2">
              <button
                type="button"
                onClick={toggleVoiceDictation}
                className={`h-10 w-10 rounded-full border flex items-center justify-center shrink-0 transition ${
                  listening
                    ? "bg-red-500 text-white border-red-400 animate-pulse"
                    : "border-border bg-background text-muted-foreground hover:text-foreground"
                }`}
                title={listening ? "Stop voice dictation" : "Speak reply (Voice-to-Text)"}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  listening
                    ? "Listening... speak your reply"
                    : "Type a manual WhatsApp reply (pauses AI for this guest)..."
                }
                className="flex-1 rounded-full border border-border bg-background px-4 py-2.5 text-sm focus:outline-none focus:border-emerald-500/60"
              />
              <Button
                type="submit"
                disabled={sending || !draft.trim()}
                className="rounded-full h-10 px-4 bg-emerald-600 hover:bg-emerald-500 text-white"
              >
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
