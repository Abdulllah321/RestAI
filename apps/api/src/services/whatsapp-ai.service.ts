import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { formatMoney } from "@restai/config";
import { createOrder, OrderValidationError } from "./order.service.js";
import { logger } from "../lib/logger.js";
import { calculateOrderEta, effectiveDishPrepMin } from "../lib/eta.js";

export interface AgentAction {
  type: "none" | "create_order" | "save_feedback" | "handoff_human";
  customerName?: string;
  orderType?: "takeout" | "delivery";
  deliveryAddress?: string | null;
  notes?: string | null;
  items?: Array<{
    menuItemId: string;
    quantity: number;
    modifierIds?: string[];
    notes?: string;
  }>;
  rating?: number;
  comment?: string | null;
  handoffReason?: string | null;
}

export interface AgentTurnResult {
  reply: string;
  createdOrder?: {
    id: string;
    orderNumber: string;
    totalCents: number;
  };
  savedFeedback?: {
    rating: number;
  };
  handoffRequested?: {
    reason: string;
  };
}

/**
 * Transcribes an incoming WhatsApp Voice Note (OGG/Opus) using free Groq Whisper
 * or free Gemini multimodal audio, depending on the branch's configured AI provider.
 */
export async function transcribeWhatsAppAudio(params: {
  buffer: Buffer;
  mimeType?: string;
  provider: string;
  apiKey?: string | null;
}): Promise<string | null> {
  const key = params.apiKey?.trim();
  if (!key) return null;

  try {
    // 1. Groq Whisper (ultra-fast, supports English + Urdu + Hindi + Spanish)
    if (params.provider === "groq") {
      const form = new FormData();
      const blob = new Blob([new Uint8Array(params.buffer)], { type: params.mimeType || "audio/ogg" });
      form.append("file", blob, "voice-note.ogg");
      form.append("model", "whisper-large-v3-turbo");
      const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { text?: string };
      return json.text?.trim() || null;
    }

    // 2. Gemini Audio (inline base64 audio -> transcript)
    if (params.provider === "gemini") {
      const b64 = params.buffer.toString("base64");
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType: (params.mimeType || "audio/ogg").split(";")[0],
                    data: b64,
                  },
                },
                {
                  text: "Transcribe this customer restaurant voice message accurately in the original language (English, Roman Urdu, Urdu, or Spanish). Return ONLY the transcript text, nothing else.",
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as any;
      return json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
    }
  } catch (err: any) {
    logger.warn("WhatsApp voice note transcription failed", { error: err?.message });
  }
  return null;
}

