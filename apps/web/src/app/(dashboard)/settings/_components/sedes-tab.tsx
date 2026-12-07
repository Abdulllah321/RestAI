"use client";

import { useState } from "react";
import { Card, CardContent } from "@restai/ui/components/card";
import { Input } from "@restai/ui/components/input";
import { Label } from "@restai/ui/components/label";
import { Button } from "@restai/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@restai/ui/components/dialog";
import { Plus, Pencil, Store, AlertTriangle, QrCode, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useBranches, useCreateBranch, useUpdateBranchById, type Branch } from "@/hooks/use-settings";
import { toast } from "sonner";

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse bg-muted rounded ${className ?? ""}`} />;
}

/** El slug viaja en la URL del comensal: solo minúsculas, números y guiones. */
const SLUG_RE = /^[a-z0-9-]+$/;
/** El servidor exige al menos 2 caracteres en nombre y slug (createBranchSchema). */
const MIN_LARGO = 2;

function slugify(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    // Un espacio final dejaba un guion suelto ("sede-centro-"): queda feo en la
    // URL del comensal y en cada QR impreso, y `.trim()` no lo quitaba.
    .replace(/^-+|-+$/g, "");
}

export function SedesTab({
  canCreate,
  canEdit,
}: {
  canCreate: boolean;
  canEdit: boolean;
}) {
  const router = useRouter();
  const {
    data: branches,
    isLoading: branchesLoading,
    error: branchesError,
    refetch: refetchBranches,
  } = useBranches();
  const createBranch = useCreateBranch();
  const updateBranchById = useUpdateBranchById();

  const [branchDialogOpen, setBranchDialogOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<Branch | null>(null);
  const [branchDialogForm, setBranchDialogForm] = useState({
    name: "",
    slug: "",
    address: "",
    phone: "",
  });
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [confirmSlugOpen, setConfirmSlugOpen] = useState(false);
  /** Aviso persistente tras invalidar los QR: un toast se va antes de leerlo. */
  const [qrAviso, setQrAviso] = useState<{
    branchName: string;
    slug: string;
    tables: number;
  } | null>(null);

  const openCreateBranchDialog = () => {
    setEditingBranch(null);
    setBranchDialogForm({ name: "", slug: "", address: "", phone: "" });
    setSlugManuallyEdited(false);
    setBranchDialogOpen(true);
  };

  const openEditBranchDialog = (branch: Branch) => {
    setEditingBranch(branch);
    setBranchDialogForm({
      name: branch.name || "",
      slug: branch.slug || "",
      address: branch.address || "",
      phone: branch.phone || "",
    });
    setSlugManuallyEdited(true);
    setBranchDialogOpen(true);
  };

  const nombreLimpio = branchDialogForm.name.trim();
  const nombreInvalido = nombreLimpio.length > 0 && nombreLimpio.length < MIN_LARGO;
  const slugLimpio = branchDialogForm.slug.trim();
  const slugInvalido =
    slugLimpio.length > 0 && (!SLUG_RE.test(slugLimpio) || slugLimpio.length < MIN_LARGO);
  /** Editar y cambiar el slug rompe todos los QR impresos de esa sede. */
  const slugCambia = !!editingBranch && slugLimpio !== editingBranch.slug;
  const guardando = createBranch.isPending || updateBranchById.isPending;

  const persistirSede = async () => {
    try {
      if (editingBranch) {
        const result = await updateBranchById.mutateAsync({
          id: editingBranch.id,
          name: branchDialogForm.name.trim(),
          slug: slugLimpio,
          address: branchDialogForm.address.trim(),
          phone: branchDialogForm.phone.trim(),
        });
        setConfirmSlugOpen(false);
        setBranchDialogOpen(false);
        if (result.qr_invalidated) {
          setQrAviso({
            branchName: result.data?.name ?? branchDialogForm.name.trim(),
            slug: result.data?.slug ?? slugLimpio,
            tables: result.affected_tables ?? 0,
          });
          toast.warning(
            `Branch saved. QR codes for ${result.affected_tables} table(s) stopped working: reprint them.`,
          );
        } else {
          toast.success("Branch updated successfully");
        }
      } else {
        await createBranch.mutateAsync({
          name: branchDialogForm.name.trim(),
          slug: slugLimpio,
          address: branchDialogForm.address.trim() || undefined,
          phone: branchDialogForm.phone.trim() || undefined,
        });
        setBranchDialogOpen(false);
        toast.success("Branch created successfully");
      }
    } catch (err: any) {
      setConfirmSlugOpen(false);
      if (err?.code === "CONFLICT") {
        toast.error("That slug is already used by another branch in your organization. Choose another.");
        return;
      }
      if (err?.code === "FORBIDDEN") {
        toast.error("You do not have access to this branch.");
        return;
      }
      toast.error(err?.message || "Could not save branch");
    }
  };

  const handleBranchDialogSave = () => {
    if (!nombreLimpio || nombreInvalido) {
      toast.error("Branch name must be at least 2 characters");
      return;
    }
    if (!slugLimpio || slugInvalido) {
      toast.error("Slug allows lowercase letters, numbers, and hyphens, with at least 2 characters");
      return;
    }
    // Cambiar el slug se confirma SIEMPRE: es la única acción de esta pantalla
    // que invalida material impreso.
    if (slugCambia) {
      setConfirmSlugOpen(true);
      return;
    }
    void persistirSede();
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">All branches</h2>
          <p className="text-sm text-muted-foreground">
            Each branch has its own menu, tables, and invoice series.
          </p>
        </div>
        {canCreate && (
          <Button className="h-10" onClick={openCreateBranchDialog}>
            <Plus className="h-4 w-4 mr-2" />
            New branch
          </Button>
        )}
      </div>

      {qrAviso && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-amber-500/50 bg-amber-500/10 p-4"
        >
          <div className="flex items-start gap-3">
            <QrCode className="h-5 w-5 mt-0.5 shrink-0 text-amber-600" />
            <div className="min-w-0 space-y-2">
              <p className="text-sm font-medium">
                QR codes for {qrAviso.branchName} no longer work
              </p>
              <p className="text-sm text-muted-foreground">
                The branch URL changed to <span className="font-mono">/{qrAviso.slug}</span>.
                The printed stickers for {qrAviso.tables} table(s) point to the old URL and
                lead to an error page. Reprint them from Tables before the next service.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" className="h-10" onClick={() => router.push("/tables")}>
                  Go to Tables and reprint
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-10"
                  onClick={() => setQrAviso(null)}
                >
                  Got it
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {branchesError ? (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/50 bg-destructive/5 p-4"
        >
          <p className="text-sm text-destructive">
            Could not load branches: {(branchesError as Error).message}
          </p>
          <Button variant="outline" size="sm" className="h-10" onClick={() => void refetchBranches()}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Retry
          </Button>
        </div>
      ) : branchesLoading ? (
        <div className="mt-4 space-y-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : !branches || branches.length === 0 ? (
        <Card className="mt-4">
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Store className="h-12 w-12 text-muted-foreground mb-4" />
            <p className="font-medium">No branches yet</p>
            <p className="mt-1 max-w-sm text-sm text-muted-foreground">
              A branch is a physical location: it has its own tables, menu, and receipt
              numbering. Create the first one to start operating.
            </p>
            {canCreate ? (
              <Button className="mt-4 h-10" onClick={openCreateBranchDialog}>
                <Plus className="h-4 w-4 mr-2" />
                Create first branch
              </Button>
            ) : (
              <p className="mt-4 text-xs text-muted-foreground">
                Ask the organization administrator to create the first branch.
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="mt-4 space-y-3">
          {branches.map((branch) => (
            <Card key={branch.id}>
              <CardContent className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-4">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-primary">
                      <Store className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium">{branch.name}</p>
                      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                          /{branch.slug}
                        </span>
                        {branch.address && <span className="truncate">{branch.address}</span>}
                        {branch.phone && <span>{branch.phone}</span>}
                      </div>
                    </div>
                  </div>
                  {canEdit && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-10"
                      aria-label={`Edit branch ${branch.name}`}
                      onClick={() => openEditBranchDialog(branch)}
                    >
                      <Pencil className="h-4 w-4 sm:mr-2" />
                      <span className="hidden sm:inline">Edit</span>
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={branchDialogOpen} onOpenChange={setBranchDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingBranch ? "Edit branch" : "New branch"}</DialogTitle>
            <DialogDescription>
              {editingBranch
                ? "Update location details."
                : "Add a new location to your organization."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="dialogBranchName">Name</Label>
              <Input
                id="dialogBranchName"
                className="h-10"
                placeholder="Downtown Branch"
                value={branchDialogForm.name}
                aria-invalid={nombreInvalido}
                aria-describedby="dialogBranchNameHelp"
                onChange={(e) => {
                  const name = e.target.value;
                  setBranchDialogForm({
                    ...branchDialogForm,
                    name,
                    slug: slugManuallyEdited ? branchDialogForm.slug : slugify(name),
                  });
                }}
              />
              {nombreInvalido && (
                <p id="dialogBranchNameHelp" role="alert" className="text-xs text-destructive">
                  Name must be at least 2 characters.
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="dialogBranchSlug">Slug (web URL)</Label>
              <Input
                id="dialogBranchSlug"
                className="h-10 font-mono"
                placeholder="downtown-branch"
                value={branchDialogForm.slug}
                aria-invalid={slugInvalido}
                aria-describedby="dialogBranchSlugHelp"
                onChange={(e) => {
                  setSlugManuallyEdited(true);
                  setBranchDialogForm({ ...branchDialogForm, slug: e.target.value });
                }}
              />
              {slugInvalido ? (
                <p id="dialogBranchSlugHelp" role="alert" className="text-xs text-destructive">
                  Only lowercase letters, numbers, and hyphens, at least 2 characters. No spaces
                  or accents.
                </p>
              ) : (
                <p id="dialogBranchSlugHelp" className="text-xs text-muted-foreground">
                  Part of the diner link and all table QR codes.
                </p>
              )}
              {slugCambia && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3"
                >
                  <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
                  <p className="text-xs">
                    You are changing the slug from{" "}
                    <span className="font-mono">{editingBranch?.slug}</span> to{" "}
                    <span className="font-mono">{slugLimpio || "…"}</span>. All printed QR codes
                    for this branch will stop working and will need to be reprinted.
                  </p>
                </div>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="dialogBranchAddress">Address</Label>
              <Input
                id="dialogBranchAddress"
                className="h-10"
                placeholder="123 Main St"
                value={branchDialogForm.address}
                onChange={(e) =>
                  setBranchDialogForm({ ...branchDialogForm, address: e.target.value })
                }
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="dialogBranchPhone">Phone</Label>
              <Input
                id="dialogBranchPhone"
                className="h-10"
                inputMode="tel"
                placeholder="+51 999 999 999"
                value={branchDialogForm.phone}
                onChange={(e) =>
                  setBranchDialogForm({ ...branchDialogForm, phone: e.target.value })
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              className="h-10"
              onClick={() => setBranchDialogOpen(false)}
              disabled={guardando}
            >
              Cancel
            </Button>
            <Button
              className="h-10"
              onClick={handleBranchDialogSave}
              disabled={
                !nombreLimpio || nombreInvalido || !slugLimpio || slugInvalido || guardando
              }
            >
              {guardando ? "Saving..." : editingBranch ? "Save" : "Create branch"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmSlugOpen}
        onOpenChange={setConfirmSlugOpen}
        title="This invalidates printed QR codes"
        description={`The diner link will change from /${editingBranch?.slug} to /${slugLimpio}. All QR codes placed on tables at ${editingBranch?.name ?? "this branch"} will stop working and you will have to reprint them from Tables. Continue?`}
        confirmLabel="Yes, change slug"
        variant="destructive"
        loading={updateBranchById.isPending}
        onConfirm={() => void persistirSede()}
      />
    </>
  );
}
