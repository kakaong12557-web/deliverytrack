import { ClipboardList, Package, Truck } from "lucide-react";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";

const modules = [
  {
    title: "Orders",
    description:
      "A workspace for customer orders, order details, and order progress.",
    icon: ClipboardList,
  },
  {
    title: "Products & inventory",
    description:
      "A place to manage product records, categories, and stock information.",
    icon: Package,
  },
  {
    title: "Deliveries",
    description:
      "Record delivery assignments and monitor status changes. Live GPS and external logistics tracking are not included.",
    icon: Truck,
  },
];

async function AuthenticatedDashboard() {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();

  if (error || !data?.claims) {
    redirect("/auth/login");
  }

  return (
    <section className="space-y-10">
      <header className="space-y-3">
        <p className="text-sm font-medium uppercase tracking-[0.16em] text-muted-foreground">
          Workspace
        </p>
        <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
        <p className="max-w-2xl text-muted-foreground">
          Welcome to DeliveryTrack. This is the clean starting point for the
          sales, inventory, and delivery management system.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        {modules.map((module) => {
          const Icon = module.icon;

          return (
            <article
              key={module.title}
              className="rounded-xl border border-border bg-card p-5"
            >
              <div className="mb-5 grid size-10 place-items-center rounded-lg bg-muted">
                <Icon className="size-5 text-foreground" aria-hidden="true" />
              </div>
              <h2 className="font-semibold">{module.title}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {module.description}
              </p>
              <p className="mt-5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Ready for implementation
              </p>
            </article>
          );
        })}
      </div>

      <div className="rounded-xl border border-dashed border-border p-6">
        <h2 className="font-semibold">Development workspace</h2>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
          The starter demonstration and sample-data tutorial have been removed.
          Application tables, access policies, and workflows will be added
          against the approved system requirements.
        </p>
      </div>
    </section>
  );
}

function DashboardFallback() {
  return (
    <div
      className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      Loading your DeliveryTrack workspace...
    </div>
  );
}

export default function ProtectedPage() {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <AuthenticatedDashboard />
    </Suspense>
  );
}
