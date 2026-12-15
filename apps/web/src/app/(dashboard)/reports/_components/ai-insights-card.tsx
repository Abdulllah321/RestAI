"use client";

import { useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@restai/ui/components/card";
import { Button } from "@restai/ui/components/button";
import { Badge } from "@restai/ui/components/badge";
import { AlertTriangle, CheckCircle2, Lightbulb, Sparkles } from "lucide-react";
import { useGenerateReportInsights } from "@/hooks/use-reports";

interface AiInsightsCardProps {
  startDate: string;
  endDate: string;
  hasData: boolean;
}

const PRIORITY_STYLES: Record<"high" | "medium" | "low", { label: string; variant: "destructive" | "secondary" | "outline" }> = {
  high: { label: "High priority", variant: "destructive" },
  medium: { label: "Medium priority", variant: "secondary" },
  low: { label: "Low priority", variant: "outline" },
};

export function AiInsightsCard({ startDate, endDate, hasData }: AiInsightsCardProps) {
  const { mutate, data, error, isPending, reset } = useGenerateReportInsights();

  // Clear stale insights when the user switches the report date range.
  useEffect(() => {
    reset();
  }, [startDate, endDate, reset]);

  return (
    <Card>
      <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
            AI Executive Insights
          </CardTitle>
          <CardDescription>
            Analyze sales trends, payment mix, and top-selling dishes with Gemini.
          </CardDescription>
        </div>
        <Button
          type="button"
          className="h-10 shrink-0 active:translate-y-px active:scale-[0.98]"
          disabled={!hasData || isPending}
          onClick={() => mutate({ startDate, endDate })}
        >
          <Sparkles className={`h-4 w-4 ${isPending ? "animate-pulse" : ""}`} aria-hidden="true" />
          {isPending ? "Analyzing…" : data ? "Regenerate insights" : "Analyze with Gemini"}
        </Button>
      </CardHeader>

      {(error || isPending || data) && (
        <CardContent className="space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive"
            >
              {error.message}
            </div>
          )}

          {isPending && (
            <div className="space-y-3" aria-busy="true">
              <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
              <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
              <div className="grid gap-3 md:grid-cols-2 pt-2">
                <div className="h-24 animate-pulse rounded-lg bg-muted" />
                <div className="h-24 animate-pulse rounded-lg bg-muted" />
              </div>
            </div>
          )}

          {data && !isPending && (
            <div className="space-y-4">
              <p className="text-sm leading-relaxed text-foreground">{data.summary}</p>

              <div className="grid gap-4 md:grid-cols-2">
                {data.highlights.length > 0 && (
                  <div className="rounded-lg border bg-muted/20 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                      Highlights
                    </div>
                    <ul className="space-y-1.5 text-sm text-muted-foreground list-disc pl-4">
                      {data.highlights.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {data.alerts.length > 0 && (
                  <div className="rounded-lg border bg-muted/20 p-4 space-y-2">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                      Watchouts
                    </div>
                    <ul className="space-y-1.5 text-sm text-muted-foreground list-disc pl-4">
                      {data.alerts.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {data.recommendations.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <Lightbulb className="h-4 w-4 text-primary" aria-hidden="true" />
                    Recommended actions
                  </div>
                  <div className="grid gap-3 md:grid-cols-3">
                    {data.recommendations.map((rec, idx) => {
                      const style = PRIORITY_STYLES[rec.priority];
                      return (
                        <div key={idx} className="rounded-lg border p-3 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-sm font-medium leading-snug">{rec.title}</span>
                            <Badge variant={style.variant} className="shrink-0 text-[11px]">
                              {style.label}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground leading-relaxed">{rec.detail}</p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 text-[11px] text-muted-foreground">
                <span>Model: {data.model}</span>
                <span>•</span>
                <span>Generated {new Date(data.generatedAt).toLocaleTimeString()}</span>
              </div>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  );
}
