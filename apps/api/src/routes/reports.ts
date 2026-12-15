import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import {
  eq,
  and,
  gte,
  lt,
  ne,
  sql,
  asc,
  desc,
  isNull,
  isNotNull,
  inArray,
  count,
  sum,
} from "drizzle-orm";
import { db, schema } from "@restai/db";
import { reportQuerySchema } from "@restai/validators";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch, getAccessibleBranchIds } from "../middleware/tenant.js";
import { requirePermission } from "../middleware/rbac.js";
import { branchStartOfDay, branchCivilDayStart, branchCivilDayEnd } from "../lib/timezone.js";
import { platosMasVendidos } from "../services/menu-ranking.service.js";
import {
  generateReportInsights,
  ReportInsightsConfigError,
} from "../services/report-insights.service.js";

const reports = new Hono<AppEnv>();

reports.use("*", authMiddleware);
reports.use("*", tenantMiddleware);

// OJO: `requireBranch` ya NO se monta con `use("*")`. Los reportes de sede lo
// declaran uno a uno como middleware de ruta, porque el consolidado
// multi-sede (/org/*) se pide precisamente SIN elegir una sede: obligar a
// enviar x-branch-id ahí condenaba al dueño de la cadena a entrar cinco veces y
// sumar en Excel.

async function getBranchTimezone(branchId: string): Promise<string> {
  const [branch] = await db
    .select({ timezone: schema.branches.timezone })
    .from(schema.branches)
    .where(eq(schema.branches.id, branchId))
    .limit(1);
  return branch?.timezone || "America/New_York";
}

/** Validated civil date range for the branch timezone. */
function resolveRange(startDate: string, endDate: string, timeZone: string = "America/Lima") {
  if (startDate > endDate) return null;
  return {
    start: branchCivilDayStart(startDate, timeZone),
    end: branchCivilDayEnd(endDate, timeZone),
  };
}

const invalidRange = {
  success: false as const,
  error: { code: "BAD_REQUEST", message: "Invalid date range" },
};

/** Ticket promedio en céntimos, redondeado. */
function averageTicket(revenue: number, orders: number): number {
  return orders > 0 ? Math.round(revenue / orders) : 0;
}

async function fetchBranchSalesSummary(
  organizationId: string,
  branchId: string,
  start: Date,
  end: Date,
  tz: string,
) {
  // Bucket key: calendar day in branch local time
  const dayBucket = sql<string>`to_char(${schema.orders.created_at} AT TIME ZONE ${tz}, 'YYYY-MM-DD')`;

  const rangeFilter = and(
    eq(schema.orders.organization_id, organizationId),
    eq(schema.orders.branch_id, branchId),
    gte(schema.orders.created_at, start),
    lt(schema.orders.created_at, end),
    eq(schema.orders.status, "completed"),
  );

  const [totals] = await db
    .select({
      totalOrders: count(),
      totalRevenue: sum(schema.orders.total),
      totalTax: sum(schema.orders.tax),
      totalDiscount: sum(schema.orders.discount),
    })
    .from(schema.orders)
    .where(rangeFilter);

  const dailyData = await db
    .select({
      date: dayBucket,
      orders: count(),
      revenue: sum(schema.orders.total),
    })
    .from(schema.orders)
    .where(rangeFilter)
    .groupBy(dayBucket)
    .orderBy(dayBucket);

  const pmData = await db
    .select({
      method: schema.payments.method,
      total: sum(schema.payments.amount),
    })
    .from(schema.payments)
    .innerJoin(schema.orders, eq(schema.payments.order_id, schema.orders.id))
    .where(
      and(
        rangeFilter,
        eq(schema.payments.status, "completed"),
        isNull(schema.payments.voided_at),
      ),
    )
    .groupBy(schema.payments.method);

  const grandTotal = pmData.reduce((s, p) => s + Number(p.total || 0), 0);
  const paymentMethods = pmData.map((p) => ({
    name: p.method,
    amount: Number(p.total || 0),
    value: grandTotal > 0 ? Math.round((Number(p.total || 0) / grandTotal) * 100) : 0,
  }));

  return {
    totalOrders: totals.totalOrders,
    totalRevenue: Number(totals.totalRevenue || 0),
    totalTax: Number(totals.totalTax || 0),
    totalDiscount: Number(totals.totalDiscount || 0),
    days: dailyData.map((d) => ({
      date: d.date,
      orders: d.orders,
      revenue: Number(d.revenue || 0),
    })),
    paymentMethods,
  };
}

