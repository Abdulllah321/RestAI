"use client";

import { useState } from "react";
import { Card, CardContent } from "@restai/ui/components/card";
import { Label } from "@restai/ui/components/label";
import { Button } from "@restai/ui/components/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@restai/ui/components/select";
import { Plus } from "lucide-react";
import { Badge } from "@restai/ui/components/badge";
import { formatCurrency } from "@/lib/utils";
import { useMenuItems } from "@/hooks/use-menu";
import { useRecipe, useRecipeSummary } from "@/hooks/use-inventory";

export function RecipesTab({
  items: _items,
  onNewRecipe,
}: {
  items: any[];
  onNewRecipe: (menuItemId?: string) => void;
}) {
  const [recipeMenuItemId, setRecipeMenuItemId] = useState("");
  const { data: menuItemsData } = useMenuItems();
  const { data: recipeData } = useRecipe(recipeMenuItemId);
  const { data: summaryData } = useRecipeSummary();
  const summaries = (summaryData as any[]) ?? [];
  const menuItems = (menuItemsData as any[]) ?? [];

  const configuredIds = new Set(summaries.map((s: any) => s.menu_item_id));
  const selectedDish = menuItems.find((m: any) => m.id === recipeMenuItemId);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <p className="text-sm text-muted-foreground">
          Configure recipes to automatically deduct inventory when an order is
          completed.
        </p>
        <Button onClick={() => onNewRecipe(recipeMenuItemId || undefined)}>
          <Plus className="h-4 w-4 mr-2" />
          New Recipe
        </Button>
      </div>

      {summaries.length > 0 && (
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-foreground">
                Configured Recipes &amp; COGS ({summaries.length})
              </p>
              <span className="text-xs text-muted-foreground">
                Click a dish to inspect its ingredients
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                    <th className="p-2 text-left font-medium">Dish</th>
                    <th className="p-2 text-right font-medium">Ingredients</th>
                    <th className="p-2 text-right font-medium">Menu Price</th>
                    <th className="p-2 text-right font-medium">Food Cost</th>
                    <th className="p-2 text-right font-medium">Margin</th>
                  </tr>
                </thead>
                <tbody>
                  {summaries.map((s: any) => (
                    <tr
                      key={s.menu_item_id}
                      onClick={() => setRecipeMenuItemId(s.menu_item_id)}
                      className="cursor-pointer border-b border-border last:border-0 hover:bg-muted/40 transition-colors"
                    >
                      <td className="p-2 font-medium text-foreground">{s.menu_item_name}</td>
                      <td className="p-2 text-right text-muted-foreground tabular-nums">
                        {s.ingredient_count}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {formatCurrency(s.price_cents)}
                      </td>
                      <td className="p-2 text-right tabular-nums text-muted-foreground">
                        {formatCurrency(s.cost_cents)}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        <Badge
                          variant={
                            s.margin_pct >= 65
                              ? "default"
                              : s.margin_pct >= 45
                                ? "secondary"
                                : "destructive"
                          }
                        >
                          {s.margin_pct}%
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="space-y-2 max-w-md">
            <Label htmlFor="recipe-dish-select">Select a dish from your menu</Label>
            <Select
              value={recipeMenuItemId || "none"}
              onValueChange={(v) => setRecipeMenuItemId(v === "none" ? "" : v)}
            >
              <SelectTrigger id="recipe-dish-select">
                <SelectValue placeholder="Choose a menu dish..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Choose a menu dish...</SelectItem>
                {menuItems.map((m: any) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name}
                    {m.category_name ? ` (${m.category_name})` : ""}
                    {configuredIds.has(m.id) ? " ✓" : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {recipeMenuItemId && recipeData && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <p className="text-sm font-medium text-foreground">
                  Ingredients{selectedDish ? ` for ${selectedDish.name}` : ""}:
                </p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onNewRecipe(recipeMenuItemId)}
                >
                  {(recipeData as any[]).length === 0 ? "Configure Recipe" : "Edit Recipe"}
                </Button>
              </div>
              {(recipeData as any[]).length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No recipe configured for this dish yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-border bg-muted/50">
                        <th className="text-left p-2 text-sm font-medium text-muted-foreground">
                          Ingredient
                        </th>
                        <th className="text-right p-2 text-sm font-medium text-muted-foreground">
                          Quantity
                        </th>
                        <th className="text-center p-2 text-sm font-medium text-muted-foreground">
                          Unit
                        </th>
                        <th className="text-right p-2 text-sm font-medium text-muted-foreground">
                          Stock
                        </th>
                        <th className="text-right p-2 text-sm font-medium text-muted-foreground">
                          Est. Cost
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {(recipeData as any[]).map((ing: any, i: number) => {
                        const lineCost = Math.round(
                          parseFloat(ing.quantity_used) * (ing.cost_per_unit ?? 0)
                        );
                        return (
                          <tr
                            key={i}
                            className="border-b border-border last:border-0"
                          >
                            <td className="p-2 text-sm text-foreground">
                              {ing.item_name}
                            </td>
                            <td className="p-2 text-sm text-right text-foreground">
                              {parseFloat(ing.quantity_used).toFixed(3)}
                            </td>
                            <td className="p-2 text-sm text-center text-muted-foreground">
                              {ing.item_unit}
                            </td>
                            <td className="p-2 text-sm text-right text-muted-foreground">
                              {parseFloat(ing.current_stock).toFixed(2)}
                            </td>
                            <td className="p-2 text-sm text-right tabular-nums text-foreground">
                              {formatCurrency(lineCost)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
