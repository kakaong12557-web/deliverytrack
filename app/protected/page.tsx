import { ClipboardList, Package, Truck } from "lucide-react";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";

const modules = [
  {
    title: "Orders",
    description: "Customer orders, order details, and order progress.",
    icon: ClipboardList,
  },
  {
    title: "Products & inventory",
    description: "Product records, categories, and stock information.",
    icon: Package,
  },
  {
    title: "Deliveries",
    description: "Delivery assignments and recorded status updates.",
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
    <section className="space-y-7 sm:space-y-9">
      <header className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-muted-foreground sm:text-sm">
          Workspace
        </p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Dashboard
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
          Manage sales, inventory, and delivery progress from one workspace.
        </p>
      </header>

      <div className="grid min-w-0 gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
        {modules.map((module) => {
          const Icon = module.icon;

          return (
            <article
              key={module.title}
              className="min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5"
            >
              <div className="mb-4 grid size-10 place-items-center rounded-lg bg-muted">
                <Icon className="size-5 text-foreground" aria-hidden="true" />
              </div>
              <h2 className="font-semibold">{module.title}</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {module.description}
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function DashboardFallback() {
  return (
    <div
      className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground sm:p-6"
      role="status"
      aria-live="polite"
    >
      Loading workspace...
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
