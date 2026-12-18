import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { eq, and, desc, lt, gte, ne, sql, inArray } from "drizzle-orm";
import { db, schema } from "@restai/db";
import {
  createInventoryItemSchema,
  createInventoryMovementSchema,
  idParamSchema,
  movementQuerySchema,
} from "@restai/validators";
import { z } from "zod";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";
import { recordMovement, InventoryItemNotFoundError } from "../services/inventory.service.js";
import { createVoucher } from "../services/finance.service.js";

const inventory = new Hono<AppEnv>();

inventory.use("*", authMiddleware);
inventory.use("*", tenantMiddleware);
inventory.use("*", requireBranch);

// --- Alerts ---

// GET /alerts - Items where current_stock < min_stock
inventory.get("/alerts", requirePermission("inventory:read"), async (c) => {
  const tenant = c.get("tenant") as any;

  const result = await db
    .select({
      id: schema.inventoryItems.id,
      name: schema.inventoryItems.name,
      unit: schema.inventoryItems.unit,
      current_stock: schema.inventoryItems.current_stock,
      min_stock: schema.inventoryItems.min_stock,
      cost_per_unit: schema.inventoryItems.cost_per_unit,
    })
    .from(schema.inventoryItems)
    .where(
      and(
        eq(schema.inventoryItems.branch_id, tenant.branchId),
        eq(schema.inventoryItems.organization_id, tenant.organizationId),
        sql`${schema.inventoryItems.current_stock}::numeric < ${schema.inventoryItems.min_stock}::numeric`,
      ),
    );

  return c.json({ success: true, data: result });
});

// --- Recipes ---

// GET /recipes - List all recipes with computed COGS and margin per dish
inventory.get("/recipes", requirePermission("inventory:read"), async (c) => {
  const tenant = c.get("tenant") as any;

  const rows = await db
    .select({
      menu_item_id: schema.menuItems.id,
      menu_item_name: schema.menuItems.name,
      price_cents: schema.menuItems.price,
      is_available: schema.menuItems.is_available,
      quantity_used: schema.recipeIngredients.quantity_used,
      cost_per_unit: schema.inventoryItems.cost_per_unit,
    })
    .from(schema.recipeIngredients)
    .innerJoin(
      schema.menuItems,
      eq(schema.recipeIngredients.menu_item_id, schema.menuItems.id),
    )
    .innerJoin(
      schema.inventoryItems,
      eq(schema.recipeIngredients.inventory_item_id, schema.inventoryItems.id),
    )
    .where(
      and(
        eq(schema.menuItems.branch_id, tenant.branchId),
        eq(schema.menuItems.organization_id, tenant.organizationId),
      ),
    );

  const grouped = new Map<
    string,
    {
      menu_item_id: string;
      menu_item_name: string;
      price_cents: number;
      is_available: boolean;
      cost_cents: number;
      ingredient_count: number;
    }
  >();

  for (const r of rows) {
    const lineCost = Math.round(parseFloat(r.quantity_used) * r.cost_per_unit);
    const existing = grouped.get(r.menu_item_id);
    if (existing) {
      existing.cost_cents += lineCost;
      existing.ingredient_count += 1;
    } else {
      grouped.set(r.menu_item_id, {
        menu_item_id: r.menu_item_id,
        menu_item_name: r.menu_item_name,
        price_cents: r.price_cents,
        is_available: r.is_available,
        cost_cents: lineCost,
        ingredient_count: 1,
      });
    }
  }

  const data = [...grouped.values()]
    .map((g) => {
      const margin_cents = g.price_cents - g.cost_cents;
      const margin_pct = g.price_cents > 0 ? Math.round((margin_cents / g.price_cents) * 100) : 0;
      return { ...g, margin_cents, margin_pct };
    })
    .sort((a, b) => a.menu_item_name.localeCompare(b.menu_item_name));

  return c.json({ success: true, data });
});