function safeParseJson(raw: string): { reply?: string; action?: AgentAction } | null {
  const trimmed = raw.trim();
  // Strip optional markdown code fences
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callFreeLlm(params: {
  provider: string;
  model: string;
  apiKey: string | null;
  systemPrompt: string;
  messages: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<string> {
  const provider = params.provider.toLowerCase();
  const model = params.model.trim();
  const apiKey = (
    params.apiKey ||
    (provider === "groq" ? process.env.GROQ_API_KEY : "") ||
    (provider === "gemini" ? process.env.GEMINI_API_KEY : "") ||
    (provider === "openrouter" ? process.env.OPENROUTER_API_KEY : "") ||
    ""
  ).trim();

  if (provider === "ollama") {
    const base = (process.env.OLLAMA_URL || "http://localhost:11434").replace(/\/+$/, "");
    const res = await fetch(`${base}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: model || "llama3.2",
        stream: false,
        format: "json",
        messages: [
          { role: "system", content: params.systemPrompt },
          ...params.messages,
        ],
      }),
      signal: AbortSignal.timeout(25_000),
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = (await res.json()) as any;
    return String(data?.message?.content || "");
  }

  if (!apiKey) {
    throw new Error(`Missing API key for ${provider}`);
  }

  if (provider === "gemini") {
    const m = model || "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const contents = params.messages.map((msg) => ({
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.content }],
    }));
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.45,
          responseMimeType: "application/json",
        },
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const errTxt = await res.text().catch(() => "");
      throw new Error(`Gemini HTTP ${res.status}: ${errTxt.slice(0, 180)}`);
    }
    const data = (await res.json()) as any;
    return String(data?.candidates?.[0]?.content?.parts?.[0]?.text || "");
  }

  // OpenAI-compatible: Groq (default free) or OpenRouter (free models)
  const endpoint =
    provider === "openrouter"
      ? "https://openrouter.ai/api/v1/chat/completions"
      : "https://api.groq.com/openai/v1/chat/completions";

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (provider === "openrouter") {
    headers["HTTP-Referer"] = "https://restai.bezenti.com";
    headers["X-Title"] = "RestAI WhatsApp Agent";
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: model || (provider === "openrouter" ? "meta-llama/llama-3.3-70b-instruct:free" : "llama-3.3-70b-versatile"),
      temperature: 0.45,
      max_tokens: 700,
      ...(provider === "groq" ? { response_format: { type: "json_object" } } : {}),
      messages: [
        { role: "system", content: params.systemPrompt },
        ...params.messages,
      ],
    }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) {
    const errTxt = await res.text().catch(() => "");
    throw new Error(`${provider} HTTP ${res.status}: ${errTxt.slice(0, 180)}`);
  }

  const data = (await res.json()) as any;
  return String(data?.choices?.[0]?.message?.content || "");
}

async function resolveRequiredDefaultModifiers(itemIds: string[]) {
  if (!itemIds.length) return new Map<string, Array<{ modifierId: string }>>();

  const requiredLinks = await db
    .select({
      itemId: schema.menuItemModifierGroups.item_id,
      groupId: schema.modifierGroups.id,
      isRequired: schema.modifierGroups.is_required,
      minSelections: schema.modifierGroups.min_selections,
    })
    .from(schema.menuItemModifierGroups)
    .innerJoin(schema.modifierGroups, eq(schema.menuItemModifierGroups.group_id, schema.modifierGroups.id))
    .where(
      and(
        inArray(schema.menuItemModifierGroups.item_id, itemIds),
        or(eq(schema.modifierGroups.is_required, true), sql`${schema.modifierGroups.min_selections} >= 1`),
      ),
    );

  const groupIds = [...new Set(requiredLinks.map((l) => l.groupId))];
  const mods = groupIds.length
    ? await db
        .select()
        .from(schema.modifiers)
        .where(and(inArray(schema.modifiers.group_id, groupIds), eq(schema.modifiers.is_available, true)))
        .orderBy(desc(schema.modifiers.is_default), asc(schema.modifiers.sort_order))
    : [];

  const byGroup = new Map<string, typeof mods>();
  for (const m of mods) {
    const arr = byGroup.get(m.group_id) || [];
    arr.push(m);
    byGroup.set(m.group_id, arr);
  }

  const map = new Map<string, Array<{ modifierId: string }>>();
  for (const link of requiredLinks) {
    const needed = Math.max(link.minSelections || 0, link.isRequired ? 1 : 0);
    const picked = (byGroup.get(link.groupId) || []).slice(0, needed).map((m) => ({ modifierId: m.id }));
    map.set(link.itemId, [...(map.get(link.itemId) || []), ...picked]);
  }
  return map;
}

/**
 * Runs a full n8n-style Agentic WhatsApp turn:
 * - Loads live menu, catering packages, recent orders & last 10 chat turns
 * - Calls configured free LLM (Groq / Gemini / OpenRouter / Ollama)
 * - Executes verified actions (auto-create real kitchen order, save feedback)
 */
export async function runWhatsAppAiAgent(params: {
  organizationId: string;
  branchId: string;
  phoneNumber: string;
  customerName?: string | null;
  inboundText: string;
  bizName: string;
  menuUrl: string;
  baseUrl: string;
  settings: typeof schema.whatsappSettings.$inferSelect;
  onOrderCreated?: (orderId: string, customerName: string) => Promise<void>;
}): Promise<AgentTurnResult | null> {
  // 1. Fetch live branch menu (only currently available dishes — auto-reflects 86ing!)
  const categories = await db
    .select()
    .from(schema.menuCategories)
    .where(and(eq(schema.menuCategories.branch_id, params.branchId), eq(schema.menuCategories.is_active, true)))
    .orderBy(asc(schema.menuCategories.sort_order));

  const items = await db
    .select()
    .from(schema.menuItems)
    .where(and(eq(schema.menuItems.branch_id, params.branchId), eq(schema.menuItems.is_available, true)))
    .orderBy(asc(schema.menuItems.sort_order));

  const [branchRow] = await db
    .select({ currency: schema.branches.currency })
    .from(schema.branches)
    .where(eq(schema.branches.id, params.branchId))
    .limit(1);
  const currency = branchRow?.currency || "USD";

  const catNameById = new Map(categories.map((c) => [c.id, c.name]));
  const validItemIds = new Set(items.map((i) => i.id));
  const allItemIds = items.map((i) => i.id);

  // Load ALL modifier groups & available modifiers linked to this branch's menu items
  const allItemModLinks = allItemIds.length
    ? await db
        .select({
          itemId: schema.menuItemModifierGroups.item_id,
          groupId: schema.modifierGroups.id,
          groupName: schema.modifierGroups.name,
          isRequired: schema.modifierGroups.is_required,
          minSelections: schema.modifierGroups.min_selections,
          maxSelections: schema.modifierGroups.max_selections,
        })
        .from(schema.menuItemModifierGroups)
        .innerJoin(schema.modifierGroups, eq(schema.menuItemModifierGroups.group_id, schema.modifierGroups.id))
        .where(inArray(schema.menuItemModifierGroups.item_id, allItemIds))
    : [];

  const allGroupIds = [...new Set(allItemModLinks.map((l) => l.groupId))];
  const allMods = allGroupIds.length
    ? await db
        .select()
        .from(schema.modifiers)
        .where(and(inArray(schema.modifiers.group_id, allGroupIds), eq(schema.modifiers.is_available, true)))
        .orderBy(desc(schema.modifiers.is_default), asc(schema.modifiers.sort_order))
    : [];

  const validModIds = new Set(allMods.map((m) => m.id));
  const modsByGroupId = new Map<string, typeof allMods>();
  for (const m of allMods) {
    const arr = modsByGroupId.get(m.group_id) || [];
    arr.push(m);
    modsByGroupId.set(m.group_id, arr);
  }

  const linksByItemId = new Map<string, typeof allItemModLinks>();
  for (const link of allItemModLinks) {
    const arr = linksByItemId.get(link.itemId) || [];
    arr.push(link);
    linksByItemId.set(link.itemId, arr);
  }

  const menuCatalog = items
    .slice(0, 60)
    .map((i) => {
      const prepMin = effectiveDishPrepMin(i.name, i.preparation_time_min);
      const header = `- id:"${i.id}" | ${i.name} (${catNameById.get(i.category_id) || "Menu"}) | ${formatMoney(i.price, currency)} | prep:~${prepMin}m${i.description ? ` — ${i.description.slice(0, 80)}` : ""}`;
      const groups = linksByItemId.get(i.id) || [];
      if (!groups.length) return header;
      const groupLines = groups.map((g) => {
        const gMods = modsByGroupId.get(g.groupId) || [];
        const reqLabel = g.isRequired || g.minSelections >= 1 ? "REQUIRED" : `optional, max ${g.maxSelections || 4}`;
        const modList = gMods
          .map((m) => `${m.name} (id:"${m.id}"${m.price > 0 ? ` +${formatMoney(m.price, currency)}` : ""})`)
          .join(", ");
        return `    * ${g.groupName} [${reqLabel}]: ${modList}`;
      });
      return [header, ...groupLines].join("\n");
    })
    .join("\n");

  const pkgs = await db
    .select()
    .from(schema.cateringPackages)
    .where(and(eq(schema.cateringPackages.branch_id, params.branchId), eq(schema.cateringPackages.is_active, true)))
    .limit(5);

  const cateringText = pkgs.length
    ? pkgs.map((p) => `- ${p.name}: ${formatMoney(p.price_per_guest_cents, currency)}/guest (min ${p.min_guests} guests)`).join("\n")
    : "Custom banquet & catering packages available on request.";

  const zones = await db
    .select()
    .from(schema.deliveryZones)
    .where(and(eq(schema.deliveryZones.branch_id, params.branchId), eq(schema.deliveryZones.is_active, true)))
    .orderBy(asc(schema.deliveryZones.fee_cents));

  const zonesText = zones.length
    ? zones
        .map(
          (z) =>
            `- ${z.name}: ${formatMoney(z.fee_cents, currency)} fee${z.free_delivery_min_cents ? ` (FREE over ${formatMoney(z.free_delivery_min_cents, currency)})` : ""}${z.estimated_extra_min ? ` (+${z.estimated_extra_min}m)` : ""}`,
        )
        .join("\n")
    : "Standard delivery available.";

  const recentOrders = await db
    .select()
    .from(schema.orders)
    .where(eq(schema.orders.branch_id, params.branchId))
    .orderBy(desc(schema.orders.created_at))
    .limit(15);

  const guestOrder = recentOrders.find((o) => o.notes?.includes(params.phoneNumber));
  const orderContext = guestOrder
    ? `Latest order for this guest: ${guestOrder.order_number}, status=${guestOrder.status}, total=${formatMoney(guestOrder.total, currency)}.`
    : "No active order on file for this guest yet.";

  // 2. Load last 20 messages of conversation memory for this guest
  const historyRows = await db
    .select({
      direction: schema.whatsappMessages.direction,
      body: schema.whatsappMessages.body,
    })
    .from(schema.whatsappMessages)
    .where(
      and(
        eq(schema.whatsappMessages.branch_id, params.branchId),
        eq(schema.whatsappMessages.phone_number, params.phoneNumber),
      ),
    )
    .orderBy(desc(schema.whatsappMessages.created_at))
    .limit(20);

  const conversation: Array<{ role: "user" | "assistant"; content: string }> = historyRows
    .reverse()
    .map((r) => ({
      role: r.direction === "inbound" ? ("user" as const) : ("assistant" as const),
      content: r.body,
    }));

  // Ensure the latest inbound text is at the end
  if (!conversation.length || conversation[conversation.length - 1].content !== params.inboundText) {
    conversation.push({ role: "user", content: params.inboundText });
  }

  const systemPrompt = [
    `You are the real-time WhatsApp AI Host & Order Assistant for "${params.bizName}".`,
    params.settings.ai_system_prompt,
    "",
    `Live visual menu link (share when guest asks to browse photos/menu): ${params.menuUrl}`,
    `Guest phone: +${params.phoneNumber}${params.customerName ? `, Guest WhatsApp profile name: ${params.customerName}` : ""}`,
    orderContext,
    "",
    "LIVE AVAILABLE MENU (ONLY quote dishes & prices from this list — never invent items):",
    menuCatalog || "(No dishes currently listed)",
    "",
    "CATERING PACKAGES:",
    cateringText,
    "",
    "DELIVERY ZONES & FEES:",
    zonesText,
    "",
    "STRICT OUTPUT FORMAT — You MUST respond with valid JSON ONLY (no markdown, no extra text):",
    `{`,
    `  "reply": "Short, natural WhatsApp message (use *bold* sparingly, keep it warm and concise)",`,
    `  "action": {`,
    `    "type": "none" | "create_order" | "save_feedback" | "handoff_human",`,
    `    "handoffReason": "Short reason why a human staff member should take over (only when type is handoff_human)",`,
    `    "customerName": "Guest name (required when type is create_order)",`,
    `    "orderType": "takeout" | "delivery",`,
    `    "deliveryAddress": "Address string or null",`,
    `    "notes": "Spice/kitchen notes or null",`,
    `    "items": [{ "menuItemId": "EXACT UUID from LIVE AVAILABLE MENU", "quantity": 1, "modifierIds": ["EXACT modifier UUIDs chosen by guest"], "notes": "Optional dish kitchen note (e.g. No onions)" }],`,
    `    "rating": 5,`,
    `    "comment": "Feedback comment if type is save_feedback"`,
    `  }`,
    `}`,
    "",
    "RULES FOR ACTIONS:",
    "- ALWAYS check the dish's modifier groups in LIVE AVAILABLE MENU before confirming an order!",
    "- If a dish has a [REQUIRED] option (like Spice Level: Mild/Medium/Spicy/Desi Hot), you MUST ask the guest to choose it BEFORE setting action.type = 'create_order'.",
    "- Also briefly mention the dish's [optional] Add-ons (with prices, e.g. Extra Mint Raita +$1.99, Extra Garlic Naan +$3.99) and ask if they have any kitchen notes (like no onions / on the side) in the same concise question so it feels like a real waiter upselling naturally!",
    "- Use action.type = 'create_order' ONLY after the guest has answered your required option(s), quantity, and pickup ('takeout') vs 'delivery' (plus delivery address if delivery).",
    "- When a guest asks how long an order will take, calculate using the longest dish prep time (dishes cook in parallel, e.g., Dum Biryani ~5m from the deg vs fresh BBQ/Seekh Kabab ~20m) and add ~15-25 min for delivery transit.",
    "- Put every modifier UUID the guest selected into items[].modifierIds. Never invent a menuItemId or modifierId — ONLY use exact UUIDs from LIVE AVAILABLE MENU above.",
    "- If the guest shares a meal review/rating (e.g. '5 stars amazing biryani'), set action.type = 'save_feedback' with rating 1..5 and comment.",
    "- HUMAN HANDOFF RULE: If the guest asks for a human/manager/owner, has a complaint or refund issue, wants custom catering negotiation, OR sends an unclear/unusual request you genuinely cannot understand or fulfill from the menu, set action.type = 'handoff_human' with a concise handoffReason, and reply politely that you are alerting our team right away to jump into this chat.",
    "- Otherwise set action.type = 'none'.",
  ].join("\n");

  try {
    const raw = await callFreeLlm({
      provider: params.settings.ai_provider,
      model: params.settings.ai_model,
      apiKey: params.settings.ai_api_key,
      systemPrompt,
      messages: conversation,
    });

    const parsed = safeParseJson(raw);
    if (!parsed || !parsed.reply) {
      logger.warn("WhatsApp AI returned unparseable JSON", { raw: raw.slice(0, 200) });
      return null;
    }

    let finalReply = parsed.reply.trim();
    const result: AgentTurnResult = { reply: finalReply };
    const action = parsed.action;

    // Execute real auto-order creation straight into RestAI Kitchen Pass!
    if (action?.type === "create_order" && Array.isArray(action.items) && action.items.length > 0) {
      const validLines = action.items
        .filter((l) => l && validItemIds.has(l.menuItemId) && Number(l.quantity) >= 1)
        .map((l) => ({
          menuItemId: l.menuItemId,
          quantity: Math.min(30, Math.floor(Number(l.quantity))),
          modifierIds: Array.isArray(l.modifierIds)
            ? [...new Set(l.modifierIds.filter((mid) => validModIds.has(mid)))]
            : [],
          notes: l.notes,
        }));

      if (validLines.length > 0) {
        try {
          const defaultMods = await resolveRequiredDefaultModifiers(validLines.map((l) => l.menuItemId));
          const orderType = action.orderType === "delivery" ? "delivery" : "takeout";
          const custName = (action.customerName || params.customerName || "WhatsApp Guest").trim();
          const noteParts = [
            `[WhatsApp AI: +${params.phoneNumber}]`,
            orderType === "delivery" && action.deliveryAddress ? `Address: ${action.deliveryAddress}` : null,
            action.notes || null,
          ].filter(Boolean);

          const { order: created } = await createOrder({
            organizationId: params.organizationId,
            branchId: params.branchId,
            type: orderType,
            customerName: custName,
            notes: noteParts.join(" · "),
            items: validLines.map((l) => {
              // Keep all guest-selected modifiers; fill any still-missing required group with default
              const chosenSet = new Set(l.modifierIds);
              const chosenGroupIds = new Set(
                allMods.filter((m) => chosenSet.has(m.id)).map((m) => m.group_id),
              );
              const fallbackNeeded = (defaultMods.get(l.menuItemId) || []).filter((dm) => {
                const modObj = allMods.find((m) => m.id === dm.modifierId);
                return modObj ? !chosenGroupIds.has(modObj.group_id) : false;
              });
              return {
                menuItemId: l.menuItemId,
                quantity: l.quantity,
                notes: l.notes,
                modifiers: [
                  ...l.modifierIds.map((modifierId) => ({ modifierId })),
                  ...fallbackNeeded,
                ],
              };
            }),
          });

          result.createdOrder = {
            id: created.id,
            orderNumber: created.order_number,
            totalCents: created.total,
          };

          if (params.onOrderCreated) {
            await params.onOrderCreated(created.id, custName);
          }

          const itemById = new Map(items.map((it) => [it.id, it]));
          const eta = calculateOrderEta(
            validLines.map((l) => {
              const m = itemById.get(l.menuItemId);
              return {
                name: m?.name || "Dish",
                preparationTimeMin: m?.preparation_time_min,
                quantity: l.quantity,
              };
            }),
            orderType,
            created.created_at,
          );

          finalReply = [
            finalReply,
            "",
            `✅ *Confirmed Order #${created.order_number}*`,
            `Type: ${orderType === "delivery" ? "Delivery" : "Pickup / Takeout"} · Total: *${formatMoney(created.total, currency)}*`,
            `⏱️ Est. ${orderType === "delivery" ? "Delivery" : "Ready"}: *${eta.summaryText}*`,
            `🔥 Sent straight to our kitchen pass!`,
            `📍 Track live: ${params.baseUrl}/track/${created.id}`,
            `⭐ Feedback link: ${params.baseUrl}/feedback/${created.id}`,
          ].join("\n");
          result.reply = finalReply;
        } catch (orderErr: any) {
          logger.warn("WhatsApp AI auto-order failed", {
            error: orderErr instanceof OrderValidationError ? orderErr.message : orderErr?.message,
          });
        }
      }
    }

    // Execute real feedback capture!
    if (action?.type === "save_feedback" && action.rating && action.rating >= 1 && action.rating <= 5) {
      const rating = Math.round(action.rating);
      await db.insert(schema.customerFeedback).values({
        organization_id: params.organizationId,
        branch_id: params.branchId,
        order_id: guestOrder?.id ?? null,
        channel: "whatsapp",
        customer_name: params.customerName || null,
        customer_phone: params.phoneNumber,
        rating,
        comment: action.comment || params.inboundText,
        source: "whatsapp_reply",
      });
      if (guestOrder) {
        await db
          .update(schema.feedbackRequests)
          .set({ status: "completed" })
          .where(eq(schema.feedbackRequests.order_id, guestOrder.id));
      }
      result.savedFeedback = { rating };
    }

    // Escalate to human staff & trigger live browser notification!
    if (action?.type === "handoff_human") {
      result.handoffRequested = {
        reason: (action.handoffReason || "AI requested human assistance").slice(0, 200),
      };
    }

    return result;
  } catch (err: any) {
    logger.warn("WhatsApp AI agent call failed, falling back to menu bot", {
      provider: params.settings.ai_provider,
      error: err?.message,
    });
    return null;
  }
}
