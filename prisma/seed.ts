import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { DEMO_ACCOUNTS } from "../src/lib/demo-accounts";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding StockFlow Milestone 2 baseline...");

  // 1. Seed 4 independent demo accounts
  const seededUsers: Record<string, string> = {};
  for (const account of DEMO_ACCOUNTS) {
    const passwordHash = await bcrypt.hash(account.password, 10);
    const user = await prisma.user.upsert({
      where: { email: account.email },
      update: {
        name: account.name,
        role: account.role,
        passwordHash,
        isActive: true,
      },
      create: {
        email: account.email,
        name: account.name,
        role: account.role,
        passwordHash,
        isActive: true,
        tokenVersion: 1,
      },
    });
    seededUsers[account.role] = user.id;
  }

  const adminId = seededUsers.ADMIN;

  // 2. Seed global SystemSetting (OQ-05: INR ₹, 25 units, ₹10,000)
  await prisma.systemSetting.upsert({
    where: { id: "GLOBAL" },
    update: {},
    create: {
      id: "GLOBAL",
      currencyCode: "INR",
      currencySymbol: "₹",
      adjustmentQtyThreshold: 25,
      adjustmentValueThreshold: 10000.0,
      updatedById: adminId,
    },
  });

  // 3. Seed Warehouses & Bin Locations
  const warehouses = [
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

  for (const wh of warehouses) {
    const createdWh = await prisma.warehouse.upsert({
      where: { code: wh.code },
      update: { name: wh.name, address: wh.address, isActive: true },
      create: {
        code: wh.code,
        name: wh.name,
        address: wh.address,
        isActive: true,
      },
    });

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
  const categories = [
    { code: "ELEC", name: "Electronics & Sensors", description: "Controllers, meters, and electronic spares" },
    { code: "MECH", name: "Mechanical & Fasteners", description: "Bearings, bolts, couplings, and shafts" },
    { code: "PACK", name: "Packaging Materials", description: "Cartons, strapping, labels, and tape" },
    { code: "SAFE", name: "Safety & PPE", description: "Helmets, gloves, goggles, and harnesses" },
    { code: "CONS", name: "Consumables & Lubricants", description: "Oils, coolants, adhesives, and shop supplies" },
  ];

  for (const cat of categories) {
    await prisma.category.upsert({
      where: { code: cat.code },
      update: { name: cat.name, description: cat.description },
      create: cat,
    });
  }

  // 5. Seed Suppliers
  const suppliers = [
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

  for (const sup of suppliers) {
    await prisma.supplier.upsert({
      where: { code: sup.code },
      update: {
        name: sup.name,
        contactPerson: sup.contactPerson,
        email: sup.email,
        phone: sup.phone,
        address: sup.address,
        leadTimeDays: sup.leadTimeDays,
        status: "ACTIVE",
      },
      create: sup,
    });
  }

  // 6. Seed baseline FMEA records (only if empty)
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
          pokaYokeControl: "SELECT ... FOR UPDATE row lock inside Prisma $transaction + DB CHECK >= 0",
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
          failureMode: "Requester approves own Purchase Order or Stock Adjustment",
          potentialEffect: "Unauthorized write-offs or procurement fraud",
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
