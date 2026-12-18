"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Star, MessageSquare, Clock, Plus, Send } from "lucide-react";
import { apiFetch } from "@/lib/fetcher";
import { Button } from "@restai/ui/components/button";
import { toast } from "sonner";

interface FeedbackResponse {
  summary: {
    totalCount: number;
    averageRating: number;
    fiveStarPct: number;
    byChannel: Record<string, number>;
    pendingScheduled: number;
  };
  items: Array<{
    id: string;
    order_id: string | null;
    channel: string;
    customer_name: string | null;
    customer_phone: string | null;
    rating: number;
    food_rating: number | null;
    service_rating: number | null;
    comment: string | null;
    tags: string[];
    source: string;
    created_at: string;
  }>;
  recentRequests: Array<{
    id: string;
    order_id: string;
    customer_phone: string;
    customer_name: string | null;
    channel: string;
    scheduled_for: string;
    sent_at: string | null;
    status: string;
  }>;
}

const CHANNELS = [
  { id: "all", label: "All Channels" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "dine_in", label: "Dine-In (Offline)" },
  { id: "takeout", label: "Takeout" },
  { id: "delivery", label: "Delivery" },
  { id: "qr", label: "Table QR" },
];

export default function FeedbackDashboardPage() {
  const qc = useQueryClient();
  const [channel, setChannel] = useState("all");
  const [showOfflineForm, setShowOfflineForm] = useState(false);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [entryChannel, setEntryChannel] = useState("dine_in");
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");

  const { data, isLoading } = useQuery<FeedbackResponse>({
    queryKey: ["feedback-list", channel],
    queryFn: () => apiFetch(`/api/feedback?channel=${channel}`),
  });

  const addMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/feedback", {
        method: "POST",
        body: JSON.stringify({
          channel: entryChannel,
          customerName: customerName || null,
          customerPhone: customerPhone || null,
          rating,
          comment: comment || null,
        }),
      }),
    onSuccess: () => {
      toast.success("Customer feedback recorded");
      setCustomerName("");
      setCustomerPhone("");
      setComment("");
      setRating(5);
      setShowOfflineForm(false);
      qc.invalidateQueries({ queryKey: ["feedback-list"] });
    },
    onError: (e: any) => toast.error(e?.message || "Failed to save feedback"),
  });

  const runDueMut = useMutation({
    mutationFn: () => apiFetch<{ sentCount: number }>("/api/feedback/process-due", { method: "POST" }),
    onSuccess: (res) => {
      toast.success(`Processed due feedback requests (${res.sentCount} sent)`);
      qc.invalidateQueries({ queryKey: ["feedback-list"] });
    },
  });

  const summary = data?.summary;

  return (
    <div className="space-y-6 p-6 max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Star className="h-6 w-6 text-amber-400 fill-amber-400" />
            Customer Feedback &amp; Ratings
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Unified ratings from both online WhatsApp 30-minute auto-followups and offline dine-in / counter guests.
          </p>
        </div>

        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => runDueMut.mutate()} disabled={runDueMut.isPending}>
            <Send className="h-4 w-4 mr-1.5" />
            Send Due Requests
          </Button>
          <Button size="sm" onClick={() => setShowOfflineForm((v) => !v)}>
            <Plus className="h-4 w-4 mr-1.5" />
            Log Offline Feedback
          </Button>
        </div>
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Average Rating</p>
          <p className="text-2xl font-bold mt-1 flex items-center gap-1.5">
            {summary?.averageRating ? summary.averageRating.toFixed(1) : "—"}
            <Star className="h-5 w-5 text-amber-400 fill-amber-400" />
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total Reviews</p>
          <p className="text-2xl font-bold mt-1">{summary?.totalCount ?? 0}</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">5-Star Share</p>
          <p className="text-2xl font-bold mt-1">{summary?.fiveStarPct ?? 0}%</p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" /> 30-Min Scheduled Queue
          </p>
          <p className="text-2xl font-bold mt-1">{summary?.pendingScheduled ?? 0}</p>
        </div>
      </div>

      {/* Offline Feedback Entry Form */}
      {showOfflineForm && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h2 className="font-semibold text-sm">Record Offline / Walk-In Guest Feedback</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Guest name (optional)"
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
            <input
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Phone (optional)"
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
            />
            <select
              value={entryChannel}
              onChange={(e) => setEntryChannel(e.target.value)}
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="dine_in">Dine-In (Offline)</option>
              <option value="takeout">Counter Takeout</option>
              <option value="whatsapp">WhatsApp</option>
              <option value="delivery">Delivery</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Rating:</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                className="p-1"
                aria-label={`${n} stars`}
              >
                <Star
                  className={`h-6 w-6 ${n <= rating ? "text-amber-400 fill-amber-400" : "text-muted-foreground/40"}`}
                />
              </button>
            ))}
          </div>
          <textarea
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Guest comments on food, timing, or service..."
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => setShowOfflineForm(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => addMut.mutate()} disabled={addMut.isPending}>
              Save Feedback
            </Button>
          </div>
        </div>
      )}

      {/* Channel Filters */}
      <div className="flex flex-wrap gap-2">
        {CHANNELS.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setChannel(c.id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-medium border transition-colors ${
              channel === c.id
                ? "bg-foreground text-background border-foreground"
                : "bg-card text-muted-foreground border-border hover:text-foreground"
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Reviews List */}
      <div className="space-y-3">
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading reviews...</p>
        ) : !data?.items?.length ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
            <MessageSquare className="h-8 w-8 mx-auto mb-2 opacity-50" />
            No reviews yet for this filter. Orders placed via WhatsApp automatically schedule a 30-minute feedback prompt, and offline guests can submit via QR or staff entry.
          </div>
        ) : (
          data.items.map((item) => (
            <div key={item.id} className="rounded-xl border border-border bg-card p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        className={`h-4 w-4 ${n <= item.rating ? "text-amber-400 fill-amber-400" : "text-muted-foreground/30"}`}
                      />
                    ))}
                  </div>
                  <span className="font-semibold text-sm">{item.customer_name || "Guest"}</span>
                  <span className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium uppercase">
                    {item.channel.replace("_", " ")}
                  </span>
                  <span className="text-[11px] text-muted-foreground">via {item.source.replace("_", " ")}</span>
                </div>
                <span className="text-xs text-muted-foreground">
                  {new Date(item.created_at).toLocaleString()}
                </span>
              </div>
              {item.comment && <p className="text-sm text-foreground/90">{item.comment}</p>}
              {item.tags?.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {item.tags.map((t) => (
                    <span key={t} className="rounded-full border border-border px-2.5 py-0.5 text-[11px] text-muted-foreground">
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
