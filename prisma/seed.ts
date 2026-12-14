import { PrismaClient, type ProductUnit } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEMO_ACCOUNTS } from "../src/lib/demo-accounts";
import { ensureSystemRolesSynced } from "../src/server/rbac-service";
import { applyStockMovements } from "../src/server/stock-engine";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding StockFlow baseline, custom RBAC roles, and stakeholder demo accounts...");

  // 0. Sync all predefined CustomRole records & baseline permissions
  await ensureSystemRolesSynced();
  const dbRoles = await prisma.customRole.findMany({ select: { id: true, code: true } });
  const roleIdByCode = new Map(dbRoles.map((r) => [r.code, r.id]));

  // 0b. Ensure SF-MAIN flagship store and TZ-001 second demo store exist
  const sfMainStore = await prisma.store.upsert({
    where: { code: "SF-MAIN" },
    update: {},
    create: {
      id: "store-sf-main",
      code: "SF-MAIN",
      name: "StockFlow Flagship Store",
      location: "Haldwani, Uttarakhand",
      status: "ACTIVE",
    },
  });

  const tzStore = await prisma.store.upsert({
    where: { code: "TZ-001" },
    update: {},
    create: {
      id: "store-tz-001",
      code: "TZ-001",
      name: "TechZone Electronics",
      location: "Haldwani, Uttarakhand",
      status: "ACTIVE",
    },
  });

  const storeIdByCode = new Map<string, string>([
    ["SF-MAIN", sfMainStore.id],
    ["TZ-001", tzStore.id],
  ]);

  // 1. Seed stakeholder demo accounts safely without overwriting existing user passwords
  const seededUsers: Record<string, string> = {};
  const seededUsersByUsername: Record<string, string> = {};
  for (const account of DEMO_ACCOUNTS) {
    const customRoleId = roleIdByCode.get(account.role) ?? null;
    const isExternalOrPlatform =
      account.role === "SUPER_ADMIN" ||
      account.role === "B2B_CUSTOMER" ||
      account.role === "SUPPLIER";
    const resolvedStoreId = isExternalOrPlatform
      ? null
      : storeIdByCode.get(account.storeCode ?? "SF-MAIN") ?? sfMainStore.id;

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [{ email: account.email }, { username: account.username }],
      },
      select: { id: true },
    });

    if (existingUser) {
      const updated = await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          name: account.name,
          username: account.username,
          department: account.department,
          role: account.role,
          customRoleId,
          storeId: resolvedStoreId,
          isActive: true,
        },
        select: { id: true },
      });
      seededUsers[account.role] = updated.id;
      seededUsersByUsername[account.username] = updated.id;
    } else {
      const passwordHash = await bcrypt.hash(account.password, 10);
      const created = await prisma.user.create({
        data: {
          email: account.email,
          username: account.username,
          name: account.name,
          department: account.department,
          role: account.role,
          customRoleId,
          storeId: resolvedStoreId,
          passwordHash,
          isActive: true,
          tokenVersion: 1,
        },
        select: { id: true },
      });
      seededUsers[account.role] = created.id;
      seededUsersByUsername[account.username] = created.id;
    }
  }

  const adminId = seededUsersByUsername.mega3ac ?? seededUsers.ADMIN!;
  const tzAdminId = seededUsersByUsername.tz_admin ?? adminId;
  const inventoryManagerId = seededUsers.INVENTORY_MANAGER!;

  // 2. Seed global SystemSetting (DEC-18 + Milestone 3 issue thresholds)
  await prisma.systemSetting.upsert({
    where: { id: "GLOBAL" },
    update: {},
    create: {
      id: "GLOBAL",
      currencyCode: "INR",
      currencySymbol: "₹",
      adjustmentQtyThreshold: 25,
      adjustmentValueThreshold: 10000.0,
      issueQtyThreshold: 25,
      issueValueThreshold: 10000.0,
      updatedById: adminId,
    },
  });

  // 3. Seed Warehouses & Bin Locations
  const warehouseDefs = [
    {
      code: "WH-MAIN",
      name: "Main Central Warehouse",
      address: "Plot 14, Industrial Estate, Haldwani",
      locations: [
        { code: "A1-R1", zone: "Zone A", description: "Heavy Rack 1" },
        { code: "A1-R2", zone: "Zone A", description: "Heavy Rack 2" },
        { code: "B1-BIN1", zone: "Zone B", description: "Small Parts Bins" },
      ],
    },
    {
      code: "WH-NORTH",
      name: "North Distribution Hub",
      address: "Sector 4, Logistics Park, Rudrapur",
      locations: [
        { code: "N1-R1", zone: "North Bay", description: "Bulk Pallet Rack" },
        { code: "N2-R1", zone: "North Bay", description: "Overflow Shelf" },
      ],
    },
    {
      code: "WH-DISP",
      name: "Retail Dispatch Store",
      address: "Block C, Campus Supply Wing",
      locations: [
        { code: "D1-CTR", zone: "Dispatch", description: "Issue Counter Staging" },
      ],
    },
  ];

  const warehouseMap: Record<string, string> = {};
  for (const wh of warehouseDefs) {
    const createdWh = await prisma.warehouse.upsert({
      where: { storeId_code: { storeId: sfMainStore.id, code: wh.code } },
      update: { name: wh.name, address: wh.address, isActive: true },
      create: {
        storeId: sfMainStore.id,
        code: wh.code,
        name: wh.name,
        address: wh.address,
        isActive: true,
      },
    });
    warehouseMap[wh.code] = createdWh.id;

    for (const loc of wh.locations) {
      await prisma.warehouseLocation.upsert({
        where: {
          warehouseId_code: {
            warehouseId: createdWh.id,
            code: loc.code,
          },
        },
        update: { zone: loc.zone, description: loc.description },
        create: {
          warehouseId: createdWh.id,
          code: loc.code,
          zone: loc.zone,
          description: loc.description,
        },
      });
    }
  }

  // 4. Seed Categories
  const categoryDefs = [
    { code: "ELEC", name: "Electronics & Sensors", description: "Controllers, meters, and electronic spares" },
    { code: "MECH", name: "Mechanical & Fasteners", description: "Bearings, bolts, couplings, and shafts" },
    { code: "PACK", name: "Packaging Materials", description: "Cartons, strapping, labels, and tape" },
    { code: "SAFE", name: "Safety & PPE", description: "Helmets, gloves, goggles, and harnesses" },
    { code: "CONS", name: "Consumables & Lubricants", description: "Oils, coolants, adhesives, and shop supplies" },
  ];

  const categoryMap: Record<string, string> = {};
  for (const cat of categoryDefs) {
    const createdCat = await prisma.category.upsert({
      where: { storeId_code: { storeId: sfMainStore.id, code: cat.code } },
      update: { name: cat.name, description: cat.description },
      create: { ...cat, storeId: sfMainStore.id },
    });
    categoryMap[cat.code] = createdCat.id;
  }

  // 5. Seed Suppliers
  const supplierDefs = [
    {
      code: "SUP-APEX",
      name: "Apex Industrial Supplies Pvt. Ltd.",
      contactPerson: "Vikram Malhotra",
      email: "orders@apexindustrial.demo",
      phone: "+91-98110-11223",
      address: "Okhla Industrial Area Phase II, New Delhi",
      leadTimeDays: 5,
    },
    {
      code: "SUP-BHARAT",
      name: "Bharat Precision Components",
      contactPerson: "Sunita Rawat",
      email: "sales@bharatprecision.demo",
      phone: "+91-97560-44556",
      address: "SIDCUL Industrial Estate, Pantnagar",
      leadTimeDays: 3,
    },
    {
      code: "SUP-NOVA",
      name: "Nova Pack & Safety Systems",
      contactPerson: "Deepak Negi",
      email: "supply@novapack.demo",
      phone: "+91-94120-77889",
      address: "Transport Nagar, Haldwani",
      leadTimeDays: 4,
    },
  ];

  const supplierMap: Record<string, string> = {};
  for (const sup of supplierDefs) {
    const createdSup = await prisma.supplier.upsert({
      where: { storeId_code: { storeId: sfMainStore.id, code: sup.code } },
      update: {
        name: sup.name,
        contactPerson: sup.contactPerson,
        email: sup.email,
        phone: sup.phone,
        address: sup.address,
        leadTimeDays: sup.leadTimeDays,
        status: "ACTIVE",
      },
      create: { ...sup, storeId: sfMainStore.id },
    });
    supplierMap[sup.code] = createdSup.id;
  }

  // 6. Seed 12 Realistic Products with Immutable OPENING_STOCK movements (only if SKU missing)
  const productSeeds: Array<{
    sku: string;
    barcode: string;
    name: string;
    description: string;
    categoryCode: string;
    supplierCode: string;
    unit: ProductUnit;
    costPrice: number;
    sellingPrice: number;
    minStockLevel: number;
    reorderQty: number;
    openingWhCode: string;
    openingQty: number;
  }> = [
    {
      sku: "EL-PROX-101",
      barcode: "8901001001011",
      name: "Inductive Proximity Sensor M12 NPN",
      description: "24V DC shielded industrial proximity switch, 4mm sensing range",
      categoryCode: "ELEC",
      supplierCode: "SUP-APEX",
      unit: "PCS",
      costPrice: 420,
      sellingPrice: 590,
      minStockLevel: 20,
      reorderQty: 50,
      openingWhCode: "WH-MAIN",
      openingQty: 85,
    },
    {
      sku: "EL-PLC-204",
      barcode: "8901001002049",
      name: "Compact DIN-Rail PLC Relay Module 24V",
      description: "8-channel industrial relay module with optocoupler isolation",
      categoryCode: "ELEC",
      supplierCode: "SUP-APEX",
      unit: "PCS",
      costPrice: 1450,
      sellingPrice: 1890,
      minStockLevel: 10,
      reorderQty: 25,
      openingWhCode: "WH-MAIN",
      openingQty: 24,
    },
    {
      sku: "EL-MMTR-308",
      barcode: "8901001003084",
      name: "Digital Clamp Multimeter True-RMS",
      description: "600V AC/DC clamp meter with backlight and continuity buzzer",
      categoryCode: "ELEC",
      supplierCode: "SUP-APEX",
      unit: "PCS",
      costPrice: 2200,
      sellingPrice: 2850,
      minStockLevel: 8,
      reorderQty: 15,
      openingWhCode: "WH-DISP",
      openingQty: 12,
    },
    {
      sku: "MC-BRG-6205",
      barcode: "8902002006205",
      name: "Deep Groove Ball Bearing 6205-2RS",
      description: "Double rubber-sealed high-speed bearing 25x52x15mm",
      categoryCode: "MECH",
      supplierCode: "SUP-BHARAT",
      unit: "PCS",
      costPrice: 185,
      sellingPrice: 260,
      minStockLevel: 40,
      reorderQty: 100,
      openingWhCode: "WH-MAIN",
      openingQty: 140,
    },
    {
      sku: "MC-BLT-M10",
      barcode: "8902002001019",
      name: "SS304 Hex Flange Bolt M10x40 (Box/50)",
      description: "Stainless steel corrosion-resistant flange bolts, pack of 50",
      categoryCode: "MECH",
      supplierCode: "SUP-BHARAT",
      unit: "BOX",
      costPrice: 640,
      sellingPrice: 820,
      minStockLevel: 15,
      reorderQty: 40,
      openingWhCode: "WH-NORTH",
      openingQty: 32,
    },
    {
      sku: "MC-CPL-042",
      barcode: "8902002000425",
      name: "Flexible Jaw Shaft Coupling L-095",
      description: "Sintered iron coupling with polyurethane spider insert",
      categoryCode: "MECH",
      supplierCode: "SUP-BHARAT",
      unit: "SET",
      costPrice: 510,
      sellingPrice: 710,
      minStockLevel: 12,
      reorderQty: 30,
      openingWhCode: "WH-MAIN",
      openingQty: 9, // intentionally below minStockLevel for low-stock visibility
    },
    {
      sku: "PK-CTN-5PLY",
      barcode: "8903003005011",
      name: "5-Ply Corrugated Shipping Carton 18x14x12",
      description: "Heavy-duty kraft shipping box for industrial parts",
      categoryCode: "PACK",
      supplierCode: "SUP-NOVA",
      unit: "PCS",
      costPrice: 48,
      sellingPrice: 72,
      minStockLevel: 100,
      reorderQty: 300,
      openingWhCode: "WH-NORTH",
      openingQty: 260,
    },
    {
      sku: "PK-STR-12MM",
      barcode: "8903003001204",
      name: "PP Box Strapping Roll 12mm x 2000m",
      description: "Semi-automatic virgin polypropylene pallet strapping coil",
      categoryCode: "PACK",
      supplierCode: "SUP-NOVA",
      unit: "PCS",
      costPrice: 780,
      sellingPrice: 990,
      minStockLevel: 10,
      reorderQty: 20,
      openingWhCode: "WH-NORTH",
      openingQty: 18,
    },
    {
      sku: "SF-HLM-001",
      barcode: "8904004000018",
      name: "ABS Ratchet Safety Helmet Yellow",
      description: "IS 2925 certified ventilated industrial safety hard hat",
      categoryCode: "SAFE",
      supplierCode: "SUP-NOVA",
      unit: "PCS",
      costPrice: 290,
      sellingPrice: 410,
      minStockLevel: 25,
      reorderQty: 60,
      openingWhCode: "WH-DISP",
      openingQty: 45,
    },
    {
      sku: "SF-GLV-NIT",
      barcode: "8904004000223",
      name: "Cut-Resistant Nitrile Coated Gloves (Pair)",
      description: "EN388 Level 5 grip gloves for metal & warehouse handling",
      categoryCode: "SAFE",
      supplierCode: "SUP-NOVA",
      unit: "PCS",
      costPrice: 135,
      sellingPrice: 195,
      minStockLevel: 50,
      reorderQty: 120,
      openingWhCode: "WH-DISP",
      openingQty: 30, // intentionally below minStockLevel
    },
    {
      sku: "CN-LUB-46",
      barcode: "8905005000466",
      name: "Hydraulic Anti-Wear Oil ISO VG 46 (20L)",
      description: "High-viscosity-index hydraulic fluid 20-liter drum",
      categoryCode: "CONS",
      supplierCode: "SUP-BHARAT",
      unit: "LTR",
      costPrice: 210,
      sellingPrice: 280,
      minStockLevel: 40,
      reorderQty: 100,
      openingWhCode: "WH-MAIN",
      openingQty: 100,
    },
    {
      sku: "CN-CLN-500",
      barcode: "8905005005003",
      name: "Electrical Contact Cleaner Spray 500ml",
      description: "Fast-drying residue-free precision electronics cleaner",
      categoryCode: "CONS",
      supplierCode: "SUP-APEX",
      unit: "PCS",
      costPrice: 245,
      sellingPrice: 340,
      minStockLevel: 20,
      reorderQty: 50,
      openingWhCode: "WH-MAIN",
      openingQty: 55,
    },
  ];

  for (const item of productSeeds) {
    const existing = await prisma.product.findUnique({
      where: { storeId_sku: { storeId: sfMainStore.id, sku: item.sku } },
      select: { id: true },
    });
    if (existing) {
      continue;
    }

    await prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          storeId: sfMainStore.id,
          sku: item.sku,
          barcode: item.barcode,
          name: item.name,
          description: item.description,
          categoryId: categoryMap[item.categoryCode]!,
          preferredSupplierId: supplierMap[item.supplierCode]!,
          unit: item.unit,
          costPrice: item.costPrice,
          weightedAvgCost: item.costPrice,
          sellingPrice: item.sellingPrice,
          minStockLevel: item.minStockLevel,
          reorderQty: item.reorderQty,
          status: "ACTIVE",
          createdById: inventoryManagerId,
        },
      });

      if (item.openingQty > 0) {
        await applyStockMovements(tx, [
          {
            productId: product.id,
            warehouseId: warehouseMap[item.openingWhCode]!,
            type: "OPENING_STOCK",
            quantityDelta: item.openingQty,
            unitCost: item.costPrice,
            referenceDocType: "PRODUCT_INIT",
            referenceDocId: product.id,
            referenceCode: `INIT-${product.sku}`,
            reason: "Initial catalog seed opening balance",
            performedById: inventoryManagerId,
          },
        ]);
      }
    });
  }

  // 7. Seed baseline FMEA records (only if empty)
  const existingFmeaCount = await prisma.fmeaItem.count();
  if (existingFmeaCount === 0) {
    await prisma.fmeaItem.createMany({
      data: [
        {
          processStep: "Material Issue / Stock Out",
          failureMode: "Concurrent requests oversell available stock into negative balance",
          potentialEffect: "Phantom inventory, unfulfilled orders, inaccurate valuation",
          potentialCause: "Read-then-write race condition without row locking",
          severity: 9,
          occurrence: 4,
          detection: 5,
          rpn: 180,
          pokaYokeControl: "ON CONFLICT DO NOTHING + SELECT ... FOR UPDATE row lock inside Prisma $transaction + DB CHECK >= 0",
          mitigationAction: "Enforce serialized atomic stock engine and concurrent integration tests",
          ownerRole: "INVENTORY_MANAGER",
        },
        {
          processStep: "Goods Receiving (GRN)",
          failureMode: "Duplicate GRN submission double-credits warehouse stock",
          potentialEffect: "Inflated inventory & erroneous Weighted Average Cost",
          potentialCause: "Double-click submit or network retry without idempotency",
          severity: 8,
          occurrence: 5,
          detection: 4,
          rpn: 160,
          pokaYokeControl: "Unique idempotencyKey constraint + remaining PO orderedQty validation",
          mitigationAction: "Generate per-form UUID idempotency key and reject duplicate GRN submissions",
          ownerRole: "STOREKEEPER",
        },
        {
          processStep: "Catalog Search & Retrieval (Q13)",
          failureMode: "Unindexed wildcard queries degrade search response time on large catalogs",
          potentialEffect: "Slow operator lookup, queue delays at dispatch counter",
          potentialCause: "Sequential table scans and N+1 Prisma relations",
          severity: 7,
          occurrence: 6,
          detection: 3,
          rpn: 126,
          pokaYokeControl: "BTREE + PostgreSQL pg_trgm GIN indexes, selective projections, pagination",
          mitigationAction: "Verify query latency via isolated 1k/10k/25k Benchmark Lab",
          ownerRole: "ADMIN",
        },
        {
          processStep: "Approval & RBAC Governance",
          failureMode: "Requester approves own Purchase Order, Large Issue, or Stock Adjustment",
          potentialEffect: "Unauthorized write-offs, unapproved bulk stock depletion, or procurement fraud",
          potentialCause: "Missing server-side segregation-of-duties validation",
          severity: 9,
          occurrence: 3,
          detection: 4,
          rpn: 108,
          pokaYokeControl: "Universal assertNotSelfApproval() + server-side requireAuth() RBAC",
          mitigationAction: "Log AUTH_DENIED events to AuditLog and test unauthorized actions",
          ownerRole: "ADMIN",
        },
      ],
    });
  }

  // 8. Bind vendor1 SUPPLIER account to SUP-APEX and seed sample APPROVED PO for Supplier Portal
  const apexSupplierId = supplierMap["SUP-APEX"];
  const purchaseUserId = seededUsers.PURCHASE_MANAGER ?? adminId;
  const vendorUserId = seededUsers.SUPPLIER;
  if (apexSupplierId && vendorUserId) {
    await prisma.user.update({
      where: { id: vendorUserId },
      data: { supplierId: apexSupplierId },
    });

    const existingVendorPo = await prisma.purchaseOrder.findUnique({
      where: { storeId_poNumber: { storeId: sfMainStore.id, poNumber: "PO-SEED-APEX-01" } },
      select: { id: true },
    });
    if (!existingVendorPo) {
      const firstApexProduct = await prisma.product.findFirst({
        where: { storeId: sfMainStore.id, sku: "EL-PROX-101" },
        select: { id: true, costPrice: true },
      });
      if (firstApexProduct && warehouseMap["WH-MAIN"]) {
        const unitCost = Number(firstApexProduct.costPrice);
        await prisma.purchaseOrder.create({
          data: {
            storeId: sfMainStore.id,
            poNumber: "PO-SEED-APEX-01",
            supplierId: apexSupplierId,
            warehouseId: warehouseMap["WH-MAIN"],
            status: "APPROVED",
            totalAmount: unitCost * 20,
            createdById: purchaseUserId,
            approvedById: adminId,
            approvedAt: new Date(),
            notes: "Seeded APPROVED PO for Supplier Portal demonstration",
            items: {
              create: [
                {
                  productId: firstApexProduct.id,
                  orderedQty: 20,
                  unitCost,
                },
              ],
            },
          },
        });
      }
    }
  }

  // 11. Seed isolated demonstration catalog & warehouse for TZ-001 (TechZone Electronics)
  const tzWhCount = await prisma.warehouse.count({ where: { storeId: tzStore.id } });
  if (tzWhCount === 0) {
    const tzWh = await prisma.warehouse.create({
      data: {
        storeId: tzStore.id,
        code: "TZ-WH-MAIN",
        name: "TechZone Main Storefront",
        address: "Nainital Road, Haldwani, Uttarakhand",
        isActive: true,
        locations: {
          create: [{ code: "TZ-A1", zone: "Showroom", description: "Electronics Display & Dispatch" }],
        },
      },
    });
    const tzCat = await prisma.category.upsert({
      where: { storeId_code: { storeId: tzStore.id, code: "TZ-PERIPH" } },
      update: {},
      create: {
        storeId: tzStore.id,
        code: "TZ-PERIPH",
        name: "TechZone Peripherals",
        description: "Computer peripherals & office electronics",
      },
    });
    const tzProducts = [
      {
        sku: "TZ-KB-101",
        name: "Mechanical Keyboard RGB",
        costPrice: 1850,
        sellingPrice: 2799,
        openingQty: 60,
      },
      {
        sku: "TZ-MS-202",
        name: "Wireless Ergonomic Mouse",
        costPrice: 650,
        sellingPrice: 1099,
        openingQty: 90,
      },
    ];
    for (const p of tzProducts) {
      const createdProd = await prisma.product.upsert({
        where: { storeId_sku: { storeId: tzStore.id, sku: p.sku } },
        update: {},
        create: {
          storeId: tzStore.id,
          sku: p.sku,
          name: p.name,
          categoryId: tzCat.id,
          unit: "PCS",
          costPrice: p.costPrice,
          weightedAvgCost: p.costPrice,
          sellingPrice: p.sellingPrice,
          minStockLevel: 15,
          reorderQty: 40,
          status: "ACTIVE",
          createdById: tzAdminId,
        },
      });
      await prisma.$transaction(async (tx) => {
        await applyStockMovements(tx, [
          {
            productId: createdProd.id,
            warehouseId: tzWh.id,
            type: "OPENING_STOCK",
            quantityDelta: p.openingQty,
            unitCost: p.costPrice,
            referenceDocType: "PRODUCT_INIT",
            referenceDocId: createdProd.id,
            referenceCode: p.sku,
            reason: "TechZone Electronics initial demo stock",
            performedById: tzAdminId,
          },
        ]);
      });
    }
  }

  console.log("Seed completed successfully.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
