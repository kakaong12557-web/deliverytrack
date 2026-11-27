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
    description: "Record delivery assignments and status updates.",
  },
];

export default function Home() {
  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border/70">
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-5">
          <Link href="/" className="flex shrink-0 items-center gap-3 font-semibold">
            <span className="grid size-9 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
              DT
            </span>
            <span>DeliveryTrack</span>
          </Link>

          <div className="min-w-0 max-w-full">
            {!hasEnvVars ? (
              <EnvVarWarning />
            ) : (
              <Suspense>
                <AuthButton />
              </Suspense>
            )}
          </div>
        </div>
      </header>

      <section className="mx-auto flex min-h-[calc(100svh-4rem)] max-w-6xl flex-col justify-center px-4 py-12 sm:px-5 sm:py-16">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground sm:text-sm">
          Sales · Inventory · Delivery
        </p>
        <h1 className="mt-4 max-w-4xl text-4xl font-semibold leading-tight tracking-tight sm:mt-5 sm:text-5xl lg:text-6xl">
          Keep every order moving.
        </h1>
        <p className="mt-5 max-w-2xl text-base leading-7 text-muted-foreground sm:mt-6 sm:text-lg sm:leading-8">
          DeliveryTrack is the workspace for managing sales, organizing
          inventory, and recording delivery progress.
        </p>

        <div className="mt-8 flex w-full flex-col gap-3 sm:mt-9 sm:w-auto sm:flex-row sm:flex-wrap">
          <Link
            href="/protected"
            className="inline-flex h-11 w-full items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 sm:w-auto"
          >
            Open workspace
          </Link>
          <Link
            href="/auth/login"
            className="inline-flex h-11 w-full items-center justify-center rounded-md border border-border px-5 text-sm font-medium transition-colors hover:bg-accent sm:w-auto"
          >
            Sign in
          </Link>
        </div>

        <div className="mt-12 grid gap-5 border-t border-border/70 pt-7 sm:mt-16 sm:grid-cols-2 sm:gap-6 sm:pt-8 lg:grid-cols-3">
          {areas.map((area) => (
            <article key={area.title} className="min-w-0 space-y-2">
              <h2 className="font-semibold">{area.title}</h2>
              <p className="text-sm leading-6 text-muted-foreground">
                {area.description}
              </p>
            </article>
          ))}
        </div>
      </section>

      <footer className="border-t border-border/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-5 text-sm text-muted-foreground sm:px-5 sm:py-6">
          <span>DeliveryTrack</span>
          <ThemeSwitcher />
        </div>
      </footer>
    </main>
  );
}
