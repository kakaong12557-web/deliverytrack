"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatCurrency, formatDate } from "@/lib/format";
import type { Tables } from "@/lib/database.types";
import { EmptyState, SectionHeading, fieldClass, buttonClass, secondaryButtonClass } from "./shared";

type Supplier = Tables<"suppliers">;
type Product = Tables<"products">;
type ProcurementOrder = Tables<"procurement_orders">;
type ProcurementOrderItem = Tables<"procurement_order_items">;
type ProcurementReceipt = Tables<"procurement_receipts">;
type ProcurementReceiptItem = Tables<"procurement_receipt_items">;
type DraftLine = { key: string; productId: string; quantity: string; unitCost: string };

const formatPoNumber = (number: number) => "HPCO-PO-" + String(number).padStart(5, "0");
function statusClasses(status: string) {
  if (status === "received") return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
  if (status === "partially_received") return "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200";
  if (status === "cancelled") return "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200";
  return "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200";
}

export function SupplierProcurement() {
  const supabase = useMemo(() => createClient(), []);
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<ProcurementOrder[]>([]);
  const [orderItems, setOrderItems] = useState<ProcurementOrderItem[]>([]);
  const [receipts, setReceipts] = useState<ProcurementReceipt[]>([]);
  const [receiptItems, setReceiptItems] = useState<ProcurementReceiptItem[]>([]);
  const [draftLines, setDraftLines] = useState<DraftLine[]>([{ key: "line-1", productId: "", quantity: "1", unitCost: "0" }]);
  const [lineSequence, setLineSequence] = useState(1);
  const [receiptDrafts, setReceiptDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [receivingOrderId, setReceivingOrderId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [supplierResult, productResult, orderResult, itemResult, receiptResult, receiptItemResult] = await Promise.all([
      supabase.from("suppliers").select("*").eq("supplier_name", "Hawaiian-Philippine Company").maybeSingle(),
      supabase.from("products").select("*").eq("status", true).order("product_name"),
      supabase.from("procurement_orders").select("*").order("created_at", { ascending: false }).limit(100),
      supabase.from("procurement_order_items").select("*").order("created_at", { ascending: true }).limit(2000),
      supabase.from("procurement_receipts").select("*").order("received_at", { ascending: false }).limit(500),
      supabase.from("procurement_receipt_items").select("*").limit(2000),
    ]);
    const firstError = supplierResult.error ?? productResult.error ?? orderResult.error ?? itemResult.error ?? receiptResult.error ?? receiptItemResult.error;
    if (firstError) { setError(firstError.message); setLoading(false); return; }
    setSupplier(supplierResult.data);
    setProducts(productResult.data ?? []);
    setOrders(orderResult.data ?? []);
    setOrderItems(itemResult.data ?? []);
    setReceipts(receiptResult.data ?? []);
    setReceiptItems(receiptItemResult.data ?? []);
    setLoading(false);
  }, [supabase]);

  useEffect(() => { void loadData(); }, [loadData]);
  const productById = useMemo(() => new Map(products.map((product) => [product.product_id, product])), [products]);
  const summary = useMemo(() => ({
    awaiting: orders.filter((order) => order.status === "ordered").length,
    partial: orders.filter((order) => order.status === "partially_received").length,
    fullyReceived: orders.filter((order) => order.status === "received").length,
    outstandingUnits: orderItems.reduce((sum, item) => sum + Math.max(0, item.quantity_ordered - item.quantity_received), 0),
    plannedValue: orderItems.reduce((sum, item) => sum + item.quantity_ordered * Number(item.unit_cost), 0),
  }), [orders, orderItems]);

  const updateDraftLine = (key: string, patch: Partial<DraftLine>) =>
    setDraftLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line));
  const addDraftLine = () => {
    const next = lineSequence + 1;
    setLineSequence(next);
    setDraftLines((current) => [...current, { key: "line-" + next, productId: "", quantity: "1", unitCost: "0" }]);
  };

  const createPurchaseOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const selectedLines = draftLines.map((line) => ({
      product_id: line.productId,
      quantity_ordered: Number(line.quantity),
      unit_cost: Number(line.unitCost),
    }));
    if (selectedLines.some((line) => !line.product_id || !Number.isInteger(line.quantity_ordered) ||
      line.quantity_ordered < 1 || line.quantity_ordered > 1000000 || !Number.isFinite(line.unit_cost) || line.unit_cost < 0)) {
      setError("Choose a product and enter a valid quantity and unit cost for every line."); return;
    }
    if (new Set(selectedLines.map((line) => line.product_id)).size !== selectedLines.length) {
      setError("Each product can appear only once on a purchase order. Combine quantities in one line."); return;
    }
    setSaving(true); setError(null); setNotice(null);
    const { error: rpcError } = await supabase.rpc("create_procurement_order", {
      p_expected_date: String(form.get("expected_date") ?? "") || null,
      p_remarks: String(form.get("remarks") ?? "").trim() || null,
      p_items: selectedLines,
    });
    if (rpcError) setError(rpcError.message);
    else {
      setNotice("Purchase order created for Hawaiian-Philippine Company.");
      formElement.reset();
      setDraftLines([{ key: "line-1", productId: "", quantity: "1", unitCost: "0" }]);
      setLineSequence(1);
      await loadData();
    }
    setSaving(false);
  };

  const receivePurchaseOrder = async (event: FormEvent<HTMLFormElement>, order: ProcurementOrder, lines: ProcurementOrderItem[]) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const receiveLines = lines.map((line) => ({
      procurement_order_item_id: line.procurement_order_item_id,
      quantity_received: Number(form.get("received_" + line.procurement_order_item_id) ?? 0),
    })).filter((line) => Number.isInteger(line.quantity_received) && line.quantity_received > 0);
    if (!receiveLines.length) { setError("Enter at least one received quantity greater than zero."); return; }
    setReceivingOrderId(order.procurement_order_id); setError(null); setNotice(null);
    const { error: rpcError } = await supabase.rpc("receive_procurement_order", {
      p_procurement_order_id: order.procurement_order_id,
      p_items: receiveLines,
      p_remarks: String(form.get("receipt_remarks") ?? "").trim() || null,
    });
    if (rpcError) setError(rpcError.message);
    else {
      setNotice("Receipt saved. Received quantities were added to inventory and stock movement history.");
      setReceiptDrafts((current) => {
        const next = { ...current };
        lines.forEach((line) => { delete next[line.procurement_order_item_id]; });
        return next;
      });
      await loadData();
    }
    setReceivingOrderId(null);
  };

  const cancelPurchaseOrder = async (order: ProcurementOrder) => {
    if (!window.confirm("Cancel " + formatPoNumber(order.po_number) + "? This is allowed only before any goods are received.")) return;
    setSaving(true); setError(null); setNotice(null);
    const { error: rpcError } = await supabase.rpc("cancel_procurement_order", { p_procurement_order_id: order.procurement_order_id });
    if (rpcError) setError(rpcError.message);
    else { setNotice(formatPoNumber(order.po_number) + " was cancelled."); await loadData(); }
    setSaving(false);
  };

  const supplierName = supplier?.supplier_name ?? "Hawaiian-Philippine Company";

  return (
    <div className="space-y-5">
      <SectionHeading title="Supplier & procurement" description="Manage HPCo purchase orders, receive incoming products, and keep stock movements traceable." />
      {error ? <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">{error}</div> : null}
      {notice ? <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">{notice}</div> : null}

      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary font-bold text-primary-foreground">HC</span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Official supplying company · {supplier?.supplier_code ?? "HPCO"}</p>
              <h3 className="mt-0.5 text-lg font-semibold">{supplierName}</h3>
              <p className="text-sm text-muted-foreground">Hawaiian-Philippine Company (HPCo)</p>
            </div>
          </div>
          <span className="inline-flex w-fit items-center rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium text-muted-foreground"><span className="mr-2 size-1.5 rounded-full bg-emerald-500" />Fixed supplier profile</span>
        </div>
        <p className="mt-4 border-t border-border pt-3 text-sm text-muted-foreground">All procurement orders in this module are assigned to Hawaiian-Philippine Company. The supplier identity is fixed by the database.</p>
      </section>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Purchase orders", value: orders.length },
          { label: "Awaiting receipt", value: summary.awaiting },
          { label: "Partially received", value: summary.partial },
          { label: "Units still expected", value: summary.outstandingUnits.toLocaleString() },
        ].map((metric) => <article key={metric.label} className="rounded-xl border border-border bg-card p-4 text-center"><p className="text-sm text-muted-foreground">{metric.label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{metric.value}</p></article>)}
      </div>

      <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="text-center"><h3 className="font-semibold">Create purchase order</h3><p className="mt-1 text-sm text-muted-foreground">Create an incoming stock order from the official HPCo supplier profile. Inventory changes only after a receipt is recorded.</p></div>
        {loading ? <EmptyState>Loading products and procurement records...</EmptyState> : products.length === 0 ? <EmptyState>Add an active product before creating a procurement order.</EmptyState> : (
          <form onSubmit={(event) => void createPurchaseOrder(event)} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1.5 text-center"><span className="block text-sm font-medium">Supplying company</span><input className={fieldClass + " text-center"} value={supplierName} readOnly /></label>
              <label className="space-y-1.5 text-center"><span className="block text-sm font-medium">Expected receipt date</span><input className={fieldClass + " text-center"} type="date" name="expected_date" /></label>
            </div>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-center gap-2 text-center"><h4 className="text-sm font-semibold">Products to procure</h4><button type="button" className={secondaryButtonClass} onClick={addDraftLine}>Add product line</button></div>
              {draftLines.map((line,index) => (
                <div key={line.key} className="grid gap-2 rounded-lg border border-border bg-muted/30 p-3 sm:grid-cols-[minmax(0,1.7fr)_minmax(90px,.7fr)_minmax(110px,.8fr)_auto]">
                  <label className="min-w-0 space-y-1 text-center"><span className="block text-xs text-muted-foreground">Product {index+1}</span><select className={fieldClass + " text-center"} value={line.productId} onChange={(event)=>updateDraftLine(line.key,{productId:event.target.value})} required><option value="" disabled>Select product</option>{products.map((product)=><option key={product.product_id} value={product.product_id}>{product.product_name}</option>)}</select></label>
                  <label className="space-y-1 text-center"><span className="block text-xs text-muted-foreground">Quantity</span><input className={fieldClass + " text-center"} type="number" min="1" max="1000000" step="1" value={line.quantity} onChange={(event)=>updateDraftLine(line.key,{quantity:event.target.value})} required /></label>
                  <label className="space-y-1 text-center"><span className="block text-xs text-muted-foreground">Unit cost (₱)</span><input className={fieldClass + " text-center"} type="number" min="0" step="0.01" value={line.unitCost} onChange={(event)=>updateDraftLine(line.key,{unitCost:event.target.value})} required /></label>
                  <div className="flex items-end"><button type="button" className={secondaryButtonClass} onClick={()=>setDraftLines((current)=>current.length===1?current:current.filter((item)=>item.key!==line.key))} disabled={draftLines.length===1} aria-label={"Remove product line "+(index+1)}>Remove</button></div>
                </div>
              ))}
            </div>
            <label className="block space-y-1.5 text-center"><span className="block text-sm font-medium">Remarks</span><textarea className={fieldClass + " text-center"} name="remarks" rows={2} maxLength={500} placeholder="Optional purchase notes or reference" /></label>
            <button type="submit" className={buttonClass} disabled={saving || !supplier}>{saving ? "Creating purchase order..." : "Create purchase order"}</button>
          </form>
        )}
      </section>

      <section className="space-y-3">
        <SectionHeading title="Purchase orders" description="Track ordered quantities, partial receipts, completed receipts, and cancellations." />
        {loading ? <EmptyState>Loading purchase orders...</EmptyState> : orders.length === 0 ? <EmptyState>No procurement orders have been created yet.</EmptyState> : (
          <div className="space-y-3">
            {orders.map((order) => {
              const lines = orderItems.filter((item) => item.procurement_order_id === order.procurement_order_id);
              const orderValue = lines.reduce((sum, item) => sum + item.quantity_ordered * Number(item.unit_cost), 0);
              const unitsOrdered = lines.reduce((sum, item) => sum + item.quantity_ordered, 0);
              const unitsReceived = lines.reduce((sum, item) => sum + item.quantity_received, 0);
              const progress = unitsOrdered > 0 ? Math.round(unitsReceived / unitsOrdered * 100) : 0;
              const orderReceipts = receipts.filter((receipt) => receipt.procurement_order_id === order.procurement_order_id);
              const canReceive = order.status === "ordered" || order.status === "partially_received";
              return (
                <article key={order.procurement_order_id} className="space-y-4 rounded-xl border border-border bg-card p-4 text-center sm:p-5">
                  <div className="flex flex-col items-center justify-center gap-3 text-center">
                    <div className="w-full"><div className="flex flex-wrap items-center justify-center gap-2"><h3 className="font-semibold">{formatPoNumber(order.po_number)}</h3><span className={"rounded-full px-2.5 py-1 text-xs font-semibold " + statusClasses(order.status)}>{order.status.replaceAll("_", " ")}</span></div><p className="mt-1 text-sm text-muted-foreground">{supplierName} · Ordered {formatDate(order.order_date)}</p>{order.expected_date ? <p className="text-xs text-muted-foreground">Expected receipt: {formatDate(order.expected_date)}</p> : null}{order.remarks ? <p className="mt-1 text-sm">{order.remarks}</p> : null}</div>
                    <div className="text-center"><p className="text-xs text-muted-foreground">Purchase order value</p><p className="text-xl font-semibold tabular-nums">{formatCurrency(orderValue)}</p></div>
                  </div>
                  <div className="space-y-1"><div className="flex flex-wrap justify-center gap-x-4 text-center text-xs text-muted-foreground"><span>Received {unitsReceived.toLocaleString()} of {unitsOrdered.toLocaleString()} units</span><span>{progress}%</span></div><div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-[width]" style={{ width: progress + "%" }} /></div></div>
                  <div className="overflow-x-auto rounded-lg border border-border"><table className="w-full min-w-[600px] text-center text-sm"><thead className="bg-muted/70 text-muted-foreground"><tr><th className="px-3 py-2 text-center">Product</th><th className="px-3 py-2 text-center">Ordered</th><th className="px-3 py-2 text-center">Received</th><th className="px-3 py-2 text-center">Remaining</th><th className="px-3 py-2 text-center">Unit cost</th></tr></thead><tbody>{lines.map((line) => <tr key={line.procurement_order_item_id} className="border-t border-border"><td className="px-3 py-2 text-center font-medium">{productById.get(line.product_id)?.product_name ?? "Product"}</td><td className="px-3 py-2 text-center tabular-nums">{line.quantity_ordered.toLocaleString()}</td><td className="px-3 py-2 text-center tabular-nums">{line.quantity_received.toLocaleString()}</td><td className="px-3 py-2 text-center tabular-nums">{Math.max(0, line.quantity_ordered - line.quantity_received).toLocaleString()}</td><td className="px-3 py-2 text-center tabular-nums">{formatCurrency(Number(line.unit_cost))}</td></tr>)}</tbody></table></div>
                  {canReceive ? (
                    <form onSubmit={(event) => void receivePurchaseOrder(event, order, lines)} className="space-y-3 border-t border-border pt-3">
                      <div><h4 className="text-sm font-semibold">Record received quantities</h4><p className="text-xs text-muted-foreground">Enter only quantities physically received. An order may be received in multiple batches.</p></div>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{lines.filter((line) => line.quantity_received < line.quantity_ordered).map((line) => { const remaining = line.quantity_ordered - line.quantity_received; return <label key={line.procurement_order_item_id} className="space-y-1.5"><span className="block text-xs font-medium">{productById.get(line.product_id)?.product_name ?? "Product"} · remaining {remaining}</span><input className={fieldClass} name={"received_" + line.procurement_order_item_id} type="number" min="0" max={remaining} step="1" value={receiptDrafts[line.procurement_order_item_id] ?? "0"} onChange={(event) => setReceiptDrafts((current) => ({ ...current, [line.procurement_order_item_id]: event.target.value }))} /></label>; })}</div>
                      <label className="block space-y-1.5"><span className="text-xs font-medium">Receipt remarks</span><input className={fieldClass} name="receipt_remarks" maxLength={500} placeholder="Optional note for this receipt" /></label>
                      <div className="flex flex-wrap items-center gap-2"><button type="submit" className={buttonClass} disabled={receivingOrderId === order.procurement_order_id || saving}>{receivingOrderId === order.procurement_order_id ? "Saving receipt..." : "Save receipt and update inventory"}</button>{order.status === "ordered" && unitsReceived === 0 ? <button type="button" className={secondaryButtonClass} disabled={saving} onClick={() => void cancelPurchaseOrder(order)}>Cancel order</button> : null}</div>
                    </form>
                  ) : <p className="border-t border-border pt-3 text-sm text-muted-foreground">{order.status === "cancelled" ? "This purchase order was cancelled." : "All ordered quantities have been received."}</p>}
                  {orderReceipts.length ? <div className="space-y-2 border-t border-border pt-3 text-center"><h4 className="text-sm font-semibold">Receipt history</h4>{orderReceipts.map((receipt) => { const entries = receiptItems.filter((item) => item.procurement_receipt_id === receipt.procurement_receipt_id); return <div key={receipt.procurement_receipt_id} className="rounded-lg bg-muted/40 p-3"><div className="flex flex-wrap items-center justify-center gap-2 text-xs"><span className="font-medium">{formatDate(receipt.received_at)}</span><span className="text-muted-foreground">{entries.reduce((sum, item) => sum + item.quantity_received, 0).toLocaleString()} units received</span></div>{receipt.remarks ? <p className="mt-1 text-xs text-muted-foreground">{receipt.remarks}</p> : null}<ul className="mt-2 space-y-1 text-sm">{entries.map((entry) => <li key={entry.procurement_receipt_item_id} className="flex justify-center gap-3 text-center"><span>{productById.get(lines.find((line) => line.procurement_order_item_id === entry.procurement_order_item_id)?.product_id ?? "")?.product_name ?? "Product"}</span><span className="tabular-nums">+{entry.quantity_received}</span></li>)}</ul></div>; })}</div> : null}
                </article>
              );
            })}
          </div>
        )}
      </section>
      {!loading ? <p className="text-xs text-muted-foreground">Total planned procurement value across loaded orders: {formatCurrency(summary.plannedValue)} · {summary.fullyReceived} fully received purchase order(s).</p> : null}
    </div>
  );
}
