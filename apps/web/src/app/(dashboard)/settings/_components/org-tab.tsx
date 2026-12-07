"use client";

import { useEffect, useState, useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@restai/ui/components/card";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Button } from "@restai/ui/components/button";
import { Upload, AlertTriangle, RefreshCw } from "lucide-react";
import { useOrgSettings, useUpdateOrg } from "@/hooks/use-settings";
import { useUploadImage } from "@/hooks/use-uploads";
import { toast } from "sonner";

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />;
}

/**
 * Formato de RUC que acepta PATCH /api/settings/org: 11 dígitos que empiezan por
 * 10 (persona natural), 15, 17 o 20 (persona jurídica). La base de datos aplica
 * el mismo CHECK, así que validarlo aquí evita un viaje y un error opaco.
 */
const RUC_RE = /^(10|15|17|20)\d{9}$/;

export function OrgTab({ canWrite }: { canWrite: boolean }) {
  const {
    data: orgData,
    isLoading: orgLoading,
    error: orgError,
    refetch: refetchOrg,
    isFetching: orgFetching,
  } = useOrgSettings();
  const updateOrg = useUpdateOrg();
  const uploadImage = useUploadImage();
  const logoFileRef = useRef<HTMLInputElement>(null);

  const [orgForm, setOrgForm] = useState({
    name: "",
    logoUrl: "",
    ruc: "",
    legalName: "",
    sunatEnabled: false,
  });

  useEffect(() => {
    if (orgData) {
      setOrgForm({
        name: orgData.name || "",
        logoUrl: orgData.logo_url || "",
        ruc: orgData.ruc || "",
        legalName: orgData.legal_name || "",
        sunatEnabled: Boolean(orgData.settings?.sunat_enabled),
      });
    }
  }, [orgData]);

  const rucLimpio = orgForm.ruc.trim();
  const rucInvalido = orgForm.sunatEnabled && rucLimpio.length > 0 && !RUC_RE.test(rucLimpio);

  const handleOrgSave = async () => {
    if (rucInvalido) {
      toast.error("RUC must be 11 digits and start with 10, 15, 17, or 20");
      return;
    }
    if (!orgForm.name.trim()) {
      toast.error("Organization name cannot be empty");
      return;
    }
    try {
      await updateOrg.mutateAsync({
        name: orgForm.name.trim(),
        logoUrl: orgForm.logoUrl || null,
        ruc: orgForm.sunatEnabled ? rucLimpio || null : null,
        legalName: orgForm.legalName.trim() || null,
        settings: { sunat_enabled: orgForm.sunatEnabled },
      });
      toast.success("Organization details saved");
    } catch (err: any) {
      toast.error(err.message || "Could not save organization details");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Organization</CardTitle>
        <CardDescription>
          Business trade name, legal entity name, and logo displayed on menus,
          customer QR pages, and receipts.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {orgError ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/5 p-4"
          >
            <p className="text-sm text-destructive">
              Could not load data: {(orgError as Error).message}
            </p>
            <Button variant="outline" size="sm" className="h-10" onClick={() => void refetchOrg()}>
              <RefreshCw className={`h-4 w-4 mr-2 ${orgFetching ? "animate-spin" : ""}`} />
              Retry
            </Button>
          </div>
        ) : orgLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : (
          <>
            {!canWrite && (
              <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
                Only the organization administrator can modify these details.
              </p>
            )}

            <div className="space-y-2">
              <Label htmlFor="orgName">Trade name</Label>
              <Input
                id="orgName"
                className="h-10"
                disabled={!canWrite}
                value={orgForm.name}
                onChange={(e) => setOrgForm({ ...orgForm, name: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                The name customers know you by. Shown on the menu and in the dashboard.
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="orgLegalName">Legal business name (optional)</Label>
              <Input
                id="orgLegalName"
                className="h-10"
                disabled={!canWrite}
                placeholder="Spice & Charcoal Grill LLC"
                maxLength={255}
                value={orgForm.legalName}
                onChange={(e) => setOrgForm({ ...orgForm, legalName: e.target.value })}
              />
              <p className="text-xs text-muted-foreground">
                Registered LLC or corporate name printed on customer receipts. May differ from trade name.
              </p>
            </div>

            <div className="rounded-lg border p-4 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">Peru electronic invoicing (SUNAT / RUC)</p>
                  <p className="text-xs text-muted-foreground">
                    Enable only if operating in Peru and issuing SUNAT Boletas/Facturas.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={orgForm.sunatEnabled}
                  aria-label="Enable Peru electronic invoicing (SUNAT / RUC)"
                  disabled={!canWrite}
                  onClick={() =>
                    setOrgForm((prev) => ({ ...prev, sunatEnabled: !prev.sunatEnabled }))
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors ${
                    orgForm.sunatEnabled ? "bg-primary" : "bg-muted-foreground/30"
                  } ${!canWrite ? "cursor-not-allowed opacity-60" : ""}`}
                >
                  <span
                    className={`pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform ${
                      orgForm.sunatEnabled ? "translate-x-5" : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              {orgForm.sunatEnabled && (
                <>
                  {!orgData?.ruc && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3"
                    >
                      <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                      <p className="text-xs">
                        You have not registered a RUC yet. Receipts print without the Peru tax ID
                        and electronic invoicing cannot be issued.
                      </p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="orgRuc">RUC (Peru Tax ID)</Label>
                    <Input
                      id="orgRuc"
                      className="h-10 font-mono"
                      disabled={!canWrite}
                      inputMode="numeric"
                      maxLength={11}
                      placeholder="20123456789"
                      value={orgForm.ruc}
                      aria-invalid={rucInvalido}
                      aria-describedby="orgRucHelp"
                      onChange={(e) =>
                        setOrgForm({ ...orgForm, ruc: e.target.value.replace(/\D/g, "").slice(0, 11) })
                      }
                    />
                    {rucInvalido ? (
                      <p id="orgRucHelp" role="alert" className="text-xs text-destructive">
                        RUC must be 11 digits and start with 10, 15, 17, or 20.
                      </p>
                    ) : (
                      <p id="orgRucHelp" className="text-xs text-muted-foreground">
                        11 digits. Required for SUNAT electronic billing.
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>

            <div className="space-y-2">
              <Label>Logo</Label>
              <div className="flex flex-wrap items-center gap-4">
                {orgForm.logoUrl && (
                  <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted/30">
                    <img
                      src={orgForm.logoUrl}
                      alt="Organization logo"
                      className="h-full w-full object-contain p-1.5"
                    />
                  </div>
                )}
                <div className="flex flex-col gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10"
                    onClick={() => logoFileRef.current?.click()}
                    disabled={!canWrite || uploadImage.isPending}
                  >
                    <Upload className="h-4 w-4 mr-2" />
                    {uploadImage.isPending
                      ? "Uploading..."
                      : orgForm.logoUrl
                        ? "Change logo"
                        : "Upload logo"}
                  </Button>
                  <p className="text-xs text-muted-foreground">JPEG, PNG, WebP, or GIF. Max 5 MB.</p>
                </div>
                <input
                  ref={logoFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  aria-label="Logo file"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const result = await uploadImage.mutateAsync({ file, type: "logo" });
                      setOrgForm((prev) => ({ ...prev, logoUrl: result.url }));
                      toast.success("Logo uploaded successfully");
                    } catch (err: any) {
                      toast.error(err.message || "Could not upload logo");
                    }
                    if (logoFileRef.current) logoFileRef.current.value = "";
                  }}
                />
              </div>
            </div>

            {canWrite && (
              <Button className="h-10" onClick={handleOrgSave} disabled={updateOrg.isPending}>
                {updateOrg.isPending ? "Saving..." : "Save changes"}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
