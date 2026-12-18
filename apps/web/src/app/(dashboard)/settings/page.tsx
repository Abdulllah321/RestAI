"use client";

import { useState } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@restai/ui/components/tabs";
import { BellRing, Building2, MapPin, Store, ReceiptText, Mic } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { useAuthStore } from "@/stores/auth-store";
import { hasPermission } from "@/lib/permissions";
import { useOrgSettings, useSunatConfig } from "@/hooks/use-settings";
import { OrgTab } from "./_components/org-tab";
import { BranchTab } from "./_components/branch-tab";
import { SedesTab } from "./_components/sedes-tab";
import { SunatTab } from "./_components/sunat-tab";
import { VoiceTab } from "./_components/voice-tab";
import { OwnerAlertsTab } from "./_components/owner-alerts-tab";

type TabId = "org" | "branch" | "sedes" | "alerts" | "sunat" | "voz";

export default function SettingsPage() {
  const role = useAuthStore((s) => s.user?.role);
  const [activeTab, setActiveTab] = useState<TabId>("org");

  const { data: orgData } = useOrgSettings();
  const sunatEnabled = Boolean(orgData?.settings?.sunat_enabled);

  const puedeVerSunat = sunatEnabled && hasPermission(role, "sunat:read");
  const puedeEditarSunat = sunatEnabled && hasPermission(role, "sunat:*");
  const puedeEditarOrg = hasPermission(role, "org:update");
  const puedeEditarSede = hasPermission(role, "branch:update");
  const puedeCrearSedes = hasPermission(role, "branch:create");
  const puedeVerVoz = hasPermission(role, "settings:read");
  const puedeEditarVoz = hasPermission(role, "settings:*");

  // Only query SUNAT config when Peru e-invoicing is explicitly enabled.
  const { data: sunatConfig } = useSunatConfig(puedeVerSunat);
  const sunatIncompleta =
    puedeVerSunat && !!sunatConfig && (!sunatConfig.configurado || !sunatConfig.enabled);

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Settings"
        description={
          sunatEnabled
            ? "Business details, branch settings, and electronic invoicing."
            : "Business details, branch configuration, and voice waiter."
        }
      />

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as TabId)}>
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="org" className="h-10">
            <Building2 className="h-4 w-4 mr-2" />
            Organization
          </TabsTrigger>
          <TabsTrigger value="branch" className="h-10">
            <MapPin className="h-4 w-4 mr-2" />
            Branch
          </TabsTrigger>
          <TabsTrigger value="sedes" className="h-10">
            <Store className="h-4 w-4 mr-2" />
            Branches
          </TabsTrigger>
          <TabsTrigger value="alerts" className="h-10">
            <BellRing className="h-4 w-4 mr-2" />
            Owner Alerts
          </TabsTrigger>
          {puedeVerSunat && (
            <TabsTrigger value="sunat" className="h-10">
              <ReceiptText className="h-4 w-4 mr-2" />
              Electronic Invoicing
              {sunatIncompleta && (
                <span
                  role="img"
                  aria-label="Needs attention"
                  className="ml-2 inline-block h-2 w-2 rounded-full bg-amber-500"
                />
              )}
            </TabsTrigger>
          )}
          {puedeVerVoz && (
            <TabsTrigger value="voz" className="h-10">
              <Mic className="h-4 w-4 mr-2" />
              Voice Waiter
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="org" className="mt-4">
          <OrgTab canWrite={puedeEditarOrg} />
        </TabsContent>
        <TabsContent value="branch" className="mt-4">
          <BranchTab canWrite={puedeEditarSede} />
        </TabsContent>
        <TabsContent value="sedes" className="mt-4">
          <SedesTab canCreate={puedeCrearSedes} canEdit={puedeEditarSede} />
        </TabsContent>
        <TabsContent value="alerts" className="mt-4">
          <OwnerAlertsTab canWrite={puedeEditarSede} />
        </TabsContent>
        {puedeVerSunat && (
          <TabsContent value="sunat" className="mt-4">
            <SunatTab canWrite={puedeEditarSunat} />
          </TabsContent>
        )}
        {puedeVerVoz && (
          <TabsContent value="voz" className="mt-4">
            <VoiceTab canWrite={puedeEditarVoz} />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
