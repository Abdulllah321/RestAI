"use client";

import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@restai/ui/components/card";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Button } from "@restai/ui/components/button";
import { Select, SelectTrigger, SelectContent, SelectItem, SelectValue } from "@restai/ui/components/select";
import {
  RefreshCw,
  Upload,
  FileCheck2,
  KeyRound,
  Building2,
  PlugZap,
  AlertTriangle,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { hasPermission } from "@/lib/permissions";
import { useAuthStore } from "@/stores/auth-store";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  useOrgSettings,
  useUpdateOrg,
  useSunatConfig,
  useSaveSunatConfig,
  useTestSunatConfig,
  type SunatConfigInput,
  type SunatTestResult,
} from "@/hooks/use-settings";
import { SunatStatusCard } from "./sunat-status-card";
import { SunatTestPanel } from "./sunat-test-panel";
import { SunatSeriesCard } from "./sunat-series-card";

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />;
}

/**
 * RUC que acepta PUT /api/sunat/config: 11 dígitos que empiezan por 10, 15, 16,
 * 17 o 20.
 */
const RUC_SUNAT_RE = /^(10|15|16|17|20)\d{9}$/;
/**
 * RUC que acepta PATCH /api/settings/org (y el CHECK de la base): NO admite el
 * prefijo 16 que sí acepta la configuración SUNAT. Se comprueba antes de ofrecer
 * copiar el RUC del emisor a los datos del negocio, para no proponer al usuario
 * una acción que el servidor va a rechazar.
 */
const RUC_ORG_RE = /^(10|15|17|20)\d{9}$/;
/** Tamaño máximo razonable para un certificado (un PFX típico no llega a 20 KB). */
const CERT_MAX_BYTES = 1024 * 1024;

interface CertificadoElegido {
  nombre: string;
  contenido: string;
  formato: "pfx" | "pem";
}

/** Lee un PFX/P12 como base64 y un PEM como texto plano. */
function leerCertificado(file: File): Promise<CertificadoElegido> {
  const nombre = file.name;
  const esPem = /\.(pem|crt|cer|key)$/i.test(nombre);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read certificate file"));
    reader.onload = () => {
      const resultado = reader.result;
      if (typeof resultado !== "string") {
        reject(new Error("Could not read certificate file"));
        return;
      }
      if (esPem) {
        resolve({ nombre, contenido: resultado, formato: "pem" });
        return;
      }
      // readAsDataURL devuelve "data:...;base64,XXXX": el servidor espera solo XXXX.
      const base64 = resultado.slice(resultado.indexOf(",") + 1);
      resolve({ nombre, contenido: base64, formato: "pfx" });
    };
    if (esPem) reader.readAsText(file);
    else reader.readAsDataURL(file);
  });
}

const FORM_VACIO = {
  ruc: "",
  razonSocial: "",
  nombreComercial: "",
  direccion: "",
  ubigeo: "",
  departamento: "",
  provincia: "",
  distrito: "",
  ambiente: "beta" as "beta" | "production",
  endpointOverride: "",
  solUser: "",
  solPass: "",
  certificatePassword: "",
  enabled: false,
};

