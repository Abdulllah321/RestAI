"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  MessageCircle,
  QrCode,
  RefreshCw,
  Send,
  ExternalLink,
  CheckCircle2,
  WifiOff,
  Sparkles,
  Clock,
  UtensilsCrossed,
  Bot,
  Inbox,
  Settings2,
} from "lucide-react";
import { apiFetch } from "@/lib/fetcher";
import { Button } from "@restai/ui/components/button";
import { toast } from "sonner";
import { WhatsAppInbox } from "./_components/whatsapp-inbox";

interface WhatsAppStatusData {
  status: "disconnected" | "qr_ready" | "connected";
  qrDataUrl: string | null;
  phoneNumber: string | null;
  lastError: string | null;
  availableMenuItems: number;
  branchSlug: string;
  menuUrl: string;
  settings: {
    id: string;
    is_enabled: boolean;
    business_name: string | null;
    welcome_message: string;
    auto_reply_enabled: boolean;
    auto_feedback_enabled: boolean;
    feedback_delay_minutes: number;
    menu_base_url: string;
    ai_enabled: boolean;
    ai_provider: "groq" | "gemini" | "openrouter" | "ollama";
    ai_model: string;
    ai_system_prompt: string;
    has_ai_api_key: boolean;
  };
  messages: Array<{
    id: string;
    phone_number: string;
    customer_name: string | null;
    direction: "inbound" | "outbound";
    message_type: string;
    body: string;
    status: string;
    created_at: string;
  }>;
}