// POST /recipes - Create/update recipe for a menu item
inventory.post(
  "/recipes",
  requirePermission("inventory:create"),
  zValidator(
    "json",
    z.object({
      menuItemId: z.string().uuid(),
      ingredients: z.array(
        z.object({
          inventoryItemId: z.string().uuid(),
          quantityUsed: z.number().positive(),
        }),
      ).min(1),
    }),
  ),
  async (c) => {
    const body = c.req.valid("json");
    const tenant = c.get("tenant") as any;

    const [menuItem] = await db
      .select({ id: schema.menuItems.id })
      .from(schema.menuItems)
      .where(
        and(
          eq(schema.menuItems.id, body.menuItemId),
          eq(schema.menuItems.branch_id, tenant.branchId),
          eq(schema.menuItems.organization_id, tenant.organizationId),
        ),
      )
      .limit(1);

    if (!menuItem) {
      return c.json(
        { success: false, error: { code: "NOT_FOUND", message: "Menu item not found" } },
        404,
      );
    }

    const inventoryItemIds = body.ingredients.map((ing) => ing.inventoryItemId);
    const inventoryItems = await db
      .select({ id: schema.inventoryItems.id })
      .from(schema.inventoryItems)
      .where(
        and(
          inArray(schema.inventoryItems.id, inventoryItemIds),
          eq(schema.inventoryItems.branch_id, tenant.branchId),
          eq(schema.inventoryItems.organization_id, tenant.organizationId),
        ),
      );

    if (inventoryItems.length !== inventoryItemIds.length) {
      return c.json(
        {
          success: false,
          error: { code: "BAD_REQUEST", message: "Some ingredients do not belong to this branch" },
        },
        400,
      );
    }

    // Delete existing recipe ingredients for this menu item
    await db
      .delete(schema.recipeIngredients)
      .where(eq(schema.recipeIngredients.menu_item_id, body.menuItemId));

    // Insert new recipe ingredients
    const values = body.ingredients.map((ing) => ({
      menu_item_id: body.menuItemId,
      inventory_item_id: ing.inventoryItemId,
      quantity_used: String(ing.quantityUsed),
    }));

    const result = await db
      .insert(schema.recipeIngredients)
      .values(values)
      .returning();

    return c.json({ success: true, data: result }, 201);
  },
);

// GET /recipes/:menuItemId - Get recipe ingredients for a menu item
inventory.get(
  "/recipes/:menuItemId",
  requirePermission("inventory:read"),
  zValidator("param", z.object({ menuItemId: z.string().uuid() })),
  async (c) => {
    const { menuItemId } = c.req.valid("param");
    const tenant = c.get("tenant") as any;

    const [menuItem] = await db
      .select({ id: schema.menuItems.id })
      .from(schema.menuItems)
      .where(
        and(
          eq(schema.menuItems.id, menuItemId),
          eq(schema.menuItems.branch_id, tenant.branchId),
          eq(schema.menuItems.organization_id, tenant.organizationId),
        ),
      )
      .limit(1);

    if (!menuItem) {
      return c.json(
        { success: false, error: { code: "NOT_FOUND", message: "Menu item not found" } },
        404,
      );
    }

    const result = await db
      .select({
        menu_item_id: schema.recipeIngredients.menu_item_id,
        inventory_item_id: schema.recipeIngredients.inventory_item_id,
        quantity_used: schema.recipeIngredients.quantity_used,
        item_name: schema.inventoryItems.name,
        item_unit: schema.inventoryItems.unit,
        current_stock: schema.inventoryItems.current_stock,
        cost_per_unit: schema.inventoryItems.cost_per_unit,
      })
      .from(schema.recipeIngredients)
      .innerJoin(
        schema.inventoryItems,
        eq(schema.recipeIngredients.inventory_item_id, schema.inventoryItems.id),
      )
      .where(
        and(
          eq(schema.recipeIngredients.menu_item_id, menuItemId),
          eq(schema.inventoryItems.branch_id, tenant.branchId),
          eq(schema.inventoryItems.organization_id, tenant.organizationId),
        ),
      );

    return c.json({ success: true, data: result });
  },
);

// --- Items ---

// GET /items
inventory.get("/items", requirePermission("inventory:read"), async (c) => {
  const tenant = c.get("tenant") as any;

  const result = await db
    .select()
    .from(schema.inventoryItems)
    .where(
      and(
        eq(schema.inventoryItems.branch_id, tenant.branchId),
        eq(schema.inventoryItems.organization_id, tenant.organizationId),
      ),
    );

  return c.json({ success: true, data: result });
});

