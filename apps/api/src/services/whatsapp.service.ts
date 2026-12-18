import path from "node:path";
import fs from "node:fs/promises";
import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  useMultiFileAuthState,
  type WAMessageKey,
  type WASocket,
} from "@whiskeysockets/baileys";
import QRCode from "qrcode";
import pino from "pino";
import { and, desc, eq, lte, asc, sql } from "drizzle-orm";
import { db, schema } from "@restai/db";
import { formatMoney } from "@restai/config";
import { logger } from "../lib/logger.js";
import { runWhatsAppAiAgent, transcribeWhatsAppAudio } from "./whatsapp-ai.service.js";

const AUTH_ROOT = path.resolve(process.cwd(), ".whatsapp-auth");
const silentLogger = pino({ level: "silent" });

export interface LiveSessionState {
  socket: WASocket | null;
  status: "disconnected" | "qr_ready" | "connected";
  qrDataUrl: string | null;
  qrRaw: string | null;
  phoneNumber: string | null;
  lastError: string | null;
  organizationId: string;
}

const sessions = new Map<string, LiveSessionState>();
// Serialize outbound sends per branch so we never burst/bulk-blast WhatsApp
const sendChains = new Map<string, Promise<unknown>>();
// Track recent bot-sent message IDs so we never loop on our own echoes
const sentMessageIds = new Set<string>();

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function randomBetween(minMs: number, maxMs: number) {
  return Math.floor(minMs + Math.random() * (maxMs - minMs));
}

export function normalizePhone(raw: string): string {
  const digits = raw
    .replace(/@s\.whatsapp\.net$/i, "")
    .replace(/@lid$/i, "")
    .replace(/:\d+$/, "")
    .replace(/[^\d]/g, "");

  // Normalize common Pakistani local mobile format (03XXXXXXXXX -> 923XXXXXXXXX)
  if (digits.length === 11 && digits.startsWith("03")) {
    return `92${digits.slice(1)}`;
  }
  return digits;
}

function resolveTargetJid(phoneOrJid: string): string {
  if (phoneOrJid.includes("@")) return phoneOrJid;
  return `${normalizePhone(phoneOrJid)}@s.whatsapp.net`;
}

function unwrapMessage(message: any): any {
  if (!message) return null;
  return (
    message.ephemeralMessage?.message ||
    message.viewOnceMessage?.message ||
    message.viewOnceMessageV2?.message ||
    message.documentWithCaptionMessage?.message ||
    message.editedMessage?.message ||
    message
  );
}

/**
 * Unwrap Baileys v7 nested message wrappers (ephemeral / viewOnce / edited) and extract text.
 */
function extractMessageText(message: any): string {
  const inner = unwrapMessage(message);
  if (!inner) return "";

  return (
    inner.conversation ||
    inner.extendedTextMessage?.text ||
    inner.buttonsResponseMessage?.selectedDisplayText ||
    inner.listResponseMessage?.title ||
    inner.templateButtonReplyMessage?.selectedDisplayText ||
    inner.imageMessage?.caption ||
    ""
  ).trim();
}

