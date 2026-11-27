"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatDate } from "@/lib/format";
import type { Customer, CustomerOrder, Delivery } from "./types";
import {
  EmptyState,
  Notice,
  SectionHeading,
  StatusBadge,
  buttonClass,
  secondaryButtonClass,
} from "./shared";

export function DeliveryDashboard({
  userId,
  displayName,
}: {
  userId: string;
  displayName: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);

    const deliveryResult = await supabase
      .from("deliveries")
      .select("*")
      .eq("user_id", userId)
      .order("delivery_date", { ascending: true });

    if (deliveryResult.error) {
      setError(deliveryResult.error.message);
      setLoading(false);
      return;
    }

    const deliveryRows = deliveryResult.data ?? [];
    setDeliveries(deliveryRows);
    if (deliveryRows.length === 0) {
      setOrders([]);
      setCustomers([]);
      setLoading(false);
      return;
    }

    const orderIds = deliveryRows.map((delivery) => delivery.order_id);
    const orderResult = await supabase
      .from("customer_orders")
      .select("*")
      .in("order_id", orderIds);

    if (orderResult.error) {
      setError(orderResult.error.message);
      setLoading(false);
      return;
    }

    const orderRows = orderResult.data ?? [];
    setOrders(orderRows);
    const customerIds = [...new Set(orderRows.map((order) => order.customer_id))];
    if (customerIds.length > 0) {
      const customerResult = await supabase
        .from("customers")
        .select("*")
        .in("customer_id", customerIds);

      if (customerResult.error) {
        setError(customerResult.error.message);
      } else {
        setCustomers(customerResult.data ?? []);
      }
    } else {
      setCustomers([]);
    }

    setLoading(false);
  }, [supabase, userId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const updateStatus = async (
    delivery: Delivery,
    nextStatus: "in_transit" | "delivered" | "failed",
  ) => {
    setUpdatingId(delivery.delivery_id);
    setError(null);
    setNotice(null);

    const { error: rpcError } = await supabase.rpc("update_delivery_status", {
      p_delivery_id: delivery.delivery_id,
      p_new_status: nextStatus,
      p_remarks: remarks[delivery.delivery_id]?.trim() || undefined,
    });

    if (rpcError) {
      setError(rpcError.message);
    } else {
      setNotice(`Delivery marked as ${nextStatus.replaceAll("_", " ")}.`);
      setRemarks((current) => ({ ...current, [delivery.delivery_id]: "" }));
      await loadData();
    }

    setUpdatingId(null);
  };

  const orderForDelivery = (delivery: Delivery) =>
    orders.find((order) => order.order_id === delivery.order_id);
  const customerForDelivery = (delivery: Delivery) => {
    const order = orderForDelivery(delivery);
    return order
      ? customers.find((customer) => customer.customer_id === order.customer_id)
      : undefined;
  };

  const assignedCount = deliveries.length;
  const pendingCount = deliveries.filter((item) =>
    ["assigned", "pending"].includes(item.delivery_status),
  ).length;
  const completedCount = deliveries.filter((item) => item.delivery_status === "delivered").length;

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <p className="text-sm text-muted-foreground">Delivery personnel workspace</p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Welcome, {displayName}
        </h1>
        <p className="text-sm text-muted-foreground">
          View assigned deliveries and record their current status.
        </p>
      </header>

      {error ? <Notice message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: "Assigned", value: assignedCount },
          { label: "Pending", value: pendingCount },
          { label: "Completed", value: completedCount },
        ].map((item) => (
          <article key={item.label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{item.label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{item.value}</p>
          </article>
        ))}
      </div>

      <section className="space-y-4">
        <SectionHeading title="My deliveries" description="Only deliveries assigned to your account appear here." />
        {loading ? (
          <EmptyState>Loading deliveries...</EmptyState>
        ) : deliveries.length === 0 ? (
          <EmptyState>No deliveries are currently assigned to you.</EmptyState>
        ) : (
          <div className="space-y-3">
            {deliveries.map((delivery) => {
              const order = orderForDelivery(delivery);
              const customer = customerForDelivery(delivery);
              const canStart = delivery.delivery_status === "assigned";
              const canComplete = delivery.delivery_status === "in_transit";
              const isClosed = ["delivered", "failed", "cancelled"].includes(delivery.delivery_status);

              return (
                <article key={delivery.delivery_id} className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-semibold">Order #{order?.order_no ?? "—"}</p>
                      <p className="mt-1 text-sm">{customer?.customer_name ?? "Customer"}</p>
                      <p className="text-sm text-muted-foreground">{customer?.contact_number ?? "No contact number"}</p>
                    </div>
                    <StatusBadge status={delivery.delivery_status} />
                  </div>

                  <div className="mt-4 grid gap-2 border-t border-border pt-3 text-sm sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-muted-foreground">Delivery address</p>
                      <p className="mt-1 break-words">{delivery.delivery_address}</p>
                    </div>
                    <div className="sm:text-right">
                      <p className="text-xs text-muted-foreground">Tracking number</p>
                      <p className="mt-1 font-medium">{delivery.tracking_number}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{formatDate(delivery.delivery_date)}</p>
                    </div>
                  </div>

                  {!isClosed ? (
                    <div className="mt-4 space-y-3 border-t border-border pt-3">
                      <label className="block space-y-1.5">
                        <span className="text-sm font-medium">Delivery remarks</span>
                        <textarea
                          className="min-h-16 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          value={remarks[delivery.delivery_id] ?? ""}
                          onChange={(event) =>
                            setRemarks((current) => ({
                              ...current,
                              [delivery.delivery_id]: event.target.value,
                            }))
                          }
                          placeholder="Optional update"
                          maxLength={1000}
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {canStart ? (
                          <button
                            type="button"
                            className={buttonClass}
                            disabled={updatingId === delivery.delivery_id}
                            onClick={() => void updateStatus(delivery, "in_transit")}
                          >
                            Start delivery
                          </button>
                        ) : null}
                        {canComplete ? (
                          <button
                            type="button"
                            className={buttonClass}
                            disabled={updatingId === delivery.delivery_id}
                            onClick={() => void updateStatus(delivery, "delivered")}
                          >
                            Mark delivered
                          </button>
                        ) : null}
                        {(canStart || canComplete) ? (
                          <button
                            type="button"
                            className={secondaryButtonClass}
                            disabled={updatingId === delivery.delivery_id}
                            onClick={() => void updateStatus(delivery, "failed")}
                          >
                            Report failed delivery
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <p className="text-xs text-muted-foreground">
        Delivery status is recorded in the system. Live GPS tracking is not included.
      </p>
    </div>
  );
}
