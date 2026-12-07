"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@restai/ui/components/card";
import { Badge } from "@restai/ui/components/badge";
import { Button } from "@restai/ui/components/button";
import { formatCurrency } from "@/lib/utils";
import { useMenuMargins } from "@/hooks/use-reports";

export function MenuMarginsSection({
  startDate,
  endDate,
}: {
  startDate: string;
  endDate: string;
}) {
  const { data: margins = [], isLoading } = useMenuMargins(startDate, endDate);
  const [onlyCosted, setOnlyCosted] = useState(true);

  const visible = onlyCosted ? margins.filter((m) => m.hasRecipe) : margins;

  return (
    <Card>
      <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="text-base">Dish Margins &amp; Food Cost (COGS)</CardTitle>
          <CardDescription>
            Per-dish food cost computed from configured recipes and platter components.
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setOnlyCosted((v) => !v)}
        >
          {onlyCosted ? "Show all dishes" : "Show costed only"}
        </Button>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="h-32 animate-pulse rounded-md bg-muted" />
        ) : visible.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4">
            {onlyCosted
              ? "No dishes have recipe ingredients configured yet. Add recipes under Inventory to track COGS."
              : "No menu items found for this branch."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 text-left font-medium">Dish</th>
                  <th className="py-2 px-3 text-right font-medium">Price</th>
                  <th className="py-2 px-3 text-right font-medium">Food Cost</th>
                  <th className="py-2 px-3 text-right font-medium">Gross Profit</th>
                  <th className="py-2 px-3 text-right font-medium">Margin</th>
                  <th className="py-2 pl-3 text-right font-medium">Units Sold</th>
                </tr>
              </thead>
              <tbody>
                {visible.slice(0, 20).map((row) => (
                  <tr key={row.menuItemId} className="border-b border-border/60 last:border-0">
                    <td className="py-2 pr-3 font-medium">
                      <span className="mr-2">{row.name}</span>
                      {row.isCombo && (
                        <Badge variant="outline" className="text-[10px] mr-1">
                          Combo
                        </Badge>
                      )}
                      {!row.isAvailable && (
                        <Badge variant="secondary" className="text-[10px]">
                          86&apos;d
                        </Badge>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      {formatCurrency(row.priceCents)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-muted-foreground">
                      {row.hasRecipe ? formatCurrency(row.costCents) : "—"}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-medium">
                      {row.hasRecipe ? formatCurrency(row.profitCents) : "—"}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      {row.marginPct != null ? (
                        <Badge
                          variant={
                            row.marginPct >= 65
                              ? "default"
                              : row.marginPct >= 45
                                ? "secondary"
                                : "destructive"
                          }
                        >
                          {row.marginPct}%
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="py-2 pl-3 text-right tabular-nums text-muted-foreground">
                      {row.unitsSold}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
