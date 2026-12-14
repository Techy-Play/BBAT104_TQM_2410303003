import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PosTerminal } from "@/components/pos-terminal";
import { AuthError, ForbiddenError, requireAuth, requireStoreScope } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getStoreSettings } from "@/server/store-settings";
import { PERMISSIONS } from "@/lib/rbac";

export const dynamic = "force-dynamic";

export default async function PosPage() {
  let actor;
  try {
    actor = await requireAuth([PERMISSIONS.POS_ACCESS, PERMISSIONS.POS_HISTORY_VIEW], {
      resource: "PAGE /pos",
    });
  } catch (error) {
    if (error instanceof AuthError) redirect("/api/auth/session-reset");
    if (error instanceof ForbiddenError) {
      return (
        <div className="mx-auto max-w-xl rounded-lg border border-rose-200 bg-white p-8 text-center dark:border-rose-900 dark:bg-[#141414]">
          <ShieldAlert className="mx-auto h-10 w-10 text-rose-600" />
          <h1 className="mt-4 text-lg font-semibold">403 — POS Access Required</h1>
          <p className="mt-2 text-sm text-zinc-600 dark:text-[#A3A3A3]">{error.message}</p>
          <Link href="/" className="mt-4 inline-block rounded bg-zinc-900 px-4 py-2 text-xs text-white">
            Return Home
          </Link>
        </div>
      );
    }
    throw error;
  }

  const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);
  const storeFilter = storeId ? { storeId } : {};

  const canViewAll =
    actor.permissions.includes(PERMISSIONS.ADMIN_AUDIT_VIEW) ||
    actor.permissions.includes(PERMISSIONS.REPORTS_VIEW);

  const [settings, warehouses, products, sales] = await Promise.all([
    getStoreSettings(storeId),
    prisma.warehouse.findMany({
      where: { ...storeFilter, isActive: true },
      orderBy: { code: "asc" },
    }),
    prisma.product.findMany({
      where: { ...storeFilter, status: "ACTIVE" },
      orderBy: { name: "asc" },
      select: {
        id: true,
        sku: true,
        barcode: true,
        name: true,
        unit: true,
        sellingPrice: true,
        stockBalances: { select: { warehouseId: true, quantityOnHand: true } },
      },
    }),
    prisma.posSale.findMany({
      where: {
        ...storeFilter,
        ...(canViewAll ? {} : { cashierId: actor.id }),
      },
      orderBy: { createdAt: "desc" },
      take: 40,
      include: {
        warehouse: { select: { code: true, name: true } },
        cashier: { select: { name: true, username: true } },
        items: {
          include: {
            product: { select: { sku: true, name: true, unit: true } },
          },
        },
        returns: {
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            returnNumber: true,
            reason: true,
            refundAmount: true,
            createdAt: true,
          },
        },
      },
    }),
  ]);

  return (
    <PosTerminal
      currencySymbol={settings?.currencySymbol ?? "₹"}
      warehouses={warehouses.map((w) => ({ id: w.id, code: w.code, name: w.name }))}
      initialProducts={products.map((p) => {
        const stockByWarehouse: Record<string, number> = {};
        for (const sb of p.stockBalances) {
          stockByWarehouse[sb.warehouseId] = sb.quantityOnHand;
        }
        return {
          id: p.id,
          sku: p.sku,
          barcode: p.barcode,
          name: p.name,
          unit: p.unit,
          sellingPrice: Number(p.sellingPrice),
          stockByWarehouse,
        };
      })}
      initialSales={sales.map((s) => ({
        id: s.id,
        saleNumber: s.saleNumber,
        invoiceNumber: s.invoiceNumber,
        customerName: s.customerName,
        customerContact: s.customerContact,
        paymentMethod: s.paymentMethod,
        taxRate: Number(s.taxRate),
        subtotalAmount: Number(s.subtotalAmount),
        taxAmount: Number(s.taxAmount),
        totalAmount: Number(s.totalAmount),
        createdAt: s.createdAt.toISOString(),
        warehouse: s.warehouse,
        cashier: s.cashier,
        items: s.items.map((it) => ({
          id: it.id,
          qty: it.qty,
          returnedQty: it.returnedQty,
          unitPrice: Number(it.unitPrice),
          lineTotal: Number(it.lineTotal),
          product: it.product,
        })),
        returns: s.returns.map((r) => ({
          id: r.id,
          returnNumber: r.returnNumber,
          reason: r.reason,
          refundAmount: Number(r.refundAmount),
          createdAt: r.createdAt.toISOString(),
        })),
      }))}
      canSell={actor.permissions.includes(PERMISSIONS.POS_SELL)}
    />
  );
}