export async function upsertConversation(params: {
  organizationId: string;
  branchId: string;
  phoneNumber: string;
  remoteJid?: string | null;
  customerName?: string | null;
  direction: "inbound" | "outbound";
  preview: string;
  mode?: "ai" | "human";
  needsHumanAttention?: boolean;
  handoffReason?: string | null;
}) {
  const now = new Date();
  const [existing] = await db
    .select()
    .from(schema.whatsappConversations)
    .where(
      and(
        eq(schema.whatsappConversations.branch_id, params.branchId),
        eq(schema.whatsappConversations.phone_number, params.phoneNumber),
      ),
    )
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(schema.whatsappConversations)
      .set({
        ...(params.remoteJid ? { remote_jid: params.remoteJid } : {}),
        ...(params.customerName ? { customer_name: params.customerName } : {}),
        ...(params.mode ? { mode: params.mode } : {}),
        ...(params.needsHumanAttention !== undefined
          ? { needs_human_attention: params.needsHumanAttention }
          : {}),
        ...(params.handoffReason !== undefined ? { handoff_reason: params.handoffReason } : {}),
        unread_count:
          params.direction === "inbound" ? (existing.unread_count || 0) + 1 : existing.unread_count,
        last_message_preview: params.preview.slice(0, 180),
        last_message_direction: params.direction,
        last_message_at: now,
        updated_at: now,
      })
      .where(eq(schema.whatsappConversations.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(schema.whatsappConversations)
    .values({
      organization_id: params.organizationId,
      branch_id: params.branchId,
      phone_number: params.phoneNumber,
      remote_jid: params.remoteJid ?? null,
      customer_name: params.customerName ?? null,
      mode: params.mode ?? "ai",
      needs_human_attention: params.needsHumanAttention ?? false,
      handoff_reason: params.handoffReason ?? null,
      unread_count: params.direction === "inbound" ? 1 : 0,
      last_message_preview: params.preview.slice(0, 180),
      last_message_direction: params.direction,
      last_message_at: now,
    })
    .returning();
  return created;
}

export async function setConversationMode(params: {
  branchId: string;
  phoneNumber: string;
  mode: "ai" | "human";
  needsHumanAttention?: boolean;
  handoffReason?: string | null;
  resetUnread?: boolean;
}) {
  const digits = normalizePhone(params.phoneNumber);
  const [updated] = await db
    .update(schema.whatsappConversations)
    .set({
      mode: params.mode,
      ...(params.needsHumanAttention !== undefined
        ? { needs_human_attention: params.needsHumanAttention }
        : params.mode === "ai"
          ? { needs_human_attention: false, handoff_reason: null }
          : {}),
      ...(params.handoffReason !== undefined ? { handoff_reason: params.handoffReason } : {}),
      ...(params.resetUnread ? { unread_count: 0 } : {}),
      updated_at: new Date(),
    })
    .where(
      and(
        eq(schema.whatsappConversations.branch_id, params.branchId),
        eq(schema.whatsappConversations.phone_number, digits),
      ),
    )
    .returning();
  return updated ?? null;
}

export async function getOrCreateWhatsAppSettings(
  organizationId: string,
  branchId: string,
) {
  const [existing] = await db
    .select()
    .from(schema.whatsappSettings)
    .where(eq(schema.whatsappSettings.branch_id, branchId))
    .limit(1);

  if (existing) return existing;

  const [branch] = await db
    .select({ name: schema.branches.name })
    .from(schema.branches)
    .where(eq(schema.branches.id, branchId))
    .limit(1);

  const [created] = await db
    .insert(schema.whatsappSettings)
    .values({
      organization_id: organizationId,
      branch_id: branchId,
      business_name: branch?.name || "RestAI Kitchen",
      menu_base_url: process.env.WEB_APP_URL || "http://localhost:4000",
    })
    .returning();

  return created;
}

export function getLiveSession(branchId: string): LiveSessionState {
  return (
    sessions.get(branchId) || {
      socket: null,
      status: "disconnected",
      qrDataUrl: null,
      qrRaw: null,
      phoneNumber: null,
      lastError: null,
      organizationId: "",
    }
  );
}

async function logMessage(params: {
  organizationId: string;
  branchId: string;
  phoneNumber: string;
  customerName?: string | null;
  direction: "inbound" | "outbound";
  messageType: string;
  body: string;
  orderId?: string | null;
  status?: string;
}) {
  try {
    await db.insert(schema.whatsappMessages).values({
      organization_id: params.organizationId,
      branch_id: params.branchId,
      phone_number: normalizePhone(params.phoneNumber),
      customer_name: params.customerName ?? null,
      direction: params.direction,
      message_type: params.messageType,
      body: params.body,
      order_id: params.orderId ?? null,
      status: params.status || (params.direction === "inbound" ? "received" : "sent"),
    });
  } catch (err) {
    logger.warn("Failed to persist WhatsApp message log", { err });
  }
}

/**
 * Human-paced WhatsApp sender:
 * - Queued sequentially per branch (no bulk bursts)
 * - Marks inbound message read naturally (if msgKey provided)
 * - Shows "typing..." (`composing`) for a realistic length-based duration with jitter
 * - Clears presence (`paused`) and sends to the exact target JID (@s.whatsapp.net OR @lid)
 */
export async function sendWhatsAppMessage(params: {
  organizationId: string;
  branchId: string;
  phoneNumber: string;
  replyJid?: string | null;
  inboundMsgKey?: WAMessageKey | null;
  body: string;
  messageType?: string;
  orderId?: string | null;
  customerName?: string | null;
  simulateHumanTyping?: boolean;
}): Promise<{ delivered: boolean; reason?: string }> {
  const digits = normalizePhone(params.phoneNumber);
  const targetJid = params.replyJid || resolveTargetJid(params.phoneNumber);
  if (!digits || digits.length < 5) {
    return { delivered: false, reason: "Invalid phone/JID" };
  }

  const live = sessions.get(params.branchId);
  if (!live?.socket || live.status !== "connected") {
    await logMessage({
      organizationId: params.organizationId,
      branchId: params.branchId,
      phoneNumber: digits,
      customerName: params.customerName,
      direction: "outbound",
      messageType: params.messageType || "text",
      body: params.body,
      orderId: params.orderId,
      status: "queued",
    });
    await upsertConversation({
      organizationId: params.organizationId,
      branchId: params.branchId,
      phoneNumber: digits,
      remoteJid: params.replyJid,
      customerName: params.customerName,
      direction: "outbound",
      preview: params.body,
    });
    return { delivered: false, reason: "WhatsApp is not connected (message logged as queued)" };
  }

  const runSend = async (): Promise<{ delivered: boolean; reason?: string }> => {
    const sock = sessions.get(params.branchId)?.socket;
    if (!sock) return { delivered: false, reason: "Socket closed" };

    try {
      const useTyping = params.simulateHumanTyping !== false;

      if (useTyping) {
        // 1. Brief natural reading delay + blue-tick read receipt
        if (params.inboundMsgKey) {
          await sleep(randomBetween(450, 900));
          await sock.readMessages([params.inboundMsgKey]).catch(() => {});
        }
        // 2. Show "typing..." presence for realistic duration (1.4s - 3.2s)
        await sock.presenceSubscribe(targetJid).catch(() => {});
        await sock.sendPresenceUpdate("composing", targetJid).catch(() => {});
        const typingMs = Math.min(3200, Math.max(1400, params.body.length * 10)) + randomBetween(150, 550);
        await sleep(typingMs);
        await sock.sendPresenceUpdate("paused", targetJid).catch(() => {});
      }

      const sent = await sock.sendMessage(targetJid, { text: params.body });
      if (sent?.key?.id) {
        sentMessageIds.add(sent.key.id);
        if (sentMessageIds.size > 500) {
          const first = sentMessageIds.values().next().value;
          if (first) sentMessageIds.delete(first);
        }
      }

      // Anti-ban randomized pacing cooldown (2.0s - 4.2s) between sequential outbound messages
      await sleep(randomBetween(2000, 4200));

      await logMessage({
        organizationId: params.organizationId,
        branchId: params.branchId,
        phoneNumber: digits,
        customerName: params.customerName,
        direction: "outbound",
        messageType: params.messageType || "text",
        body: params.body,
        orderId: params.orderId,
        status: "sent",
      });
      await upsertConversation({
        organizationId: params.organizationId,
        branchId: params.branchId,
        phoneNumber: digits,
        remoteJid: params.replyJid,
        customerName: params.customerName,
        direction: "outbound",
        preview: params.body,
      });
      return { delivered: true };
    } catch (err: any) {
      logger.warn("WhatsApp sendMessage failed", { targetJid, error: err?.message });
      await logMessage({
        organizationId: params.organizationId,
        branchId: params.branchId,
        phoneNumber: digits,
        customerName: params.customerName,
        direction: "outbound",
        messageType: params.messageType || "text",
        body: params.body,
        orderId: params.orderId,
        status: "failed",
      });
      return { delivered: false, reason: err?.message || "Send failed" };
    }
  };

  // Chain sends sequentially per branch so messages never fire in parallel bursts
  const prev = sendChains.get(params.branchId) || Promise.resolve();
  const next = prev.then(runSend, runSend);
  sendChains.set(params.branchId, next);
  return next;
}

/**
 * Automated 4-option WhatsApp business bot + warm chef-special pitching + inline feedback capture.
 */
export async function handleInboundWhatsAppText(params: {
  organizationId: string;
  branchId: string;
  phoneNumber: string;
  replyJid?: string | null;
  inboundMsgKey?: WAMessageKey | null;
  customerName?: string | null;
  text: string;
  messageType?: string;
  simulateHumanTyping?: boolean;
}): Promise<string | null> {
  const digits = normalizePhone(params.phoneNumber);
  const rawText = params.text.trim();
  if (!rawText) return null;

  await logMessage({
    organizationId: params.organizationId,
    branchId: params.branchId,
    phoneNumber: digits,
    customerName: params.customerName,
    direction: "inbound",
    messageType: params.messageType || "text",
    body: rawText,
    status: "received",
  });

  const conv = await upsertConversation({
    organizationId: params.organizationId,
    branchId: params.branchId,
    phoneNumber: digits,
    remoteJid: params.replyJid,
    customerName: params.customerName,
    direction: "inbound",
    preview: rawText,
  });

  // If staff took over this customer manually (Manual Mode), pause AI/bot replies and alert staff!
  if (conv?.mode === "human") {
    await db
      .update(schema.whatsappConversations)
      .set({ needs_human_attention: true, updated_at: new Date() })
      .where(eq(schema.whatsappConversations.id, conv.id));
    return null;
  }

  const settings = await getOrCreateWhatsAppSettings(params.organizationId, params.branchId);
  if (!settings.is_enabled || !settings.auto_reply_enabled) return null;

  const [branch] = await db
    .select()
    .from(schema.branches)
    .where(eq(schema.branches.id, params.branchId))
    .limit(1);

  const bizName = settings.business_name || branch?.name || "RestAI Kitchen";
  const baseUrl = (settings.menu_base_url || "http://localhost:4000").replace(/\/+$/, "");
  const branchSlug = branch?.slug || params.branchId;
  const menuUrl = `${baseUrl}/order/${branchSlug}?wa=${digits}`;
  const greetingName = params.customerName ? ` ${params.customerName.split(" ")[0]}` : "";

  // 1. Check if replying to a 30-min feedback request with "1".."5"
  const ratingMatch = rawText.match(/^([1-5])(?:\s*[-:.,]?\s*(.*))?$/);
  if (ratingMatch) {
    const [pendingReq] = await db
      .select()
      .from(schema.feedbackRequests)
      .where(
        and(
          eq(schema.feedbackRequests.branch_id, params.branchId),
          eq(schema.feedbackRequests.customer_phone, digits),
          eq(schema.feedbackRequests.status, "sent"),
        ),
      )
      .orderBy(desc(schema.feedbackRequests.sent_at))
      .limit(1);

    if (pendingReq) {
      const rating = Number(ratingMatch[1]);
      const comment = (ratingMatch[2] || "").trim() || null;

      await db.insert(schema.customerFeedback).values({
        organization_id: params.organizationId,
        branch_id: params.branchId,
        order_id: pendingReq.order_id,
        channel: pendingReq.channel || "whatsapp",
        customer_name: params.customerName || pendingReq.customer_name || null,
        customer_phone: digits,
        rating,
        comment,
        source: "whatsapp_reply",
      });

      await db
        .update(schema.feedbackRequests)
        .set({ status: "completed" })
        .where(eq(schema.feedbackRequests.id, pendingReq.id));

      const stars = "★".repeat(rating) + "☆".repeat(5 - rating);
      const reply = `Thank you${greetingName} for rating *${bizName}* ${stars} (${rating}/5)! We truly appreciate your feedback and look forward to serving you again soon.`;
      await sendWhatsAppMessage({
        organizationId: params.organizationId,
        branchId: params.branchId,
        phoneNumber: digits,
        replyJid: params.replyJid,
        inboundMsgKey: params.inboundMsgKey,
        customerName: params.customerName,
        body: reply,
        messageType: "feedback_reply",
        orderId: pendingReq.order_id,
        simulateHumanTyping: params.simulateHumanTyping,
      });
      return reply;
    }
  }

  const lower = rawText.toLowerCase();

  // 2. If AI Agent mode is enabled (Groq / Gemini / OpenRouter / Ollama free LLM),
  // run the natural multi-turn AI Waiter with real auto-order & feedback execution!
  if (settings.ai_enabled) {
    const aiTurn = await runWhatsAppAiAgent({
      organizationId: params.organizationId,
      branchId: params.branchId,
      phoneNumber: digits,
      customerName: params.customerName,
      inboundText: rawText,
      bizName,
      menuUrl,
      baseUrl,
      settings,
      onOrderCreated: async (orderId, custName) => {
        await scheduleOrderFeedback({
          organizationId: params.organizationId,
          branchId: params.branchId,
          orderId,
          customerPhone: digits,
          customerName: custName,
          channel: "whatsapp",
        });
      },
    });

    if (aiTurn?.reply) {
      if (aiTurn.handoffRequested) {
        await setConversationMode({
          branchId: params.branchId,
          phoneNumber: digits,
          mode: "human",
          needsHumanAttention: true,
          handoffReason: aiTurn.handoffRequested.reason,
        });
      }

      await sendWhatsAppMessage({
        organizationId: params.organizationId,
        branchId: params.branchId,
        phoneNumber: digits,
        replyJid: params.replyJid,
        inboundMsgKey: params.inboundMsgKey,
        customerName: params.customerName,
        body: aiTurn.reply,
        messageType: aiTurn.handoffRequested
          ? "handoff_alert"
          : aiTurn.createdOrder
            ? "order_confirmation"
            : aiTurn.savedFeedback
              ? "feedback_reply"
              : "ai_reply",
        orderId: aiTurn.createdOrder?.id ?? null,
        simulateHumanTyping: params.simulateHumanTyping,
      });
      return aiTurn.reply;
    }
  }

  let replyText = "";
  let msgType = "text";

  // Native WhatsApp Catalog Hierarchy (works 100% inside WhatsApp for social-package users with no web data!)
  const catPickMatch = lower.match(/^c(\d+)$/);
  if (catPickMatch) {
    const idx = parseInt(catPickMatch[1], 10) - 1;
    const categories = await db
      .select()
      .from(schema.menuCategories)
      .where(and(eq(schema.menuCategories.branch_id, params.branchId), eq(schema.menuCategories.is_active, true)))
      .orderBy(asc(schema.menuCategories.sort_order));

    const chosenCat = categories[idx];
    if (chosenCat) {
      const catItems = await db
        .select()
        .from(schema.menuItems)
        .where(
          and(
            eq(schema.menuItems.branch_id, params.branchId),
            eq(schema.menuItems.category_id, chosenCat.id),
            eq(schema.menuItems.is_available, true),
          ),
        )
        .orderBy(asc(schema.menuItems.sort_order));

      const dishLines = catItems.length
        ? catItems.map(
            (it, i) =>
              `• *${i + 1}. ${it.name}* — *${formatMoney(it.price, branch?.currency)}*${it.preparation_time_min ? ` (~${it.preparation_time_min}m)` : ""}${it.description ? `\n   _${it.description.slice(0, 75)}_` : ""}`,
          )
        : ["_(No items available in this category right now)_"];

      replyText = [
        `🍽️ *${bizName} — ${chosenCat.name}*`,
        "",
        ...dishLines,
        "",
        `🛒 *How to order right here (no internet needed):*`,
        `Just reply with the dish name, quantity & pickup/delivery (e.g. *"2 Chicken Dum Biryani spicy delivery"*).`,
        `↩️ Reply *1* to see all categories again.`,
      ].join("\n");
      msgType = "catalog_category";
    }
  } else if (lower === "1" || lower.includes("menu") || lower.includes("catalog") || lower.includes("order") || lower.includes("food")) {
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

    const catLines = categories.map((cat, idx) => {
      const count = items.filter((it) => it.category_id === cat.id).length;
      return `• Reply *C${idx + 1}* — *${cat.name}* (${count} ${count === 1 ? "dish" : "dishes"})`;
    });

    replyText = [
      `🏪 *${bizName} — WhatsApp Business Catalog*`,
      branch?.address ? `📍 ${branch.address}` : null,
      "",
      `📂 *Browse Right Here on WhatsApp (Works on Social Packages):*`,
      ...(catLines.length ? catLines : ["• Reply with any dish you're craving!"]),
      "",
      `📱 *Or open our Visual Customer App (full internet):*`,
      `👉 ${menuUrl}`,
      "",
      "Reply *C1*, *C2*... to open a category, or type your order directly!",
    ]
      .filter((l) => l !== null)
      .join("\n");
    msgType = "menu_link";
  } else if (lower === "2" || lower.includes("catering") || lower.includes("event") || lower.includes("banquet")) {
    const pkgs = await db
      .select()
      .from(schema.cateringPackages)
      .where(and(eq(schema.cateringPackages.branch_id, params.branchId), eq(schema.cateringPackages.is_active, true)))
      .limit(4);

    const pkgLines = pkgs.length
      ? pkgs.map((p) => `• *${p.name}* — ${formatMoney(p.price_per_guest_cents, branch?.currency)}/guest (min ${p.min_guests} guests)`).join("\n")
      : "• Custom full-service banquet, live BBQ & catering packages available.";

    replyText = [
      `🎉 *${bizName} — Events & Catering*`,
      "",
      "Planning a wedding, corporate lunch, or family dinner? We handle live stations, full setup & dedicated crew:",
      pkgLines,
      "",
      "Just reply with your *Event Date*, *Guest Count*, and *Venue* — our coordinator will prepare a custom quote right here.",
    ].join("\n");
  } else if (lower === "3" || lower.includes("track") || lower.includes("status")) {
    const recentOrders = await db
      .select()
      .from(schema.orders)
      .where(eq(schema.orders.branch_id, params.branchId))
      .orderBy(desc(schema.orders.created_at))
      .limit(20);

    const match = recentOrders.find(
      (o) =>
        (o.notes && o.notes.includes(digits)) ||
        (o.customer_name && params.customerName && o.customer_name.toLowerCase() === params.customerName.toLowerCase()),
    );

    if (match) {
      replyText = [
        `📦 *Order ${match.order_number}*`,
        `Status: *${match.status.toUpperCase()}*`,
        `Total: *${formatMoney(match.total, branch?.currency)}*`,
        "",
        `Want to add a drink or dessert? ${menuUrl}`,
      ].join("\n");
    } else {
      replyText = [
        `📦 I couldn't find an active order under this number yet.`,
        "",
        `Hungry now? Browse our live menu cards and fire an order straight to our kitchen:`,
        `👉 ${menuUrl}`,
      ].join("\n");
    }
  } else if (lower === "4" || lower.includes("staff") || lower.includes("human") || lower.includes("help")) {
    await setConversationMode({
      branchId: params.branchId,
      phoneNumber: digits,
      mode: "human",
      needsHumanAttention: true,
      handoffReason: "Customer requested to talk to staff",
    });
    replyText = `💬 No problem${greetingName}! I've alerted our team at *${bizName}* — someone will reply to you right here shortly.`;
    msgType = "handoff_alert";
  } else {
    // Warm hospitality greeting + live chef specials pitch + 4 clear options
    const specials = await db
      .select({ name: schema.menuItems.name, price: schema.menuItems.price })
      .from(schema.menuItems)
      .where(and(eq(schema.menuItems.branch_id, params.branchId), eq(schema.menuItems.is_available, true)))
      .orderBy(asc(schema.menuItems.sort_order))
      .limit(2);

    const pitchLine = specials.length
      ? `🔥 *Fresh from the kitchen today:* ${specials.map((s) => `${s.name} (${formatMoney(s.price, branch?.currency)})`).join(" · ")}`
      : "";

    replyText = [
      `👋 Assalam-o-Alaikum / Welcome${greetingName} to *${bizName}*!`,
      ...(pitchLine ? ["", pitchLine] : []),
      "",
      settings.welcome_message,
      "",
      `📲 *Order directly from our live menu cards:* ${menuUrl}`,
      "Just reply *1*, *2*, *3*, or *4* — how can we serve you today?",
    ].join("\n");
  }

  await sendWhatsAppMessage({
    organizationId: params.organizationId,
    branchId: params.branchId,
    phoneNumber: digits,
    replyJid: params.replyJid,
    inboundMsgKey: params.inboundMsgKey,
    customerName: params.customerName,
    body: replyText,
    messageType: msgType,
    simulateHumanTyping: params.simulateHumanTyping,
  });

  return replyText;
}

export async function connectBranchWhatsApp(
  organizationId: string,
  branchId: string,
): Promise<LiveSessionState> {
  const existing = sessions.get(branchId);
  if (existing && (existing.status === "connected" || existing.status === "qr_ready")) {
    return existing;
  }

  await getOrCreateWhatsAppSettings(organizationId, branchId);

  const authDir = path.join(AUTH_ROOT, branchId);
  await fs.mkdir(authDir, { recursive: true });

  const stateObj: LiveSessionState = {
    socket: null,
    status: "disconnected",
    qrDataUrl: null,
    qrRaw: null,
    phoneNumber: null,
    lastError: null,
    organizationId,
  };
  sessions.set(branchId, stateObj);

  const { state, saveCreds } = await useMultiFileAuthState(authDir);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({
    version: [2, 3000, 1015901307] as [number, number, number],
  }));

  const sock = makeWASocket({
    version,
    auth: state,
    logger: silentLogger,
    printQRInTerminal: false,
    browser: ["RestAI", "Chrome", "1.0.0"],
    syncFullHistory: false,
  });

  stateObj.socket = sock;

  sock.ev.on("creds.update", saveCreds);

  sock.ev.on("connection.update", async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      stateObj.qrRaw = qr;
      stateObj.status = "qr_ready";
      stateObj.lastError = null;
      try {
        stateObj.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
      } catch (e: any) {
        stateObj.lastError = e?.message || "Failed to encode QR";
      }
      await db
        .update(schema.whatsappSettings)
        .set({ connection_status: "qr_ready", updated_at: new Date() })
        .where(eq(schema.whatsappSettings.branch_id, branchId));
    }

    if (connection === "open") {
      const myPhone = normalizePhone(sock.user?.id?.split(":")[0] || "");
      stateObj.status = "connected";
      stateObj.qrDataUrl = null;
      stateObj.qrRaw = null;
      stateObj.phoneNumber = myPhone || null;
      stateObj.lastError = null;
      await db
        .update(schema.whatsappSettings)
        .set({
          connection_status: "connected",
          phone_number: myPhone || null,
          last_connected_at: new Date(),
          updated_at: new Date(),
        })
        .where(eq(schema.whatsappSettings.branch_id, branchId));
      logger.info("WhatsApp connected for branch", { branchId, phone: myPhone });
    }

    if (connection === "close") {
      const code = (lastDisconnect?.error as any)?.output?.statusCode;
      const shouldReconnect = code !== DisconnectReason.loggedOut;
      stateObj.status = "disconnected";
      stateObj.qrDataUrl = null;
      stateObj.socket = null;
      await db
        .update(schema.whatsappSettings)
        .set({ connection_status: "disconnected", updated_at: new Date() })
        .where(eq(schema.whatsappSettings.branch_id, branchId));

      if (!shouldReconnect) {
        await fs.rm(authDir, { recursive: true, force: true }).catch(() => {});
        sessions.delete(branchId);
      } else {
        // Auto-reconnect on transient network drops
        setTimeout(() => {
          connectBranchWhatsApp(organizationId, branchId).catch(() => {});
        }, 3000);
      }
    }
  });

  sock.ev.on("messages.upsert", async ({ messages, type }) => {
    if (type !== "notify") return;
    for (const msg of messages) {
      if (!msg.message) continue;
      if (msg.key.id && sentMessageIds.has(msg.key.id)) continue;

      const remoteJid = msg.key.remoteJid || "";
      if (!remoteJid || remoteJid.endsWith("@g.us") || remoteJid === "status@broadcast") continue;

      // Skip outbound messages sent by the restaurant staff, UNLESS it's a self-chat test ("Message Yourself")
      const myPhone = normalizePhone(sock.user?.id || "");
      const remotePhone = normalizePhone((msg.key as any).remoteJidAlt || remoteJid);
      const isSelfChat = Boolean(myPhone && remotePhone && myPhone === remotePhone);
      if (msg.key.fromMe && !isSelfChat) continue;

      const innerMsg = unwrapMessage(msg.message);
      let text = extractMessageText(msg.message);
      let msgType = "text";

      // Support WhatsApp Voice Notes (audioMessage) -> auto-transcribe via free Groq Whisper / Gemini!
      if (!text && innerMsg?.audioMessage) {
        try {
          const settings = await getOrCreateWhatsAppSettings(organizationId, branchId);
          const audioBuf = (await downloadMediaMessage(msg, "buffer", {})) as Buffer;
          const transcript = await transcribeWhatsAppAudio({
            buffer: audioBuf,
            mimeType: innerMsg.audioMessage.mimetype || "audio/ogg",
            provider: settings.ai_provider,
            apiKey: settings.ai_api_key,
          });
          if (transcript) {
            text = `🎤 [Voice Note]: ${transcript}`;
            msgType = "voice_note";
          } else {
            // No STT key configured -> log voice note & immediately alert human staff!
            const digits = normalizePhone(remotePhone || remoteJid);
            const fallbackBody = "🎤 [Voice Note received — needs staff review]";
            await logMessage({
              organizationId,
              branchId,
              phoneNumber: digits,
              customerName: msg.pushName || null,
              direction: "inbound",
              messageType: "voice_note",
              body: fallbackBody,
              status: "received",
            });
            await upsertConversation({
              organizationId,
              branchId,
              phoneNumber: digits,
              remoteJid,
              customerName: msg.pushName || null,
              direction: "inbound",
              preview: fallbackBody,
              mode: "human",
              needsHumanAttention: true,
              handoffReason: "Customer sent a voice note (add Groq or Gemini key for auto-transcription)",
            });
            continue;
          }
        } catch (audioErr: any) {
          logger.warn("Failed to download/transcribe WhatsApp voice note", { error: audioErr?.message });
          continue;
        }
      }

      if (!text) continue;

      logger.info("WhatsApp inbound message", {
        branchId,
        remoteJid,
        remotePhone,
        isSelfChat,
        msgType,
        preview: text.slice(0, 60),
      });

      await handleInboundWhatsAppText({
        organizationId,
        branchId,
        phoneNumber: remotePhone || remoteJid,
        replyJid: remoteJid,
        inboundMsgKey: msg.key,
        customerName: msg.pushName || null,
        text,
        messageType: msgType,
        simulateHumanTyping: true,
      });
    }
  });

  return stateObj;
}

