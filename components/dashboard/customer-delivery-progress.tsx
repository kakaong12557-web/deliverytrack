"use client";

import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock3,
  Package,
  PackageCheck,
  Truck,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import { formatDate } from "@/lib/format";
import type { Delivery, DeliveryStatusHistory } from "./types";

type Props = {
  orderDate: string;
  delivery: Delivery;
  history: DeliveryStatusHistory[];
};

type TimelineEvent = {
  id: string;
  label: string;
  date: string;
  remarks: string | null;
  kind: "placed" | "status";
  status?: string;
};

const statusDetails: Record<
  string,
  { label: string; description: string; icon: LucideIcon }
> = {
  pending: {
    label: "Pending",
    description: "Your delivery is waiting to be assigned.",
    icon: Clock3,
  },
  assigned: {
    label: "Assigned",
    description: "A delivery personnel has been assigned to your order.",
    icon: UserCheck,
  },
  in_transit: {
    label: "In Transit",
    description: "Your order is on its way to the delivery address.",
    icon: Truck,
  },
  delivered: {
    label: "Delivered",
    description: "Your order has been marked as delivered.",
    icon: PackageCheck,
  },
  failed: {
    label: "Delivery Failed",
    description: "The delivery could not be completed. Please review the latest note.",
    icon: AlertTriangle,
  },
  cancelled: {
    label: "Cancelled",
    description: "This delivery has been cancelled.",
    icon: Ban,
  },
};

const orderedStages = ["pending", "assigned", "in_transit", "delivered"];