// GET /dashboard - Dashboard stats
reports.get("/dashboard", requireBranch, requirePermission("reports:read"), async (c) => {
  const tenant = c.get("tenant") as any;
  const tz = await getBranchTimezone(tenant.branchId);
  const today = branchStartOfDay(new Date(), tz);

  // Ingresos del día: SOLO órdenes completadas. Antes esta consulta no filtraba
  // por estado, así que las canceladas y las que aún estaban en cocina sumaban al
  // KPI y el panel nunca cuadraba con /reports (que sí exige 'completed').
  const [revenueStats] = await db
    .select({
      completedOrders: count(),
      totalRevenue: sum(schema.orders.total),
    })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.branch_id, tenant.branchId),
        gte(schema.orders.created_at, today),
        eq(schema.orders.status, "completed"),
      ),
    );

  // Volumen del día: todo lo que entró salvo lo anulado (métrica de operación,
  // no de caja).
  const [orderStats] = await db
    .select({ totalOrders: count() })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.branch_id, tenant.branchId),
        gte(schema.orders.created_at, today),
        ne(schema.orders.status, "cancelled"),
      ),
    );

  // Active orders
  const [activeStats] = await db
    .select({ count: count() })
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.branch_id, tenant.branchId),
        inArray(schema.orders.status, ["pending", "confirmed", "preparing", "ready"]),
      ),
    );

  // Table stats
  const allTables = await db
    .select({ status: schema.tables.status })
    .from(schema.tables)
    .where(eq(schema.tables.branch_id, tenant.branchId));

  const totalTables = allTables.length;
  const occupiedTables = allTables.filter((t) => t.status === "occupied").length;

  // El ticket promedio sale de `orders.total` de las órdenes COMPLETADAS, que no
  // es lo mismo que lo efectivamente cobrado —como decía este comentario hasta
  // ahora—: una mesa se puede liberar con saldo pendiente (`force`) y su orden
  // queda completada sin haber pasado por caja. Lo cobrado de verdad vive en
  // `payments` con el criterio `status='completed' AND voided_at IS NULL`.
  const avgOrderValue = averageTicket(
    Number(revenueStats.totalRevenue || 0),
    revenueStats.completedOrders,
  );

  return c.json({
    success: true,
    data: {
      totalOrders: orderStats.totalOrders,
      completedOrders: revenueStats.completedOrders,
      totalRevenue: Number(revenueStats.totalRevenue || 0),
      averageOrderValue: avgOrderValue,
      activeOrders: activeStats.count,
      occupiedTables,
      totalTables,
    },
  });
});

// GET /sales - Sales summary with daily breakdown and payment methods
reports.get(
  "/sales",
  requireBranch,
  requirePermission("reports:read"),
  zValidator("query", reportQuerySchema),
  async (c) => {
    const { startDate, endDate } = c.req.valid("query");
    const tenant = c.get("tenant") as any;

    const tz = await getBranchTimezone(tenant.branchId);
    const range = resolveRange(startDate, endDate, tz);
    if (!range) return c.json(invalidRange, 400);
    const { start, end } = range;

    const data = await fetchBranchSalesSummary(
      tenant.organizationId,
      tenant.branchId,
      start,
      end,
      tz,
    );

    return c.json({ success: true, data });
  },
);

