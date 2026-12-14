import { prisma } from "@/lib/prisma";

const DEFAULT_SETTINGS = {
  currencyCode: "INR",
  currencySymbol: "₹",
  adjustmentQtyThreshold: 25,
  adjustmentValueThreshold: 10000,
  issueQtyThreshold: 25,
  issueValueThreshold: 10000,
};

/**
 * Resolves store-scoped currency & threshold settings (`STORE_<storeId>`),
 * falling back to `GLOBAL` and schema defaults if not yet initialized.
 */
export async function getStoreSettings(storeId?: string | null) {
  if (storeId) {
    const storeScoped = await prisma.systemSetting.findUnique({
      where: { id: `STORE_${storeId}` },
    });
    if (storeScoped) {
      return storeScoped;
    }

    const storeRow = await prisma.store.findUnique({
      where: { id: storeId },
      select: {
        currencyCode: true,
        currencySymbol: true,
        adjustmentQtyThreshold: true,
        adjustmentValueThreshold: true,
        issueQtyThreshold: true,
        issueValueThreshold: true,
      },
    });
    if (storeRow) {
      return {
        id: `STORE_${storeId}`,
        ...storeRow,
      };
    }
  }

  return prisma.systemSetting.upsert({
    where: { id: "GLOBAL" },
    update: {},
    create: {
      id: "GLOBAL",
      ...DEFAULT_SETTINGS,
    },
  });
}