// POST /items
inventory.post(
  "/items",
  requirePermission("inventory:create"),
  zValidator("json", createInventoryItemSchema),
  async (c) => {
    const body = c.req.valid("json");
    const tenant = c.get("tenant") as any;

    if (body.categoryId) {
      const [category] = await db
        .select({ id: schema.inventoryCategories.id })
        .from(schema.inventoryCategories)
        .where(
          and(
            eq(schema.inventoryCategories.id, body.categoryId),
            eq(schema.inventoryCategories.branch_id, tenant.branchId),
            eq(schema.inventoryCategories.organization_id, tenant.organizationId),
          ),
        )
        .limit(1);

      if (!category) {
        return c.json(
          { success: false, error: { code: "NOT_FOUND", message: "Categoría de inventario no encontrada" } },
          404,
        );
      }
    }

    const [item] = await db
      .insert(schema.inventoryItems)
      .values({
        branch_id: tenant.branchId,
        organization_id: tenant.organizationId,
        category_id: body.categoryId,
        name: body.name,
        unit: body.unit,
        current_stock: String(body.currentStock),
        min_stock: String(body.minStock),
        cost_per_unit: body.costPerUnit,
      })
      .returning();

    return c.json({ success: true, data: item }, 201);
  },
);

// PATCH /items/:id
inventory.patch(
  "/items/:id",
  requirePermission("inventory:update"),
  zValidator("param", idParamSchema),
  zValidator(
    "json",
    z.object({
      name: z.string().min(1).max(255).optional(),
      unit: z.string().min(1).max(50).optional(),
      minStock: z.number().min(0).optional(),
      costPerUnit: z.number().int().min(0).optional(),
      categoryId: z.string().uuid().optional().nullable(),
    }),
  ),
  async (c) => {
    const { id } = c.req.valid("param");
    const body = c.req.valid("json");
    const tenant = c.get("tenant") as any;

    if (body.categoryId !== undefined && body.categoryId !== null) {
      const [category] = await db
        .select({ id: schema.inventoryCategories.id })
        .from(schema.inventoryCategories)
        .where(
          and(
            eq(schema.inventoryCategories.id, body.categoryId),
            eq(schema.inventoryCategories.branch_id, tenant.branchId),
            eq(schema.inventoryCategories.organization_id, tenant.organizationId),
          ),
        )
        .limit(1);

      if (!category) {
        return c.json(
          { success: false, error: { code: "NOT_FOUND", message: "Categoría de inventario no encontrada" } },
          404,
        );
      }
    }

    const updateData: Record<string, any> = {};
    if (body.name !== undefined) updateData.name = body.name;
    if (body.unit !== undefined) updateData.unit = body.unit;
    if (body.minStock !== undefined) updateData.min_stock = String(body.minStock);
    if (body.costPerUnit !== undefined) updateData.cost_per_unit = body.costPerUnit;
    if (body.categoryId !== undefined) updateData.category_id = body.categoryId;

    const [updated] = await db
      .update(schema.inventoryItems)
      .set(updateData)
      .where(
        and(
          eq(schema.inventoryItems.id, id),
          eq(schema.inventoryItems.branch_id, tenant.branchId),
        ),
      )
      .returning();

    if (!updated) {
      return c.json(
        { success: false, error: { code: "NOT_FOUND", message: "Item de inventario no encontrado" } },
        404,
      );
    }

    return c.json({ success: true, data: updated });
  },
);

// --- Movements ---

// POST /movements
inventory.post(
  "/movements",
  requirePermission("inventory:create"),
  zValidator("json", createInventoryMovementSchema),
  async (c) => {
    const body = c.req.valid("json");
    const user = c.get("user") as any;
    const tenant = c.get("tenant") as any;

    const [item] = await db
      .select({ id: schema.inventoryItems.id })
      .from(schema.inventoryItems)
      .where(
        and(
          eq(schema.inventoryItems.id, body.itemId),
          eq(schema.inventoryItems.branch_id, tenant.branchId),
          eq(schema.inventoryItems.organization_id, tenant.organizationId),
        ),
      )
      .limit(1);

    if (!item) {
      return c.json(
        { success: false, error: { code: "NOT_FOUND", message: "Item no encontrado" } },
        404,
      );
    }

    try {
      const movement = await recordMovement({
        itemId: body.itemId,
        type: body.type,
        quantity: body.quantity,
        reference: body.reference,
        notes: body.notes,
        createdBy: user.sub,
      });

      return c.json({ success: true, data: movement }, 201);
    } catch (err) {
      if (err instanceof InventoryItemNotFoundError) {
        return c.json(
          { success: false, error: { code: "NOT_FOUND", message: "Item no encontrado" } },
          404,
        );
      }
      throw err;
    }
  },
);