function statusLabel(status: string): string {
  return statusDetails[status]?.label ??
    status.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function buildTimeline(
  orderDate: string,
  delivery: Delivery,
  history: DeliveryStatusHistory[],
): TimelineEvent[] {
  const events: TimelineEvent[] = [
    {
      id: "order-" + delivery.order_id,
      label: "Order placed",
      date: orderDate,
      remarks: null,
      kind: "placed",
    },
  ];

  const orderedHistory = [...history].sort((a, b) => {
    const byDate = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    return byDate || a.delivery_status_history_id.localeCompare(b.delivery_status_history_id);
  });

  for (const record of orderedHistory) {
    events.push({
      id: record.delivery_status_history_id,
      label: statusLabel(record.new_status),
      date: record.created_at,
      remarks: record.remarks,
      kind: "status",
      status: record.new_status,
    });
  }

  // The delivery row is the current source of truth. If its latest status is
  // newer than (or missing from) history, display that saved current state.
  const latestHistory = orderedHistory[orderedHistory.length - 1];
  if (!latestHistory || latestHistory.new_status !== delivery.delivery_status) {
    events.push({
      id: "current-" + delivery.delivery_id + "-" + delivery.delivery_status,
      label: statusLabel(delivery.delivery_status),
      date: delivery.updated_at ?? delivery.created_at,
      remarks: delivery.remarks,
      kind: "status",
      status: delivery.delivery_status,
    });
  }

  return events;
}

function progressValue(status: string, history: TimelineEvent[]): number {
  if (status === "failed" || status === "cancelled") {
    const lastReached = history.reduce((highest, event) => {
      if (!event.status) return highest;
      const index = orderedStages.indexOf(event.status);
      return Math.max(highest, index);
    }, 0);
    return Math.max(8, ((lastReached + 1) / orderedStages.length) * 100);
  }

  const index = orderedStages.indexOf(status);
  return index < 0 ? 8 : ((index + 1) / orderedStages.length) * 100;
}

export function CustomerDeliveryProgress({ orderDate, delivery, history }: Props) {
  const events = buildTimeline(orderDate, delivery, history);
  const currentEventIndex = events.length - 1;
  const currentStatus = delivery.delivery_status;
  const current = statusDetails[currentStatus] ?? {
    label: statusLabel(currentStatus),
    description: "Your delivery status has been updated.",
    icon: Package,
  };
  const CurrentIcon = current.icon;
  const exception = currentStatus === "failed" || currentStatus === "cancelled";
  const delivered = currentStatus === "delivered";
  const percent = progressValue(currentStatus, events);

  return (
    <section
      aria-labelledby="customer-delivery-progress-title"
      className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
    >
      <div className="border-b border-border bg-gradient-to-r from-muted via-card to-card px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-card text-primary shadow-sm">
              <Truck size={21} strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <h3 id="customer-delivery-progress-title" className="font-semibold tracking-tight">
                Delivery progress
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Your order journey, using updates saved by the delivery team.
              </p>
            </div>
          </div>

          <span
            className={
              "inline-flex w-fit items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold " +
              (delivered
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : exception
                  ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200"
                  : "border-border bg-muted text-foreground")
            }
          >
            <CurrentIcon size={14} />
            {current.label}
          </span>
        </div>

        <div className="mt-4 rounded-xl border border-border/80 bg-card/80 p-3 sm:p-3.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">{current.description}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {exception
                  ? "Please contact the company if you need help with this delivery."
                  : delivered
                    ? "Thank you for ordering with Hawaiian-Philippine Company."
                    : "We’ll show the next update here as soon as it is recorded."}
              </p>
            </div>
            <span className="shrink-0 rounded-md bg-muted px-2 py-1 text-[10px] font-semibold text-foreground">
              {events.length} update{events.length === 1 ? "" : "s"}
            </span>
          </div>
          <div
            className="mt-3 h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label="Delivery progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(percent)}
          >
            <div
              className={
                "h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none " +
                (delivered
                  ? "bg-emerald-500"
                  : exception
                    ? "bg-amber-500"
                    : "bg-gradient-to-r from-[#b78a5b] to-[#80512d]")
              }
              style={{ width: percent + "%" }}
            />
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
            <span>Order placed</span>
            <span>{delivered ? "Completed" : exception ? "Needs attention" : "In progress"}</span>
          </div>
        </div>
      </div>

      <div className="px-4 py-4 sm:px-5 sm:py-5">
        <ol className="relative space-y-0" aria-label="Recorded delivery updates">
          {events.map((event, index) => {
            const isCurrent = index === currentEventIndex;
            const isPlaced = event.kind === "placed";
            const isException = event.status === "failed" || event.status === "cancelled";
            const completed = !isCurrent;
            const EventIcon = isPlaced
              ? Package
              : isException
                ? event.status === "failed" ? AlertTriangle : Ban
                : event.status === "delivered"
                  ? PackageCheck
                  : event.status === "in_transit"
                    ? Truck
                    : event.status === "assigned"
                      ? UserCheck
                      : Clock3;

            return (
              <li
                key={event.id}
                className="relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-3 pb-4 last:pb-0 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-reduce:animate-none"
                style={{ animationDelay: Math.min(index * 70, 350) + "ms" }}
              >
                {index < events.length - 1 ? (
                  <span
                    aria-hidden="true"
                    className="absolute left-[19px] top-10 bottom-0 w-px bg-gradient-to-b from-[#b99168] to-border"
                  />
                ) : null}

                <span
                  className={
                    "relative z-10 mt-0.5 grid size-10 place-items-center rounded-full border transition-all duration-300 motion-reduce:transition-none " +
                    (isCurrent
                      ? isException
                        ? "border-amber-300 bg-amber-50 text-amber-800 shadow-[0_0_0_4px_rgba(217,119,6,0.10)]"
                        : delivered
                          ? "border-emerald-300 bg-emerald-50 text-emerald-700 shadow-[0_0_0_4px_rgba(16,185,129,0.10)]"
                          : "border-primary/60 bg-accent text-accent-foreground shadow-[0_0_0_4px_rgba(138,87,43,0.10)]"
                      : "border-border bg-card text-muted-foreground")
                  }
                >
                  {completed && !isException ? (
                    <Check size={17} strokeWidth={2.5} />
                  ) : (
                    <EventIcon size={17} strokeWidth={1.9} />
                  )}
                </span>

                <div
                  className={
                    "min-w-0 rounded-xl border px-3 py-3 transition-colors duration-200 motion-reduce:transition-none sm:px-4 " +
                    (isCurrent
                      ? isException
                        ? "border-amber-200 bg-amber-50/60"
                        : delivered
                          ? "border-emerald-200 bg-emerald-50/50"
                          : "border-border bg-muted/40"
                      : "border-border bg-card")
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <p className="text-sm font-semibold capitalize text-foreground">{event.label}</p>
                      {isCurrent ? (
                        <span className="rounded-full bg-card px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-foreground">
                          Latest update
                        </span>
                      ) : null}
                    </div>
                    <time
                      dateTime={event.date}
                      className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
                    >
                      {formatDate(event.date)}
                    </time>
                  </div>
                  {event.remarks ? (
                    <p className="mt-1.5 break-words text-xs leading-relaxed text-muted-foreground">
                      {event.remarks}
                    </p>
                  ) : null}
                  {isPlaced && !event.remarks ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Your order was successfully recorded.
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>

        <div className="mt-4 flex items-start gap-2 rounded-lg bg-muted/50 px-3 py-2.5">
          <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Times shown are from saved delivery updates. This timeline does not represent continuous GPS tracking.
          </p>
        </div>
      </div>
    </section>
  );
}
