"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatDate } from "@/lib/format";
import type {
  Customer,
  CustomerOrder,
  Delivery,
  DeliveryLocationRecord,
  DeliveryStatusHistory,
} from "./types";
import {
  EmptyState,
  Notice,
  SectionHeading,
  StatusBadge,
  buttonClass,
  secondaryButtonClass,
} from "./shared";

type DeliveryUpdateStatus = "in_transit" | "delivered" | "failed";
type CapturedLocation = {
  latitude: number;
  longitude: number;
  accuracy: number | null;
  capturedAt: string;
};
type WorkspaceTab = "deliveries" | "history";
type PendingUpdate = {
  delivery: Delivery;
  status: DeliveryUpdateStatus;
};

const statusLabel: Record<DeliveryUpdateStatus, string> = {
  in_transit: "In Transit",
  delivered: "Delivered",
  failed: "Failed Delivery",
};

function locationErrorMessage(error: GeolocationPositionError): string {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return "Location permission was denied. You can still save the delivery update without GPS.";
    case error.POSITION_UNAVAILABLE:
      return "Your device could not determine a location. Try again or continue without GPS.";
    case error.TIMEOUT:
      return "Location capture timed out. Try again or continue without GPS.";
    default:
      return "Unable to capture your location. You can still save the delivery update.";
  }
}