// GET /movements
inventory.get("/movements", requirePermission("inventory:read"), zValidator("query", movementQuerySchema), async (c) => {
  const tenant = c.get("tenant") as any;
  const { itemId } = c.req.valid("query");

  // Get items for this branch first
  const branchItems = await db
    .select({ id: schema.inventoryItems.id })
    .from(schema.inventoryItems)
    .where(eq(schema.inventoryItems.branch_id, tenant.branchId));

  const itemIds = branchItems.map((i) => i.id);
  if (itemIds.length === 0) {
    return c.json({ success: true, data: [] });
  }

  if (itemId) {
    const [item] = await db
      .select({ id: schema.inventoryItems.id })
      .from(schema.inventoryItems)
      .where(
        and(
          eq(schema.inventoryItems.id, itemId),
          eq(schema.inventoryItems.branch_id, tenant.branchId),
          eq(schema.inventoryItems.organization_id, tenant.organizationId),
        ),
      )
      .limit(1);

    if (!item) {
      return c.json(
        { success: false, error: { code: "NOT_FOUND", message: "Item no encontrado" } },
        404,
      );
    }

    const result = await db
      .select({
        id: schema.inventoryMovements.id,
        item_id: schema.inventoryMovements.item_id,
        type: schema.inventoryMovements.type,
        quantity: schema.inventoryMovements.quantity,
        reference: schema.inventoryMovements.reference,
        notes: schema.inventoryMovements.notes,
        created_at: schema.inventoryMovements.created_at,
        item_name: schema.inventoryItems.name,
      })
      .from(schema.inventoryMovements)
      .innerJoin(
        schema.inventoryItems,
        eq(schema.inventoryMovements.item_id, schema.inventoryItems.id),
      )
      .where(eq(schema.inventoryMovements.item_id, itemId))
      .orderBy(desc(schema.inventoryMovements.created_at))
      .limit(50);
    return c.json({ success: true, data: result });
  }

  // All movements for branch items
  const result = await db
    .select({
      id: schema.inventoryMovements.id,
      item_id: schema.inventoryMovements.item_id,
      type: schema.inventoryMovements.type,
      quantity: schema.inventoryMovements.quantity,
      reference: schema.inventoryMovements.reference,
      notes: schema.inventoryMovements.notes,
      created_at: schema.inventoryMovements.created_at,
      item_name: schema.inventoryItems.name,
    })
    .from(schema.inventoryMovements)
    .innerJoin(
      schema.inventoryItems,
      eq(schema.inventoryMovements.item_id, schema.inventoryItems.id),
    )
    .where(inArray(schema.inventoryMovements.item_id, itemIds))
    .orderBy(desc(schema.inventoryMovements.created_at))
    .limit(50);

  return c.json({ success: true, data: result });
});

// --- Categories ---

// GET /categories
inventory.get("/categories", requirePermission("inventory:read"), async (c) => {
  const tenant = c.get("tenant") as any;

  const result = await db
    .select()
    .from(schema.inventoryCategories)
    .where(
      and(
        eq(schema.inventoryCategories.branch_id, tenant.branchId),
        eq(schema.inventoryCategories.organization_id, tenant.organizationId),
      ),
    );

  return c.json({ success: true, data: result });
});

// POST /categories
inventory.post(
  "/categories",
  requirePermission("inventory:create"),
  zValidator("json", z.object({ name: z.string().min(1).max(255) })),
  async (c) => {
    const { name } = c.req.valid("json");
    const tenant = c.get("tenant") as any;

    const [category] = await db
      .insert(schema.inventoryCategories)
      .values({
        branch_id: tenant.branchId,
        organization_id: tenant.organizationId,
        name,
      })
      .returning();

    return c.json({ success: true, data: category }, 201);
  },
);

// --- Wastage & Auto COGS Journal Voucher (Phase 5) ---