// GET /top-items - Top selling items
reports.get(
  "/top-items",
  requireBranch,
  requirePermission("reports:read"),
  zValidator("query", reportQuerySchema),
  async (c) => {
    const { startDate, endDate } = c.req.valid("query");
    const tenant = c.get("tenant") as any;

    const tz = await getBranchTimezone(tenant.branchId);
    const range = resolveRange(startDate, endDate, tz);
    if (!range) return c.json(invalidRange, 400);
    const { start, end } = range;

    const limitParam = c.req.query("limit");
    const limit = limitParam ? Math.min(parseInt(limitParam, 10) || 10, 50) : 10;

    /*
      El cálculo vive en un servicio porque lo consume también la pantalla de
      carta, para sugerir qué platos anclar en la caja. Dos consultas parecidas
      en dos sitios acaban divergiendo, y entonces el mismo plato tiene dos
      cifras distintas según dónde lo mires: a partir de ahí nadie se fía de
      ninguna de las dos.

      Ojo con lo que cambió aquí respecto a la versión anterior, porque los
      números suben: se agrupa por PLATO en vez de por el texto del nombre (un
      plato renombrado ya no sale partido en dos) y cuentan las órdenes no
      anuladas en vez de solo las `completed` —que dejaba fuera la venta de
      mostrador cobrada cuya comanda nadie tocó en cocina—. Ver
      `menu-ranking.service.ts` para el razonamiento completo.
    */
    const topItems = await platosMasVendidos({
      organizationId: tenant.organizationId,
      branchId: tenant.branchId,
      desde: start,
      hasta: end,
      limite: limit,
    });

    return c.json({ success: true, data: topItems });
  },
);