export function DeliveryDashboard({
  userId,
  displayName,
}: {
  userId: string;
  displayName: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [tab, setTab] = useState<WorkspaceTab>("deliveries");
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [history, setHistory] = useState<DeliveryStatusHistory[]>([]);
  const [locations, setLocations] = useState<DeliveryLocationRecord[]>([]);
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [capturedLocations, setCapturedLocations] = useState<
    Record<string, CapturedLocation | undefined>
  >({});
  const [locationErrors, setLocationErrors] = useState<Record<string, string | undefined>>({});
  const [capturingId, setCapturingId] = useState<string | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<PendingUpdate | null>(null);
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
      setHistory([]);
      setLocations([]);
      setLoading(false);
      return;
    }

    const deliveryIds = deliveryRows.map((delivery) => delivery.delivery_id);
    const orderIds = deliveryRows.map((delivery) => delivery.order_id);
    const [orderResult, historyResult, locationResult] = await Promise.all([
      supabase.from("customer_orders").select("*").in("order_id", orderIds),
      supabase
        .from("delivery_status_history")
        .select("*")
        .in("delivery_id", deliveryIds)
        .order("created_at", { ascending: false })
        .limit(300),
      supabase
        .from("delivery_location_records")
        .select("*")
        .in("delivery_id", deliveryIds)
        .order("captured_at", { ascending: false })
        .limit(100),
    ]);

    const relatedError = orderResult.error ?? historyResult.error ?? locationResult.error;
    if (relatedError) {
      setError(relatedError.message);
      setLoading(false);
      return;
    }

    const orderRows = orderResult.data ?? [];
    setOrders(orderRows);
    setHistory(historyResult.data ?? []);
    setLocations(locationResult.data ?? []);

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

  const captureLocation = (deliveryId: string) => {
    setLocationErrors((current) => ({ ...current, [deliveryId]: undefined }));

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationErrors((current) => ({
        ...current,
        [deliveryId]: "This browser does not support device geolocation. You can still update delivery status.",
      }));
      return;
    }

    setCapturingId(deliveryId);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude, accuracy } = position.coords;
        if (
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          latitude < -90 ||
          latitude > 90 ||
          longitude < -180 ||
          longitude > 180
        ) {
          setLocationErrors((current) => ({
            ...current,
            [deliveryId]: "The device returned invalid coordinates. Please try again.",
          }));
          setCapturingId(null);
          return;
        }

        setCapturedLocations((current) => ({
          ...current,
          [deliveryId]: {
            latitude,
            longitude,
            accuracy: Number.isFinite(accuracy) ? accuracy : null,
            capturedAt: new Date(position.timestamp).toISOString(),
          },
        }));
        setCapturingId(null);
      },
      (geoError) => {
        setLocationErrors((current) => ({
          ...current,
          [deliveryId]: locationErrorMessage(geoError),
        }));
        setCapturingId(null);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      },
    );
  };

  const confirmUpdate = async () => {
    if (!pendingUpdate) return;

    const { delivery, status } = pendingUpdate;
    const location = capturedLocations[delivery.delivery_id];

    setUpdatingId(delivery.delivery_id);
    setError(null);
    setNotice(null);

    const { error: rpcError } = await supabase.rpc(
      "update_delivery_status_with_location",
      {
        p_delivery_id: delivery.delivery_id,
        p_new_status: status,
        p_remarks: remarks[delivery.delivery_id]?.trim() || undefined,
        p_latitude: location?.latitude ?? undefined,
        p_longitude: location?.longitude ?? undefined,
        p_accuracy_m: location?.accuracy ?? undefined,
        p_captured_at: location?.capturedAt ?? undefined,
      },
    );

    if (rpcError) {
      setError(rpcError.message);
    } else {
      setNotice(
        location
          ? `Delivery marked as ${statusLabel[status]}. The captured location was saved.`
          : `Delivery marked as ${statusLabel[status]}.`,
      );
      setRemarks((current) => ({ ...current, [delivery.delivery_id]: "" }));
      setCapturedLocations((current) => {
        const next = { ...current };
        delete next[delivery.delivery_id];
        return next;
      });
      setLocationErrors((current) => ({ ...current, [delivery.delivery_id]: undefined }));
      setPendingUpdate(null);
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

  const activeDeliveries = deliveries.filter(
    (delivery) => !["delivered", "failed", "cancelled"].includes(delivery.delivery_status),
  );
  const completedDeliveries = deliveries.filter((delivery) =>
    ["delivered", "failed", "cancelled"].includes(delivery.delivery_status),
  );
  const pendingCount = activeDeliveries.filter((item) =>
    ["assigned", "pending"].includes(item.delivery_status),
  ).length;
  const inTransitCount = deliveries.filter((item) => item.delivery_status === "in_transit").length;
  const completedCount = completedDeliveries.filter((item) => item.delivery_status === "delivered").length;

  const deliveryForHistory = (deliveryId: string) =>
    deliveries.find((delivery) => delivery.delivery_id === deliveryId);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          Delivery driver workspace
        </p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          My deliveries
        </h1>
        <p className="text-sm text-muted-foreground">
          Welcome, {displayName}. Only deliveries assigned to your account appear here.
        </p>
      </header>

      {error ? <Notice message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          { label: "Assigned", value: deliveries.length },
          { label: "In transit", value: inTransitCount },
          { label: "Delivered", value: completedCount },
        ].map((item) => (
          <article key={item.label} className="rounded-xl border border-border bg-card p-4">
            <p className="text-sm text-muted-foreground">{item.label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{item.value}</p>
          </article>
        ))}
      </div>

      <nav aria-label="Delivery workspace" className="flex gap-2 border-b border-border">
        <button
          type="button"
          aria-current={tab === "deliveries" ? "page" : undefined}
          className={`border-b-2 px-3 py-2 text-sm font-medium ${tab === "deliveries" ? "border-primary text-foreground" : "border-transparent text-muted-foreground"}`}
          onClick={() => setTab("deliveries")}
        >
          My deliveries
        </button>
        <button
          type="button"
          aria-current={tab === "history" ? "page" : undefined}
          className={`border-b-2 px-3 py-2 text-sm font-medium ${tab === "history" ? "border-primary text-foreground" : "border-transparent text-muted-foreground"}`}
          onClick={() => setTab("history")}
        >
          Delivery history
        </button>
      </nav>

      {tab === "deliveries" ? (
        <section className="space-y-4">
          <SectionHeading
            title="Assigned delivery tasks"
            description="Make delivery updates only when safely parked."
          />
          {loading ? (
            <EmptyState>Loading deliveries...</EmptyState>
          ) : activeDeliveries.length === 0 ? (
            <EmptyState>No active deliveries are currently assigned to you.</EmptyState>
          ) : (
            <div className="space-y-4">
              {activeDeliveries.map((delivery) => {
                const order = orderForDelivery(delivery);
                const customer = customerForDelivery(delivery);
                const location = capturedLocations[delivery.delivery_id];
                const canStart = delivery.delivery_status === "assigned";
                const canComplete = delivery.delivery_status === "in_transit";

                return (
                  <article
                    key={delivery.delivery_id}
                    className="min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          {delivery.tracking_number} / Order #{order?.order_no ?? "—"}
                        </p>
                        <h2 className="text-lg font-semibold">
                          {customer?.customer_name ?? "Customer"}
                        </h2>
                        <p className="text-sm text-muted-foreground">
                          {customer?.contact_number ?? "No contact number"}
                        </p>
                      </div>
                      <StatusBadge status={delivery.delivery_status} />
                    </div>

                    <div className="mt-4 grid gap-3 border-t border-border pt-4 text-sm sm:grid-cols-2">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Delivery address
                        </p>
                        <p className="mt-1 break-words">{delivery.delivery_address}</p>
                      </div>
                      <div className="sm:text-right">
                        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                          Scheduled delivery
                        </p>
                        <p className="mt-1">{formatDate(delivery.delivery_date)}</p>
                      </div>
                    </div>

                    <div className="mt-4 grid gap-4 border-t border-border pt-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,0.85fr)]">
                      <div className="space-y-2">
                        <SectionHeading title="Record the delivery outcome" />
                        <label className="block space-y-1.5">
                          <span className="text-sm font-medium">Delivery notes</span>
                          <textarea
                            className="min-h-24 w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            value={remarks[delivery.delivery_id] ?? ""}
                            onChange={(event) =>
                              setRemarks((current) => ({
                                ...current,
                                [delivery.delivery_id]: event.target.value,
                              }))
                            }
                            placeholder="Add recipient confirmation or explain a failed delivery."
                            maxLength={1000}
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {canStart ? (
                            <button
                              type="button"
                              className={buttonClass}
                              disabled={updatingId === delivery.delivery_id}
                              onClick={() =>
                                setPendingUpdate({ delivery, status: "in_transit" })
                              }
                            >
                              Review in-transit update
                            </button>
                          ) : null}
                          {canComplete ? (
                            <button
                              type="button"
                              className={buttonClass}
                              disabled={updatingId === delivery.delivery_id}
                              onClick={() =>
                                setPendingUpdate({ delivery, status: "delivered" })
                              }
                            >
                              Review delivered update
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className={secondaryButtonClass}
                            disabled={updatingId === delivery.delivery_id}
                            onClick={() =>
                              setPendingUpdate({ delivery, status: "failed" })
                            }
                          >
                            Review failed delivery
                          </button>
                        </div>
                      </div>

                      <aside className="space-y-3 rounded-xl border border-border bg-background p-4">
                        <div>
                          <h3 className="font-semibold">Attach your location</h3>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Optional. Capture only while safely parked.
                          </p>
                        </div>

                        <button
                          type="button"
                          className={`${secondaryButtonClass} w-full`}
                          disabled={capturingId === delivery.delivery_id}
                          onClick={() => captureLocation(delivery.delivery_id)}
                        >
                          {capturingId === delivery.delivery_id
                            ? "Capturing location..."
                            : location
                              ? "Capture location again"
                              : "Capture device location"}
                        </button>

                        {location ? (
                          <div className="rounded-lg border border-border bg-card p-3">
                            <p className="font-medium text-sm">Location captured</p>
                            <p className="mt-2 break-all font-mono text-xs">
                              {location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {location.accuracy !== null
                                ? `Accuracy ±${Math.round(location.accuracy)} m · `
                                : ""}
                              {formatDate(location.capturedAt)}
                            </p>
                            <button
                              type="button"
                              className="mt-2 text-xs font-medium text-primary underline underline-offset-2"
                              onClick={() =>
                                setCapturedLocations((current) => {
                                  const next = { ...current };
                                  delete next[delivery.delivery_id];
                                  return next;
                                })
                              }
                            >
                              Remove captured location
                            </button>
                          </div>
                        ) : (
                          <div className="rounded-lg bg-[#f3e6d3] p-3 text-sm text-[#805126]">
                            <p className="font-medium">No location captured yet</p>
                            <p className="mt-1 text-xs leading-5">
                              Your browser asks for permission first. Coordinates are saved only when you confirm a delivery update.
                            </p>
                          </div>
                        )}

                        {locationErrors[delivery.delivery_id] ? (
                          <p role="alert" className="text-xs text-destructive">
                            {locationErrors[delivery.delivery_id]}
                          </p>
                        ) : null}

                        <p className="text-xs leading-5 text-muted-foreground">
                          GPS is optional. No live vehicle tracking or automatic background location updates.
                        </p>
                      </aside>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-4">
          <SectionHeading
            title="Delivery history"
            description="Recorded status updates for deliveries assigned to your account."
          />
          {loading ? (
            <EmptyState>Loading delivery history...</EmptyState>
          ) : history.length === 0 ? (
            <EmptyState>No delivery status updates have been recorded yet.</EmptyState>
          ) : (
            <div className="space-y-2">
              {history.map((record) => {
                const delivery = deliveryForHistory(record.delivery_id);
                const order = delivery ? orderForDelivery(delivery) : undefined;
                return (
                  <article
                    key={record.delivery_status_history_id}
                    className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">
                        {delivery?.tracking_number ?? "Delivery"} · Order #{order?.order_no ?? "—"}
                      </p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {record.previous_status
                          ? `${record.previous_status.replaceAll("_", " ")} → `
                          : "Created as "}
                        {record.new_status.replaceAll("_", " ")}
                      </p>
                      {record.remarks ? (
                        <p className="mt-1 break-words text-sm text-muted-foreground">{record.remarks}</p>
                      ) : null}
                    </div>
                    <time className="shrink-0 text-xs text-muted-foreground">
                      {formatDate(record.created_at)}
                    </time>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {pendingUpdate ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget && updatingId === null) {
              setPendingUpdate(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="delivery-update-title"
            className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-5 shadow-xl"
          >
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Confirm delivery update
              </p>
              <h2 id="delivery-update-title" className="mt-1 text-xl font-semibold">
                {statusLabel[pendingUpdate.status]}
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                {pendingUpdate.delivery.tracking_number}
              </p>
            </div>
            <p className="text-sm">
              {pendingUpdate.delivery.delivery_address}
            </p>
            {capturedLocations[pendingUpdate.delivery.delivery_id] ? (
              <p className="rounded-lg bg-[#f3e6d3] p-3 text-xs text-[#805126]">
                A device location will be attached to this update.
              </p>
            ) : (
              <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
                No GPS location is attached. The delivery status will still be saved.
              </p>
            )}
            {error ? <Notice message={error} /> : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                className={secondaryButtonClass}
                disabled={updatingId === pendingUpdate.delivery.delivery_id}
                onClick={() => setPendingUpdate(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={buttonClass}
                disabled={updatingId === pendingUpdate.delivery.delivery_id}
                onClick={() => void confirmUpdate()}
              >
                {updatingId === pendingUpdate.delivery.delivery_id
                  ? "Saving update..."
                  : "Confirm delivery update"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