inventory.get("/waste-summary", requirePermission("inventory:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  const days = Math.max(1, Math.min(365, parseInt(c.req.query("days") || "30", 10) || 30));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const rows = await db
    .select({
      movement: schema.inventoryMovements,
      itemName: schema.inventoryItems.name,
      unit: schema.inventoryItems.unit,
      costPerUnit: schema.inventoryItems.cost_per_unit,
    })
    .from(schema.inventoryMovements)
    .innerJoin(schema.inventoryItems, eq(schema.inventoryMovements.item_id, schema.inventoryItems.id))
    .where(
      and(
        eq(schema.inventoryItems.branch_id, tenant.branchId),
        gte(schema.inventoryMovements.created_at, since),
        inArray(schema.inventoryMovements.type, ["waste", "consumption"]),
      ),
    )
    .orderBy(desc(schema.inventoryMovements.created_at))
    .limit(500);

  let consumptionCents = 0;
  let wasteCents = 0;
  const byWastedItem = new Map<string, { itemName: string; unit: string; qty: number; costCents: number }>();
  const recentWaste: Array<{
    id: string;
    itemName: string;
    unit: string;
    qty: number;
    costCents: number;
    reason: string;
    notes: string | null;
    createdAt: Date;
  }> = [];

  for (const r of rows) {
    const qty = Math.abs(parseFloat(String(r.movement.quantity || "0")));
    const costCents = Math.round(qty * (r.costPerUnit || 0));
    if (r.movement.type === "consumption") {
      consumptionCents += costCents;
    } else if (r.movement.type === "waste") {
      wasteCents += costCents;
      const cur = byWastedItem.get(r.itemName) || { itemName: r.itemName, unit: r.unit, qty: 0, costCents: 0 };
      cur.qty += qty;
      cur.costCents += costCents;
      byWastedItem.set(r.itemName, cur);
      if (recentWaste.length < 40) {
        recentWaste.push({
          id: r.movement.id,
          itemName: r.itemName,
          unit: r.unit,
          qty,
          costCents,
          reason: r.movement.reference || "Wastage",
          notes: r.movement.notes,
          createdAt: r.movement.created_at,
        });
      }
    }
  }

  const topWasted = [...byWastedItem.values()]
    .sort((a, b) => b.costCents - a.costCents)
    .slice(0, 6);

  return c.json({
    success: true,
    data: {
      days,
      consumptionCents,
      wasteCents,
      totalCostCents: consumptionCents + wasteCents,
      wastePct: consumptionCents + wasteCents > 0 ? Math.round((wasteCents / (consumptionCents + wasteCents)) * 1000) / 10 : 0,
      topWasted,
      recentWaste,
    },
  });
});

inventory.post(
  "/waste",
  requirePermission("inventory:update"),
  zValidator(
    "json",
    z.object({
      itemId: z.string().uuid(),
      quantity: z.number().positive(),
      reason: z.string().trim().min(1).max(120).default("Spoiled"),
      notes: z.string().trim().max(400).optional().nullable(),
    }),
  ),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const user = c.get("user") as any;
    const body = c.req.valid("json");

    const [item] = await db
      .select()
      .from(schema.inventoryItems)
      .where(and(eq(schema.inventoryItems.id, body.itemId), eq(schema.inventoryItems.branch_id, tenant.branchId)))
      .limit(1);
    if (!item) return c.json({ success: false, error: { code: "NOT_FOUND", message: "Inventory item not found" } }, 404);

    const qty = body.quantity;
    await db
      .update(schema.inventoryItems)
      .set({
        current_stock: sql`GREATEST(0, ${schema.inventoryItems.current_stock} - ${qty.toFixed(3)}::numeric)`,
      })
      .where(eq(schema.inventoryItems.id, item.id));

    const [movement] = await db
      .insert(schema.inventoryMovements)
      .values({
        item_id: item.id,
        type: "waste",
        quantity: (-qty).toFixed(3),
        reference: body.reason,
        notes: body.notes || null,
        created_by: user?.id ?? null,
      })
      .returning();

    return c.json(
      {
        success: true,
        data: {
          movement,
          estimatedLossCents: Math.round(qty * (item.cost_per_unit || 0)),
        },
      },
      201,
    );
  },
);

