"use client";

import type { PaymentMethod } from "@prisma/client";
import { Download, Plus, Receipt, RotateCcw, Search, ShoppingBag, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAppUi } from "@/components/providers";
import { FormattedDateTime } from "@/components/ui/formatted-date";
import { LoadingButton } from "@/components/ui/loading";
import { formatUtcDateTime } from "@/lib/format";
import { downloadDocumentPdf } from "@/lib/invoice-pdf";

export interface PosProductOption {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  unit: string;
  sellingPrice: number;
  stockByWarehouse: Record<string, number>;
}

export interface PosWarehouseOption {
  id: string;
  code: string;
  name: string;
}

export interface PosSaleRecord {
  id: string;
  saleNumber: string;
  invoiceNumber: string;
  customerName: string;
  customerContact: string | null;
  paymentMethod: PaymentMethod;
  taxRate: number;
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
  createdAt: string;
  warehouse: { code: string; name: string };
  cashier: { name: string; username: string | null };
  items: Array<{
    id: string;
    qty: number;
    returnedQty: number;
    unitPrice: number;
    lineTotal: number;
    product: { sku: string; name: string; unit: string };
  }>;
  returns: Array<{
    id: string;
    returnNumber: string;
    reason: string;
    refundAmount: number;
    createdAt: string;
  }>;
}

interface PosTerminalProps {
  currencySymbol: string;
  warehouses: PosWarehouseOption[];
  initialProducts: PosProductOption[];
  initialSales: PosSaleRecord[];
  canSell: boolean;
}

