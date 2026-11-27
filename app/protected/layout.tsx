import Link from "next/link";
import { Suspense } from "react";

import { AuthButton } from "@/components/auth-button";
import { EnvVarWarning } from "@/components/env-var-warning";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { hasEnvVars } from "@/lib/utils";

export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border/70">
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-3 sm:gap-8">
            <Link href="/" className="flex shrink-0 items-center gap-3 font-semibold">
              <span className="grid size-9 place-items-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
                DT
              </span>
              <span>DeliveryTrack</span>
            </Link>
            <Link
              href="/protected"
              className="text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              Dashboard
            </Link>
          </div>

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

      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-5 sm:py-10">
        {children}
      </div>

      <footer className="mt-8 border-t border-border/70 sm:mt-12">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-5 text-sm text-muted-foreground sm:px-5 sm:py-6">
          <span>DeliveryTrack</span>
          <ThemeSwitcher />
        </div>
      </footer>
    </main>
  );
}
