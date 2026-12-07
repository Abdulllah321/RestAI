import { eq, and, sql, inArray } from "drizzle-orm";
import { db, schema, type DbOrTx } from "@restai/db";
import { realtime } from "../infrastructure/container.js";

async function auto86DepletedItems(
  tx: DbOrTx,
  depletedInventoryIds: string[],
  branchId: string,
): Promise<Array<{ id: string; name: string }>> {
  if (depletedInventoryIds.length === 0) return [];

  const linkedRecipes = await tx
    .select({ menuItemId: schema.recipeIngredients.menu_item_id })
    .from(schema.recipeIngredients)
    .where(inArray(schema.recipeIngredients.inventory_item_id, depletedInventoryIds));

  const directIds = [...new Set(linkedRecipes.map((r) => r.menuItemId))];
  if (directIds.length === 0) return [];

  const comboParents = await tx
    .select({ comboItemId: schema.menuComboItems.combo_item_id })
    .from(schema.menuComboItems)
    .where(inArray(schema.menuComboItems.component_item_id, directIds));

  const allAffectedIds = [
    ...new Set([...directIds, ...comboParents.map((c) => c.comboItemId)]),
  ];

  const updated = await tx
    .update(schema.menuItems)
    .set({ is_available: false })
    .where(
      and(
        eq(schema.menuItems.branch_id, branchId),
        inArray(schema.menuItems.id, allAffectedIds),
        eq(schema.menuItems.is_available, true),
      ),
    )
    .returning({ id: schema.menuItems.id, name: schema.menuItems.name });

  return updated;
}

/**
 * Records an inventory movement and updates the item's stock accordingly.
 * Returns the created movement record.
 * Throws if the inventory item is not found.
 */
export async function recordMovement(params: {
  itemId: string;
  type: "purchase" | "consumption" | "waste" | "adjustment";
  quantity: number;
  reference?: string | null;
  notes?: string | null;
  createdBy?: string | null;
}): Promise<typeof schema.inventoryMovements.$inferSelect> {
  const { itemId, type, quantity, reference, notes, createdBy } = params;

  let depletedBranchId: string | null = null;
  let auto86edItems: Array<{ id: string; name: string }> = [];

  const movement = await db.transaction(async (tx) => {
    // Read inside transaction with row lock
    const [item] = await tx
      .select()
      .from(schema.inventoryItems)
      .where(eq(schema.inventoryItems.id, itemId))
      .limit(1)
      .for("update");

    if (!item) {
      throw new InventoryItemNotFoundError(`Inventory item not found: ${itemId}`);
    }

    // The validator enforces quantity > 0, so the sign is determined purely by
    // the movement type. purchase/adjustment add stock; consumption/waste remove it.
    const isDecreasing = type === "consumption" || type === "waste";

    // For stock-decreasing movements, re-check sufficiency against the locked
    // row before recording anything so concurrent deductions can't drive stock
    // negative (the FOR UPDATE lock serializes competing decrements).
    const available = parseFloat(item.current_stock);
    if (isDecreasing && available < quantity) {
      throw new InsufficientStockError(item.name, quantity, available);
    }

    const [createdMovement] = await tx
      .insert(schema.inventoryMovements)
      .values({
        item_id: itemId,
        type,
        quantity: String(quantity),
        reference: reference || null,
        notes: notes || null,
        created_by: createdBy || null,
      })
      .returning();

    // Atomic stock update using SQL
    if (isDecreasing) {
      await tx.update(schema.inventoryItems).set({
        current_stock: sql`${schema.inventoryItems.current_stock}::numeric - ${quantity}`,
      }).where(eq(schema.inventoryItems.id, itemId));

      if (available - quantity <= 0.0001) {
        const [branch] = await tx
          .select({ settings: schema.branches.settings })
          .from(schema.branches)
          .where(eq(schema.branches.id, item.branch_id))
          .limit(1);
        if ((branch?.settings as any)?.auto_86_enabled) {
          depletedBranchId = item.branch_id;
          auto86edItems = await auto86DepletedItems(tx, [itemId], item.branch_id);
        }
      }
    } else {
      await tx.update(schema.inventoryItems).set({
        current_stock: sql`${schema.inventoryItems.current_stock}::numeric + ${quantity}`,
      }).where(eq(schema.inventoryItems.id, itemId));
    }

    return createdMovement;
  });

  if (depletedBranchId && auto86edItems.length > 0) {
    for (const mi of auto86edItems) {
      try {
        await realtime.publish(`branch:${depletedBranchId}`, {
          type: "menu:availability",
          payload: { menuItemId: mi.id, name: mi.name, isAvailable: false, reason: "auto_86" },
          timestamp: Date.now(),
        });
      } catch {
        // Non-blocking best effort
      }
    }
  }

  return movement;
}

