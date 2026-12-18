"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Star, CheckCircle2 } from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001";
const QUICK_TAGS = ["Hot & Fresh", "Great Taste", "Fast Service", "Generous Portions", "Friendly Staff", "Clean Packaging"];

interface OrderFeedbackInfo {
  orderId: string;
  orderNumber: string;
  branchName: string;
  orderType: string;
  customerName: string | null;
  totalCents: number;
  items: Array<{ name: string; quantity: number }>;
  alreadySubmitted: boolean;
  existingRating: number | null;
}

export default function PublicOrderFeedbackPage() {
  const params = useParams<{ orderId: string }>();
  const orderId = params?.orderId || "";

  const [info, setInfo] = useState<OrderFeedbackInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [rating, setRating] = useState(5);
  const [foodRating, setFoodRating] = useState(5);
  const [serviceRating, setServiceRating] = useState(5);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!orderId) return;
    fetch(`${API_BASE}/api/feedback/public/${encodeURIComponent(orderId)}`)
      .then((r) => r.json())
      .then((res) => {
        if (!res.success) throw new Error(res.error?.message || "Order not found");
        setInfo(res.data);
        setCustomerName(res.data.customerName || "");
        if (res.data.alreadySubmitted) setSubmitted(true);
      })
      .catch((e) => setError(e?.message || "Could not load order"))
      .finally(() => setLoading(false));
  }, [orderId]);

  function toggleTag(tag: string) {
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/api/feedback/public/${encodeURIComponent(orderId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating,
          foodRating,
          serviceRating,
          tags: selectedTags,
          comment: comment || null,
          customerName: customerName || null,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) throw new Error(json.error?.message || "Could not submit review");
      setSubmitted(true);
    } catch (err: any) {
      setError(err?.message || "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0f0f10] text-zinc-100 flex items-center justify-center p-6">
        <p className="text-sm text-zinc-400">Loading your order...</p>
      </div>
    );
  }

  if (error && !info) {
    return (
      <div className="min-h-screen bg-[#0f0f10] text-zinc-100 flex items-center justify-center p-6">
        <p className="text-sm text-red-400">{error}</p>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-[#0f0f10] text-zinc-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center space-y-3">
          <CheckCircle2 className="h-12 w-12 text-emerald-400 mx-auto" />
          <h1 className="text-xl font-bold">Thank You for Your Feedback!</h1>
          <p className="text-sm text-zinc-400">
            Your review for <strong className="text-white">{info?.branchName}</strong> (Order{" "}
            <span className="font-mono text-zinc-200">{info?.orderNumber}</span>) has been saved.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0f0f10] text-zinc-100 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-5"
      >
        <div className="text-center space-y-1">
          <p className="text-xs uppercase tracking-wider text-zinc-400">{info?.branchName}</p>
          <h1 className="text-xl font-bold">How was your meal?</h1>
          <p className="text-xs text-zinc-400">
            Order <span className="font-mono text-zinc-200">{info?.orderNumber}</span> ·{" "}
            {info?.items.map((i) => `${i.quantity}× ${i.name}`).join(", ")}
          </p>
        </div>

        {error && <p className="text-xs text-red-400 text-center">{error}</p>}

        {/* Overall Stars */}
        <div className="flex flex-col items-center gap-2">
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                className="p-1"
                aria-label={`${n} stars`}
              >
                <Star
                  className={`h-9 w-9 transition-transform active:scale-95 ${
                    n <= rating ? "text-amber-400 fill-amber-400" : "text-zinc-700"
                  }`}
                />
              </button>
            ))}
          </div>
          <span className="text-xs text-zinc-400">{rating} out of 5 stars</span>
        </div>

        {/* Food & Service sub-ratings */}
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-center space-y-1.5">
            <p className="text-zinc-400">Food Quality</p>
            <div className="flex justify-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => setFoodRating(n)}>
                  <Star className={`h-4 w-4 ${n <= foodRating ? "text-amber-400 fill-amber-400" : "text-zinc-700"}`} />
                </button>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-center space-y-1.5">
            <p className="text-zinc-400">Service &amp; Speed</p>
            <div className="flex justify-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" onClick={() => setServiceRating(n)}>
                  <Star className={`h-4 w-4 ${n <= serviceRating ? "text-amber-400 fill-amber-400" : "text-zinc-700"}`} />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Quick Tags */}
        <div className="flex flex-wrap gap-2 justify-center">
          {QUICK_TAGS.map((tag) => {
            const active = selectedTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                  active
                    ? "bg-[#ff6b3d] border-[#ff6b3d] text-white"
                    : "bg-zinc-950 border-zinc-800 text-zinc-400"
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>

        <input
          value={customerName}
          onChange={(e) => setCustomerName(e.target.value)}
          placeholder="Your name (optional)"
          className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-base sm:text-sm"
        />

        <textarea
          rows={3}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Tell us what you loved or what we can improve..."
          className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-base sm:text-sm"
        />

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-xl bg-[#ff6b3d] text-white py-3 font-semibold text-sm disabled:opacity-60"
        >
          {submitting ? "Submitting..." : "Submit Feedback"}
        </button>
      </form>
    </div>
  );
}
