"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { FolderTree, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@restai/ui/components/button";
import { apiFetch } from "@/lib/fetcher";
import {
  buildTreeOrder,
  FinanceSectionHeader,
  fmtMoney,
  type AccountRow,
} from "../_components/finance-shared";

export default function ChartOfAccountsPage() {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [typeFilter, setTypeFilter] = useState("all");
  const [search, setSearch] = useState("");

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<"asset" | "liability" | "equity" | "revenue" | "expense">("asset");
  const [subType, setSubType] = useState("bank");
  const [parentId, setParentId] = useState("");
  const [isGroup, setIsGroup] = useState(false);

  const loadAccounts = useCallback(async () => {
    try {
      const data = await apiFetch<AccountRow[]>("/api/finance/accounts");
      setAccounts(data || []);
    } catch (err: any) {
      toast.error(err?.message || "Could not load accounts");
    }
  }, []);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const tree = useMemo(() => buildTreeOrder(accounts), [accounts]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tree.filter((a) => {
      if (typeFilter !== "all" && a.type !== typeFilter) return false;
      if (q && !`${a.code} ${a.name} ${a.sub_type || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tree, typeFilter, search]);

  const handleSeed = async () => {
    try {
      await apiFetch("/api/finance/accounts/seed-starter", { method: "POST" });
      toast.success("Starter hierarchical COA created in PostgreSQL!");
      await loadAccounts();
    } catch (err: any) {
      toast.error(err?.message || "Could not seed COA");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    try {
      await apiFetch("/api/finance/accounts", {
        method: "POST",
        body: JSON.stringify({
          code: code.trim(),
          name: name.trim(),
          type,
          subType: isGroup ? null : subType || null,
          parentId: parentId || null,
          isGroup,
        }),
      });
      toast.success(`Created ${code.trim()} — ${name.trim()}`);
      setCode("");
      setName("");
      await loadAccounts();
    } catch (err: any) {
      toast.error(err?.message || "Failed to create account");
    }
  };

  const handleDelete = async (acc: AccountRow) => {
    if (!confirm(`Delete account ${acc.code} — ${acc.name}?`)) return;
    try {
      await apiFetch(`/api/finance/accounts/${acc.id}`, { method: "DELETE" });
      toast.success("Account deleted");
      await loadAccounts();
    } catch (err: any) {
      toast.error(err?.message || "Cannot delete account");
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <FinanceSectionHeader
        title="Chart of Accounts (COA)"
        subtitle="100% database-driven multi-level hierarchy. Add parent groups and specific bank/merchant leaf accounts."
        actions={
          accounts.length === 0 ? (
            <Button onClick={handleSeed} className="bg-emerald-600 hover:bg-emerald-500 text-white">
              <Sparkles className="h-4 w-4 mr-1.5" /> Seed Starter COA
            </Button>
          ) : undefined
        }
      />

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Hierarchy Tree */}
        <div className="lg:col-span-8 rounded-2xl border bg-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search code or account (e.g. Bank of America)..."
                className="w-full rounded-lg border bg-background pl-8 pr-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto">
              {["all", "asset", "liability", "equity", "revenue", "expense"].map((t) => (
                <button
                  key={t}
                  onClick={() => setTypeFilter(t)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold capitalize ${
                    typeFilter === t ? "bg-foreground text-background" : "bg-muted text-muted-foreground"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
              No accounts found. Add your first account on the right or seed the starter COA.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs text-muted-foreground">
                    <th className="pb-2">Hierarchy &amp; Code</th>
                    <th className="pb-2">Category</th>
                    <th className="pb-2 text-right">Approved GL Balance</th>
                    <th className="pb-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((a) => (
                    <tr key={a.id} className={a.is_group ? "bg-muted/30 font-semibold" : "hover:bg-muted/20"}>
                      <td className="py-2.5 pr-3">
                        <div style={{ paddingLeft: `${a.depth * 22}px` }} className="flex items-center gap-2">
                          <span className="font-mono text-xs text-muted-foreground">{a.code}</span>
                          <span>{a.name}</span>
                          {a.is_group && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-500">
                              GROUP
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-xs capitalize text-muted-foreground">
                        {a.type}
                        {a.sub_type ? ` · ${a.sub_type.replace("_", " ")}` : ""}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{fmtMoney(a.balance_cents)}</td>
                      <td className="py-2.5 text-right whitespace-nowrap">
                        <button
                          onClick={() => {
                            setParentId(a.id);
                            setType(a.type);
                            setIsGroup(false);
                          }}
                          className="text-[11px] font-semibold text-emerald-500 hover:underline mr-2"
                        >
                          + Sub
                        </button>
                        <button
                          onClick={() => handleDelete(a)}
                          className="text-muted-foreground hover:text-destructive p-1 inline-flex"
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Create Account / Sub-Account Panel */}
        <form onSubmit={handleCreate} className="lg:col-span-4 rounded-2xl border bg-card p-5 space-y-3.5 h-fit">
          <h2 className="font-semibold text-base flex items-center gap-2">
            <FolderTree className="h-4 w-4 text-emerald-500" />
            Add Account / Sub-Account
          </h2>

          <div>
            <label className="text-xs text-muted-foreground">Parent Group (optional)</label>
            <select
              value={parentId}
              onChange={(e) => {
                setParentId(e.target.value);
                const p = accounts.find((a) => a.id === e.target.value);
                if (p) setType(p.type);
              }}
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            >
              <option value="">— Root Level —</option>
              {tree.map((a) => (
                <option key={a.id} value={a.id}>
                  {"— ".repeat(a.depth)}
                  {a.code} {a.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs text-muted-foreground">Account Code</label>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="1125"
                required
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Class</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as any)}
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
              >
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="revenue">Revenue</option>
                <option value="expense">Expense</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs text-muted-foreground">Account Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Bank of America — Card Merchant"
              required
              className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
          </div>

          <label className="flex items-center gap-2 text-xs pt-1 cursor-pointer">
            <input type="checkbox" checked={isGroup} onChange={(e) => setIsGroup(e.target.checked)} />
            <span>Parent Group Account (rolls up sub-accounts)</span>
          </label>

          {!isGroup && (
            <div>
              <label className="text-xs text-muted-foreground">Account Sub-Type</label>
              <select
                value={subType}
                onChange={(e) => setSubType(e.target.value)}
                className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm"
              >
                <option value="cash">Cash Register</option>
                <option value="bank">Bank Account</option>
                <option value="card_merchant">Card Merchant / POS Terminal</option>
                <option value="receivable">Accounts Receivable</option>
                <option value="inventory">Inventory</option>
                <option value="payable">Accounts Payable</option>
                <option value="tax_payable">Sales Tax Payable</option>
                <option value="sales">Food &amp; POS Revenue</option>
                <option value="catering_revenue">Events &amp; Catering Revenue</option>
                <option value="cogs">COGS</option>
                <option value="operating_expense">Operating Expense</option>
              </select>
            </div>
          )}

          <Button type="submit" className="w-full">
            <Plus className="h-4 w-4 mr-1.5" /> Save Account
          </Button>
        </form>
      </div>
    </div>
  );
}
