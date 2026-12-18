"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { CheckCircle2, Star } from "lucide-react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4001";
const TAGS = ["Hot & Fresh", "Amazing Flavor", "Perfect Spice", "Fast Delivery", "Great Portions"];

export default function AppleFeedbackPage() {
  const params = useParams<{ orderId: string }>();
  const orderId = params?.orderId;

  const [orderNumber, setOrderNumber] = useState<string>("");
  const [branchName, setBranchName] = useState<string>("RestAI Kitchen");
  const [rating, setRating] = useState(5);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!orderId) return;
    fetch(`${API_URL}/api/feedback/public/${orderId}`)
      .then((r) => r.json())
      .then((json) => {
        if (json?.success && json.data) {
          setOrderNumber(json.data.orderNumber || "");
          setBranchName(json.data.branchName || "RestAI Kitchen");
        }
      })
      .catch(() => {});
  }, [orderId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderId) return;
    setSubmitting(true);
    try {
      await fetch(`${API_URL}/api/feedback/public/${orderId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, tags, comment: comment.trim() || null }),
      });
      setSubmitted(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] flex items-center justify-center p-5">
      <div className="w-full max-w-md rounded-[32px] bg-white border border-black/[0.06] shadow-[0_12px_40px_rgba(0,0,0,0.06)] p-6 space-y-5">
        {submitted ? (
          <div className="py-8 text-center space-y-3">
            <div className="h-16 w-16 rounded-full bg-emerald-500/15 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-9 w-9" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Thank You!</h1>
            <p className="text-sm text-[#6e6e73]">
              Your feedback for {branchName} has been received.
            </p>
            <Link
              href="/"
              className="inline-block mt-2 rounded-full bg-[#1d1d1f] text-white px-6 py-2.5 text-xs font-semibold"
            >
              Back to Menu
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="text-center space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#ff6b35]">
                {branchName} {orderNumber ? `· #${orderNumber}` : ""}
              </div>
              <h1 className="text-2xl font-bold tracking-[-0.025em]">How was your meal?</h1>
              <p className="text-xs text-[#6e6e73]">Tap a star rating below — takes 5 seconds</p>
            </div>

            <div className="flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  className="h-12 w-12 rounded-2xl bg-[#f5f5f7] flex items-center justify-center active:scale-[0.9] transition-transform duration-150"
                >
                  <Star
                    className={`h-6 w-6 ${
                      star <= rating ? "fill-[#ff6b35] text-[#ff6b35]" : "text-black/20"
                    }`}
                  />
                </button>
              ))}
            </div>

            <div className="flex flex-wrap justify-center gap-2">
              {TAGS.map((tag) => {
                const on = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setTags((p) => (on ? p.filter((t) => t !== tag) : [...p, tag]))}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-transform duration-150 active:scale-[0.95] ${
                      on ? "bg-[#1d1d1f] text-white" : "bg-[#f5f5f7] text-[#6e6e73]"
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>

            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Tell us what stood out or how we can improve (optional)..."
              className="w-full rounded-2xl bg-[#f5f5f7] px-4 py-3 text-sm text-[#1d1d1f] resize-none focus:outline-none focus:ring-2 focus:ring-[#1d1d1f]/15"
            />

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-2xl bg-[#1d1d1f] text-white font-semibold py-3.5 text-sm active:scale-[0.98] transition-transform duration-150"
            >
              {submitting ? "Submitting…" : "Submit Feedback"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
