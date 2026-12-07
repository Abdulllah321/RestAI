"use client";

import {
  Users,
  Star,
  Gift,
  CheckCircle2,
  Wallet,
  UserCheck,
  Percent,
  Trophy,
} from "lucide-react";
import { useLoyaltyStats, useLoyaltyAnalytics } from "@/hooks/use-loyalty";
import { StatsGrid, StatCard, StatsGridSkeleton } from "@/components/stats-grid";
import { formatCurrency } from "@/lib/utils";

export function LoyaltyStats() {
  const { data: stats, isLoading } = useLoyaltyStats();
  const { data: analytics, isLoading: analyticsLoading } = useLoyaltyAnalytics();

  // "Recompensas canjeadas" must count only APPLIED redemptions (order_id IS NOT NULL).
  // The /stats endpoint counts every redemption row (including pending ones), so we
  // prefer the corrected figure from /analytics when it is available.
  const appliedRedemptions =
    analytics?.appliedRedemptions ??
    analytics?.redemptionsApplied ??
    stats?.totalRedemptions ??
    0;

  // analytics.topRewards[] — be defensive about the field name the API returns.
  const topReward = analytics?.topRewards?.[0];
  const topRewardName =
    topReward?.name ?? topReward?.reward_name ?? topReward?.rewardName ?? "-";

  // The API returns redemptionRate as a 0..1 ratio (redeeming members / earning
  // members); render it as a percentage. Guard against an already-percent value.
  const rawRate = analytics?.redemptionRate ?? 0;
  const redemptionRatePct = rawRate <= 1 ? rawRate * 100 : rawRate;

  if (isLoading) {
    return <StatsGridSkeleton count={4} />;
  }

  return (
    <div className="space-y-4">
      <StatsGrid>
        <StatCard
          title="Registered customers"
          value={(stats?.totalCustomers ?? 0).toLocaleString()}
          icon={Users}
          iconColor="text-blue-600 dark:text-blue-400"
          iconBg="bg-blue-100 dark:bg-blue-900/30"
        />
        <StatCard
          title="Points in circulation"
          value={(stats?.totalPointsBalance ?? 0).toLocaleString()}
          icon={Star}
          iconColor="text-yellow-600 dark:text-yellow-400"
          iconBg="bg-yellow-100 dark:bg-yellow-900/30"
        />
        <StatCard
          title="Rewards redeemed"
          value={appliedRedemptions.toLocaleString()}
          description="redemptions applied to orders"
          icon={Gift}
          iconColor="text-green-600 dark:text-green-400"
          iconBg="bg-green-100 dark:bg-green-900/30"
        />
        <StatCard
          title="Active program"
          value={stats?.activeProgram ? "Yes" : "No"}
          icon={CheckCircle2}
          iconColor={
            stats?.activeProgram
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-muted-foreground"
          }
          iconBg={
            stats?.activeProgram
              ? "bg-emerald-100 dark:bg-emerald-900/30"
              : "bg-muted"
          }
        />
      </StatsGrid>

      {/* Analytics row */}
      {analyticsLoading ? (
        <StatsGridSkeleton count={4} />
      ) : (
        <StatsGrid>
          <StatCard
            title="Points liability"
            value={formatCurrency(analytics?.pointsLiabilityCents ?? 0)}
            description="value of unredeemed points"
            icon={Wallet}
            iconColor="text-rose-600 dark:text-rose-400"
            iconBg="bg-rose-100 dark:bg-rose-900/30"
          />
          <StatCard
            title="Active members"
            value={(analytics?.activeMembers ?? 0).toLocaleString()}
            icon={UserCheck}
            iconColor="text-indigo-600 dark:text-indigo-400"
            iconBg="bg-indigo-100 dark:bg-indigo-900/30"
          />
          <StatCard
            title="Redemption rate"
            value={`${redemptionRatePct.toFixed(1)}%`}
            description="members who redeemed"
            icon={Percent}
            iconColor="text-cyan-600 dark:text-cyan-400"
            iconBg="bg-cyan-100 dark:bg-cyan-900/30"
          />
          <StatCard
            title="Top reward"
            value={topRewardName}
            description={
              topReward?.redemptions != null
                ? `${Number(topReward.redemptions).toLocaleString()} redemptions`
                : undefined
            }
            icon={Trophy}
            iconColor="text-amber-600 dark:text-amber-400"
            iconBg="bg-amber-100 dark:bg-amber-900/30"
          />
        </StatsGrid>
      )}
    </div>
  );
}
