import { CustomerAppShell } from "../../_components/customer-app-shell";

export default async function BranchOrderPage({
  params,
}: {
  params: Promise<{ branchSlug: string }>;
}) {
  const { branchSlug } = await params;
  return <CustomerAppShell branchSlug={branchSlug} />;
}