// GET /staff-sales - Ventas por mozo y cobros por cajero (sede actual)
//
// Es la primera pregunta de cualquier dueño ("¿quién vende más?", "¿quién
// cobró el turno?") y hasta ahora era imposible de responder: nadie guardaba
// quién levantaba la comanda ni quién registraba el cobro. Con
// `orders.created_by` y `payments.user_id` (migración 0012) ya se puede.
reports.get(
  "/staff-sales",
  requireBranch,
  requirePermission("reports:read"),
  zValidator("query", reportQuerySchema),
  async (c) => {
    const { startDate, endDate } = c.req.valid("query");
    const tenant = c.get("tenant") as any;

    const tz = await getBranchTimezone(tenant.branchId);
    const range = resolveRange(startDate, endDate, tz);
    if (!range) return c.json(invalidRange, 400);
    const { start, end } = range;

    // ── Ventas por quien tomó el pedido ──────────────────────────────────
    // created_by null = pedido levantado por el propio comensal desde el QR.
    // Se muestra como una fila más ("Autoservicio (QR)") porque el dueño quiere
    // saber cuánto vende la carta digital sin mozo de por medio.
    const waiterRows = await db
      .select({
        userId: schema.orders.created_by,
        name: schema.users.name,
        role: schema.users.role,
        totalOrders: count(schema.orders.id),
        totalRevenue: sum(schema.orders.total),
      })
      .from(schema.orders)
      .leftJoin(schema.users, eq(schema.orders.created_by, schema.users.id))
      .where(
        and(
          eq(schema.orders.organization_id, tenant.organizationId),
          eq(schema.orders.branch_id, tenant.branchId),
          gte(schema.orders.created_at, start),
          lt(schema.orders.created_at, end),
          eq(schema.orders.status, "completed"),
        ),
      )
      .groupBy(schema.orders.created_by, schema.users.name, schema.users.role)
      .orderBy(desc(sum(schema.orders.total)));

    const waiters = waiterRows.map((r) => {
      const revenue = Number(r.totalRevenue || 0);
      return {
        userId: r.userId,
        name: r.userId ? (r.name ?? "Usuario eliminado") : "Autoservicio (QR)",
        role: r.userId ? (r.role ?? null) : "customer",
        totalOrders: r.totalOrders,
        totalRevenue: revenue,
        averageOrderValue: averageTicket(revenue, r.totalOrders),
      };
    });

    // ── Cobros por cajero, desglosados por método ────────────────────────
    const paymentRows = await db
      .select({
        userId: schema.payments.user_id,
        name: schema.users.name,
        role: schema.users.role,
        method: schema.payments.method,
        payments: count(schema.payments.id),
        amount: sum(schema.payments.amount),
        tips: sum(schema.payments.tip),
      })
      .from(schema.payments)
      .leftJoin(schema.users, eq(schema.payments.user_id, schema.users.id))
      .where(
        and(
          eq(schema.payments.organization_id, tenant.organizationId),
          eq(schema.payments.branch_id, tenant.branchId),
          gte(schema.payments.created_at, start),
          lt(schema.payments.created_at, end),
          eq(schema.payments.status, "completed"),
          isNull(schema.payments.voided_at),
        ),
      )
      .groupBy(
        schema.payments.user_id,
        schema.users.name,
        schema.users.role,
        schema.payments.method,
      );

    interface CashierRow {
      userId: string | null;
      name: string;
      role: string | null;
      paymentsCount: number;
      totalCollected: number;
      totalTips: number;
      byMethod: { method: string; count: number; amount: number }[];
    }

    const cashierIndex = new Map<string, CashierRow>();
    for (const row of paymentRows) {
      const key = row.userId ?? "__sin_usuario__";
      let entry = cashierIndex.get(key);
      if (!entry) {
        entry = {
          userId: row.userId,
          name: row.userId ? (row.name ?? "Usuario eliminado") : "Sin registrar",
          role: row.userId ? (row.role ?? null) : null,
          paymentsCount: 0,
          totalCollected: 0,
          totalTips: 0,
          byMethod: [],
        };
        cashierIndex.set(key, entry);
      }
      const amount = Number(row.amount || 0);
      entry.paymentsCount += row.payments;
      entry.totalCollected += amount;
      entry.totalTips += Number(row.tips || 0);
      entry.byMethod.push({ method: row.method, count: row.payments, amount });
    }

    const cashiers = [...cashierIndex.values()].sort(
      (a, b) => b.totalCollected - a.totalCollected,
    );
    for (const cashier of cashiers) {
      cashier.byMethod.sort((a, b) => b.amount - a.amount);
    }

    // ── Anulaciones de cobro ─────────────────────────────────────────────
    // Un cajero que anula mucho es la señal de alarma clásica de sisa; el dato
    // no sirve de nada si hay que ir a buscarlo a mano.
    const voidRows = await db
      .select({
        userId: schema.payments.voided_by,
        name: schema.users.name,
        role: schema.users.role,
        count: count(schema.payments.id),
        amount: sum(schema.payments.amount),
      })
      .from(schema.payments)
      .leftJoin(schema.users, eq(schema.payments.voided_by, schema.users.id))
      .where(
        and(
          eq(schema.payments.organization_id, tenant.organizationId),
          eq(schema.payments.branch_id, tenant.branchId),
          isNotNull(schema.payments.voided_at),
          gte(schema.payments.voided_at, start),
          lt(schema.payments.voided_at, end),
        ),
      )
      .groupBy(schema.payments.voided_by, schema.users.name, schema.users.role)
      .orderBy(desc(sum(schema.payments.amount)));

    const voids = voidRows.map((r) => ({
      userId: r.userId,
      name: r.userId ? (r.name ?? "Usuario eliminado") : "Sin registrar",
      role: r.userId ? (r.role ?? null) : null,
      count: r.count,
      amount: Number(r.amount || 0),
    }));

    return c.json({
      success: true,
      data: {
        startDate,
        endDate,
        waiters,
        cashiers,
        voids,
        totals: {
          totalOrders: waiters.reduce((s, w) => s + w.totalOrders, 0),
          totalRevenue: waiters.reduce((s, w) => s + w.totalRevenue, 0),
          totalCollected: cashiers.reduce((s, c2) => s + c2.totalCollected, 0),
          totalTips: cashiers.reduce((s, c2) => s + c2.totalTips, 0),
          voidedAmount: voids.reduce((s, v) => s + v.amount, 0),
        },
      },
    });
  },
);