export default function WhatsAppPage() {
  const qc = useQueryClient();
  const searchParams = useSearchParams();
  const [activeTab, setActiveTab] = useState<"inbox" | "setup">(
    searchParams?.get("tab") === "setup" ? "setup" : "inbox",
  );
  const [attentionCount, setAttentionCount] = useState(0);

  useEffect(() => {
    const t = searchParams?.get("tab");
    if (t === "inbox" || t === "setup") setActiveTab(t);
  }, [searchParams]);

  const { data, isLoading } = useQuery<WhatsAppStatusData>({
    queryKey: ["whatsapp-status"],
    queryFn: () => apiFetch("/api/whatsapp/status"),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "qr_ready" ? 2500 : 8000;
    },
  });

  const [businessName, setBusinessName] = useState("");
  const [welcomeMessage, setWelcomeMessage] = useState("");
  const [menuBaseUrl, setMenuBaseUrl] = useState("http://localhost:4000");
  const [autoReply, setAutoReply] = useState(true);
  const [autoFeedback, setAutoFeedback] = useState(true);
  const [feedbackDelay, setFeedbackDelay] = useState(30);

  const [aiEnabled, setAiEnabled] = useState(false);
  const [aiProvider, setAiProvider] = useState<"groq" | "gemini" | "openrouter" | "ollama">("groq");
  const [aiModel, setAiModel] = useState("llama-3.3-70b-versatile");
  const [aiApiKey, setAiApiKey] = useState("");
  const [aiSystemPrompt, setAiSystemPrompt] = useState("");

  const [simPhone, setSimPhone] = useState("17325550199");
  const [simText, setSimText] = useState("Hi");
  const [simReply, setSimReply] = useState<string | null>(null);

  useEffect(() => {
    if (data?.settings) {
      setBusinessName(data.settings.business_name || "");
      setWelcomeMessage(data.settings.welcome_message || "");
      setMenuBaseUrl(data.settings.menu_base_url || "http://localhost:4000");
      setAutoReply(data.settings.auto_reply_enabled);
      setAutoFeedback(data.settings.auto_feedback_enabled);
      setFeedbackDelay(data.settings.feedback_delay_minutes || 30);
      setAiEnabled(Boolean(data.settings.ai_enabled));
      setAiProvider(data.settings.ai_provider || "groq");
      setAiModel(data.settings.ai_model || "llama-3.3-70b-versatile");
      setAiSystemPrompt(data.settings.ai_system_prompt || "");
    }
  }, [data?.settings?.id]);

  const connectMut = useMutation({
    mutationFn: () => apiFetch("/api/whatsapp/connect", { method: "POST" }),
    onSuccess: () => {
      toast.success("Generating WhatsApp QR code...");
      qc.invalidateQueries({ queryKey: ["whatsapp-status"] });
    },
    onError: (e: any) => toast.error(e?.message || "Failed to connect"),
  });

  const disconnectMut = useMutation({
    mutationFn: () => apiFetch("/api/whatsapp/disconnect", { method: "POST" }),
    onSuccess: () => {
      toast.success("WhatsApp disconnected");
      qc.invalidateQueries({ queryKey: ["whatsapp-status"] });
    },
    onError: (e: any) => toast.error(e?.message || "Failed to disconnect"),
  });

  const saveMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/whatsapp/settings", {
        method: "PATCH",
        body: JSON.stringify({
          businessName,
          welcomeMessage,
          menuBaseUrl,
          autoReplyEnabled: autoReply,
          autoFeedbackEnabled: autoFeedback,
          feedbackDelayMinutes: Number(feedbackDelay) || 30,
          aiEnabled,
          aiProvider,
          aiModel,
          ...(aiApiKey.trim() ? { aiApiKey: aiApiKey.trim() } : {}),
          ...(aiSystemPrompt.trim() ? { aiSystemPrompt: aiSystemPrompt.trim() } : {}),
        }),
      }),
    onSuccess: () => {
      setAiApiKey("");
      toast.success("WhatsApp & AI Agent settings saved");
      qc.invalidateQueries({ queryKey: ["whatsapp-status"] });
    },
    onError: (e: any) => toast.error(e?.message || "Failed to save settings"),
  });

  const simMut = useMutation({
    mutationFn: (text: string) =>
      apiFetch<{ reply: string | null }>("/api/whatsapp/simulate-inbound", {
        method: "POST",
        body: JSON.stringify({ phoneNumber: simPhone, customerName: "Test Guest", text }),
      }),
    onSuccess: (res) => {
      setSimReply(res.reply || "(Auto-reply disabled)");
      qc.invalidateQueries({ queryKey: ["whatsapp-status"] });
    },
    onError: (e: any) => toast.error(e?.message || "Simulation failed"),
  });

  const status = data?.status || "disconnected";

  return (
    <div className="space-y-6 p-6 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <MessageCircle className="h-6 w-6 text-emerald-500" />
            WhatsApp Live Inbox &amp; AI Automation
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Chat manually with customers, handle AI handoffs &amp; voice notes, and resume AI Autopilot with one click.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("inbox")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "inbox" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Inbox className="h-3.5 w-3.5 text-emerald-500" />
              Live Customer Inbox
              {attentionCount > 0 && (
                <span className="ml-1 rounded-full bg-red-500 text-white px-1.5 py-0.5 text-[10px] font-bold">
                  {attentionCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("setup")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                activeTab === "setup" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Settings2 className="h-3.5 w-3.5" />
              QR, Bot &amp; AI Setup
            </button>
          </div>

          {data?.menuUrl && (
            <a
              href={data.menuUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-medium hover:bg-accent transition-colors"
            >
              <UtensilsCrossed className="h-3.5 w-3.5 text-orange-500" />
              Live Menu ({data.availableMenuItems})
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          )}
        </div>
      </div>

      {activeTab === "inbox" ? (
        <WhatsAppInbox menuUrl={data?.menuUrl} onAttentionCountChange={setAttentionCount} />
      ) : (
      <>
      {/* Top Row: QR Connection + Business Automation Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* QR Connection Card */}
        <div className="lg:col-span-5 rounded-xl border border-border bg-card p-6 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-base flex items-center gap-2">
                <QrCode className="h-4 w-4" />
                Device Link (Quick QR)
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  status === "connected"
                    ? "bg-emerald-500/15 text-emerald-400"
                    : status === "qr_ready"
                      ? "bg-amber-500/15 text-amber-400"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                {status === "connected" ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Connected
                  </>
                ) : status === "qr_ready" ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Scan QR
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3.5 w-3.5" /> Disconnected
                  </>
                )}
              </span>
            </div>

            <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/30 p-6 min-h-[260px]">
              {isLoading ? (
                <p className="text-sm text-muted-foreground">Loading WhatsApp session...</p>
              ) : status === "connected" ? (
                <div className="text-center space-y-2">
                  <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto" />
                  <p className="font-semibold text-base">WhatsApp Linked & Active</p>
                  <p className="text-sm text-muted-foreground font-mono">
                    {data?.phoneNumber ? `+${data.phoneNumber}` : "Connected device"}
                  </p>
                  <p className="text-xs text-muted-foreground max-w-xs">
                    Inbound messages trigger the 4-option menu bot automatically. Live menu edits &amp; kitchen 86ing sync immediately.
                  </p>
                </div>
              ) : data?.qrDataUrl ? (
                <div className="text-center space-y-3">
                  <img
                    src={data.qrDataUrl}
                    alt="WhatsApp Link QR Code"
                    className="w-56 h-56 rounded-lg bg-white p-2 mx-auto shadow-sm"
                  />
                  <p className="text-xs text-muted-foreground">
                    Open WhatsApp on your phone → <strong>Linked Devices</strong> → <strong>Link a Device</strong> and scan.
                  </p>
                </div>
              ) : (
                <div className="text-center space-y-2">
                  <QrCode className="h-10 w-10 text-muted-foreground/60 mx-auto" />
                  <p className="text-sm font-medium">No WhatsApp device linked yet</p>
                  <p className="text-xs text-muted-foreground max-w-xs">
                    Click <strong>Generate QR Code</strong> below to connect your restaurant&apos;s WhatsApp number in seconds.
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="flex gap-3">
            {status !== "connected" ? (
              <Button
                className="flex-1"
                onClick={() => connectMut.mutate()}
                disabled={connectMut.isPending}
              >
                {connectMut.isPending ? "Generating QR..." : "Generate QR Code"}
              </Button>
            ) : (
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => disconnectMut.mutate()}
                disabled={disconnectMut.isPending}
              >
                Disconnect Device
              </Button>
            )}
          </div>
        </div>

        {/* Business Profile & Automation Config */}
        <div className="lg:col-span-7 rounded-xl border border-border bg-card p-6 space-y-4">
          <h2 className="font-semibold text-base flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-orange-500" />
            Business Profile &amp; Bot Automation
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Business Display Name</span>
              <input
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                placeholder="Spice & Charcoal Grill"
              />
            </label>

            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Menu Card Public Base URL</span>
              <input
                value={menuBaseUrl}
                onChange={(e) => setMenuBaseUrl(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono"
                placeholder="http://localhost:4000"
              />
            </label>
          </div>

          <label className="block space-y-1.5 text-sm">
            <span className="font-medium">Welcome Message (4 Customer Options)</span>
            <textarea
              rows={5}
              value={welcomeMessage}
              onChange={(e) => setWelcomeMessage(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={autoReply}
                onChange={(e) => setAutoReply(e.target.checked)}
                className="rounded border-border"
              />
              <span>Auto-reply menu bot</span>
            </label>

            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={autoFeedback}
                onChange={(e) => setAutoFeedback(e.target.checked)}
                className="rounded border-border"
              />
              <span>Auto post-order feedback</span>
            </label>

            <label className="flex items-center gap-2 text-sm">
              <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
              <input
                type="number"
                min={1}
                max={1440}
                value={feedbackDelay}
                onChange={(e) => setFeedbackDelay(Number(e.target.value))}
                className="w-20 rounded-lg border border-border bg-background px-2 py-1 text-sm font-mono"
              />
              <span className="text-xs text-muted-foreground">min delay</span>
            </label>
          </div>

          <div className="pt-2 flex justify-end">
            <Button onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>
              {saveMut.isPending ? "Saving..." : "Save Automation Settings"}
            </Button>
          </div>
        </div>
      </div>

      {/* AI Agent (Free LLM · n8n-style Auto-Ordering) */}
      <div className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-base flex items-center gap-2">
              <Bot className="h-5 w-5 text-orange-500" />
              AI Waiter Agent (Free LLM · Auto-Order to Kitchen)
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Replaces rigid menu replies with natural multi-turn AI chat (English &amp; Roman Urdu) that recommends specials, confirms items, auto-creates orders straight into your Kitchen Pass, and captures feedback.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-sm font-medium cursor-pointer rounded-lg border border-border px-3 py-1.5 bg-muted/30">
            <input
              type="checkbox"
              checked={aiEnabled}
              onChange={(e) => setAiEnabled(e.target.checked)}
              className="rounded border-border"
            />
            <span>{aiEnabled ? "AI Agent ON" : "AI Agent OFF"}</span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <label className="space-y-1.5 text-sm">
            <span className="font-medium">Free LLM Provider</span>
            <select
              value={aiProvider}
              onChange={(e) => {
                const next = e.target.value as "groq" | "gemini" | "openrouter" | "ollama";
                setAiProvider(next);
                if (next === "groq") setAiModel("llama-3.3-70b-versatile");
                else if (next === "gemini") setAiModel("gemini-2.5-flash");
                else if (next === "openrouter") setAiModel("meta-llama/llama-3.3-70b-instruct:free");
                else setAiModel("llama3.2");
              }}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="groq">Groq (Free · Ultra-fast · No card)</option>
              <option value="gemini">Google Gemini (Free · No card)</option>
              <option value="openrouter">OpenRouter (Free models)</option>
              <option value="ollama">Ollama (100% Local Offline)</option>
            </select>
          </label>

          <label className="space-y-1.5 text-sm">
            <span className="font-medium">Model Name</span>
            <input
              value={aiModel}
              onChange={(e) => setAiModel(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono"
            />
          </label>

          <label className="space-y-1.5 text-sm">
            <span className="font-medium flex items-center justify-between">
              <span>API Key {data?.settings?.has_ai_api_key ? "(Saved ✓)" : ""}</span>
              {aiProvider !== "ollama" && (
                <a
                  href={
                    aiProvider === "groq"
                      ? "https://console.groq.com/keys"
                      : aiProvider === "gemini"
                        ? "https://aistudio.google.com/apikey"
                        : "https://openrouter.ai/keys"
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-orange-500 hover:underline"
                >
                  Get free key →
                </a>
              )}
            </span>
            <input
              type="password"
              value={aiApiKey}
              onChange={(e) => setAiApiKey(e.target.value)}
              disabled={aiProvider === "ollama"}
              placeholder={
                aiProvider === "ollama"
                  ? "No key needed for Ollama"
                  : data?.settings?.has_ai_api_key
                    ? "•••••••••••• (leave blank to keep)"
                    : "Paste your free API key..."
              }
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono"
            />
          </label>
        </div>

        <label className="block space-y-1.5 text-sm">
          <span className="font-medium">AI Host Persona &amp; Sales Instructions</span>
          <textarea
            rows={3}
            value={aiSystemPrompt}
            onChange={(e) => setAiSystemPrompt(e.target.value)}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </label>

        <div className="flex justify-end">
          <Button onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>
            {saveMut.isPending ? "Saving..." : "Save AI Agent Config"}
          </Button>
        </div>
      </div>

      {/* Bottom Row: Bot Simulator + Recent Message Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl border border-border bg-card p-6 space-y-4">
          <h2 className="font-semibold text-base">Test 4-Option Bot Flow</h2>
          <p className="text-xs text-muted-foreground">
            Simulate an incoming customer WhatsApp message to preview the live auto-synced menu reply before scanning a phone.
          </p>

          <div className="flex flex-wrap gap-2">
            {["Hi", "1", "2", "3", "4"].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  setSimText(preset);
                  simMut.mutate(preset);
                }}
                className="rounded-md border border-border bg-muted/40 px-3 py-1 text-xs font-medium hover:bg-accent"
              >
                Send &ldquo;{preset}&rdquo;
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <input
              value={simText}
              onChange={(e) => setSimText(e.target.value)}
              className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
              placeholder="Type a test customer message..."
            />
            <Button
              size="sm"
              onClick={() => simMut.mutate(simText)}
              disabled={simMut.isPending || !simText.trim()}
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>

          {simReply && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs whitespace-pre-wrap font-mono leading-relaxed">
              {simReply}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-xl border border-border bg-card p-6 space-y-4">
          <h2 className="font-semibold text-base">Recent WhatsApp Activity</h2>
          <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
            {!data?.messages?.length ? (
              <p className="text-sm text-muted-foreground">
                No WhatsApp messages yet. Connect your phone or use the bot tester on the left.
              </p>
            ) : (
              data.messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg border p-3 text-xs space-y-1 ${
                    m.direction === "inbound"
                      ? "border-border bg-muted/30"
                      : "border-emerald-500/20 bg-emerald-500/5"
                  }`}
                >
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span className="font-medium text-foreground">
                      {m.direction === "inbound" ? "← Guest" : "→ RestAI Bot"} · +{m.phone_number}
                    </span>
                    <span className="uppercase text-[10px] tracking-wider">
                      {m.message_type} · {m.status}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap text-foreground/90">{m.body}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
      </>
      )}
    </div>
  );
}