inventory.post(
  "/cogs-voucher",
  requirePermission("inventory:update"),
  zValidator("json", z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).optional()),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const user = c.get("user") as any;
    const body = c.req.valid("json") || {};

    const [branch] = await db
      .select({ name: schema.branches.name, timezone: schema.branches.timezone })
      .from(schema.branches)
      .where(eq(schema.branches.id, tenant.branchId))
      .limit(1);

    const ymd = body.date || new Date().toISOString().slice(0, 10);
    const sourceKey = `day_end_inventory:${tenant.branchId}:${ymd}`;

    const [existing] = await db
      .select({ voucher_number: schema.financeVouchers.voucher_number })
      .from(schema.financeVouchers)
      .where(
        and(
          eq(schema.financeVouchers.organization_id, tenant.organizationId),
          eq(schema.financeVouchers.source_key, sourceKey),
          ne(schema.financeVouchers.status, "voided"),
        ),
      )
      .limit(1);
    if (existing) {
      return c.json({
        success: true,
        data: {
          created: false,
          reason: `COGS & Wastage voucher already exists for ${ymd} (${existing.voucher_number}).`,
          voucherNumber: existing.voucher_number,
        },
      });
    }

    const start = new Date(`${ymd}T00:00:00.000Z`);
    const end = new Date(`${ymd}T23:59:59.999Z`);
    const rows = await db
      .select({
        type: schema.inventoryMovements.type,
        quantity: schema.inventoryMovements.quantity,
        costPerUnit: schema.inventoryItems.cost_per_unit,
      })
      .from(schema.inventoryMovements)
      .innerJoin(schema.inventoryItems, eq(schema.inventoryMovements.item_id, schema.inventoryItems.id))
      .where(
        and(
          eq(schema.inventoryItems.branch_id, tenant.branchId),
          gte(schema.inventoryMovements.created_at, start),
          lt(schema.inventoryMovements.created_at, end),
          inArray(schema.inventoryMovements.type, ["consumption", "waste"]),
        ),
      );

    let consumptionCents = 0;
    let wasteCents = 0;
    for (const r of rows) {
      const qty = Math.abs(parseFloat(String(r.quantity || "0")));
      const cost = Math.round(qty * (r.costPerUnit || 0));
      if (r.type === "consumption") consumptionCents += cost;
      else if (r.type === "waste") wasteCents += cost;
    }

    const totalCents = consumptionCents + wasteCents;
    if (totalCents <= 0) {
      return c.json({
        success: true,
        data: {
          created: false,
          reason: `No recipe consumption or wastage with unit cost recorded on ${ymd}.`,
        },
      });
    }

    const [mappings, accounts] = await Promise.all([
      db
        .select()
        .from(schema.financeAccountMappings)
        .where(eq(schema.financeAccountMappings.organization_id, tenant.organizationId)),
      db
        .select({
          id: schema.financeAccounts.id,
          name: schema.financeAccounts.name,
          type: schema.financeAccounts.type,
          is_active: schema.financeAccounts.is_active,
          is_group: schema.financeAccounts.is_group,
        })
        .from(schema.financeAccounts)
        .where(eq(schema.financeAccounts.organization_id, tenant.organizationId)),
    ]);

    const mapByKey = new Map(mappings.map((m) => [m.mapping_key, m.account_id]));
    const postable = accounts.filter((a) => a.is_active && !a.is_group);

    const cogsAcc =
      mapByKey.get("expense:cogs") ||
      postable.find((a) => a.type === "expense" && /cogs|cost of goods|food cost|purchase/i.test(a.name))?.id ||
      null;
    const wasteAcc =
      mapByKey.get("expense:wastage") ||
      postable.find((a) => a.type === "expense" && /waste|spoilage|shrinkage/i.test(a.name))?.id ||
      cogsAcc;
    const invAcc =
      mapByKey.get("asset:inventory") ||
      postable.find((a) => a.type === "asset" && /inventor|stock/i.test(a.name))?.id ||
      null;

    if (!cogsAcc || !invAcc) {
      return c.json(
        {
          success: false,
          error: {
            code: "MISSING_COA",
            message: "Seed your Chart of Accounts and ensure COGS & Inventory accounts exist in Finance first.",
          },
        },
        400,
      );
    }

    const lines: Array<{ accountId: string; description: string; debitCents: number; creditCents: number }> = [];
    if (consumptionCents > 0) {
      lines.push({
        accountId: cogsAcc,
        description: `Recipe consumption COGS (${ymd})`,
        debitCents: consumptionCents,
        creditCents: 0,
      });
    }
    if (wasteCents > 0 && wasteAcc) {
      lines.push({
        accountId: wasteAcc,
        description: `Kitchen wastage & spoilage (${ymd})`,
        debitCents: wasteCents,
        creditCents: 0,
      });
    }
    lines.push({
      accountId: invAcc,
      description: `Inventory reduction — COGS & wastage (${ymd})`,
      debitCents: 0,
      creditCents: totalCents,
    });

    const res = await createVoucher({
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      voucherType: "JV",
      voucherDate: new Date(`${ymd}T23:59:00.000Z`),
      status: "pending_approval",
      reference: `COGS-${ymd}`,
      narration: `Day-End Inventory COGS & Wastage — ${branch?.name || "Branch"} (${ymd})`,
      sourceType: "day_end_inventory",
      sourceKey,
      createdBy: user?.id ?? null,
      lines,
    });

    return c.json(
      {
        success: true,
        data: {
          created: true,
          voucherNumber: res.voucher.voucher_number,
          consumptionCents,
          wasteCents,
          totalCents,
        },
      },
      201,
    );
  },
);

export { inventory };