export function SunatTab({ canWrite }: { canWrite: boolean }) {
  const { data: config, isLoading, error, refetch, isFetching } = useSunatConfig();
  const { data: org } = useOrgSettings();
  const role = useAuthStore((s) => s.user?.role);
  const puedeEditarOrg = hasPermission(role, "org:update");
  const guardar = useSaveSunatConfig();
  const actualizarOrg = useUpdateOrg();
  const probar = useTestSunatConfig();
  const certInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState(FORM_VACIO);
  const [cert, setCert] = useState<CertificadoElegido | null>(null);
  const [resultado, setResultado] = useState<SunatTestResult | null>(null);
  const [confirmProduccion, setConfirmProduccion] = useState(false);

  // Hidratación: los secretos NUNCA vuelven del servidor, así que sus campos se
  // dejan vacíos y significan "conservar el guardado".
  useEffect(() => {
    if (!config) return;
    setForm({
      ruc: config.ruc ?? "",
      razonSocial: config.razon_social ?? "",
      nombreComercial: config.nombre_comercial ?? "",
      direccion: config.direccion ?? "",
      ubigeo: config.ubigeo ?? "",
      departamento: config.departamento ?? "",
      provincia: config.provincia ?? "",
      distrito: config.distrito ?? "",
      ambiente: config.ambiente === "production" ? "production" : "beta",
      endpointOverride: config.endpoint_override ?? "",
      solUser: "",
      solPass: "",
      certificatePassword: "",
      enabled: !!config.enabled,
    });
    setCert(null);
  }, [config]);

  // Cortesía al configurar por primera vez: si la organización ya tiene RUC y
  // razón social, no hay que teclearlos otra vez.
  useEffect(() => {
    if (!config || config.configurado || !org) return;
    setForm((prev) => {
      if (prev.ruc || prev.razonSocial) return prev;
      return {
        ...prev,
        ruc: org.ruc ?? "",
        razonSocial: org.legal_name ?? org.name ?? "",
      };
    });
  }, [config, org]);

  const rucLimpio = form.ruc.trim();
  const rucInvalido = rucLimpio.length > 0 && !RUC_SUNAT_RE.test(rucLimpio);
  const ubigeoLimpio = form.ubigeo.trim();
  const ubigeoInvalido = ubigeoLimpio.length > 0 && !/^\d{6}$/.test(ubigeoLimpio);
  const endpointLimpio = form.endpointOverride.trim();
  const endpointInvalido = endpointLimpio.length > 0 && !/^https?:\/\/\S+$/i.test(endpointLimpio);

  const tendraSolUser = !!form.solUser.trim() || !!config?.tiene_credenciales_sol;
  const tendraSolPass = !!form.solPass || !!config?.tiene_credenciales_sol;
  const tendraCert = !!cert || !!config?.certificado?.presente;
  const puedeActivar = tendraSolUser && tendraSolPass && tendraCert;

  // El RUC del emisor electrónico (tabla sunat_config) y el RUC del negocio
  // (tabla organizations, el que se imprime en los tickets) son dos campos
  // distintos en dos endpoints distintos. Configurar uno y olvidar el otro es el
  // error silencioso más caro de esta pantalla, así que se avisa en ambos casos:
  // cuando no coinciden y cuando el negocio directamente no tiene RUC.
  const rucOrg = org?.ruc ?? null;
  const rucEmisor = config?.ruc ?? null;
  const orgSinRuc = !!rucEmisor && !rucOrg;
  const rucDescuadrado = !!rucOrg && !!rucEmisor && rucOrg !== rucEmisor;
  const puedeCopiarRuc = !!rucEmisor && RUC_ORG_RE.test(rucEmisor);

  /**
   * ¿El formulario tiene cambios que todavía no están en el servidor?
   *
   * Importa porque "Probar conexión" prueba lo GUARDADO: sin este aviso el
   * usuario corrige la clave SOL, pulsa probar, ve el mismo fallo y concluye que
   * la credencial nueva tampoco sirve.
   */
  const hayCambiosSinGuardar =
    !!config?.configurado &&
    (rucLimpio !== (config.ruc ?? "") ||
      form.razonSocial.trim() !== (config.razon_social ?? "") ||
      form.nombreComercial.trim() !== (config.nombre_comercial ?? "") ||
      form.direccion.trim() !== (config.direccion ?? "") ||
      ubigeoLimpio !== (config.ubigeo ?? "") ||
      form.departamento.trim() !== (config.departamento ?? "") ||
      form.provincia.trim() !== (config.provincia ?? "") ||
      form.distrito.trim() !== (config.distrito ?? "") ||
      endpointLimpio !== (config.endpoint_override ?? "") ||
      form.ambiente !== (config.ambiente === "production" ? "production" : "beta") ||
      form.enabled !== !!config.enabled ||
      !!cert ||
      !!form.solUser.trim() ||
      !!form.solPass ||
      !!form.certificatePassword);

  const copiarRucALaOrganizacion = async () => {
    if (!rucEmisor) return;
    try {
      await actualizarOrg.mutateAsync({
        ruc: rucEmisor,
        legalName: config?.razon_social || null,
      });
      toast.success("RUC and legal name copied to business details");
    } catch (err: any) {
      toast.error(err?.message || "Could not copy details to organization");
    }
  };

  const construirPayload = (): SunatConfigInput => {
    const payload: SunatConfigInput = {
      ruc: rucLimpio,
      razonSocial: form.razonSocial.trim(),
      nombreComercial: form.nombreComercial.trim() || null,
      ubigeo: ubigeoLimpio || null,
      departamento: form.departamento.trim() || null,
      provincia: form.provincia.trim() || null,
      distrito: form.distrito.trim() || null,
      direccion: form.direccion.trim() || null,
      ambiente: form.ambiente,
      endpointOverride: endpointLimpio || null,
      enabled: form.enabled,
    };
    if (form.solUser.trim()) payload.solUser = form.solUser.trim();
    if (form.solPass) payload.solPass = form.solPass;
    if (cert) {
      payload.certificate = cert.contenido;
      payload.certificateFormat = cert.formato;
      // Certificado nuevo: la contraseña anterior es la de OTRO fichero. Se manda
      // siempre la del formulario (null si el PFX no lleva contraseña).
      payload.certificatePassword = form.certificatePassword || null;
    } else if (form.certificatePassword) {
      payload.certificatePassword = form.certificatePassword;
    }
    return payload;
  };

  const validar = (): string | null => {
    if (!rucLimpio) return "Issuer RUC is required";
    if (rucInvalido) return "RUC must be 11 digits and start with 10, 15, 16, 17, or 20";
    if (!form.razonSocial.trim()) return "Legal name is required";
    if (ubigeoInvalido) return "Ubigeo must be exactly 6 digits";
    if (endpointInvalido) return "Custom endpoint must be a valid URL (https://...)";
    if (form.enabled && !puedeActivar) {
      return "To enable sending, you need a SOL user, SOL password, and digital certificate";
    }
    return null;
  };

  const persistir = async () => {
    try {
      await guardar.mutateAsync(construirPayload());
      setConfirmProduccion(false);
      setResultado(null);
      toast.success("Electronic invoicing settings saved");
    } catch (err: any) {
      setConfirmProduccion(false);
      toast.error(err?.message || "Could not save SUNAT settings");
    }
  };

  const handleGuardar = () => {
    const problema = validar();
    if (problema) {
      toast.error(problema);
      return;
    }
    // Pasar a producción emite comprobantes con validez fiscal reales: se
    // confirma explícitamente.
    const pasaAProduccion = form.ambiente === "production" && config?.ambiente !== "production";
    if (pasaAProduccion) {
      setConfirmProduccion(true);
      return;
    }
    void persistir();
  };

  const handleProbar = async () => {
    try {
      const res = await probar.mutateAsync();
      setResultado(res);
      if (res.ok) toast.success(res.mensaje);
      else toast.error(res.mensaje);
    } catch (err: any) {
      setResultado(null);
      toast.error(err?.message || "Could not run connection test");
    }
  };

  const handleCertFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > CERT_MAX_BYTES) {
      toast.error("Certificate cannot exceed 1 MB. Are you sure this is the right file?");
      return;
    }
    try {
      const elegido = await leerCertificado(file);
      setCert(elegido);
      toast.success(`Certificate ${elegido.nombre} ready to save`);
    } catch (err: any) {
      toast.error(err?.message || "Could not read certificate");
    } finally {
      if (certInputRef.current) certInputRef.current.value = "";
    }
  };

  if (error) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/5 p-4"
      >
        <p className="text-sm text-destructive">
          Could not load SUNAT settings: {(error as Error).message}
        </p>
        <Button variant="outline" size="sm" className="h-10" onClick={() => void refetch()}>
          <RefreshCw className={cn("h-4 w-4 mr-2", isFetching && "animate-spin")} />
          Retry
        </Button>
      </div>
    );
  }

  if (isLoading || !config) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SunatStatusCard config={config} />

      {!canWrite && (
        <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
          You can view settings, but only the organization administrator can
          modify them or test the connection.
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-4 w-4" />
            Electronic issuer details
          </CardTitle>
          <CardDescription>
            Exactly as shown on your RUC record. These are included in every document:
            an incorrect value will cause SUNAT rejection.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {(rucDescuadrado || orgSinRuc) && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3"
            >
              <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
              <div className="min-w-0 space-y-2">
                <p className="text-xs">
                  {rucDescuadrado
                    ? `Your business RUC (${rucOrg}) does not match the electronic issuer RUC (${rucEmisor}). Printed receipts would show one RUC and electronic invoices another. Fix the wrong one before issuing.`
                    : `You have ${rucEmisor} as electronic issuer, but your business details still have no RUC: printed receipts will omit your business tax ID.`}
                </p>
                {puedeEditarOrg && puedeCopiarRuc ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-10"
                    disabled={actualizarOrg.isPending}
                    onClick={() => void copiarRucALaOrganizacion()}
                  >
                    {actualizarOrg.isPending
                      ? "Saving..."
                      : "Use this RUC in business details too"}
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {puedeEditarOrg
                      ? "Fix it in the Organization tab: there, RUC must start with 10, 15, 17, or 20."
                      : "Ask your organization administrator to fix it in the Organization tab."}
                  </p>
                )}
              </div>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="sunatRuc">Issuer RUC</Label>
              <Input
                id="sunatRuc"
                className="h-10 font-mono"
                inputMode="numeric"
                maxLength={11}
                disabled={!canWrite}
                placeholder="20123456789"
                value={form.ruc}
                aria-invalid={rucInvalido}
                aria-describedby="sunatRucHelp"
                onChange={(e) =>
                  setForm({ ...form, ruc: e.target.value.replace(/\D/g, "").slice(0, 11) })
                }
              />
              {rucInvalido ? (
                <p id="sunatRucHelp" role="alert" className="text-xs text-destructive">
                  11 digits starting with 10, 15, 16, 17, or 20.
                </p>
              ) : (
                <p id="sunatRucHelp" className="text-xs text-muted-foreground">
                  Must be the same RUC your SOL credentials were issued for.
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="sunatRazonSocial">Legal name</Label>
              <Input
                id="sunatRazonSocial"
                className="h-10"
                maxLength={255}
                disabled={!canWrite}
                placeholder="INVERSIONES EL SABOR S.A.C."
                value={form.razonSocial}
                onChange={(e) => setForm({ ...form, razonSocial: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="sunatNombreComercial">Trade name (optional)</Label>
              <Input
                id="sunatNombreComercial"
                className="h-10"
                maxLength={255}
                disabled={!canWrite}
                value={form.nombreComercial}
                onChange={(e) => setForm({ ...form, nombreComercial: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sunatDireccion">Tax address</Label>
              <Input
                id="sunatDireccion"
                className="h-10"
                maxLength={500}
                disabled={!canWrite}
                placeholder="Av. Principal 123, Miraflores"
                value={form.direccion}
                onChange={(e) => setForm({ ...form, direccion: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-2">
              <Label htmlFor="sunatUbigeo">Ubigeo</Label>
              <Input
                id="sunatUbigeo"
                className="h-10 font-mono"
                inputMode="numeric"
                maxLength={6}
                disabled={!canWrite}
                placeholder="150122"
                value={form.ubigeo}
                aria-invalid={ubigeoInvalido}
                aria-describedby="sunatUbigeoHelp"
                onChange={(e) =>
                  setForm({ ...form, ubigeo: e.target.value.replace(/\D/g, "").slice(0, 6) })
                }
              />
              <p
                id="sunatUbigeoHelp"
                role={ubigeoInvalido ? "alert" : undefined}
                className={cn("text-xs", ubigeoInvalido ? "text-destructive" : "text-muted-foreground")}
              >
                {ubigeoInvalido ? "Must be exactly 6 digits." : "INEI district code."}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="sunatDepartamento">Department</Label>
              <Input
                id="sunatDepartamento"
                className="h-10"
                maxLength={100}
                disabled={!canWrite}
                placeholder="LIMA"
                value={form.departamento}
                onChange={(e) => setForm({ ...form, departamento: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sunatProvincia">Province</Label>
              <Input
                id="sunatProvincia"
                className="h-10"
                maxLength={100}
                disabled={!canWrite}
                placeholder="LIMA"
                value={form.provincia}
                onChange={(e) => setForm({ ...form, provincia: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sunatDistrito">District</Label>
              <Input
                id="sunatDistrito"
                className="h-10"
                maxLength={100}
                disabled={!canWrite}
                placeholder="MIRAFLORES"
                value={form.distrito}
                onChange={(e) => setForm({ ...form, distrito: e.target.value })}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" />
            Credentials and certificate
          </CardTitle>
          <CardDescription>
            Stored encrypted on the server and NEVER shown again. Leave a field blank
            to keep the currently saved value.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="sunatSolUser">SOL User (secondary)</Label>
              <Input
                id="sunatSolUser"
                className="h-10"
                autoComplete="off"
                maxLength={100}
                disabled={!canWrite}
                placeholder={
                  config.tiene_credenciales_sol
                    ? `Configured (${config.usuario_sol_enmascarado ?? "hidden"}) — type to change`
                    : "MODDATOS"
                }
                value={form.solUser}
                onChange={(e) => setForm({ ...form, solUser: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                The secondary Clave SOL user with electronic invoicing permissions,
                not your primary user.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="sunatSolPass">SOL Password</Label>
              <Input
                id="sunatSolPass"
                className="h-10"
                type="password"
                autoComplete="new-password"
                maxLength={100}
                disabled={!canWrite}
                placeholder={
                  config.tiene_credenciales_sol
                    ? "Configured — type to change"
                    : "Secondary user password"
                }
                value={form.solPass}
                onChange={(e) => setForm({ ...form, solPass: e.target.value })}
              />
              {config.tiene_credenciales_sol && config.secretos_actualizados_en && (
                <p className="text-xs text-muted-foreground">
                  Credentials last updated:{" "}
                  {new Date(config.secretos_actualizados_en).toLocaleDateString("en-US", {
                    day: "2-digit",
                    month: "2-digit",
                    year: "numeric",
                  })}
                  .
                </p>
              )}
            </div>
          </div>

          <div className="space-y-2 rounded-lg border p-4">
            <Label>Digital certificate</Label>
            <p className="text-xs text-muted-foreground">
              .pfx or .p12 file provided by your certificate authority (.pem with private
              key included is also accepted). Signs every issued document.
            </p>

            {cert ? (
              <div className="flex flex-wrap items-center gap-3 rounded-md border border-primary/30 bg-primary/5 p-3">
                <FileCheck2 className="h-4 w-4 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {cert.nombre}{" "}
                  <span className="text-xs text-muted-foreground">
                    ({cert.formato.toUpperCase()}) · will upload on save
                  </span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-10"
                  aria-label="Remove selected certificate"
                  onClick={() => setCert(null)}
                >
                  <X className="h-4 w-4 sm:mr-2" />
                  <span className="hidden sm:inline">Remove</span>
                </Button>
              </div>
            ) : (
              <p className="text-sm">
                {config.certificado?.presente
                  ? "A certificate is saved. Upload a new one only if you renewed it."
                  : "You have not uploaded a certificate yet."}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button
                type="button"
                variant="outline"
                className="h-10"
                disabled={!canWrite}
                onClick={() => certInputRef.current?.click()}
              >
                <Upload className="h-4 w-4 mr-2" />
                {config.certificado?.presente ? "Replace certificate" : "Upload certificate"}
              </Button>
              <input
                ref={certInputRef}
                type="file"
                accept=".pfx,.p12,.pem,.crt,.cer"
                className="hidden"
                aria-label="Digital certificate file"
                onChange={(e) => void handleCertFile(e.target.files?.[0])}
              />
            </div>

            <div className="space-y-2 pt-2">
              <Label htmlFor="sunatCertPass">Certificate password</Label>
              <Input
                id="sunatCertPass"
                className="h-10"
                type="password"
                autoComplete="new-password"
                maxLength={200}
                disabled={!canWrite}
                placeholder={cert ? "Password for the file you just selected" : "Type to change"}
                value={form.certificatePassword}
                onChange={(e) => setForm({ ...form, certificatePassword: e.target.value })}
              />
              {cert && (
                <p role="alert" className="text-xs text-amber-600">
                  Uploading a new certificate discards the previous password: if the file
                  has a password, enter it here before saving or signing will fail.
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="sunatAmbiente">Environment</Label>
              <Select
                value={form.ambiente}
                disabled={!canWrite}
                onValueChange={(v) => setForm({ ...form, ambiente: v === "production" ? "production" : "beta" })}
              >
                <SelectTrigger id="sunatAmbiente" className="h-10">
                  <SelectValue placeholder="Select environment" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="beta">Testing (beta) — no tax validity</SelectItem>
                  <SelectItem value="production">Production — real documents</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Start in testing, verify the connection works, and only then switch to
                production.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="sunatEndpoint">Custom endpoint (optional)</Label>
              <Input
                id="sunatEndpoint"
                className="h-10 font-mono text-xs"
                disabled={!canWrite}
                placeholder="Leave blank to use official SUNAT endpoint"
                value={form.endpointOverride}
                aria-invalid={endpointInvalido}
                aria-describedby="sunatEndpointHelp"
                onChange={(e) => setForm({ ...form, endpointOverride: e.target.value })}
              />
              <p
                id="sunatEndpointHelp"
                role={endpointInvalido ? "alert" : undefined}
                className={cn("text-xs", endpointInvalido ? "text-destructive" : "text-muted-foreground")}
              >
                {endpointInvalido
                  ? "Must be a full URL (https://...)."
                  : "Only if an OSE proxies your submissions."}
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={form.enabled}
            aria-label="Send documents to SUNAT"
            disabled={!canWrite || (!form.enabled && !puedeActivar)}
            onClick={() => setForm({ ...form, enabled: !form.enabled })}
            className={cn(
              "flex min-h-[64px] w-full items-center justify-between gap-4 rounded-lg border p-4 text-left transition-colors",
              "hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
              (!canWrite || (!form.enabled && !puedeActivar)) && "cursor-not-allowed opacity-60",
            )}
          >
            <span className="min-w-0">
              <span className="block text-sm font-medium">Send documents to SUNAT</span>
              <span className="block text-xs text-muted-foreground">
                {!puedeActivar
                  ? "You need the SOL user, SOL password, and digital certificate before enabling this."
                  : form.enabled
                    ? "Enabled: every boleta or factura is signed and reported to SUNAT upon issuance."
                    : "Disabled: documents are numbered in the system, but not reported and have no tax validity."}
              </span>
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors",
                form.enabled ? "bg-primary" : "bg-muted-foreground/30",
              )}
            >
              <span
                className={cn(
                  "pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform",
                  form.enabled ? "translate-x-5" : "translate-x-0",
                )}
              />
            </span>
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <Button className="h-10" onClick={handleGuardar} disabled={!canWrite || guardar.isPending}>
              {guardar.isPending ? "Saving..." : "Save settings"}
            </Button>
            <Button
              variant="outline"
              className="h-10"
              onClick={() => void handleProbar()}
              disabled={!canWrite || !config.configurado || probar.isPending}
            >
              <PlugZap className={cn("h-4 w-4 mr-2", probar.isPending && "animate-pulse")} />
              {probar.isPending ? "Testing..." : "Test connection"}
            </Button>
            {!config.configurado ? (
              <span className="text-xs text-muted-foreground">
                Save settings first in order to test them.
              </span>
            ) : (
              hayCambiosSinGuardar && (
                <span role="alert" className="text-xs text-amber-600">
                  The test uses the saved settings: save first to test the changes you just
                  entered.
                </span>
              )
            )}
          </div>

          {resultado && <SunatTestPanel resultado={resultado} />}
        </CardContent>
      </Card>

      <SunatSeriesCard canWrite={canWrite} />

      <ConfirmDialog
        open={confirmProduccion}
        onOpenChange={setConfirmProduccion}
        title="You are about to switch to production"
        description="From now on, documents will be reported to SUNAT with real tax validity: voiding them requires a void communication (comunicación de baja) or a credit note. Make sure you have tested the connection and your series are final. Continue?"
        confirmLabel="Yes, issue in production"
        variant="destructive"
        loading={guardar.isPending}
        onConfirm={() => void persistir()}
      />
    </div>
  );
}
