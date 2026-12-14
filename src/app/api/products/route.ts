import { NextResponse } from "next/server";
import { requireAuth, requireStoreScope } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/rbac";
import { createProductSchema, handleApiError } from "@/lib/validations";
import { createProductOp } from "@/server/catalog";
import {
  explainProductSearchPlan,
  type ProductSearchParams,
  searchProductsOptimized,
} from "@/server/search";

export async function GET(request: Request) {
  const apiStart = performance.now();
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_VIEW, { resource: "GET /api/products" });
    const storeId = actor.isSuperAdmin ? null : requireStoreScope(actor);

    const { searchParams } = new URL(request.url);
    const params: ProductSearchParams = {
      storeId,
      q: searchParams.get("q")?.trim() ?? "",
      categoryId: searchParams.get("categoryId")?.trim() ?? "",
      supplierId: searchParams.get("supplierId")?.trim() ?? "",
      warehouseId: searchParams.get("warehouseId")?.trim() ?? "",
      status: (searchParams.get("status")?.trim() ?? "ALL") as ProductSearchParams["status"],
      stockStatus: (searchParams.get("stockStatus")?.trim() ??
        "ALL") as ProductSearchParams["stockStatus"],
      createdFrom: searchParams.get("createdFrom")?.trim() || undefined,
      createdTo: searchParams.get("createdTo")?.trim() || undefined,
      updatedFrom: searchParams.get("updatedFrom")?.trim() || undefined,
      updatedTo: searchParams.get("updatedTo")?.trim() || undefined,
      sortBy: (searchParams.get("sortBy")?.trim() ?? "createdAt") as ProductSearchParams["sortBy"],
      sortOrder: searchParams.get("sortOrder") === "asc" ? "asc" : "desc",
      page: Math.max(1, Number(searchParams.get("page") ?? 1)),
      pageSize: Math.min(100, Math.max(5, Number(searchParams.get("pageSize") ?? 20))),
    };

    const includePlan = searchParams.get("includePlan") === "1";

    const [searchResult, queryPlan] = await Promise.all([
      searchProductsOptimized(params),
      includePlan ? explainProductSearchPlan(params) : Promise.resolve(null),
    ]);

    const apiMs = Number((performance.now() - apiStart).toFixed(2));

    return NextResponse.json({
      products: searchResult.products,
      pagination: searchResult.pagination,
      timing: {
        dbMs: searchResult.dbMs,
        apiMs,
        searchMethod: searchResult.searchMethod,
      },
      ...(queryPlan ? { queryPlan } : {}),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireAuth(PERMISSIONS.PRODUCT_WRITE, {
      resource: "POST /api/products",
    });

    const body = await request.json();
    const parsed = createProductSchema.parse(body);
    const product = await createProductOp(actor, parsed);

    return NextResponse.json(
      {
        product: {
          ...product,
          costPrice: Number(product.costPrice),
          weightedAvgCost: Number(product.weightedAvgCost),
          sellingPrice: Number(product.sellingPrice),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error);
  }
}