/**
 * Auto-deducts inventory for a completed order based on recipe ingredients.
 * Checks if inventory tracking is enabled for the branch.
 * Marks the order as inventory_deducted to prevent double deduction.
 * Uses FOR UPDATE locks and conditional updates to prevent negative stock.
 */
export async function deductForOrder(params: {
  orderId: string;
  orderNumber: string;
  branchId: string;
}): Promise<void> {
  const { orderId, orderNumber, branchId } = params;

  // Check if inventory is enabled for this branch
  const [branchSettings] = await db
    .select({ settings: schema.branches.settings })
    .from(schema.branches)
    .where(eq(schema.branches.id, branchId))
    .limit(1);

  const inventoryEnabled = (branchSettings?.settings as any)?.inventory_enabled;

  if (!inventoryEnabled) {
    return;
  }

  const auto86Enabled = Boolean((branchSettings?.settings as any)?.auto_86_enabled);
  const orderItemsList = await db
    .select()
    .from(schema.orderItems)
    .where(eq(schema.orderItems.order_id, orderId));

  // Wrap all deductions + flag in a transaction
  const auto86Result = await db.transaction(async (tx) => {
    // Lock the order row and compare-and-set on inventory_deducted to make
    // this idempotent regardless of any caller-supplied flag. If another
    // concurrent completion already deducted (or is mid-flight holding the
    // lock), we early-return after acquiring the lock and seeing the flag set.
    const [orderRow] = await tx
      .select({ inventory_deducted: schema.orders.inventory_deducted })
      .from(schema.orders)
      .where(eq(schema.orders.id, orderId))
      .limit(1)
      .for("update");

    if (!orderRow) {
      throw new InventoryItemNotFoundError(`Orden no encontrada: ${orderId}`);
    }

    if (orderRow.inventory_deducted) {
      // Already deducted by a prior (or concurrent, now-committed) completion.
      return [] as Array<{ id: string; name: string }>;
    }

    // Collect all needed inventory item IDs first
    const deductions: Array<{
      inventoryItemId: string;
      deductQty: number;
      orderItemName: string;
      orderItemQty: number;
    }> = [];

    for (const orderItem of orderItemsList) {
      const ingredients = await tx
        .select()
        .from(schema.recipeIngredients)
        .where(eq(schema.recipeIngredients.menu_item_id, orderItem.menu_item_id));

      for (const ingredient of ingredients) {
        deductions.push({
          inventoryItemId: ingredient.inventory_item_id,
          deductQty: parseFloat(ingredient.quantity_used) * orderItem.quantity,
          orderItemName: orderItem.name,
          orderItemQty: orderItem.quantity,
        });
      }

      // Expand platter / combo items into their component recipes
      const comboComponents = await tx
        .select()
        .from(schema.menuComboItems)
        .where(eq(schema.menuComboItems.combo_item_id, orderItem.menu_item_id));

      for (const comp of comboComponents) {
        const compIngredients = await tx
          .select()
          .from(schema.recipeIngredients)
          .where(eq(schema.recipeIngredients.menu_item_id, comp.component_item_id));

        for (const ingredient of compIngredients) {
          deductions.push({
            inventoryItemId: ingredient.inventory_item_id,
            deductQty: parseFloat(ingredient.quantity_used) * comp.quantity * orderItem.quantity,
            orderItemName: orderItem.name,
            orderItemQty: orderItem.quantity,
          });
        }
      }
    }

    if (deductions.length === 0) {
      await tx
        .update(schema.orders)
        .set({ inventory_deducted: true })
        .where(eq(schema.orders.id, orderId));
      return [] as Array<{ id: string; name: string }>;
    }

    // Lock all needed inventory items with FOR UPDATE to prevent concurrent modifications.
    // Defense-in-depth: scope to the order's branch so a recipe pointing at an
    // inventory item from another branch is excluded here and trips the
    // "not found" guard below rather than silently deducting cross-tenant stock.
    const inventoryItemIds = [...new Set(deductions.map((d) => d.inventoryItemId))];
    const lockedItems = await tx
      .select()
      .from(schema.inventoryItems)
      .where(
        and(
          inArray(schema.inventoryItems.id, inventoryItemIds),
          eq(schema.inventoryItems.branch_id, branchId),
        ),
      )
      .for("update");

    const stockMap = new Map(lockedItems.map((item) => [item.id, parseFloat(item.current_stock)]));

    // Validate sufficient stock for all deductions
    const aggregated = new Map<string, number>();
    for (const d of deductions) {
      aggregated.set(d.inventoryItemId, (aggregated.get(d.inventoryItemId) || 0) + d.deductQty);
    }

    for (const [itemId, totalQty] of aggregated) {
      const available = stockMap.get(itemId);
      if (available === undefined) {
        const item = lockedItems.find((i) => i.id === itemId);
        throw new InventoryItemNotFoundError(`Item de inventario no encontrado: ${item?.name || itemId}`);
      }
      if (available < totalQty) {
        const item = lockedItems.find((i) => i.id === itemId);
        throw new InsufficientStockError(
          item?.name || itemId,
          totalQty,
          available,
        );
      }
    }

    // Apply deductions (stock validated above, rows locked)
    for (const d of deductions) {
      await tx
        .update(schema.inventoryItems)
        .set({
          current_stock: sql`${schema.inventoryItems.current_stock}::numeric - ${d.deductQty}`,
        })
        .where(eq(schema.inventoryItems.id, d.inventoryItemId));

      await tx
        .insert(schema.inventoryMovements)
        .values({
          item_id: d.inventoryItemId,
          type: "consumption",
          quantity: String(d.deductQty),
          reference: orderNumber,
          notes: `Auto-consumo: ${d.orderItemName} x${d.orderItemQty}`,
        });
    }

    await tx
      .update(schema.orders)
      .set({ inventory_deducted: true })
      .where(eq(schema.orders.id, orderId));

    if (!auto86Enabled) return [] as Array<{ id: string; name: string }>;

    const depletedIds: string[] = [];
    for (const [itemId, totalQty] of aggregated) {
      const available = stockMap.get(itemId) ?? 0;
      if (available - totalQty <= 0.0001) {
        depletedIds.push(itemId);
      }
    }

    return await auto86DepletedItems(tx, depletedIds, branchId);
  });

  if (Array.isArray(auto86Result) && auto86Result.length > 0) {
    for (const mi of auto86Result) {
      try {
        await realtime.publish(`branch:${branchId}`, {
          type: "menu:availability",
          payload: { menuItemId: mi.id, name: mi.name, isAvailable: false, reason: "auto_86" },
          timestamp: Date.now(),
        });
      } catch {
        // Non-blocking best effort
      }
    }
  }
}

/**
 * Custom error for when an inventory item is not found.
 */
export class InventoryItemNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InventoryItemNotFoundError";
  }
}

/**
 * Custom error for insufficient stock.
 */
export class InsufficientStockError extends Error {
  constructor(
    public itemName: string,
    public required: number,
    public available: number,
  ) {
    super(`Stock insuficiente para "${itemName}": necesario ${required}, disponible ${available}`);
    this.name = "InsufficientStockError";
  }
}
