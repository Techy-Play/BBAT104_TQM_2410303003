import { describe, expect, it } from "vitest";
import { canHandleComplaint, resolveComplaintAssignee } from "@/lib/complaint-routing";

describe("Complaint Category & Role-Hierarchy Routing", () => {
  it("routes Platform UI/UX and Functionality complaints directly to SUPER_ADMIN", () => {
    expect(resolveComplaintAssignee("PLATFORM_UI_UX", "STOREKEEPER")).toBe("SUPER_ADMIN");
    expect(resolveComplaintAssignee("PLATFORM_UI_UX", "ADMIN")).toBe("SUPER_ADMIN");
    expect(resolveComplaintAssignee("PLATFORM_FUNCTIONALITY", "BILLING_CASHIER")).toBe("SUPER_ADMIN");
    expect(resolveComplaintAssignee("PLATFORM_FUNCTIONALITY", "B2B_CUSTOMER")).toBe("SUPER_ADMIN");
  });

  it("routes Product/Inventory and Supplier complaints according to role hierarchy", () => {
    expect(resolveComplaintAssignee("PRODUCT_QUALITY", "BILLING_CASHIER")).toBe("INVENTORY_MANAGER");
    expect(resolveComplaintAssignee("PRODUCT_QUALITY", "B2B_CUSTOMER")).toBe("INVENTORY_MANAGER");
    expect(resolveComplaintAssignee("PRODUCT_QUALITY", "INVENTORY_MANAGER")).toBe("ADMIN");
    expect(resolveComplaintAssignee("PRODUCT_QUALITY", "ADMIN")).toBe("SUPER_ADMIN");

    expect(resolveComplaintAssignee("SUPPLIER_PROCUREMENT", "STOREKEEPER")).toBe("PURCHASE_MANAGER");
    expect(resolveComplaintAssignee("SUPPLIER_PROCUREMENT", "PURCHASE_MANAGER")).toBe("ADMIN");
    expect(resolveComplaintAssignee("SUPPLIER_PROCUREMENT", "ADMIN")).toBe("SUPER_ADMIN");
  });

  it("routes OTHER and STORE_INTERNAL to Store Admin for store users, and to SUPER_ADMIN when filed by Store Admin", () => {
    expect(resolveComplaintAssignee("OTHER", "STOREKEEPER")).toBe("ADMIN");
    expect(resolveComplaintAssignee("OTHER", "INVENTORY_MANAGER")).toBe("ADMIN");
    expect(resolveComplaintAssignee("OTHER", "B2B_CUSTOMER")).toBe("ADMIN");
    expect(resolveComplaintAssignee("OTHER", "ADMIN")).toBe("SUPER_ADMIN");
    expect(resolveComplaintAssignee("STORE_INTERNAL", "ADMIN")).toBe("SUPER_ADMIN");
  });

  it("enforces store isolation and no-self-handling in canHandleComplaint", () => {
    expect(
      canHandleComplaint(
        { id: "u-admin-1", role: "ADMIN", storeId: "store-1", isSuperAdmin: false },
        { storeId: "store-1", assignedRole: "ADMIN", createdById: "u-staff-1" },
      ),
    ).toBe(true);

    // Store Admin cannot handle another store's complaint
    expect(
      canHandleComplaint(
        { id: "u-admin-1", role: "ADMIN", storeId: "store-1", isSuperAdmin: false },
        { storeId: "store-2", assignedRole: "ADMIN", createdById: "u-staff-2" },
      ),
    ).toBe(false);

    // Store Admin cannot handle complaints routed to SUPER_ADMIN
    expect(
      canHandleComplaint(
        { id: "u-admin-1", role: "ADMIN", storeId: "store-1", isSuperAdmin: false },
        { storeId: "store-1", assignedRole: "SUPER_ADMIN", createdById: "u-admin-1" },
      ),
    ).toBe(false);

    // Platform Super Admin handles SUPER_ADMIN-assigned complaints
    expect(
      canHandleComplaint(
        { id: "u-super", role: "SUPER_ADMIN", storeId: null, isSuperAdmin: true },
        { storeId: "store-1", assignedRole: "SUPER_ADMIN", createdById: "u-admin-1" },
      ),
    ).toBe(true);
  });
});
