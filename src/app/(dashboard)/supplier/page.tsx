import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { SupplierPortal } from "@/components/supplier-portal";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { PERMISSIONS } from "@/lib/rbac";
import { getStoreSettings } from "@/server/store-settings";

export const dynamic = "force-dynamic";

export default async function SupplierPortalPage() {
  let actor;
  try {
    actor = await requireAuth([PERMISSIONS.SUPPLIER_PORTAL_VIEW, PERMISSIONS.PURCHASING_VIEW], {
      resource: "PAGE /supplier",
    });
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto max-w-xl rounded-lg border border-rose-200 bg-white p-8 text-center dark:border-rose-900 dark:bg-[#141414]">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-4 text-lg font-semibold">403 — Supplier Portal Access Required</h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-[#A3A3A3]">{error.message}</p>
          <Link href="/" className="mt-4 inline-block rounded bg-zinc-900 px-4 py-2 text-xs text-white">
            Return Home
          </Link>
        </div>
      );
    }
    throw error;
  }

  const isInternalView =
    actor.permissions.includes(PERMISSIONS.PURCHASING_VIEW) && !actor.supplierId;
  const internalStoreId =
    isInternalView && !actor.isSuperAdmin ? requireStoreScope(actor) : null;
  const settings = await getStoreSettings(internalStoreId ?? actor.storeId);

  if (isInternalView) {
    const dispatches = await prisma.supplierDispatch.findMany({
      where: internalStoreId ? { storeId: internalStoreId } : undefined,
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        po: { select: { poNumber: true, status: true } },
        supplier: { select: { code: true, name: true } },
      },
    });
    return (
      <SupplierPortal
        currencySymbol={settings?.currencySymbol ?? "₹"}
        supplier={null}
        purchaseOrders={[]}
        initialDispatches={dispatches.map((d) => ({
          ...d,
          createdAt: d.createdAt.toISOString(),
        }))}
        canSubmitDispatch={false}
        isInternalView
      />
    );
  }

  if (!actor.supplierId) {
    return (
      <SupplierPortal
        currencySymbol={settings?.currencySymbol ?? "₹"}
        supplier={null}
        purchaseOrders={[]}
        initialDispatches={[]}
        canSubmitDispatch={false}
        isInternalView={false}
      />
    );
  }

  const [supplier, purchaseOrders, dispatches] = await Promise.all([
    prisma.supplier.findUnique({
      where: { id: actor.supplierId },
      select: { id: true, code: true, name: true, email: true, leadTimeDays: true },
    }),
    prisma.purchaseOrder.findMany({
      where: { supplierId: actor.supplierId },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        poNumber: true,
        status: true,
        totalAmount: true,
        createdAt: true,
        warehouse: { select: { code: true, name: true } },
        items: {
          select: {
            id: true,
            orderedQty: true,
            receivedAcceptedQty: true,
            unitCost: true,
            product: { select: { sku: true, name: true, unit: true } },
          },
        },
      },
    }),
    prisma.supplierDispatch.findMany({
      where: { supplierId: actor.supplierId },
      orderBy: { createdAt: "desc" },
      include: { po: { select: { poNumber: true, status: true } } },
    }),
  ]);

  return (
    <SupplierPortal
      currencySymbol={settings?.currencySymbol ?? "₹"}
      supplier={supplier}
      purchaseOrders={purchaseOrders.map((po) => ({
        ...po,
        totalAmount: Number(po.totalAmount),
        createdAt: po.createdAt.toISOString(),
        items: po.items.map((it) => ({ ...it, unitCost: Number(it.unitCost) })),
      }))}
      initialDispatches={dispatches.map((d) => ({
        ...d,
        createdAt: d.createdAt.toISOString(),
      }))}
      canSubmitDispatch={actor.permissions.includes(PERMISSIONS.SUPPLIER_DISPATCH_CREATE)}
      isInternalView={false}
    />
  );
}
