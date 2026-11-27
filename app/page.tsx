import Link from "next/link";
import { Suspense } from "react";

import { AuthButton } from "@/components/auth-button";
import { EnvVarWarning } from "@/components/env-var-warning";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { hasEnvVars } from "@/lib/utils";

const areas = [
  {
    title: "Orders",
    description: "Keep customer orders and order details organized.",
  },
  {
    title: "Products & inventory",
    description: "Maintain product information, categories, and stock records.",
  },
  {
    title: "Deliveries",
    description:
      "Record delivery assignments and status updates without live GPS tracking.",
  },
];

export default function Home() {
  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border/70">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <Link href="/" className="flex items-center gap-3 font-semibold">
            <span className="grid size-9 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
              DT
            </span>
            <span>DeliveryTrack</span>
          </Link>

          {!hasEnvVars ? (
            <EnvVarWarning />
          ) : (
            <Suspense>
              <AuthButton />
            </Suspense>
          )}
        </div>
      </header>

      <section className="mx-auto flex min-h-[calc(100vh-9rem)] max-w-6xl flex-col justify-center px-5 py-16">
        <p className="text-sm font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Sales · Inventory · Delivery
        </p>
        <h1 className="mt-5 max-w-4xl text-4xl font-semibold tracking-tight sm:text-6xl">
          Keep every order moving.
        </h1>
        <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground">
          DeliveryTrack is the foundation for managing sales, organizing
          inventory, and recording delivery progress in one workspace.
        </p>

        <div className="mt-9 flex flex-wrap items-center gap-3">
          <Link
            href="/protected"
            className="inline-flex h-11 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            Open workspace
          </Link>
          <Link
            href="/auth/login"
            className="inline-flex h-11 items-center justify-center rounded-md border border-border px-5 text-sm font-medium transition-colors hover:bg-accent"
          >
            Sign in
          </Link>
        </div>

        <div className="mt-16 grid gap-4 border-t border-border/70 pt-8 sm:grid-cols-3">
          {areas.map((area) => (
            <article key={area.title} className="space-y-2">
              <h2 className="font-semibold">{area.title}</h2>
              <p className="text-sm leading-6 text-muted-foreground">
                {area.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <footer className="border-t border-border/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-6 text-sm text-muted-foreground">
          <span>DeliveryTrack</span>
          <ThemeSwitcher />
        </div>
      </footer>
    </main>
  );
}
