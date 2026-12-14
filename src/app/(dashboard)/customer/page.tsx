import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CustomerPortal } from "@/components/customer-portal";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/server/store-settings";
import { PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function CustomerPortalPage() {
  let actor;
  try {
    actor = await requireAuth(
      [PERMISSIONS.CUSTOMER_PORTAL_VIEW, PERMISSIONS.CUSTOMER_ORDER_MANAGE],
      { resource: "PAGE /customer" },
    );
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto max-w-xl rounded-lg border border-rose-200 bg-white p-8 text-center dark:border-rose-900 dark:bg-[#141414]">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-4 text-lg font-semibold">403 — Customer Portal Access Required</h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-[#A3A3A3]">{error.message}</p>
          <Link href="/" className="mt-4 inline-block rounded bg-zinc-900 px-4 py-2 text-xs text-white">
            Return Home
          </Link>
        </div>
      );
    }
    throw error;
  }

  const canManageOrders = actor.permissions.includes(PERMISSIONS.CUSTOMER_ORDER_MANAGE);
  const managerStoreId = canManageOrders && !actor.isSuperAdmin ? requireStoreScope(actor) : null;

  const [settings, warehouses, products, orders] = await Promise.all([
    getStoreSettings(managerStoreId),
    prisma.warehouse.findMany({
      where: {
        isActive: true,
        ...(managerStoreId
          ? { storeId: managerStoreId }
          : { store: { status: "ACTIVE" } }),
      },
      orderBy: { code: "asc" },
      select: {
        id: true,
        code: true,
        name: true,
        storeId: true,
        store: { select: { id: true, code: true, name: true } },
      },
    }),
    prisma.product.findMany({
      where: {
        status: "ACTIVE",
        ...(managerStoreId
          ? { storeId: managerStoreId }
          : { store: { status: "ACTIVE" } }),
      },
      orderBy: { name: "asc" },
      select: {
        id: true,
        storeId: true,
        sku: true,
        name: true,
        unit: true,
        sellingPrice: true,
        stockBalances: { select: { warehouseId: true, quantityOnHand: true } },
      },
    }),
    prisma.customerOrder.findMany({
      where: canManageOrders
        ? managerStoreId
          ? { storeId: managerStoreId }
          : undefined
        : { customerId: actor.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        customer: { select: { id: true, name: true, email: true, username: true } },
        warehouse: { select: { code: true, name: true } },
        items: {
          include: {
            product: { select: { sku: true, name: true, unit: true } },
          },
        },
      },
    }),
  ]);

  return (
    <CustomerPortal
      currentUserId={actor.id}
      currencySymbol={settings?.currencySymbol ?? "₹"}
      warehouses={warehouses.map((w) => ({
        id: w.id,
        code: w.code,
        name: w.name,
        storeId: w.storeId,
        store: w.store,
      }))}
      catalog={products.map((p) => {
        const stockByWarehouse: Record<string, number> = {};
        for (const sb of p.stockBalances) {
          stockByWarehouse[sb.warehouseId] = sb.quantityOnHand;
        }
        return {
          id: p.id,
          storeId: p.storeId,
          sku: p.sku,
          name: p.name,
          unit: p.unit,
          sellingPrice: Number(p.sellingPrice),
          stockByWarehouse,
        };
      })}
      initialOrders={orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        invoiceNumber: o.invoiceNumber,
        status: o.status,
        paymentStatus: o.paymentStatus,
        totalAmount: Number(o.totalAmount),
        notes: o.notes,
        rejectionReason: o.rejectionReason,
        createdAt: o.createdAt.toISOString(),
        customer: o.customer,
        warehouse: o.warehouse,
        items: o.items.map((it) => ({
          id: it.id,
          qty: it.qty,
          unitPrice: Number(it.unitPrice),
          lineTotal: Number(it.lineTotal),
          product: it.product,
        })),
      }))}
      canCreateOrder={actor.permissions.includes(PERMISSIONS.CUSTOMER_ORDER_CREATE)}
      canManageOrders={canManageOrders}
    />
  );
}
