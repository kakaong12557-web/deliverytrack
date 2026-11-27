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
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <div className="flex items-center gap-8">
            <Link href="/" className="flex items-center gap-3 font-semibold">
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

          {!hasEnvVars ? (
            <EnvVarWarning />
          ) : (
            <Suspense>
              <AuthButton />
            </Suspense>
          )}
        </div>
      </header>

      <div className="mx-auto w-full max-w-6xl px-5 py-10">{children}</div>

      <footer className="mt-12 border-t border-border/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-6 text-sm text-muted-foreground">
          <span>DeliveryTrack</span>
          <ThemeSwitcher />
        </div>
      </footer>
    </main>
  );
}