// GET /org/sales - Consolidado multi-sede
//
// Deliberadamente SIN requireBranch: la pregunta es "¿cómo va la cadena?", no
// "¿cómo va esta sede?". Cada sede accesible aparece con sus totales —incluidas
// las que vendieron cero, que si desaparecieran del listado el dueño pensaría
// que faltan datos— y se añade una fila consolidada.
reports.get(
  "/org/sales",
  requirePermission("reports:read"),
  zValidator("query", reportQuerySchema),
  async (c) => {
    const { startDate, endDate } = c.req.valid("query");
    const tenant = c.get("tenant") as any;

    const tz = await getBranchTimezone(tenant.branchId);
    const range = resolveRange(startDate, endDate, tz);
    if (!range) return c.json(invalidRange, 400);
    const { start, end } = range;

    // La autorización sigue siendo por sede: un gerente ve el consolidado de
    // SUS sedes, no el de la cadena entera.
    const accessible = await getAccessibleBranchIds(c);
    const emptyResponse = {
      success: true,
      data: {
        startDate,
        endDate,
        branches: [] as unknown[],
        totals: {
          branches: 0,
          totalOrders: 0,
          totalRevenue: 0,
          totalTax: 0,
          totalDiscount: 0,
          averageOrderValue: 0,
        },
        paymentMethods: [] as unknown[],
      },
    };

    if (accessible !== null && accessible.length === 0) {
      return c.json(emptyResponse);
    }

    const branchScope = accessible === null ? [] : [inArray(schema.branches.id, accessible)];

    // Se parte de `branches` con LEFT JOIN a las órdenes del rango para que las
    // sedes sin ventas salgan en cero en lugar de desaparecer.
    const rows = await db
      .select({
        branchId: schema.branches.id,
        branchName: schema.branches.name,
        branchSlug: schema.branches.slug,
        isActive: schema.branches.is_active,
        totalOrders: count(schema.orders.id),
        totalRevenue: sum(schema.orders.total),
        totalTax: sum(schema.orders.tax),
        totalDiscount: sum(schema.orders.discount),
      })
      .from(schema.branches)
      .leftJoin(
        schema.orders,
        and(
          eq(schema.orders.branch_id, schema.branches.id),
          eq(schema.orders.status, "completed"),
          gte(schema.orders.created_at, start),
          lt(schema.orders.created_at, end),
        ),
      )
      .where(and(eq(schema.branches.organization_id, tenant.organizationId), ...branchScope))
      .groupBy(
        schema.branches.id,
        schema.branches.name,
        schema.branches.slug,
        schema.branches.is_active,
      )
      .orderBy(asc(schema.branches.name));

    const branchRows = rows.map((r) => {
      const revenue = Number(r.totalRevenue || 0);
      return {
        branchId: r.branchId,
        branchName: r.branchName,
        branchSlug: r.branchSlug,
        isActive: r.isActive,
        totalOrders: r.totalOrders,
        totalRevenue: revenue,
        totalTax: Number(r.totalTax || 0),
        totalDiscount: Number(r.totalDiscount || 0),
        averageOrderValue: averageTicket(revenue, r.totalOrders),
      };
    });

    const consolidatedOrders = branchRows.reduce((s, b) => s + b.totalOrders, 0);
    const consolidatedRevenue = branchRows.reduce((s, b) => s + b.totalRevenue, 0);

    // Métodos de pago consolidados de toda la cadena (mismo criterio que
    // /sales: cobros completados y no anulados de órdenes completadas).
    const orderScope =
      accessible === null ? [] : [inArray(schema.orders.branch_id, accessible)];

    const pmData = await db
      .select({
        method: schema.payments.method,
        total: sum(schema.payments.amount),
      })
      .from(schema.payments)
      .innerJoin(schema.orders, eq(schema.payments.order_id, schema.orders.id))
      .where(
        and(
          eq(schema.orders.organization_id, tenant.organizationId),
          eq(schema.orders.status, "completed"),
          gte(schema.orders.created_at, start),
          lt(schema.orders.created_at, end),
          eq(schema.payments.status, "completed"),
          isNull(schema.payments.voided_at),
          ...orderScope,
        ),
      )
      .groupBy(schema.payments.method);

    const pmTotal = pmData.reduce((s, p) => s + Number(p.total || 0), 0);
    const paymentMethods = pmData
      .map((p) => ({
        name: p.method,
        amount: Number(p.total || 0),
        value: pmTotal > 0 ? Math.round((Number(p.total || 0) / pmTotal) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    return c.json({
      success: true,
      data: {
        startDate,
        endDate,
        branches: branchRows,
        totals: {
          branches: branchRows.length,
          totalOrders: consolidatedOrders,
          totalRevenue: consolidatedRevenue,
          totalTax: branchRows.reduce((s, b) => s + b.totalTax, 0),
          totalDiscount: branchRows.reduce((s, b) => s + b.totalDiscount, 0),
          averageOrderValue: averageTicket(consolidatedRevenue, consolidatedOrders),
        },
        paymentMethods,
      },
    });
  },
);

// GET /menu-margins - Dish food cost (COGS) & profit margin analytics for the current branch
reports.get(
  "/menu-margins",
  requireBranch,
  requirePermission("reports:read"),
  async (c) => {
    const tenant = c.get("tenant") as any;
    const startDate = c.req.query("startDate");
    const endDate = c.req.query("endDate");

    const menuRows = await db
      .select({
        id: schema.menuItems.id,
        name: schema.menuItems.name,
        price: schema.menuItems.price,
        is_combo: schema.menuItems.is_combo,
        is_available: schema.menuItems.is_available,
      })
      .from(schema.menuItems)
      .where(
        and(
          eq(schema.menuItems.organization_id, tenant.organizationId),
          eq(schema.menuItems.branch_id, tenant.branchId),
        ),
      );

    if (menuRows.length === 0) {
      return c.json({ success: true, data: [] });
    }

    const menuIds = menuRows.map((m) => m.id);
    const recipeRows = await db
      .select({
        menu_item_id: schema.recipeIngredients.menu_item_id,
        quantity_used: schema.recipeIngredients.quantity_used,
        cost_per_unit: schema.inventoryItems.cost_per_unit,
      })
      .from(schema.recipeIngredients)
      .innerJoin(
        schema.inventoryItems,
        eq(schema.recipeIngredients.inventory_item_id, schema.inventoryItems.id),
      )
      .where(inArray(schema.recipeIngredients.menu_item_id, menuIds));

    const comboRows = await db
      .select({
        combo_item_id: schema.menuComboItems.combo_item_id,
        component_item_id: schema.menuComboItems.component_item_id,
        quantity: schema.menuComboItems.quantity,
      })
      .from(schema.menuComboItems)
      .where(inArray(schema.menuComboItems.combo_item_id, menuIds));

    const directCostByItem = new Map<string, number>();
    const hasRecipe = new Set<string>();
    for (const r of recipeRows) {
      hasRecipe.add(r.menu_item_id);
      const cost = Math.round(parseFloat(r.quantity_used) * r.cost_per_unit);
      directCostByItem.set(r.menu_item_id, (directCostByItem.get(r.menu_item_id) ?? 0) + cost);
    }

    const salesByItem = new Map<string, { qty: number; rev: number }>();
    if (startDate && endDate) {
      const tz = await getBranchTimezone(tenant.branchId);
      const range = resolveRange(startDate, endDate, tz);
      if (range) {
        const salesRows = await db
          .select({
            menu_item_id: schema.orderItems.menu_item_id,
            qty: sum(schema.orderItems.quantity),
            rev: sum(schema.orderItems.total),
          })
          .from(schema.orderItems)
          .innerJoin(schema.orders, eq(schema.orderItems.order_id, schema.orders.id))
          .where(
            and(
              eq(schema.orders.organization_id, tenant.organizationId),
              eq(schema.orders.branch_id, tenant.branchId),
              eq(schema.orders.status, "completed"),
              gte(schema.orders.created_at, range.start),
              lt(schema.orders.created_at, range.end),
            ),
          )
          .groupBy(schema.orderItems.menu_item_id);

        for (const s of salesRows) {
          salesByItem.set(s.menu_item_id, {
            qty: Number(s.qty || 0),
            rev: Number(s.rev || 0),
          });
        }
      }
    }

    const data = menuRows
      .map((m) => {
        let costCents = directCostByItem.get(m.id) ?? 0;
        let itemHasRecipe = hasRecipe.has(m.id);
        if (m.is_combo) {
          for (const comp of comboRows) {
            if (comp.combo_item_id !== m.id) continue;
            if (hasRecipe.has(comp.component_item_id)) {
              itemHasRecipe = true;
              costCents += (directCostByItem.get(comp.component_item_id) ?? 0) * comp.quantity;
            }
          }
        }
        const profitCents = m.price - costCents;
        const marginPct = m.price > 0 && itemHasRecipe ? Math.round((profitCents / m.price) * 100) : null;
        const sold = salesByItem.get(m.id) ?? { qty: 0, rev: 0 };
        return {
          menuItemId: m.id,
          name: m.name,
          priceCents: m.price,
          costCents,
          profitCents,
          marginPct,
          hasRecipe: itemHasRecipe,
          isCombo: m.is_combo,
          isAvailable: m.is_available,
          unitsSold: sold.qty,
          revenueCents: sold.rev,
        };
      })
      .sort((a, b) => b.revenueCents - a.revenueCents || a.name.localeCompare(b.name));

    return c.json({ success: true, data });
  },
);

// POST /ai-insights - Generate Gemini executive insights for a branch report
reports.post(
  "/ai-insights",
  requireBranch,
  requirePermission("reports:read"),
  zValidator("json", reportQuerySchema),
  async (c) => {
    const { startDate, endDate } = c.req.valid("json");
    const tenant = c.get("tenant") as any;

    const tz = await getBranchTimezone(tenant.branchId);
    const range = resolveRange(startDate, endDate, tz);
    if (!range) return c.json(invalidRange, 400);
    const { start, end } = range;

    const [branchRow, sales, topItems] = await Promise.all([
      db
        .select({ name: schema.branches.name })
        .from(schema.branches)
        .where(eq(schema.branches.id, tenant.branchId))
        .limit(1)
        .then((rows) => rows[0]),
      fetchBranchSalesSummary(tenant.organizationId, tenant.branchId, start, end, tz),
      platosMasVendidos({
        organizationId: tenant.organizationId,
        branchId: tenant.branchId,
        desde: start,
        hasta: end,
        limite: 10,
      }),
    ]);

    if (sales.totalOrders === 0 && topItems.length === 0) {
      return c.json(
        {
          success: false,
          error: {
            code: "NO_DATA",
            message: "No completed orders or item sales found in this date range to analyze.",
          },
        },
        400,
      );
    }

    try {
      const { insights, model } = await generateReportInsights({
        startDate,
        endDate,
        branchName: branchRow?.name,
        totalOrders: sales.totalOrders,
        totalRevenueCents: sales.totalRevenue,
        totalTaxCents: sales.totalTax,
        totalDiscountCents: sales.totalDiscount,
        averageTicketCents: averageTicket(sales.totalRevenue, sales.totalOrders),
        days: sales.days.map((d) => ({
          date: d.date,
          orders: d.orders,
          revenueCents: d.revenue,
        })),
        paymentMethods: sales.paymentMethods.map((pm) => ({
          name: pm.name,
          amountCents: pm.amount,
          sharePct: pm.value,
        })),
        topItems: topItems.map((item) => ({
          name: item.name,
          totalQuantity: item.totalQuantity,
          totalRevenueCents: item.totalRevenue,
        })),
      });

      return c.json({
        success: true,
        data: {
          ...insights,
          model,
          generatedAt: new Date().toISOString(),
        },
      });
    } catch (err) {
      if (err instanceof ReportInsightsConfigError) {
        return c.json(
          {
            success: false,
            error: {
              code: "AI_NOT_CONFIGURED",
              message: "GEMINI_API_KEY is not configured on the API server.",
            },
          },
          503,
        );
      }
      throw err;
    }
  },
);

export { reports };