/**
 * Re-attach any branch that already has saved Baileys credentials on API boot.
 */
export async function restoreSavedWhatsAppSessions() {
  try {
    const dirs = await fs.readdir(AUTH_ROOT).catch(() => []);
    for (const branchId of dirs) {
      const credsPath = path.join(AUTH_ROOT, branchId, "creds.json");
      const exists = await fs.stat(credsPath).then(() => true).catch(() => false);
      if (!exists) continue;
      const [row] = await db
        .select({ organization_id: schema.whatsappSettings.organization_id })
        .from(schema.whatsappSettings)
        .where(eq(schema.whatsappSettings.branch_id, branchId))
        .limit(1);
      if (row) {
        logger.info("Restoring saved WhatsApp session on boot", { branchId });
        connectBranchWhatsApp(row.organization_id, branchId).catch((err) => {
          logger.warn("Failed to restore WhatsApp session", { branchId, error: err?.message });
        });
      }
    }
  } catch (err) {
    logger.warn("restoreSavedWhatsAppSessions error", { err });
  }
}

export async function disconnectBranchWhatsApp(branchId: string) {
  const live = sessions.get(branchId);
  if (live?.socket) {
    try {
      await live.socket.logout();
    } catch {
      try {
        live.socket.end(undefined);
      } catch {}
    }
  }
  sessions.delete(branchId);
  await fs.rm(path.join(AUTH_ROOT, branchId), { recursive: true, force: true }).catch(() => {});
  await db
    .update(schema.whatsappSettings)
    .set({ connection_status: "disconnected", phone_number: null, updated_at: new Date() })
    .where(eq(schema.whatsappSettings.branch_id, branchId));
}

