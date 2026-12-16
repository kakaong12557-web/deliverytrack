"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatDate } from "@/lib/format";
import type {
  Customer,
  CustomerOrder,
  Delivery,
  DeliveryStatusHistory,
  DeliveryProof,
} from "./types";
import {
  EmptyState,
  Notice,
  SectionHeading,
  StatusBadge,
  buttonClass,
  secondaryButtonClass,
} from "./shared";
import { WorkspaceShell } from "./workspace-shell";
import { DeliveryProofPhotoLink } from "./delivery-proof-photo";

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

function distanceBetweenLocations(
  first: Pick<CapturedLocation, "latitude" | "longitude">,
  second: Pick<CapturedLocation, "latitude" | "longitude">,
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadiusMeters = 6_371_000;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const firstLatitude = radians(first.latitude);
  const secondLatitude = radians(second.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(firstLatitude) *
      Math.cos(secondLatitude) *
      Math.sin(longitudeDelta / 2) ** 2;

  return 2 * earthRadiusMeters * Math.asin(Math.sqrt(haversine));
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
  const [proofs, setProofs] = useState<DeliveryProof[]>([]);
  const [remarks, setRemarks] = useState<Record<string, string>>({});
  const [recipientNames, setRecipientNames] = useState<Record<string, string>>({});
  const [proofFiles, setProofFiles] = useState<Record<string, File | undefined>>({});
  const [capturedLocations, setCapturedLocations] = useState<
    Record<string, CapturedLocation | undefined>
  >({});
  const [locationErrors, setLocationErrors] = useState<Record<string, string | undefined>>({});
  const [capturingId, setCapturingId] = useState<string | null>(null);
  const [trackingPaused, setTrackingPaused] = useState(false);
  const [trackingState, setTrackingState] = useState<{
    status: "idle" | "starting" | "tracking" | "error";
    message: string;
  }>({
    status: "idle",
    message: "Automatic GPS tracking starts when your active deliveries load.",
  });
  const lastSavedLocationsRef = useRef<Record<string, CapturedLocation & { savedAt: number }>>({});
  const lastLocationAttemptRef = useRef<Record<string, number>>({});
  const pendingLocationSavesRef = useRef(new Set<string>());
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
      setProofs([]);
      setLoading(false);
      return;
    }

    const deliveryIds = deliveryRows.map((delivery) => delivery.delivery_id);
    const orderIds = deliveryRows.map((delivery) => delivery.order_id);
    const [orderResult, historyResult, proofResult] = await Promise.all([
      supabase.from("customer_orders").select("*").in("order_id", orderIds),
      supabase
        .from("delivery_status_history")
        .select("*")
        .in("delivery_id", deliveryIds)
        .order("created_at", { ascending: false })
        .limit(300),
      supabase
        .from("delivery_proofs")
        .select("*")
        .in("delivery_id", deliveryIds)
        .order("received_at", { ascending: false }),
    ]);

    const relatedError =
      orderResult.error ?? historyResult.error ?? proofResult.error;
    if (relatedError) {
      setError(relatedError.message);
      setLoading(false);
      return;
    }

    const orderRows = orderResult.data ?? [];
    setOrders(orderRows);
    setHistory(historyResult.data ?? []);
    setProofs(proofResult.data ?? []);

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

  const saveLocation = useCallback(async (
    deliveryId: string,
    location: CapturedLocation,
  ): Promise<string | null> => {
    const { error: saveError } = await supabase.rpc("record_delivery_location", {
      p_delivery_id: deliveryId,
      p_latitude: location.latitude,
      p_longitude: location.longitude,
      p_accuracy_m: location.accuracy ?? undefined,
      p_captured_at: location.capturedAt,
    });

    if (saveError) return saveError.message;

    const savedAt = Date.now();
    lastSavedLocationsRef.current[deliveryId] = { ...location, savedAt };
    lastLocationAttemptRef.current[deliveryId] = savedAt;
    return null;
  }, [supabase]);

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

        const location: CapturedLocation = {
          latitude,
          longitude,
          accuracy: Number.isFinite(accuracy) ? accuracy : null,
          capturedAt: new Date(position.timestamp).toISOString(),
        };
        setCapturedLocations((current) => ({
          ...current,
          [deliveryId]: location,
        }));
        setCapturingId(null);

        void saveLocation(deliveryId, location).then((saveError) => {
          if (saveError) {
            setLocationErrors((current) => ({
              ...current,
              [deliveryId]: `Manual location was captured but could not be saved: ${saveError}`,
            }));
          } else {
            setLocationErrors((current) => ({ ...current, [deliveryId]: undefined }));
          }
        });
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
    const note = remarks[delivery.delivery_id]?.trim() ?? "";
    const recipientName = recipientNames[delivery.delivery_id]?.trim() ?? "";
    const photo = proofFiles[delivery.delivery_id];

    if (status === "delivered" && recipientName.length < 2) {
      setError("Enter the recipient's name before completing the delivery.");
      return;
    }
    if (status === "failed" && note.length < 5) {
      setError("Enter a clear reason of at least 5 characters for the failed delivery.");
      return;
    }
    if (photo && (photo.size > 5 * 1024 * 1024 ||
      !["image/jpeg", "image/png", "image/webp", "image/avif"].includes(photo.type))) {
      setError("Proof photos must be JPG, PNG, WEBP, or AVIF and no larger than 5 MB.");
      return;
    }

    setUpdatingId(delivery.delivery_id);
    setError(null);
    setNotice(null);

    let uploadedPhotoPath: string | null = null;
    let rpcError: { message: string } | null = null;

    if (status === "delivered") {
      if (photo) {
        const extensionByType: Record<string, string> = {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
          "image/avif": "avif",
        };
        uploadedPhotoPath = `${delivery.delivery_id}/${userId}/${crypto.randomUUID()}.${extensionByType[photo.type]}`;
        const { error: uploadError } = await supabase.storage
          .from("delivery-proofs")
          .upload(uploadedPhotoPath, photo, {
            cacheControl: "3600",
            upsert: false,
            contentType: photo.type,
          });

        if (uploadError) {
          setError(uploadError.message);
          setUpdatingId(null);
          return;
        }
      }

      const result = await supabase.rpc("complete_delivery_with_proof", {
        p_delivery_id: delivery.delivery_id,
        p_recipient_name: recipientName,
        p_proof_notes: note || undefined,
        p_photo_path: uploadedPhotoPath ?? undefined,
        p_latitude: location?.latitude ?? undefined,
        p_longitude: location?.longitude ?? undefined,
        p_accuracy_m: location?.accuracy ?? undefined,
        p_captured_at: location?.capturedAt ?? undefined,
      });
      rpcError = result.error;
    } else {
      const result = await supabase.rpc("update_delivery_status_with_location", {
        p_delivery_id: delivery.delivery_id,
        p_new_status: status,
        p_remarks: note || undefined,
        p_latitude: location?.latitude ?? undefined,
        p_longitude: location?.longitude ?? undefined,
        p_accuracy_m: location?.accuracy ?? undefined,
        p_captured_at: location?.capturedAt ?? undefined,
      });
      rpcError = result.error;
    }

    if (rpcError) {
      if (uploadedPhotoPath) {
        await supabase.storage.from("delivery-proofs").remove([uploadedPhotoPath]);
      }
      setError(rpcError.message);
    } else {
      setNotice(
        status === "delivered"
          ? "Delivery completed and proof of delivery saved."
          : location
            ? `Delivery marked as ${statusLabel[status]}. The captured location was saved.`
            : `Delivery marked as ${statusLabel[status]}.`,
      );
      setRemarks((current) => ({ ...current, [delivery.delivery_id]: "" }));
      setRecipientNames((current) => ({ ...current, [delivery.delivery_id]: "" }));
      setProofFiles((current) => {
        const next = { ...current };
        delete next[delivery.delivery_id];
        return next;
      });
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
  const activeDeliveryIdsKey = activeDeliveries
    .map((delivery) => delivery.delivery_id)
    .sort()
    .join("|");

  useEffect(() => {
    if (tab !== "deliveries" || loading) {
      setTrackingState({
        status: "idle",
        message: tab === "history"
          ? "GPS tracking is paused while you view delivery history."
          : "Waiting for active delivery assignments.",
      });
      return;
    }

    if (trackingPaused) {
      setTrackingState({
        status: "idle",
        message: "Automatic tracking is paused. Use Resume tracking to continue.",
      });
      return;
    }

    const deliveryIds = activeDeliveryIdsKey ? activeDeliveryIdsKey.split("|") : [];
    if (deliveryIds.length === 0) {
      setTrackingState({
        status: "idle",
        message: "No active assigned deliveries are available to track.",
      });
      return;
    }

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setTrackingState({
        status: "error",
        message: "This browser does not support GPS location tracking. Manual capture is unavailable too.",
      });
      return;
    }

    let watchId: number | null = null;
    let disposed = false;

    const handlePosition = (position: GeolocationPosition) => {
      if (disposed) return;
      const { latitude, longitude, accuracy } = position.coords;
      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        setTrackingState({
          status: "error",
          message: "The device returned invalid GPS coordinates. Automatic tracking will keep trying.",
        });
        return;
      }

      const location: CapturedLocation = {
        latitude,
        longitude,
        accuracy: Number.isFinite(accuracy) ? accuracy : null,
        capturedAt: new Date(position.timestamp).toISOString(),
      };

      setCapturedLocations((current) => {
        const next = { ...current };
        for (const deliveryId of deliveryIds) next[deliveryId] = location;
        return next;
      });
      setTrackingState({
        status: "tracking",
        message: "GPS is active. New points are saved about once per minute or after roughly 50 m of movement.",
      });

      const now = Date.now();
      for (const deliveryId of deliveryIds) {
        const previous = lastSavedLocationsRef.current[deliveryId];
        const elapsedSinceSave = previous ? now - previous.savedAt : Number.POSITIVE_INFINITY;
        const movedMeters = previous
          ? distanceBetweenLocations(previous, location)
          : Number.POSITIVE_INFINITY;
        const dueByTime = !previous || elapsedSinceSave >= 60_000;
        const dueByMovement = Boolean(previous) && movedMeters >= 50 && elapsedSinceSave >= 15_000;
        const lastAttempt = lastLocationAttemptRef.current[deliveryId] ?? 0;

        if (
          (!dueByTime && !dueByMovement) ||
          now - lastAttempt < 15_000 ||
          pendingLocationSavesRef.current.has(deliveryId)
        ) {
          continue;
        }

        lastLocationAttemptRef.current[deliveryId] = now;
        pendingLocationSavesRef.current.add(deliveryId);
        void saveLocation(deliveryId, location).then((saveError) => {
          if (saveError) {
            setLocationErrors((current) => ({
              ...current,
              [deliveryId]: `GPS is active, but this point could not be saved: ${saveError}`,
            }));
          } else {
            setLocationErrors((current) => ({ ...current, [deliveryId]: undefined }));
          }
        }).finally(() => {
          pendingLocationSavesRef.current.delete(deliveryId);
        });
      }
    };

    const handlePositionError = (geoError: GeolocationPositionError) => {
      if (disposed) return;
      setTrackingState({
        status: "error",
        message: locationErrorMessage(geoError),
      });
    };

    const startWatching = () => {
      if (disposed || watchId !== null) return;
      if (document.visibilityState !== "visible") {
        setTrackingState({
          status: "idle",
          message: "GPS tracking is paused while this page is not visible.",
        });
        return;
      }

      setTrackingState({
        status: "starting",
        message: "Waiting for GPS permission and the first device location...",
      });
      try {
        watchId = navigator.geolocation.watchPosition(
          handlePosition,
          handlePositionError,
          {
            enableHighAccuracy: true,
            maximumAge: 15000,
            timeout: 20000,
          },
        );
      } catch {
        setTrackingState({
          status: "error",
          message: "The browser could not start GPS tracking. Check location permission and try manual capture.",
        });
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        startWatching();
      } else {
        if (watchId !== null) {
          navigator.geolocation.clearWatch(watchId);
          watchId = null;
        }
        setTrackingState({
          status: "idle",
          message: "GPS tracking is paused while the page is hidden. It resumes when you return.",
        });
      }
    };

    startWatching();
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    };
  }, [tab, loading, trackingPaused, activeDeliveryIdsKey, saveLocation]);

  const completedDeliveries = deliveries.filter((delivery) =>
    ["delivered", "failed", "cancelled"].includes(delivery.delivery_status),
  );
  const inTransitCount = deliveries.filter((item) => item.delivery_status === "in_transit").length;
  const completedCount = completedDeliveries.filter((item) => item.delivery_status === "delivered").length;

  const deliveryForHistory = (deliveryId: string) =>
    deliveries.find((delivery) => delivery.delivery_id === deliveryId);

  const navigationItems = [
    { id: "deliveries", label: "My deliveries" },
    { id: "history", label: "Delivery history" },
  ];

  return (
    <WorkspaceShell
      role="delivery"
      displayName={displayName}
      activeItem={tab}
      items={navigationItems}
      onNavigate={(nextTab) => setTab(nextTab as WorkspaceTab)}
    >
      <div className="space-y-6">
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
                          <span className="text-sm font-medium">
                            {canComplete ? "Delivery notes or proof details" : "Delivery notes"}
                            {delivery.delivery_status === "in_transit" ? " (required if delivery fails)" : ""}
                          </span>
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
                        {canComplete ? (
                          <div className="grid gap-3 rounded-lg border border-border bg-background p-3 sm:grid-cols-2">
                            <label className="min-w-0 space-y-1.5">
                              <span className="text-sm font-medium">Received by <span className="text-destructive">*</span></span>
                              <input
                                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                value={recipientNames[delivery.delivery_id] ?? ""}
                                onChange={(event) => setRecipientNames((current) => ({
                                  ...current,
                                  [delivery.delivery_id]: event.target.value,
                                }))}
                                maxLength={120}
                                minLength={2}
                                placeholder="Recipient full name"
                              />
                            </label>
                            <label className="min-w-0 space-y-1.5">
                              <span className="text-sm font-medium">Proof photo (optional)</span>
                              <input
                                className="block w-full min-w-0 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2"
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/avif"
                                onChange={(event) => {
                                  const file = event.target.files?.[0];
                                  setProofFiles((current) => ({
                                    ...current,
                                    [delivery.delivery_id]: file,
                                  }));
                                }}
                              />
                              <span className="block text-xs text-muted-foreground">
                                JPG, PNG, WEBP, or AVIF · Max 5 MB
                              </span>
                              {proofFiles[delivery.delivery_id] ? (
                                <button
                                  type="button"
                                  className="text-xs font-medium text-primary underline underline-offset-2"
                                  onClick={() => setProofFiles((current) => {
                                    const next = { ...current };
                                    delete next[delivery.delivery_id];
                                    return next;
                                  })}
                                >
                                  Remove {proofFiles[delivery.delivery_id]?.name}
                                </button>
                              ) : null}
                            </label>
                          </div>
                        ) : null}
                        {delivery.delivery_status === "in_transit" && (remarks[delivery.delivery_id]?.trim().length ?? 0) < 5 ? (
                          <p className="text-xs text-muted-foreground">
                            A reason of at least 5 characters is required to report a failed delivery.
                          </p>
                        ) : null}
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
                              disabled={updatingId === delivery.delivery_id || (recipientNames[delivery.delivery_id]?.trim().length ?? 0) < 2}
                              onClick={() =>
                                setPendingUpdate({ delivery, status: "delivered" })
                              }
                            >
                              Review delivered update
                            </button>
                          ) : null}
                          {canComplete ? (
                            <button
                              type="button"
                              className={secondaryButtonClass}
                              disabled={updatingId === delivery.delivery_id || (remarks[delivery.delivery_id]?.trim().length ?? 0) < 5}
                              onClick={() =>
                                setPendingUpdate({ delivery, status: "failed" })
                              }
                            >
                              Review failed delivery
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <aside className="space-y-3 rounded-xl border border-border bg-background p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="font-semibold">Automatic GPS tracking</h3>
                          <span
                            className={
                              "rounded-full px-2.5 py-1 text-xs font-semibold " +
                              (trackingState.status === "tracking"
                                ? "bg-emerald-100 text-emerald-800"
                                : trackingState.status === "error"
                                  ? "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200"
                                  : trackingState.status === "starting"
                                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                                    : "bg-muted text-muted-foreground")
                            }
                          >
                            {trackingState.status === "tracking"
                              ? "Tracking active"
                              : trackingState.status === "starting"
                                ? "Starting GPS"
                                : trackingState.status === "error"
                                  ? "GPS unavailable"
                                  : trackingPaused
                                    ? "Paused"
                                    : "Standby"}
                          </span>
                        </div>
                        <p className="text-xs leading-5 text-muted-foreground">
                          {trackingState.message}
                        </p>
                        <button
                          type="button"
                          className={secondaryButtonClass + " w-full"}
                          onClick={() => setTrackingPaused((paused) => !paused)}
                        >
                          {trackingPaused ? "Resume automatic tracking" : "Pause automatic tracking"}
                        </button>

                        <div className="border-t border-border pt-3">
                          <h4 className="text-sm font-semibold">Manual capture backup</h4>
                          <p className="mt-1 text-xs leading-5 text-muted-foreground">
                            Use this if automatic GPS is unavailable or you need to record a point now.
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
                              ? "Capture location manually"
                              : "Capture location manually"}
                        </button>

                        {location ? (
                          <div className="rounded-lg border border-border bg-card p-3">
                            <p className="font-medium text-sm">Latest device location</p>
                            <p className="mt-2 break-all font-mono text-xs">
                              {location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {location.accuracy !== null
                                ? `Accuracy ±${Math.round(location.accuracy)} m · `
                                : ""}
                              {formatDate(location.capturedAt)}
                            </p>
                          </div>
                        ) : (
                          <div className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                            <p className="font-medium">Waiting for first GPS point</p>
                            <p className="mt-1 text-xs leading-5">
                              Allow location access when your browser asks. The latest location will appear here.
                            </p>
                          </div>
                        )}

                        {locationErrors[delivery.delivery_id] ? (
                          <p role="alert" className="text-xs text-destructive">
                            {locationErrors[delivery.delivery_id]}
                          </p>
                        ) : null}

                        <p className="text-xs leading-5 text-muted-foreground">
                          Tracking runs only while this page is open and visible. Points are saved periodically while deliveries are active; no background tracking continues after you leave this page.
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
                      {record.new_status === "delivered" && proofs.find((proof) => proof.delivery_id === record.delivery_id) ? (
                        <div className="mt-2 rounded-lg bg-muted/50 p-3 text-sm">
                          <p className="font-medium">
                            Proof of delivery · Received by {proofs.find((proof) => proof.delivery_id === record.delivery_id)?.recipient_name}
                          </p>
                          {proofs.find((proof) => proof.delivery_id === record.delivery_id)?.proof_notes ? (
                            <p className="mt-1 break-words text-xs text-muted-foreground">
                              {proofs.find((proof) => proof.delivery_id === record.delivery_id)?.proof_notes}
                            </p>
                          ) : null}
                          {proofs.find((proof) => proof.delivery_id === record.delivery_id)?.photo_path ? (
                            <div className="mt-2">
                              <DeliveryProofPhotoLink photoPath={proofs.find((proof) => proof.delivery_id === record.delivery_id)!.photo_path!} />
                            </div>
                          ) : null}
                        </div>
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
            {pendingUpdate.status === "delivered" ? (
              <div className="space-y-2 rounded-lg border border-border p-3">
                <p className="text-sm font-medium">
                  Recipient: {recipientNames[pendingUpdate.delivery.delivery_id]?.trim()}
                </p>
                <p className="text-xs text-muted-foreground">
                  {proofFiles[pendingUpdate.delivery.delivery_id]
                    ? "Photo: " + proofFiles[pendingUpdate.delivery.delivery_id]?.name
                    : "No photo attached. Recipient name and confirmation will still be recorded."}
                </p>
                {remarks[pendingUpdate.delivery.delivery_id]?.trim() ? (
                  <p className="break-words text-sm">{remarks[pendingUpdate.delivery.delivery_id]?.trim()}</p>
                ) : null}
              </div>
            ) : pendingUpdate.status === "failed" ? (
              <p className="rounded-lg border border-border p-3 text-sm">
                Reason: {remarks[pendingUpdate.delivery.delivery_id]?.trim()}
              </p>
            ) : null}
            {capturedLocations[pendingUpdate.delivery.delivery_id] ? (
              <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">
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
    </WorkspaceShell>
  );
}
