import { redirect } from "next/navigation";

const CUSTOMER_APP_URL = (process.env.NEXT_PUBLIC_CUSTOMER_APP_URL || "http://localhost:4002").replace(/\/+$/, "");

export default async function LegacyOrderRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ branchSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { branchSlug } = await params;
  const sp = await searchParams;
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) {
    if (typeof v === "string") qs.set(k, v);
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  redirect(`${CUSTOMER_APP_URL}/order/${branchSlug}${suffix}`);
}
