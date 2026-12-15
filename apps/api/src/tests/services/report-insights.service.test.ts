import { describe, expect, test } from "bun:test";
import {
  buildReportInsightsPrompt,
  DEFAULT_INSIGHTS_MODEL,
  generateReportInsights,
  ReportInsightsConfigError,
  type InteractionsClient,
  type ReportInsightsInput,
} from "../../services/report-insights.service.js";

const sampleInput: ReportInsightsInput = {
  startDate: "2026-12-01",
  endDate: "2026-12-07",
  branchName: "Miraflores",
  totalOrders: 142,
  totalRevenueCents: 1245000,
  totalTaxCents: 189915,
  totalDiscountCents: 35000,
  averageTicketCents: 8768,
  days: [
    { date: "2026-12-01", orders: 18, revenueCents: 150000 },
    { date: "2026-12-06", orders: 34, revenueCents: 320000 },
  ],
  paymentMethods: [
    { name: "yape", amountCents: 560000, sharePct: 45 },
    { name: "card", amountCents: 498000, sharePct: 40 },
    { name: "cash", amountCents: 187000, sharePct: 15 },
  ],
  topItems: [
    { name: "Ceviche Clásico", totalQuantity: 64, totalRevenueCents: 288000 },
    { name: "Lomo Saltado", totalQuantity: 48, totalRevenueCents: 249600 },
  ],
};

describe("report-insights.service", () => {
  test("buildReportInsightsPrompt formats currency in S/ and includes metrics", () => {
    const prompt = buildReportInsightsPrompt(sampleInput);
    expect(prompt).toContain("Miraflores");
    expect(prompt).toContain("S/ 12450.00");
    expect(prompt).toContain("S/ 87.68");
    expect(prompt).toContain("Ceviche Clásico");
    expect(prompt).toContain("yape");
  });

  test("throws ReportInsightsConfigError when no client or apiKey is provided", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      await expect(generateReportInsights(sampleInput, { apiKey: "" })).rejects.toBeInstanceOf(
        ReportInsightsConfigError,
      );
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  });

  test("calls interactions.create with gemini-4-hydrogen and parses structured output", async () => {
    let capturedParams: Record<string, unknown> | undefined;

    const fakeClient: InteractionsClient = {
      interactions: {
        async create(params) {
          capturedParams = params;
          return {
            output_text: JSON.stringify({
              summary: "Strong week in Miraflores with S/ 12,450.00 across 142 completed orders.",
              highlights: ["Yape and card account for 85% of collections."],
              alerts: ["Mid-week volume dipped compared to Saturday peak."],
              recommendations: [
                {
                  title: "Feature Ceviche Clásico combo",
                  detail: "Bundle top-selling Ceviche Clásico with a beverage on slow weekdays.",
                  priority: "high",
                },
              ],
            }),
          };
        },
      },
    };

    const result = await generateReportInsights(sampleInput, { client: fakeClient });

    expect(result.model).toBe(DEFAULT_INSIGHTS_MODEL);
    expect(capturedParams?.model).toBe("gemini-4-hydrogen");
    expect(capturedParams?.store).toBe(false);
    expect((capturedParams?.response_format as any)?.mime_type).toBe("application/json");
    expect(result.insights.highlights).toHaveLength(1);
    expect(result.insights.recommendations[0]?.priority).toBe("high");
  });

  test("throws when Gemini returns empty output_text", async () => {
    const emptyClient: InteractionsClient = {
      interactions: {
        async create() {
          return { output_text: "" };
        },
      },
    };

    await expect(
      generateReportInsights(sampleInput, { client: emptyClient }),
    ).rejects.toThrow("empty insights response");
  });
});