export async function scheduleOrderFeedback(params: {
  organizationId: string;
  branchId: string;
  orderId: string;
  customerPhone: string;
  customerName?: string | null;
  channel: string;
}) {
  const digits = normalizePhone(params.customerPhone);
  if (!digits || digits.length < 7) return null;

  const settings = await getOrCreateWhatsAppSettings(params.organizationId, params.branchId);
  if (!settings.auto_feedback_enabled) return null;

  const delayMins = Math.max(1, settings.feedback_delay_minutes || 30);
  const scheduledFor = new Date(Date.now() + delayMins * 60_000);

  const [row] = await db
    .insert(schema.feedbackRequests)
    .values({
      organization_id: params.organizationId,
      branch_id: params.branchId,
      order_id: params.orderId,
      customer_phone: digits,
      customer_name: params.customerName ?? null,
      channel: params.channel,
      scheduled_for: scheduledFor,
      status: "pending",
    })
    .onConflictDoNothing()
    .returning();

  return row ?? null;
}

export async function processDueFeedbackRequests(): Promise<number> {
  const now = new Date();
  const due = await db
    .select()
    .from(schema.feedbackRequests)
    .where(
      and(
        eq(schema.feedbackRequests.status, "pending"),
        lte(schema.feedbackRequests.scheduled_for, now),
      ),
    )
    .limit(10); // Small batch, sent sequentially with human typing delays (never bulk)

  let sentCount = 0;
  for (const req of due) {
    const settings = await getOrCreateWhatsAppSettings(req.organization_id, req.branch_id);
    const baseUrl = (settings.menu_base_url || "http://localhost:4000").replace(/\/+$/, "");
    const bizName = settings.business_name || "RestAI Kitchen";
    const feedbackLink = `${baseUrl}/feedback/${req.order_id}`;

    const message = [
      `⭐ *How was your meal from ${bizName}?*`,
      "",
      "Reply directly with a number from *1 to 5* (e.g. `5 Loved the biryani!`) or tap below to leave a quick review:",
      `👉 ${feedbackLink}`,
    ].join("\n");

    await sendWhatsAppMessage({
      organizationId: req.organization_id,
      branchId: req.branch_id,
      phoneNumber: req.customer_phone,
      customerName: req.customer_name,
      body: message,
      messageType: "feedback_request",
      orderId: req.order_id,
      simulateHumanTyping: true,
    });

    await db
      .update(schema.feedbackRequests)
      .set({ status: "sent", sent_at: new Date() })
      .where(eq(schema.feedbackRequests.id, req.id));

    sentCount++;
  }

  return sentCount;
}
