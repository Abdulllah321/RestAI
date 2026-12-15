import { GoogleGenAI } from "@google/genai";
import { z } from "zod";

export const DEFAULT_INSIGHTS_MODEL = "gemini-4-hydrogen";

export class ReportInsightsConfigError extends Error {
  constructor(message = "GEMINI_API_KEY is not configured") {
    super(message);
    this.name = "ReportInsightsConfigError";
  }
}

export const reportInsightsSchema = z.object({
  summary: z.string().min(1),
  highlights: z.array(z.string().min(1)).max(5),
  alerts: z.array(z.string().min(1)).max(5),
  recommendations: z
    .array(
      z.object({
        title: z.string().min(1),
        detail: z.string().min(1),
        priority: z.enum(["high", "medium", "low"]),
      }),
    )
    .max(5),
});

export type ReportInsightsResult = z.infer<typeof reportInsightsSchema>;

export interface ReportInsightsInput {
  startDate: string;
  endDate: string;
  branchName?: string;
  totalOrders: number;
  totalRevenueCents: number;
  totalTaxCents: number;
  totalDiscountCents: number;
  averageTicketCents: number;
  days: Array<{ date: string; orders: number; revenueCents: number }>;
  paymentMethods: Array<{ name: string; amountCents: number; sharePct: number }>;
  topItems: Array<{ name: string; totalQuantity: number; totalRevenueCents: number }>;
}

export interface InteractionsClient {
  interactions: {
    create(params: Record<string, unknown>): Promise<{ output_text?: string | null }>;
  };
}

function formatSoles(cents: number): string {
  return `S/ ${(cents / 100).toFixed(2)}`;
}

const INSIGHTS_RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "highlights", "alerts", "recommendations"],
  properties: {
    summary: {
      type: "string",
      description: "2-3 sentence executive summary of branch performance for the period.",
    },
    highlights: {
      type: "array",
      items: { type: "string" },
      description: "Up to 3 positive performance takeaways grounded in the metrics.",
    },
    alerts: {
      type: "array",
      items: { type: "string" },
      description: "Up to 3 risks, drops, or concentration issues observed in the data.",
    },
    recommendations: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "detail", "priority"],
        properties: {
          title: { type: "string" },
          detail: { type: "string" },
          priority: { type: "string", enum: ["high", "medium", "low"] },
        },
      },
      description: "Up to 3 concrete, actionable next steps for the restaurant manager.",
    },
  },
};

export function buildReportInsightsPrompt(input: ReportInsightsInput): string {
  const payload = {
    branch: input.branchName ?? "Active branch",
    period: { startDate: input.startDate, endDate: input.endDate },
    totals: {
      completedOrders: input.totalOrders,
      revenue: formatSoles(input.totalRevenueCents),
      averageTicket: formatSoles(input.averageTicketCents),
      taxCollected: formatSoles(input.totalTaxCents),
      discountsGiven: formatSoles(input.totalDiscountCents),
    },
    dailyBreakdown: input.days.map((d) => ({
      date: d.date,
      orders: d.orders,
      revenue: formatSoles(d.revenueCents),
    })),
    paymentMethods: input.paymentMethods.map((pm) => ({
      method: pm.name,
      amount: formatSoles(pm.amountCents),
      sharePct: pm.sharePct,
    })),
    topSellingItems: input.topItems.map((item) => ({
      name: item.name,
      quantity: item.totalQuantity,
      revenue: formatSoles(item.totalRevenueCents),
    })),
  };

  return `Analyze the following restaurant branch sales report and return structured JSON insights:\n${JSON.stringify(payload, null, 2)}`;
}

/**
 * Generates structured executive insights for a branch's sales report using
 * the Gemini Interactions API (`gemini-4-hydrogen`).
 */
export async function generateReportInsights(
  input: ReportInsightsInput,
  deps?: { client?: InteractionsClient; apiKey?: string; model?: string },
): Promise<{ insights: ReportInsightsResult; model: string }> {
  const apiKey = deps?.apiKey ?? process.env.GEMINI_API_KEY;
  if (!deps?.client && !apiKey) {
    throw new ReportInsightsConfigError();
  }

  const client: InteractionsClient =
    deps?.client ?? (new GoogleGenAI({ apiKey }) as unknown as InteractionsClient);
  const model = deps?.model ?? process.env.GEMINI_INSIGHTS_MODEL ?? DEFAULT_INSIGHTS_MODEL;

  const interaction = await client.interactions.create({
    model,
    store: false,
    system_instruction:
      "You are a concise restaurant operations and revenue analyst for RestAI (Peruvian market, currency S/). " +
      "Base every observation strictly on the provided report metrics—never invent numbers, dates, or dishes. " +
      "Keep highlights, alerts, and recommendations practical for a restaurant manager.",
    input: buildReportInsightsPrompt(input),
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: INSIGHTS_RESPONSE_SCHEMA,
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error("Gemini returned an empty insights response");
  }

  const parsedJson = JSON.parse(rawText);
  const insights = reportInsightsSchema.parse(parsedJson);

  return { insights, model };
}