export function PosTerminal({
  currencySymbol,
  warehouses,
  initialProducts,
  initialSales,
  canSell,
}: PosTerminalProps) {
  const { pushToast } = useAppUi();

  const [products, setProducts] = useState<PosProductOption[]>(initialProducts);
  const [sales, setSales] = useState<PosSaleRecord[]>(initialSales);
  const [warehouseId, setWarehouseId] = useState(
    warehouses.find((w) => w.code === "WH-DISP")?.id ?? warehouses[0]?.id ?? "",
  );
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<Array<{ productId: string; qty: number }>>([]);
  const [customerName, setCustomerName] = useState("Walk-In Customer");
  const [customerContact, setCustomerContact] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("CASH");
  const [taxRate, setTaxRate] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Array<HTMLTableRowElement | null>>([]);
  const addBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  // Return dialog state
  const [returningSale, setReturningSale] = useState<PosSaleRecord | null>(null);
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, string>>({});
  const [returnReason, setReturnReason] = useState("");
  const [submittingReturn, setSubmittingReturn] = useState(false);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.barcode ?? "").toLowerCase().includes(q)
      );
    });
  }, [products, search]);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const effectiveHighlightedIndex = useMemo(() => {
    if (filteredProducts.length === 0) return -1;
    if (highlightedIndex >= 0 && highlightedIndex < filteredProducts.length) {
      return highlightedIndex;
    }
    const firstInStock = filteredProducts.findIndex(
      (p) => (p.stockByWarehouse[warehouseId] ?? 0) > 0,
    );
    return firstInStock >= 0 ? firstInStock : 0;
  }, [filteredProducts, highlightedIndex, warehouseId]);

  useEffect(() => {
    const firstInStock = filteredProducts.findIndex(
      (p) => (p.stockByWarehouse[warehouseId] ?? 0) > 0,
    );
    setHighlightedIndex(firstInStock >= 0 ? firstInStock : 0);
  }, [search, warehouseId, filteredProducts]);

  useEffect(() => {
    function handleGlobalKeyDown(e: KeyboardEvent) {
      if (returningSale) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "i") {
        e.preventDefault();
        const input = searchInputRef.current;
        if (input) {
          input.focus();
          input.select();
          input.scrollIntoView({ block: "nearest", behavior: "smooth" });
        }
      }
    }
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [returningSale]);

  function moveHighlight(delta: number) {
    if (filteredProducts.length === 0) return;
    const base = effectiveHighlightedIndex >= 0 ? effectiveHighlightedIndex : 0;
    const next = (base + delta + filteredProducts.length) % filteredProducts.length;
    setHighlightedIndex(next);
    rowRefs.current[next]?.scrollIntoView({ block: "nearest" });
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveHighlight(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveHighlight(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target =
        effectiveHighlightedIndex >= 0 ? filteredProducts[effectiveHighlightedIndex] : undefined;
      if (!target || !canSell) return;
      if (getAvailable(target.id) <= 0) return;
      addToCart(target.id);
      if (search.trim().length > 0) {
        searchInputRef.current?.select();
      }
    } else if (e.key === "Escape") {
      if (search) {
        e.preventDefault();
        setSearch("");
      } else {
        searchInputRef.current?.blur();
      }
    }
  }

  function handleRowActionKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      for (let offset = 1; offset <= filteredProducts.length; offset++) {
        const next = (idx + offset) % filteredProducts.length;
        const btn = addBtnRefs.current[next];
        if (btn && !btn.disabled) {
          setHighlightedIndex(next);
          btn.focus();
          rowRefs.current[next]?.scrollIntoView({ block: "nearest" });
          break;
        }
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      for (let offset = 1; offset <= filteredProducts.length; offset++) {
        const prev = (idx - offset + filteredProducts.length) % filteredProducts.length;
        const btn = addBtnRefs.current[prev];
        if (btn && !btn.disabled) {
          setHighlightedIndex(prev);
          btn.focus();
          rowRefs.current[prev]?.scrollIntoView({ block: "nearest" });
          break;
        }
      }
    }
  }

  function getAvailable(productId: string): number {
    return productMap.get(productId)?.stockByWarehouse[warehouseId] ?? 0;
  }

  function addToCart(productId: string) {
    const available = getAvailable(productId);
    if (available <= 0) {
      pushToast({
        type: "error",
        title: "Out of stock",
        message: "Zero units available at selected warehouse.",
      });
      return;
    }
    setCart((prev) => {
      const existing = prev.find((l) => l.productId === productId);
      if (existing) {
        if (existing.qty + 1 > available) {
          pushToast({
            type: "error",
            title: "Stock limit reached",
            message: `Only ${available} unit(s) available.`,
          });
          return prev;
        }
        return prev.map((l) => (l.productId === productId ? { ...l, qty: l.qty + 1 } : l));
      }
      return [...prev, { productId, qty: 1 }];
    });
  }

  function updateQty(productId: string, nextQty: number) {
    const available = getAvailable(productId);
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((l) => l.productId !== productId));
      return;
    }
    if (nextQty > available) {
      pushToast({
        type: "error",
        title: "Insufficient stock",
        message: `Maximum available at selected counter is ${available}.`,
      });
      return;
    }
    setCart((prev) => prev.map((l) => (l.productId === productId ? { ...l, qty: nextQty } : l)));
  }

  const cartSubtotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      const prod = productMap.get(item.productId);
      return sum + (prod ? prod.sellingPrice * item.qty : 0);
    }, 0);
  }, [cart, productMap]);

  const cartTaxAmount = useMemo(
    () => Number(((cartSubtotal * taxRate) / 100).toFixed(2)),
    [cartSubtotal, taxRate],
  );
  const cartTotal = useMemo(
    () => Number((cartSubtotal + cartTaxAmount).toFixed(2)),
    [cartSubtotal, cartTaxAmount],
  );

  async function handleCheckout(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!canSell || cart.length === 0) return;

    setSubmitting(true);
    try {
      const res = await fetch("/api/pos/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          warehouseId,
          customerName,
          customerContact,
          paymentMethod,
          taxRate,
          items: cart,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "Billing blocked", message: data.error });
        return;
      }

      const soldMap = new Map(cart.map((c) => [c.productId, c.qty]));
      setProducts((prev) =>
        prev.map((p) => {
          const sold = soldMap.get(p.id);
          if (!sold) return p;
          return {
            ...p,
            stockByWarehouse: {
              ...p.stockByWarehouse,
              [warehouseId]: Math.max(0, (p.stockByWarehouse[warehouseId] ?? 0) - sold),
            },
          };
        }),
      );

      const newSale: PosSaleRecord = {
        ...data.sale,
        taxRate: Number(data.sale.taxRate ?? 0),
        subtotalAmount: Number(data.sale.subtotalAmount ?? data.sale.totalAmount),
        taxAmount: Number(data.sale.taxAmount ?? 0),
        totalAmount: Number(data.sale.totalAmount),
        items: data.sale.items.map((it: { id: string; qty: number; returnedQty?: number; unitPrice: number; lineTotal: number; product: { sku: string; name: string; unit: string } }) => ({
          ...it,
          returnedQty: it.returnedQty ?? 0,
          unitPrice: Number(it.unitPrice),
          lineTotal: Number(it.lineTotal),
        })),
        returns: data.sale.returns ?? [],
      };

      setSales((prev) => [newSale, ...prev]);
      setCart([]);
      setCustomerName("Walk-In Customer");
      setCustomerContact("");
      setTaxRate(0);
      pushToast({
        type: "success",
        title: `Invoice ${newSale.invoiceNumber} issued`,
        message: "Stock validated and deducted cleanly via movement ledger.",
      });
    } catch {
      pushToast({ type: "error", title: "Network error", message: "Could not complete POS sale." });
    } finally {
      setSubmitting(false);
    }
  }

  function openReturnModal(sale: PosSaleRecord) {
    const initial: Record<string, string> = {};
    for (const item of sale.items) {
      initial[item.id] = "0";
    }
    setReturnQtyMap(initial);
    setReturnReason("");
    setReturningSale(sale);
  }

  async function handleSubmitReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!returningSale) return;

    const lines = returningSale.items
      .map((it) => ({
        posSaleItemId: it.id,
        returnQty: Number(returnQtyMap[it.id] || 0),
      }))
      .filter((l) => l.returnQty > 0);

    if (lines.length === 0) {
      pushToast({
        type: "error",
        title: "No items selected",
        message: "Specify at least 1 unit to return.",
      });
      return;
    }

    setSubmittingReturn(true);
    try {
      const res = await fetch("/api/pos/returns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          posSaleId: returningSale.id,
          reason: returnReason.trim(),
          items: lines,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushToast({ type: "error", title: "POS return rejected", message: data.error });
        return;
      }

      const returned = data.posReturn as {
        id: string;
        returnNumber: string;
        reason: string;
        refundAmount: string | number;
        createdAt: string;
        items: Array<{ posSaleItemId: string; returnQty: number }>;
      };

      const qtyByItem = new Map(returned.items.map((it) => [it.posSaleItemId, it.returnQty]));
      setSales((prev) =>
        prev.map((s) =>
          s.id !== returningSale.id
            ? s
            : {
                ...s,
                items: s.items.map((it) => ({
                  ...it,
                  returnedQty: it.returnedQty + (qtyByItem.get(it.id) ?? 0),
                })),
                returns: [
                  {
                    id: returned.id,
                    returnNumber: returned.returnNumber,
                    reason: returned.reason,
                    refundAmount: Number(returned.refundAmount),
                    createdAt: returned.createdAt,
                  },
                  ...s.returns,
                ],
              },
        ),
      );

      const whMatch = warehouses.find((w) => w.code === returningSale.warehouse.code);
      if (whMatch) {
        const skuQty = new Map<string, number>();
        for (const item of returningSale.items) {
          const q = qtyByItem.get(item.id) ?? 0;
          if (q > 0) skuQty.set(item.product.sku, (skuQty.get(item.product.sku) ?? 0) + q);
        }
        setProducts((prev) =>
          prev.map((p) => {
            const added = skuQty.get(p.sku) ?? 0;
            if (!added) return p;
            return {
              ...p,
              stockByWarehouse: {
                ...p.stockByWarehouse,
                [whMatch.id]: (p.stockByWarehouse[whMatch.id] ?? 0) + added,
              },
            };
          }),
        );
      }

      pushToast({
        type: "success",
        title: `Return ${returned.returnNumber} processed`,
        message: "Stock restored atomically via RETURN_IN movement ledger.",
      });
      setReturningSale(null);
    } finally {
      setSubmittingReturn(false);
    }
  }

  async function handleDownloadReceipt(sale: PosSaleRecord) {
    await downloadDocumentPdf({
      documentLabel: "POS Retail Tax Receipt",
      invoiceNumber: sale.invoiceNumber,
      referenceNumber: sale.saleNumber,
      issuedAt: formatUtcDateTime(sale.createdAt),
      partyTitle: "Customer",
      partyName: sale.customerName,
      partyDetail: sale.customerContact,
      warehouseLabel: `${sale.warehouse.code} (${sale.warehouse.name})`,
      paymentLabel: sale.paymentMethod,
      currencySymbol,
      taxRate: sale.taxRate,
      subtotalAmount: sale.subtotalAmount,
      taxAmount: sale.taxAmount,
      totalAmount: sale.totalAmount,
      items: sale.items.map((it) => ({
        sku: it.product.sku,
        name: it.product.name,
        unit: it.product.unit,
        qty: it.qty,
        unitPrice: it.unitPrice,
        lineTotal: it.lineTotal,
      })),
      footerNote: `Processed by ${sale.cashier.name} | StockFlow Inventory & Billing Platform`,
    });
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-[#F5F5F5]">
            POS Billing &amp; Sales Counter
          </h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-[#A3A3A3]">
            Validates live warehouse stock before invoicing. Every confirmed sale logs an immutable{" "}
            <span className="font-mono">POS_SALE_OUT</span> movement and prevents overselling.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
            Billing Warehouse:
          </label>
          <select
            value={warehouseId}
            onChange={(e) => {
              setWarehouseId(e.target.value);
              setCart([]);
            }}
            className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs font-medium dark:border-[#292929] dark:bg-[#111111]"
          >
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Catalog Selector */}
        <div className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-7 dark:border-[#292929] dark:bg-[#141414]">
          <div className="space-y-1.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                aria-label="Quick search products by SKU, name, or barcode (Ctrl+I)"
                placeholder="Search products by SKU, name, or barcode..."
                className="w-full rounded-md border border-zinc-300 bg-white py-2 pl-9 pr-16 text-xs focus:border-zinc-500 focus:outline-none dark:border-[#292929] dark:bg-[#111111] dark:focus:border-[#525252]"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-500 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                Ctrl+I
              </kbd>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-[#737373]">
              Press <span className="font-mono font-medium">Ctrl+I</span> to quick-search,{" "}
              <span className="font-mono font-medium">↑/↓</span> or{" "}
              <span className="font-mono font-medium">Tab</span> to navigate, and{" "}
              <span className="font-mono font-medium">Enter</span> to add to bill.
            </p>
          </div>

          <div className="max-h-[440px] overflow-y-auto overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
                <tr>
                  <th className="px-3 py-2 font-semibold">SKU / Item</th>
                  <th className="px-3 py-2 font-semibold text-right">Selling Price</th>
                  <th className="px-3 py-2 font-semibold text-right">Available</th>
                  <th className="px-3 py-2 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
                {filteredProducts.map((p, idx) => {
                  const qty = p.stockByWarehouse[warehouseId] ?? 0;
                  const isOutOfStock = qty <= 0;
                  const isDisabled = !canSell || isOutOfStock;
                  const isHighlighted = idx === effectiveHighlightedIndex;
                  return (
                    <tr
                      key={p.id}
                      ref={(el) => {
                        rowRefs.current[idx] = el;
                      }}
                      aria-disabled={isDisabled}
                      onClick={() => {
                        if (isDisabled) return;
                        setHighlightedIndex(idx);
                        addToCart(p.id);
                      }}
                      className={`transition-colors ${
                        isDisabled
                          ? "cursor-not-allowed opacity-55"
                          : "cursor-pointer hover:bg-zinc-50 dark:hover:bg-[#1B1B1B]"
                      } ${
                        isHighlighted
                          ? "bg-zinc-100/90 ring-1 ring-inset ring-zinc-400/70 dark:bg-[#202020] dark:ring-[#525252]"
                          : ""
                      }`}
                    >
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-zinc-900 dark:text-[#F5F5F5]">{p.name}</div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {p.sku} {p.barcode ? `· ${p.barcode}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono">
                        {currencySymbol}
                        {p.sellingPrice.toLocaleString("en-IN")}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[11px] font-medium ${
                            qty > 0
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                              : "bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300"
                          }`}
                        >
                          {qty} {p.unit}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          ref={(el) => {
                            addBtnRefs.current[idx] = el;
                          }}
                          type="button"
                          disabled={isDisabled}
                          aria-disabled={isDisabled}
                          tabIndex={isDisabled ? -1 : 0}
                          onFocus={() => setHighlightedIndex(idx)}
                          onKeyDown={(e) => handleRowActionKeyDown(e, idx)}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (isDisabled) return;
                            setHighlightedIndex(idx);
                            addToCart(p.id);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2.5 py-1 text-[11px] font-medium hover:bg-zinc-100 focus:outline-none focus:ring-2 focus:ring-zinc-500 disabled:cursor-not-allowed disabled:opacity-40 dark:border-[#292929] dark:hover:bg-[#242424]"
                        >
                          <Plus className="h-3 w-3" />
                          {isOutOfStock ? "Out" : "Add"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Checkout Invoice Panel */}
        <form
          onSubmit={handleCheckout}
          className="space-y-4 rounded-lg border border-zinc-200 bg-white p-5 lg:col-span-5 dark:border-[#292929] dark:bg-[#141414]"
        >
          <div className="flex items-center justify-between border-b border-zinc-200 pb-3 dark:border-[#292929]">
            <div className="flex items-center gap-2">
              <ShoppingBag className="h-4 w-4" />
              <h2 className="text-sm font-semibold">Current Bill / Invoice</h2>
            </div>
            <span className="text-xs text-zinc-500">{cart.length} line(s)</span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Customer Name *
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              >
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="UPI">UPI</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                Contact / Phone (Optional)
              </label>
              <input
                type="text"
                value={customerContact}
                onChange={(e) => setCustomerContact(e.target.value)}
                placeholder="Phone or reference..."
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-600 dark:text-[#A3A3A3]">
                GST / Sales Tax %
              </label>
              <select
                value={taxRate}
                onChange={(e) => setTaxRate(Number(e.target.value))}
                aria-label="Tax rate"
                className="mt-1 w-full rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              >
                <option value={0}>0% (Tax Exempt)</option>
                <option value={5}>5% GST</option>
                <option value={12}>12% GST</option>
                <option value={18}>18% GST</option>
                <option value={28}>28% GST</option>
              </select>
            </div>
          </div>

          <div className="max-h-52 space-y-2 overflow-y-auto border-y border-zinc-200 py-3 dark:border-[#292929]">
            {cart.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-500">
                Select products from the left table to prepare an invoice.
              </p>
            ) : (
              cart.map((item) => {
                const prod = productMap.get(item.productId);
                if (!prod) return null;
                const avail = getAvailable(item.productId);
                return (
                  <div
                    key={item.productId}
                    className="flex items-center justify-between gap-2 rounded border border-zinc-200 p-2 text-xs dark:border-[#292929]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{prod.name}</p>
                      <p className="font-mono text-[10px] text-zinc-500">
                        {currencySymbol}
                        {prod.sellingPrice.toLocaleString("en-IN")} × {item.qty} (Avail: {avail})
                      </p>
                    </div>
                    <input
                      type="number"
                      min={1}
                      max={avail}
                      value={item.qty}
                      onChange={(e) => updateQty(item.productId, Number(e.target.value))}
                      className="w-16 rounded border border-zinc-300 bg-white px-2 py-1 text-right font-mono text-xs dark:border-[#292929] dark:bg-[#111111]"
                    />
                    <button
                      type="button"
                      onClick={() => updateQty(item.productId, 0)}
                      className="text-rose-600 hover:opacity-80"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          <div className="space-y-1 text-xs">
            <div className="flex items-center justify-between text-zinc-500">
              <span>Subtotal</span>
              <span className="font-mono">
                {currencySymbol}
                {cartSubtotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </span>
            </div>
            {taxRate > 0 && (
              <div className="flex items-center justify-between text-zinc-500">
                <span>Tax ({taxRate}%)</span>
                <span className="font-mono">
                  {currencySymbol}
                  {cartTaxAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between pt-1 text-sm font-semibold">
              <span>Invoice Total</span>
              <span className="font-mono">
                {currencySymbol}
                {cartTotal.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          <LoadingButton
            type="submit"
            disabled={!canSell || cart.length === 0}
            loading={submitting}
            loadingText="Confirming Sale..."
            className="w-full justify-center rounded-md bg-[var(--primary)] px-4 py-2 text-xs font-medium text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50"
          >
            <Receipt className="h-3.5 w-3.5" />
            <span>Validate Stock &amp; Issue Invoice</span>
          </LoadingButton>
        </form>
      </div>

      {/* Billing History */}
      <div className="rounded-lg border border-zinc-200 bg-white p-6 dark:border-[#292929] dark:bg-[#141414]">
        <h2 className="text-sm font-semibold">Recent POS Billing History</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-zinc-200 bg-zinc-50 text-zinc-600 dark:border-[#292929] dark:bg-[#1B1B1B] dark:text-[#A3A3A3]">
              <tr>
                <th className="px-3 py-2 font-semibold">Invoice / Sale #</th>
                <th className="px-3 py-2 font-semibold">Customer</th>
                <th className="px-3 py-2 font-semibold">Warehouse</th>
                <th className="px-3 py-2 font-semibold">Items</th>
                <th className="px-3 py-2 font-semibold">Payment</th>
                <th className="px-3 py-2 font-semibold text-right">Amount</th>
                <th className="px-3 py-2 font-semibold">Timestamp</th>
                <th className="px-3 py-2 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-[#292929]">
              {sales.map((s) => {
                const hasReturnable = s.items.some((it) => it.qty - it.returnedQty > 0);
                return (
                  <tr key={s.id}>
                    <td className="px-3 py-2.5 font-mono font-medium">
                      {s.invoiceNumber}
                      <div className="text-[10px] text-zinc-500">{s.saleNumber}</div>
                    </td>
                    <td className="px-3 py-2.5">{s.customerName}</td>
                    <td className="px-3 py-2.5">{s.warehouse.code}</td>
                    <td className="px-3 py-2.5 text-zinc-600 dark:text-[#A3A3A3]">
                      <div>
                        {s.items
                          .map(
                            (it) =>
                              `${it.product.sku}×${it.qty}${it.returnedQty > 0 ? ` (-${it.returnedQty} ret)` : ""}`,
                          )
                          .join(", ")}
                      </div>
                      {s.returns.length > 0 && (
                        <div className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                          {s.returns.length} return(s): {s.returns.map((r) => r.returnNumber).join(", ")}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div>{s.paymentMethod}</div>
                      {s.taxRate > 0 && (
                        <div className="text-[10px] text-zinc-500">Tax {s.taxRate}%</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-medium">
                      {currencySymbol}
                      {s.totalAmount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-3 py-2.5 text-zinc-500">
                      <FormattedDateTime value={s.createdAt} />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleDownloadReceipt(s)}
                          className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-[#292929] dark:hover:bg-[#242424]"
                        >
                          <Download className="h-3 w-3" /> PDF
                        </button>
                        {canSell && hasReturnable && (
                          <button
                            type="button"
                            onClick={() => openReturnModal(s)}
                            className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300"
                          >
                            <RotateCcw className="h-3 w-3" /> Return
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {sales.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-zinc-500">
                    No POS sales recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {returningSale && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSubmitReturn}
            className="w-full max-w-lg space-y-4 rounded-xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-[#292929] dark:bg-[#141414]"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-zinc-900 dark:text-[#F5F5F5]">
                  Process POS Return — {returningSale.invoiceNumber}
                </h3>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Returned items restock immediately into {returningSale.warehouse.code} via RETURN_IN
                  ledger.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReturningSale(null)}
                className="rounded p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-[#242424]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              {returningSale.items.map((it) => {
                const maxReturnable = it.qty - it.returnedQty;
                return (
                  <div
                    key={it.id}
                    className="flex items-center justify-between gap-3 rounded border border-zinc-200 p-2.5 text-xs dark:border-[#292929]"
                  >
                    <div>
                      <div className="font-medium">{it.product.name}</div>
                      <div className="font-mono text-[10px] text-zinc-500">
                        {it.product.sku} • Sold: {it.qty} • Returned: {it.returnedQty} • Eligible:{" "}
                        {maxReturnable}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={maxReturnable}
                      disabled={maxReturnable <= 0}
                      value={returnQtyMap[it.id] ?? "0"}
                      onChange={(e) =>
                        setReturnQtyMap((prev) => ({ ...prev, [it.id]: e.target.value }))
                      }
                      className="w-20 rounded border border-zinc-300 px-2 py-1 text-right font-mono dark:border-[#292929] dark:bg-[#111111]"
                    />
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-medium">Return Reason * (min 5 chars)</label>
              <input
                type="text"
                required
                minLength={5}
                value={returnReason}
                onChange={(e) => setReturnReason(e.target.value)}
                placeholder="Customer returned unopened box / wrong size..."
                className="mt-1 w-full rounded border border-zinc-300 px-3 py-1.5 text-xs dark:border-[#292929] dark:bg-[#111111]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReturningSale(null)}
                className="rounded border border-zinc-300 px-3 py-1.5 text-xs dark:border-[#292929]"
              >
                Cancel
              </button>
              <LoadingButton
                type="submit"
                loading={submittingReturn}
                loadingText="Restocking..."
                className="rounded bg-amber-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
              >
                Confirm POS Return
              </LoadingButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
