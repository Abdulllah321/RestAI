import { Hono } from "hono";
import type { AppEnv } from "../types.js";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { formatMoney } from "@restai/config";
import { authMiddleware } from "../middleware/auth.js";
import { tenantMiddleware, requireBranch } from "../middleware/tenant.js";
import { createOrder, OrderValidationError } from "../services/order.service.js";
import { calculateOrderEta, effectiveDishPrepMin } from "../lib/eta.js";
import { applyBestPriceRule, isPriceRuleActiveNow, readPriceRules } from "../lib/price-rules.js";
import {
  connectBranchWhatsApp,
  disconnectBranchWhatsApp,
  getLiveSession,
  getOrCreateWhatsAppSettings,
  handleInboundWhatsAppText,
  normalizePhone,
  scheduleOrderFeedback,
  sendWhatsAppMessage,
  setConversationMode,
} from "../services/whatsapp.service.js";

const whatsappRoute = new Hono<AppEnv>();

// ─────────────────────────────────────────────────────────────────────────────
// PUBLIC WHATSAPP MENU & DIRECT-TO-KITCHEN ORDERING (No Auth Required)
// ─────────────────────────────────────────────────────────────────────────────

async function findBranchBySlugOrId(slugOrId: string) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);
  const [branch] = await db
    .select()
    .from(schema.branches)
    .where(isUuid ? eq(schema.branches.id, slugOrId) : eq(schema.branches.slug, slugOrId))
    .limit(1);
  return branch ?? null;
}

whatsappRoute.get("/public/menu/:branchSlug", async (c) => {
  const branchSlug = c.req.param("branchSlug");
  const branch = await findBranchBySlugOrId(branchSlug);
  if (!branch) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Branch not found" } }, 404);
  }

  const [org] = await db
    .select({ id: schema.organizations.id, name: schema.organizations.name })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, branch.organization_id))
    .limit(1);

  const settings = await getOrCreateWhatsAppSettings(branch.organization_id, branch.id);

  const categories = await db
    .select()
    .from(schema.menuCategories)
    .where(and(eq(schema.menuCategories.branch_id, branch.id), eq(schema.menuCategories.is_active, true)))
    .orderBy(asc(schema.menuCategories.sort_order));

  const items = await db
    .select()
    .from(schema.menuItems)
    .where(and(eq(schema.menuItems.branch_id, branch.id), eq(schema.menuItems.is_available, true)))
    .orderBy(asc(schema.menuItems.sort_order));

  // Load modifier groups & modifiers for all available items so guests can customize spice level & add-ons
  const itemIds = items.map((i) => i.id);
  const modLinks = itemIds.length
    ? await db
        .select({
          itemId: schema.menuItemModifierGroups.item_id,
          groupId: schema.modifierGroups.id,
          groupName: schema.modifierGroups.name,
          isRequired: schema.modifierGroups.is_required,
          minSelections: schema.modifierGroups.min_selections,
          maxSelections: schema.modifierGroups.max_selections,
          sortOrder: schema.menuItemModifierGroups.sort_order,
        })
        .from(schema.menuItemModifierGroups)
        .innerJoin(
          schema.modifierGroups,
          eq(schema.menuItemModifierGroups.group_id, schema.modifierGroups.id),
        )
        .where(inArray(schema.menuItemModifierGroups.item_id, itemIds))
        .orderBy(asc(schema.menuItemModifierGroups.sort_order))
    : [];

  const groupIds = [...new Set(modLinks.map((l) => l.groupId))];
  const allMods = groupIds.length
    ? await db
        .select()
        .from(schema.modifiers)
        .where(and(inArray(schema.modifiers.group_id, groupIds), eq(schema.modifiers.is_available, true)))
        .orderBy(desc(schema.modifiers.is_default), asc(schema.modifiers.sort_order))
    : [];

  const modsByGroupId = new Map<string, Array<{ id: string; name: string; priceCents: number; isDefault: boolean }>>();
  for (const m of allMods) {
    const list = modsByGroupId.get(m.group_id) || [];
    list.push({ id: m.id, name: m.name, priceCents: m.price, isDefault: m.is_default });
    modsByGroupId.set(m.group_id, list);
  }

  const groupsByItemId = new Map<
    string,
    Array<{
      id: string;
      name: string;
      isRequired: boolean;
      minSelections: number;
      maxSelections: number;
      modifiers: Array<{ id: string; name: string; priceCents: number; isDefault: boolean }>;
    }>
  >();
  for (const link of modLinks) {
    const mods = modsByGroupId.get(link.groupId) || [];
    if (mods.length === 0) continue;
    const arr = groupsByItemId.get(link.itemId) || [];
    arr.push({
      id: link.groupId,
      name: link.groupName,
      isRequired: link.isRequired || link.minSelections > 0,
      minSelections: link.minSelections,
      maxSelections: link.maxSelections,
      modifiers: mods,
    });
    groupsByItemId.set(link.itemId, arr);
  }

  return c.json({
    success: true,
    data: {
      branch: {
        id: branch.id,
        name: settings.business_name || branch.name,
        slug: branch.slug,
        address: branch.address,
        phone: branch.phone,
        currency: branch.currency || "USD",
        taxRate: branch.tax_rate ?? 0,
        cardTaxRate:
          typeof (branch.settings as Record<string, unknown> | null)?.card_tax_rate === "number"
            ? ((branch.settings as Record<string, unknown>).card_tax_rate as number)
            : null,
        organizationName: org?.name || "RestAI",
      },
      categories: categories.map((cat) => ({
        id: cat.id,
        name: cat.name,
        description: cat.description,
      })),
      items: (() => {
        const activeRules = readPriceRules(branch.settings).filter((r) =>
          isPriceRuleActiveNow(r, branch.timezone || "UTC"),
        );
        return items.map((it) => {
          const priced = applyBestPriceRule(it.price, it.id, it.category_id, activeRules);
          return {
            id: it.id,
            categoryId: it.category_id,
            name: it.name,
            description: priced.dealLabel
              ? `${priced.dealLabel}${it.description ? ` · ${it.description}` : ""}`
              : it.description,
            priceCents: priced.priceCents,
            originalPriceCents: priced.originalPriceCents,
            dealLabel: priced.dealLabel,
            imageUrl: it.image_url,
            preparationTimeMin: effectiveDishPrepMin(it.name, it.preparation_time_min),
            modifierGroups: groupsByItemId.get(it.id) || [],
          };
        });
      })(),
    },
  });
});

