"use client";

import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@restai/ui/components/card";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Button } from "@restai/ui/components/button";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@restai/ui/components/select";
import { Mic, KeyRound, Loader2, CheckCircle2, XCircle, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import {
  useVoiceAgentConfig,
  useSaveVoiceAgentConfig,
  useTestVoiceAgentKey,
  type VoiceAgentConfigInput,
} from "@/hooks/use-settings";

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />;
}

const DEFAULTS: Record<string, { model: string; voice: string; keyUrl: string }> = {
  gemini: {
    model: "gemini-3.1-flash-live-preview",
    voice: "Puck",
    keyUrl: "https://aistudio.google.com/apikey",
  },
  openai: {
    model: "gpt-realtime-2.1-mini",
    voice: "marin",
    keyUrl: "https://platform.openai.com/api-keys",
  },
};

/**
 * Configuración del mesero por voz.
 *
 * Cada local decide si tiene voz y con SU clave de proveedor: la factura de
 * Gemini/OpenAI corre por quien habla. La clave es write-only —se envía una
 * vez y jamás vuelve al navegador— y se puede probar contra el proveedor antes
 * de guardar, para no descubrir un error de tipeo con un comensal esperando.
 */
export function VoiceTab({ canWrite }: { canWrite: boolean }) {
  const { data, isLoading, error, refetch } = useVoiceAgentConfig();
  const save = useSaveVoiceAgentConfig();
  const test = useTestVoiceAgentKey();

  const [enabled, setEnabled] = useState(false);
  const [provider, setProvider] = useState<"gemini" | "openai">("gemini");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [voice, setVoice] = useState("");
  const [maxMinutes, setMaxMinutes] = useState("15");
  /** Resultado de la última prueba de clave, mientras dura la sesión. */
  const [testResult, setTestResult] = useState<"ok" | "fail" | null>(null);

  useEffect(() => {
    if (!data) return;
    setEnabled(data.enabled);
    setProvider(data.provider ?? "gemini");
    setModel(data.model ?? "");
    setVoice(data.voice ?? "");
    setMaxMinutes(data.maxMinutesPerSession ? String(data.maxMinutesPerSession) : "");
  }, [data]);

  const cambiarProveedor = (p: "gemini" | "openai") => {
    // Cambiar de proveedor borra lo que era específico del anterior: dejar el
    // modelo del otro lado garantiza una sesión que no conecta nunca.
    setProvider(p);
    setModel("");
    setVoice("");
    setApiKey("");
    setTestResult(null);
  };

  const construirPayload = (): VoiceAgentConfigInput => ({
    enabled,
    provider: enabled ? provider : null,
    model: model.trim() || null,
    voice: voice.trim() || null,
    maxMinutesPerSession: maxMinutes ? Number(maxMinutes) : null,
    ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
  });

  const validar = (): string | null => {
    if (enabled && !data?.tieneApiKey && !apiKey.trim()) {
      return "Paste your provider API key to turn on the voice agent";
    }
    if (maxMinutes && (Number(maxMinutes) < 1 || !Number.isInteger(Number(maxMinutes)))) {
      return "The minute cap must be a whole number of 1 or higher";
    }
    return null;
  };

  const handleProbar = async () => {
    setTestResult(null);
    try {
      await test.mutateAsync({
        provider,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setTestResult("ok");
      toast.success("The key works");
    } catch (err: any) {
      setTestResult("fail");
      toast.error(err.message || "The key was rejected");
    }
  };

  const handleGuardar = async () => {
    const invalido = validar();
    if (invalido) {
      toast.error(invalido);
      return;
    }
    try {
      await save.mutateAsync(construirPayload());
      setApiKey("");
      setTestResult(null);
      toast.success(
        enabled ? "Voice agent enabled" : "Voice agent disabled",
      );
    } catch (err: any) {
      toast.error(err.message || "Could not save settings");
    }
  };

  const d = DEFAULTS[provider];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Mic className="h-5 w-5" />
          Voice waiter
        </CardTitle>
        <CardDescription>
          Allows your diners to order by speaking from the table tablet using your
          own AI provider account: usage is billed to your key, not the platform.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/5 p-4"
          >
            <p className="text-sm text-destructive">
              Could not load settings: {(error as Error).message}
            </p>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Retry
            </Button>
          </div>
        ) : isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <>
            {!canWrite && (
              <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
                Only the administrator can modify these settings.
              </p>
            )}

            {/* Interruptor principal */}
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              disabled={!canWrite}
              onClick={() => setEnabled((v) => !v)}
              className={`flex w-full items-center justify-between rounded-lg border p-4 text-left transition-colors disabled:cursor-not-allowed ${
                enabled ? "border-primary/40 bg-primary/5" : ""
              }`}
            >
              <span>
                <span className="block text-sm font-medium">
                  {enabled ? "On" : "Off"}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {enabled
                    ? "Your branches' tablets offer voice ordering."
                    : "The talk button does not appear on tablets."}
                </span>
              </span>
              <span
                aria-hidden="true"
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                  enabled ? "bg-primary" : "bg-muted-foreground/30"
                }`}
              >
                <span
                  className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
                    enabled ? "left-[1.375rem]" : "left-0.5"
                  }`}
                />
              </span>
            </button>

            {enabled && (
              <>
                <div className="space-y-2">
                  <Label>Provider</Label>
                  <Select
                    value={provider}
                    onValueChange={(v) => cambiarProveedor(v as "gemini" | "openai")}
                    disabled={!canWrite}
                  >
                    <SelectTrigger className="h-10">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="gemini">Google Gemini</SelectItem>
                      <SelectItem value="openai">OpenAI</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="voiceKey" className="flex items-center gap-2">
                    <KeyRound className="h-3.5 w-3.5" />
                    API key
                  </Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id="voiceKey"
                      type="password"
                      autoComplete="off"
                      className="h-10 font-mono sm:max-w-md"
                      disabled={!canWrite}
                      placeholder={
                        data?.tieneApiKey ? "•••••••• (saved, leave as is to keep it)" : `Paste your ${provider === "gemini" ? "Google AI Studio" : "OpenAI"} key`
                      }
                      value={apiKey}
                      onChange={(e) => {
                        setApiKey(e.target.value);
                        setTestResult(null);
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10"
                      disabled={!canWrite || test.isPending || (!apiKey.trim() && !data?.tieneApiKey)}
                      onClick={handleProbar}
                    >
                      {test.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      Test key
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <p className="text-xs text-muted-foreground">
                      Stored encrypted and never shown again.
                    </p>
                    <a
                      href={d.keyUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                    >
                      Get an API key
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    {testResult === "ok" && (
                      <span className="inline-flex items-center gap-1 text-xs text-green-600">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Valid
                      </span>
                    )}
                    {testResult === "fail" && (
                      <span className="inline-flex items-center gap-1 text-xs text-destructive">
                        <XCircle className="h-3.5 w-3.5" /> Rejected
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="voiceModel">Model</Label>
                    <Input
                      id="voiceModel"
                      className="h-10 font-mono"
                      disabled={!canWrite}
                      placeholder={d.model}
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">Blank uses the recommended one.</p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="voiceName">Voice</Label>
                    <Input
                      id="voiceName"
                      className="h-10"
                      disabled={!canWrite}
                      placeholder={d.voice}
                      value={voice}
                      onChange={(e) => setVoice(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">Blank uses the default.</p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="voiceMinutes">Minutes per table</Label>
                    <Input
                      id="voiceMinutes"
                      type="number"
                      min={1}
                      inputMode="numeric"
                      className="h-10"
                      disabled={!canWrite}
                      placeholder="15"
                      value={maxMinutes}
                      onChange={(e) => setMaxMinutes(e.target.value.replace(/\D/g, ""))}
                    />
                    <p className="text-xs text-muted-foreground">
                      Conversation cap per table session: protects you from a tablet
                      left with the mic open.
                    </p>
                  </div>
                </div>
              </>
            )}

            {canWrite && (
              <Button className="h-10" onClick={handleGuardar} disabled={save.isPending}>
                {save.isPending ? "Saving..." : "Save changes"}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
