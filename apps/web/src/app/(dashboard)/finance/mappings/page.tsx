"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, Link2 } from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import {
  FinanceSectionHeader,
  type AccountRow,
  type MappingRow,
} from "../_components/finance-shared";

const STANDARD_CHANNELS = [
  { key: "payment:cash", label: "POS & Event Cash Payments", desc: "Cash collected at POS counter or by delivery riders" },
  { key: "payment:card", label: "Card Merchant Settlement", desc: "Visa / Mastercard POS terminal or Stripe merchant deposits" },
  { key: "payment:transfer", label: "Bank Transfer Receipts", desc: "Direct bank transfers from corporate & event clients" },
  { key: "payment:zelle", label: "Zelle / Digital Wallet", desc: "Zelle & instant wallet transfers" },
  { key: "revenue:pos_sales", label: "POS & Online Food Sales", desc: "Net food revenue credited on Day-End POS Vouchers" },
  { key: "revenue:events", label: "Events & Catering Revenue", desc: "Wedding, banquet & catering receipts" },
  { key: "liability:sales_tax", label: "Sales Tax / GST Payable", desc: "Tax portion separated automatically from POS sales" },
  { key: "asset:inventory", label: "Kitchen Inventory Asset", desc: "Raw ingredients & stock purchases" },
  { key: "expense:cogs", label: "Food COGS Expense", desc: "Cost of goods sold from recipe deductions" },
];

export default function FinanceMappingsPage() {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [mappings, setMappings] = useState<MappingRow[]>([]);
  const [customKey, setCustomKey] = useState("");
  const [customLabel, setCustomLabel] = useState("");
  const [customAccId, setCustomAccId] = useState("");

  const loadData = useCallback(async () => {
    try {
      const [accs, maps] = await Promise.all([
        apiFetch<AccountRow[]>("/api/finance/accounts"),
        apiFetch<MappingRow[]>("/api/finance/mappings"),
      ]);
      setAccounts(accs || []);
      setMappings(maps || []);
    } catch (err: any) {
      toast.error(err?.message || "Failed to load mappings");
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const leafAccounts = useMemo(() => accounts.filter((a) => !a.is_group), [accounts]);
  const mapByKey = useMemo(() => new Map(mappings.map((m) => [m.mapping_key, m])), [mappings]);

  const saveMapping = async (mappingKey: string, label: string, accountId: string) => {
    if (!accountId) return;
    try {
      await apiFetch("/api/finance/mappings", {
        method: "PUT",
        body: JSON.stringify({ mappingKey, label, accountId }),
      });
      toast.success(`Updated mapping for ${label}`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Could not update mapping");
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <FinanceSectionHeader
        title="Bank, Card Merchant & Revenue Mappings"
        subtitle="Connect every payment method, card terminal merchant, and revenue stream to any leaf account in your Chart of Accounts."
      />

      <div className="grid gap-4 md:grid-cols-2">
        {STANDARD_CHANNELS.map((ch) => {
          const current = mapByKey.get(ch.key);
          return (
            <div key={ch.key} className="rounded-2xl border bg-card p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-[11px] text-emerald-500">{ch.key}</div>
                  <div className="font-semibold text-sm mt-0.5">{ch.label}</div>
                  <p className="text-xs text-muted-foreground">{ch.desc}</p>
                </div>
                {current && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-500 px-2 py-0.5 text-[10px] font-semibold">
                    <Check className="h-3 w-3" /> Linked
                  </span>
                )}
              </div>

              <select
                value={current?.account_id || ""}
                onChange={(e) => saveMapping(ch.key, ch.label, e.target.value)}
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
              >
                <option value="">— Select Leaf Account —</option>
                {leafAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
            </div>
          );
        })}
      </div>

      {/* Add Custom Payment / Merchant Mapping */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!customKey.trim() || !customAccId) return;
          await saveMapping(customKey.trim(), customLabel.trim() || customKey.trim(), customAccId);
          setCustomKey("");
          setCustomLabel("");
          setCustomAccId("");
        }}
        className="rounded-2xl border bg-card p-5 space-y-3"
      >
        <h2 className="font-semibold text-sm flex items-center gap-2">
          <Link2 className="h-4 w-4 text-emerald-500" />
          Add Custom Payment / Merchant Channel Mapping
        </h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <input
            value={customKey}
            onChange={(e) => setCustomKey(e.target.value)}
            placeholder="e.g. payment:stripe_online"
            required
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          />
          <input
            value={customLabel}
            onChange={(e) => setCustomLabel(e.target.value)}
            placeholder="e.g. Stripe Online Orders"
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          />
          <select
            value={customAccId}
            onChange={(e) => setCustomAccId(e.target.value)}
            required
            className="rounded-lg border bg-background px-3 py-2 text-sm"
          >
            <option value="">Select target leaf account...</option>
            {leafAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} — {a.name}
              </option>
            ))}
          </select>
          <Button type="submit">Save Custom Mapping</Button>
        </div>
      </form>
    </div>
  );
}