const publicOrderSchema = z.object({
  customerName: z.string().trim().min(1).max(120),
  customerPhone: z.string().trim().min(7).max(40),
  orderType: z.enum(["takeout", "delivery"]).default("takeout"),
  deliveryAddress: z.string().trim().max(300).optional().nullable(),
  deliveryZoneName: z.string().trim().max(160).optional().nullable(),
  deliveryFeeCents: z.number().int().min(0).optional(),
  notes: z.string().trim().max(400).optional().nullable(),
  items: z
    .array(
      z.object({
        menuItemId: z.string().uuid(),
        quantity: z.number().int().min(1).max(50),
        notes: z.string().trim().max(200).optional(),
        modifierIds: z.array(z.string().uuid()).optional(),
      }),
    )
    .min(1),
});

whatsappRoute.post("/public/order/:branchSlug", zValidator("json", publicOrderSchema), async (c) => {
  const branchSlug = c.req.param("branchSlug");
  const body = c.req.valid("json");
  const branch = await findBranchBySlugOrId(branchSlug);
  if (!branch) {
    return c.json({ success: false, error: { code: "NOT_FOUND", message: "Branch not found" } }, 404);
  }

  const phoneDigits = normalizePhone(body.customerPhone);
  const itemIds = [...new Set(body.items.map((i) => i.menuItemId))];

  // Auto-select required default modifiers (same pattern as Events -> Send to Kitchen)
  const requiredLinks = itemIds.length
    ? await db
        .select({
          menuItemId: schema.menuItemModifierGroups.item_id,
          groupId: schema.modifierGroups.id,
          isRequired: schema.modifierGroups.is_required,
          minSelections: schema.modifierGroups.min_selections,
        })
        .from(schema.menuItemModifierGroups)
        .innerJoin(
          schema.modifierGroups,
          eq(schema.menuItemModifierGroups.group_id, schema.modifierGroups.id),
        )
        .where(
          and(
            inArray(schema.menuItemModifierGroups.item_id, itemIds),
            or(eq(schema.modifierGroups.is_required, true), sql`${schema.modifierGroups.min_selections} >= 1`),
          ),
        )
    : [];

  const requiredGroupIds = [...new Set(requiredLinks.map((l) => l.groupId))];
  const groupModifiers = requiredGroupIds.length
    ? await db
        .select()
        .from(schema.modifiers)
        .where(and(inArray(schema.modifiers.group_id, requiredGroupIds), eq(schema.modifiers.is_available, true)))
        .orderBy(desc(schema.modifiers.is_default), asc(schema.modifiers.sort_order))
    : [];

  const modsByGroup = new Map<string, typeof groupModifiers>();
  for (const mod of groupModifiers) {
    const arr = modsByGroup.get(mod.group_id) || [];
    arr.push(mod);
    modsByGroup.set(mod.group_id, arr);
  }

  const defaultModsByItem = new Map<string, Array<{ modifierId: string }>>();
  for (const link of requiredLinks) {
    const needed = Math.max(link.minSelections || 0, link.isRequired ? 1 : 0);
    const picked = (modsByGroup.get(link.groupId) || []).slice(0, needed).map((m) => ({ modifierId: m.id }));
    const existing = defaultModsByItem.get(link.menuItemId) || [];
    defaultModsByItem.set(link.menuItemId, [...existing, ...picked]);
  }

  const noteParts = [
    `[WhatsApp: +${phoneDigits}]`,
    body.orderType === "delivery" && body.deliveryZoneName ? `Zone: ${body.deliveryZoneName}` : null,
    body.orderType === "delivery" && body.deliveryFeeCents ? `Delivery Fee: ${formatMoney(body.deliveryFeeCents, branch.currency)}` : null,
    body.orderType === "delivery" && body.deliveryAddress ? `Address: ${body.deliveryAddress}` : null,
    body.notes || null,
  ].filter(Boolean);

  try {
    const orderedMenuRows = itemIds.length
      ? await db
          .select({
            id: schema.menuItems.id,
            name: schema.menuItems.name,
            preparation_time_min: schema.menuItems.preparation_time_min,
          })
          .from(schema.menuItems)
          .where(inArray(schema.menuItems.id, itemIds))
      : [];
    const menuById = new Map(orderedMenuRows.map((m) => [m.id, m]));

    const { order: created } = await createOrder({
      organizationId: branch.organization_id,
      branchId: branch.id,
      type: body.orderType,
      customerName: body.customerName,
      notes: noteParts.join(" · "),
      items: body.items.map((it) => {
        const explicitMods = (it.modifierIds || []).map((modifierId) => ({ modifierId }));
        return {
          menuItemId: it.menuItemId,
          quantity: it.quantity,
          notes: it.notes,
          modifiers: explicitMods.length > 0 ? explicitMods : defaultModsByItem.get(it.menuItemId) || [],
        };
      }),
    });

    const eta = calculateOrderEta(
      body.items.map((it) => {
        const m = menuById.get(it.menuItemId);
        return {
          name: m?.name || "Dish",
          preparationTimeMin: m?.preparation_time_min,
          quantity: it.quantity,
        };
      }),
      body.orderType,
      created.created_at,
    );

    // Send instant WhatsApp order confirmation receipt
    const settings = await getOrCreateWhatsAppSettings(branch.organization_id, branch.id);
    const bizName = settings.business_name || branch.name;
    const baseUrl = (settings.menu_base_url || "http://localhost:4000").replace(/\/+$/, "");
    const receipt = [
      `✅ *Order Confirmed — ${bizName}*`,
      `Order #: *${created.order_number}*`,
      `Type: ${body.orderType === "delivery" ? "Delivery" : "Pickup / Takeout"}`,
      `⏱️ Est. ${body.orderType === "delivery" ? "Delivery" : "Ready"}: *${eta.summaryText}*`,
      `Total: *${formatMoney(created.total, branch.currency)}*`,
      "",
      "🔥 Your order has been sent straight to our kitchen pass!",
      `📍 Track live status: ${baseUrl}/track/${created.id}`,
      `⭐ Leave feedback anytime: ${baseUrl}/feedback/${created.id}`,
    ].join("\n");

    // Enqueue WhatsApp receipt asynchronously into anti-ban paced queue (never blocks customer checkout!)
    void sendWhatsAppMessage({
      organizationId: branch.organization_id,
      branchId: branch.id,
      phoneNumber: phoneDigits,
      customerName: body.customerName,
      body: receipt,
      messageType: "order_confirmation",
      orderId: created.id,
    }).catch(() => {});

    // Schedule automated 30-minute post-order feedback message
    void scheduleOrderFeedback({
      organizationId: branch.organization_id,
      branchId: branch.id,
      orderId: created.id,
      customerPhone: phoneDigits,
      customerName: body.customerName,
      channel: "whatsapp",
    }).catch(() => {});

    return c.json(
      {
        success: true,
        data: {
          orderId: created.id,
          orderNumber: created.order_number,
          totalCents: created.total,
          status: created.status,
          whatsappSent: true,
          eta,
          trackUrl: `${baseUrl}/track/${created.id}`,
          feedbackUrl: `${baseUrl}/feedback/${created.id}`,
        },
      },
      201,
    );
  } catch (err: any) {
    if (err instanceof OrderValidationError) {
      return c.json({ success: false, error: { code: "VALIDATION_ERROR", message: err.message } }, 400);
    }
    throw err;
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// PROTECTED STAFF WHATSAPP DASHBOARD ROUTES
// ─────────────────────────────────────────────────────────────────────────────

whatsappRoute.use("*", authMiddleware);
whatsappRoute.use("*", tenantMiddleware);
whatsappRoute.use("*", requireBranch);

whatsappRoute.get("/status", async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const settings = await getOrCreateWhatsAppSettings(organizationId, branchId);
  const live = getLiveSession(branchId);

  const [branch] = await db
    .select({ id: schema.branches.id, name: schema.branches.name, slug: schema.branches.slug })
    .from(schema.branches)
    .where(eq(schema.branches.id, branchId))
    .limit(1);

  const [{ count: availableMenuItems }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.menuItems)
    .where(and(eq(schema.menuItems.branch_id, branchId), eq(schema.menuItems.is_available, true)));

  const messages = await db
    .select()
    .from(schema.whatsappMessages)
    .where(eq(schema.whatsappMessages.branch_id, branchId))
    .orderBy(desc(schema.whatsappMessages.created_at))
    .limit(30);

  const baseUrl = (settings.menu_base_url || "http://localhost:4000").replace(/\/+$/, "");

  const { ai_api_key: rawApiKey, ...safeSettings } = settings;

  return c.json({
    success: true,
    data: {
      status: live.status,
      qrDataUrl: live.qrDataUrl,
      phoneNumber: live.phoneNumber || settings.phone_number,
      lastError: live.lastError,
      settings: {
        ...safeSettings,
        has_ai_api_key: Boolean(rawApiKey && rawApiKey.trim().length > 0),
      },
      availableMenuItems,
      branchSlug: branch?.slug || branchId,
      menuUrl: `${baseUrl}/order/${branch?.slug || branchId}`,
      messages,
    },
  });
});

whatsappRoute.post("/connect", async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const live = await connectBranchWhatsApp(organizationId, branchId);
  // Wait briefly up to 2.5s for initial QR emission so the first response often has the QR immediately
  for (let i = 0; i < 10; i++) {
    if (live.qrDataUrl || live.status === "connected") break;
    await new Promise((r) => setTimeout(r, 250));
  }

  return c.json({
    success: true,
    data: {
      status: live.status,
      qrDataUrl: live.qrDataUrl,
      phoneNumber: live.phoneNumber,
      lastError: live.lastError,
    },
  });
});

whatsappRoute.post("/disconnect", async (c) => {
  const { branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  await disconnectBranchWhatsApp(branchId);
  return c.json({ success: true, data: { status: "disconnected" } });
});

const updateSettingsSchema = z.object({
  isEnabled: z.boolean().optional(),
  businessName: z.string().trim().min(1).max(160).optional(),
  welcomeMessage: z.string().trim().min(5).max(1200).optional(),
  autoReplyEnabled: z.boolean().optional(),
  autoFeedbackEnabled: z.boolean().optional(),
  feedbackDelayMinutes: z.number().int().min(1).max(1440).optional(),
  menuBaseUrl: z.string().trim().url().max(255).optional(),
  aiEnabled: z.boolean().optional(),
  aiProvider: z.enum(["groq", "gemini", "openrouter", "ollama"]).optional(),
  aiModel: z.string().trim().min(1).max(120).optional(),
  aiApiKey: z.string().trim().max(400).optional(),
  aiSystemPrompt: z.string().trim().min(5).max(2000).optional(),
});

whatsappRoute.patch("/settings", zValidator("json", updateSettingsSchema), async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
  const body = c.req.valid("json");

  await getOrCreateWhatsAppSettings(organizationId, branchId);

  const [updated] = await db
    .update(schema.whatsappSettings)
    .set({
      ...(body.isEnabled !== undefined ? { is_enabled: body.isEnabled } : {}),
      ...(body.businessName !== undefined ? { business_name: body.businessName } : {}),
      ...(body.welcomeMessage !== undefined ? { welcome_message: body.welcomeMessage } : {}),
      ...(body.autoReplyEnabled !== undefined ? { auto_reply_enabled: body.autoReplyEnabled } : {}),
      ...(body.autoFeedbackEnabled !== undefined ? { auto_feedback_enabled: body.autoFeedbackEnabled } : {}),
      ...(body.feedbackDelayMinutes !== undefined ? { feedback_delay_minutes: body.feedbackDelayMinutes } : {}),
      ...(body.menuBaseUrl !== undefined ? { menu_base_url: body.menuBaseUrl } : {}),
      ...(body.aiEnabled !== undefined ? { ai_enabled: body.aiEnabled } : {}),
      ...(body.aiProvider !== undefined ? { ai_provider: body.aiProvider } : {}),
      ...(body.aiModel !== undefined ? { ai_model: body.aiModel } : {}),
      ...(body.aiApiKey !== undefined && body.aiApiKey.length > 0 ? { ai_api_key: body.aiApiKey } : {}),
      ...(body.aiSystemPrompt !== undefined ? { ai_system_prompt: body.aiSystemPrompt } : {}),
      updated_at: new Date(),
    })
    .where(eq(schema.whatsappSettings.branch_id, branchId))
    .returning();

  const { ai_api_key: savedKey, ...safeUpdated } = updated;
  return c.json({
    success: true,
    data: { ...safeUpdated, has_ai_api_key: Boolean(savedKey && savedKey.trim().length > 0) },
  });
});

whatsappRoute.post(
  "/send",
  zValidator(
    "json",
    z.object({
      phoneNumber: z.string().trim().min(7).max(40),
      body: z.string().trim().min(1).max(2000),
      customerName: z.string().trim().max(120).optional(),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const payload = c.req.valid("json");

    const res = await sendWhatsAppMessage({
      organizationId,
      branchId,
      phoneNumber: payload.phoneNumber,
      customerName: payload.customerName,
      body: payload.body,
      messageType: "text",
    });

    return c.json({ success: true, data: res });
  },
);

whatsappRoute.post(
  "/simulate-inbound",
  zValidator(
    "json",
    z.object({
      phoneNumber: z.string().trim().min(7).max(40).default("17325550199"),
      customerName: z.string().trim().max(120).default("Test Guest"),
      text: z.string().trim().min(1).max(500),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);
    const payload = c.req.valid("json");

    const reply = await handleInboundWhatsAppText({
      organizationId,
      branchId,
      phoneNumber: payload.phoneNumber,
      customerName: payload.customerName,
      text: payload.text,
    });

    return c.json({ success: true, data: { reply } });
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// LIVE WHATSAPP-STYLE CUSTOMER INBOX, MANUAL TAKEOVER & AI AUTOPILOT RESUME
// ─────────────────────────────────────────────────────────────────────────────

whatsappRoute.get("/conversations", async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const conversations = await db
    .select()
    .from(schema.whatsappConversations)
    .where(
      and(
        eq(schema.whatsappConversations.organization_id, organizationId),
        eq(schema.whatsappConversations.branch_id, branchId),
      ),
    )
    .orderBy(
      desc(schema.whatsappConversations.needs_human_attention),
      desc(schema.whatsappConversations.last_message_at),
    )
    .limit(100);

  const attentionCount = conversations.filter((cv) => cv.needs_human_attention).length;
  const unreadTotal = conversations.reduce((s, cv) => s + (cv.unread_count || 0), 0);

  return c.json({
    success: true,
    data: {
      conversations,
      attentionCount,
      unreadTotal,
    },
  });
});

whatsappRoute.get("/conversations/:phone/messages", async (c) => {
  const { organizationId, branchId } = c.get("tenant");
  if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

  const phoneDigits = normalizePhone(c.req.param("phone"));
  if (!phoneDigits) {
    return c.json({ success: false, error: { code: "INVALID_PHONE", message: "Invalid phone number" } }, 400);
  }

  // Mark unread count as read when staff opens the thread
  const [conv] = await db
    .update(schema.whatsappConversations)
    .set({ unread_count: 0, updated_at: new Date() })
    .where(
      and(
        eq(schema.whatsappConversations.organization_id, organizationId),
        eq(schema.whatsappConversations.branch_id, branchId),
        eq(schema.whatsappConversations.phone_number, phoneDigits),
      ),
    )
    .returning();

  const rows = await db
    .select()
    .from(schema.whatsappMessages)
    .where(
      and(
        eq(schema.whatsappMessages.branch_id, branchId),
        eq(schema.whatsappMessages.phone_number, phoneDigits),
      ),
    )
    .orderBy(desc(schema.whatsappMessages.created_at))
    .limit(80);

  return c.json({
    success: true,
    data: {
      conversation: conv ?? null,
      messages: rows.reverse(),
    },
  });
});

whatsappRoute.post(
  "/conversations/:phone/reply",
  zValidator(
    "json",
    z.object({
      body: z.string().trim().min(1).max(2000),
      keepManualMode: z.boolean().default(true),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

    const phoneDigits = normalizePhone(c.req.param("phone"));
    const payload = c.req.valid("json");

    const [conv] = await db
      .select()
      .from(schema.whatsappConversations)
      .where(
        and(
          eq(schema.whatsappConversations.branch_id, branchId),
          eq(schema.whatsappConversations.phone_number, phoneDigits),
        ),
      )
      .limit(1);

    if (payload.keepManualMode) {
      await setConversationMode({
        branchId,
        phoneNumber: phoneDigits,
        mode: "human",
        needsHumanAttention: false,
        resetUnread: true,
      });
    }

    const res = await sendWhatsAppMessage({
      organizationId,
      branchId,
      phoneNumber: phoneDigits,
      replyJid: conv?.remote_jid || undefined,
      customerName: conv?.customer_name || undefined,
      body: payload.body,
      messageType: "staff_reply",
      simulateHumanTyping: false,
    });

    return c.json({ success: true, data: res });
  },
);

whatsappRoute.patch(
  "/conversations/:phone/mode",
  zValidator(
    "json",
    z.object({
      mode: z.enum(["ai", "human"]),
      handoffReason: z.string().trim().max(200).optional().nullable(),
      notifyCustomer: z.boolean().optional(),
    }),
  ),
  async (c) => {
    const { organizationId, branchId } = c.get("tenant");
    if (!branchId) return c.json({ success: false, error: { code: "NO_BRANCH", message: "Branch required" } }, 400);

    const phoneDigits = normalizePhone(c.req.param("phone"));
    const body = c.req.valid("json");

    const updated = await setConversationMode({
      branchId,
      phoneNumber: phoneDigits,
      mode: body.mode,
      needsHumanAttention: body.mode === "human" ? false : false,
      handoffReason: body.mode === "ai" ? null : body.handoffReason ?? "Manual takeover by staff",
      resetUnread: true,
    });

    if (body.notifyCustomer && updated) {
      const msg =
        body.mode === "ai"
          ? "🤖 Our AI assistant is back online for your order & updates anytime! Just reply here whenever you need anything."
          : "👋 A team member has joined this chat to help you personally!";
      await sendWhatsAppMessage({
        organizationId,
        branchId,
        phoneNumber: phoneDigits,
        replyJid: updated.remote_jid || undefined,
        customerName: updated.customer_name || undefined,
        body: msg,
        messageType: body.mode === "ai" ? "autopilot_resumed" : "staff_joined",
        simulateHumanTyping: false,
      });
    }

    return c.json({ success: true, data: updated });
  },
);

export { whatsappRoute };
