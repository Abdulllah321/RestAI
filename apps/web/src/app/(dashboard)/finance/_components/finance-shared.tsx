"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn, formatCurrency } from "@/lib/utils";

export interface AccountRow {
  id: string;
  parent_id: string | null;
  parent_code: string | null;
  parent_name: string | null;
  code: string;
  name: string;
  type: "asset" | "liability" | "equity" | "revenue" | "expense";
  sub_type: string | null;
  normal_balance: "debit" | "credit";
  is_group: boolean;
  debit_cents: number;
  credit_cents: number;
  balance_cents: number;
}

export interface MappingRow {
  id: string;
  mapping_key: string;
  label: string;
  account_id: string;
  account_code: string;
  account_name: string;
}

export interface VoucherLine {
  id: string;
  account_id: string;
  account_code: string;
  account_name: string;
  description: string | null;
  party_name: string | null;
  debit_cents: number;
  credit_cents: number;
}

export interface VoucherRow {
  id: string;
  voucher_number: string;
  voucher_type: "JV" | "PV" | "RV";
  voucher_date: string;
  status: "draft" | "pending_approval" | "approved" | "voided";
  reference: string | null;
  narration: string;
  source_type: string;
  total_debit_cents: number;
  total_credit_cents: number;
  lines: VoucherLine[];
}

export interface DetailedLedger {
  account: AccountRow;
  openingBalanceCents: number;
  periodDebitCents: number;
  periodCreditCents: number;
  closingBalanceCents: number;
  entries: Array<{
    lineId: string;
    voucherNumber: string;
    voucherType: string;
    voucherDate: string;
    narration: string;
    description: string | null;
    partyName: string | null;
    debitCents: number;
    creditCents: number;
    runningBalanceCents: number;
  }>;
}

export interface SummaryAndTB {
  rows: Array<{
    accountId: string;
    code: string;
    name: string;
    type: string;
    subType: string | null;
    openingCents: number;
    periodDebitCents: number;
    periodCreditCents: number;
    closingCents: number;
    tbDebitCents: number;
    tbCreditCents: number;
  }>;
  trialBalance: {
    totalDebitCents: number;
    totalCreditCents: number;
    isBalanced: boolean;
  };
  statements: {
    totalRevenueCents: number;
    totalCogsCents: number;
    grossProfitCents: number;
    totalOperatingExpenseCents: number;
    netProfitCents: number;
    totalAssetsCents: number;
    totalLiabilitiesCents: number;
    totalEquityCents: number;
  };
}

export function fmtMoney(cents: number, currency?: string) {
  return formatCurrency(cents, currency);
}

export function buildTreeOrder(accounts: AccountRow[]): Array<AccountRow & { depth: number }> {
  const byParent = new Map<string | null, AccountRow[]>();
  for (const a of accounts) {
    const k = a.parent_id || null;
    const arr = byParent.get(k) || [];
    arr.push(a);
    byParent.set(k, arr);
  }
  const out: Array<AccountRow & { depth: number }> = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const child of byParent.get(parentId) || []) {
      out.push({ ...child, depth });
      walk(child.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function printVoucher(v: VoucherRow) {
  const win = window.open("", "_blank", "width=820,height=900");
  if (!win) return;
  const rowsHtml = v.lines
    .map(
      (l) =>
        `<tr><td>${l.account_code} — ${l.account_name}</td><td>${l.description || ""}${l.party_name ? ` (${l.party_name})` : ""}</td><td style="text-align:right">${l.debit_cents ? fmtMoney(l.debit_cents) : ""}</td><td style="text-align:right">${l.credit_cents ? fmtMoney(l.credit_cents) : ""}</td></tr>`,
    )
    .join("");

  win.document.write(`<!DOCTYPE html><html><head><title>${v.voucher_number}</title>
    <style>
      body{font-family:system-ui,sans-serif;padding:32px;color:#111}
      h1{margin:0;font-size:20px}
      .meta{color:#555;font-size:13px;margin:6px 0 20px}
      table{width:100%;border-collapse:collapse;font-size:13px}
      th,td{border:1px solid #ddd;padding:8px}
      th{background:#f5f5f7;text-align:left}
      .sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:56px;font-size:12px;text-align:center}
      .sig div{border-top:1px solid #444;padding-top:6px}
    </style></head><body>
    <h1>${v.voucher_type} Voucher — ${v.voucher_number}</h1>
    <div class="meta">Date: ${new Date(v.voucher_date).toLocaleDateString()} · Status: ${v.status.toUpperCase()} ${v.reference ? `· Ref: ${v.reference}` : ""}</div>
    <p><strong>Narration:</strong> ${v.narration}</p>
    <table><thead><tr><th>Account</th><th>Description / Party</th><th style="text-align:right">Debit</th><th style="text-align:right">Credit</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
    <tfoot><tr><th colspan="2">Total</th><th style="text-align:right">${fmtMoney(v.total_debit_cents)}</th><th style="text-align:right">${fmtMoney(v.total_credit_cents)}</th></tr></tfoot></table>
    <div class="sig"><div>Prepared By</div><div>Reviewed By</div><div>Approved By</div></div>
    <script>window.onload=()=>window.print()</script>
    </body></html>`);
  win.document.close();
}

const SUB_NAV = [
  { href: "/finance", label: "Overview & Day-End" },
  { href: "/finance/coa", label: "Chart of Accounts" },
  { href: "/finance/vouchers", label: "Vouchers" },
  { href: "/finance/ledger", label: "General Ledger" },
  { href: "/finance/trial-balance", label: "Trial Balance & P&L" },
  { href: "/finance/cash-book", label: "Cash & Bank Book" },
  { href: "/finance/reconciliation", label: "Bank Reconciliation" },
  { href: "/finance/mappings", label: "Bank & Merchant Map" },
];

export function FinanceSectionHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  const pathname = usePathname();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>

      {/* Quick horizontal ERP ribbon (synced with sidebar sub-menu) */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-border pb-2">
        {SUB_NAV.map((n) => {
          const active = pathname === n.href;
          return (
            <Link
              key={n.href}
              href={n.href}
              className={cn(
                "shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors",
                active
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {n.label}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
