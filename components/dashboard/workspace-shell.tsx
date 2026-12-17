"use client";

import { useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  BarChart3,
  CalendarDays,
  ClipboardList,
  ClipboardCheck,
  History,
  LayoutDashboard,
  MapPin,
  Menu,
  Package,
  ShieldCheck,
  ShoppingCart,
  Truck,
  Users,
  Warehouse,
  X,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { LogoutButton } from "@/components/logout-button";
import { ThemeSwitcher } from "@/components/theme-switcher";

export type WorkspaceNavigationItem = {
  id: string;
  label: string;
};

type WorkspaceRole = "admin" | "customer" | "delivery";

type WorkspaceShellProps = {
  role: WorkspaceRole;
  displayName: string;
  profileImageUrl?: string | null;
  activeItem: string;
  items: WorkspaceNavigationItem[];
  onNavigate: (id: string) => void;
  children: ReactNode;
};

const navigationIcons: Record<string, LucideIcon> = {
  overview: LayoutDashboard,
  products: Package,
  customers: Users,
  users: ShieldCheck,
  orders: ClipboardList,
  inventory: Warehouse,
  procurement: ClipboardCheck,
  deliveries: Truck,
  deliveryHistory: History,
  history: History,
  gps: MapPin,
  reports: BarChart3,
  cart: ShoppingCart,
};

function CustomerAvatar({
  imageUrl,
  name,
  size = "size-9",
}: {
  imageUrl?: string | null;
  name: string;
  size?: string;
}) {
  const initials = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "C";

  return (
    <span
      role="img"
      aria-label={imageUrl ? `${name} profile picture` : `${name} account avatar`}
      className={`relative inline-flex ${size} shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted text-xs font-semibold text-muted-foreground shadow-sm ring-2 ring-ring/40 ring-offset-2 ring-offset-card`}
    >
      {imageUrl ? (
        <Image
          src={imageUrl}
          alt=""
          fill
          unoptimized
          sizes="40px"
          className="rounded-full object-cover object-center"
        />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </span>
  );
}

function roleLabel(role: WorkspaceRole) {
  switch (role) {
    case "admin":
      return "Administrator";
    case "delivery":
      return "Delivery driver";
    default:
      return "Customer";
  }
}

function getManilaDisplayDate() {
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date());
}

function NavButton({
  item,
  active,
  compact = false,
  onClick,
  showIcon = true,
  customer = false,
}: {
  item: WorkspaceNavigationItem;
  active: boolean;
  compact?: boolean;
  onClick: () => void;
  showIcon?: boolean;
  customer?: boolean;
}) {
  const Icon = navigationIcons[item.id] ?? LayoutDashboard;
  const classes = [
    "flex min-h-10 min-w-0 items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    compact ? "justify-center lg:justify-start lg:px-3" : "",
    customer
      ? active
        ? "bg-accent text-accent-foreground"
        : "text-muted-foreground hover:bg-accent"
      : active
        ? "bg-accent text-accent-foreground md:bg-white/15 md:text-white lg:bg-accent lg:text-accent-foreground"
        : "text-[#69513b] hover:bg-[#fbf6ec] md:text-white md:hover:bg-white/10 lg:text-foreground lg:hover:bg-accent",
  ].filter(Boolean).join(" ");

  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      title={compact ? item.label : undefined}
      onClick={onClick}
      className={classes}
    >
      {showIcon ? <Icon aria-hidden="true" size={18} strokeWidth={1.8} className="shrink-0" /> : null}
      <span className={compact ? "hidden lg:block" : "min-w-0 truncate"}>
        {item.label}
      </span>
    </button>
  );
}

export function WorkspaceShell({
  role,
  displayName,
  profileImageUrl,
  activeItem,
  items,
  onNavigate,
  children,
}: WorkspaceShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isCustomer = role === "customer";
  const isDriver = role === "delivery";
  const activeLabel =
    items.find((item) => item.id === activeItem)?.label ?? "Workspace";

  const navigate = (id: string) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  if (isCustomer) {
    return (
      <div className="min-h-screen bg-background">
        <header className="sticky top-0 z-30 border-b border-border/70 bg-card">
          <div className="mx-auto flex min-h-[72px] max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
            <Link href="/protected" className="shrink-0 text-xl font-bold tracking-tight text-foreground">
              HPCoTrack
            </Link>

            <nav aria-label="Customer workspace" className="hidden items-center gap-2 md:flex">
              {items.map((item) => (
                <NavButton
                  key={item.id}
                  item={item}
                  active={activeItem === item.id}
                  showIcon={false}
                  customer
                  onClick={() => navigate(item.id)}
                />
              ))}
            </nav>

            <div className="hidden items-center gap-3 md:flex">
              <CustomerAvatar
                imageUrl={profileImageUrl}
                name={displayName}
                size="size-9"
              />
              <span className="max-w-40 truncate text-sm text-muted-foreground" title={displayName}>
                {displayName}
              </span>
              <ThemeSwitcher />
              <LogoutButton />
            </div>

            <div className="flex items-center gap-3 md:hidden">
              <CustomerAvatar imageUrl={profileImageUrl} name={displayName} size="size-8" />
              <button
                type="button"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-expanded={mobileMenuOpen}
                aria-controls="customer-mobile-menu"
                onClick={() => setMobileMenuOpen((open) => !open)}
              >
                {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
                <span>{mobileMenuOpen ? "Close" : "Menu"}</span>
              </button>
            </div>
          </div>

          {mobileMenuOpen ? (
            <div id="customer-mobile-menu" className="border-t border-border bg-card px-4 py-3 md:hidden">
              <div className="grid gap-1">
                {items.map((item) => (
                  <NavButton
                    key={item.id}
                    item={item}
                    active={activeItem === item.id}
                    showIcon={false}
                    customer
                    onClick={() => navigate(item.id)}
                  />
                ))}
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
                <div className="flex min-w-0 items-center gap-3">
                  <CustomerAvatar imageUrl={profileImageUrl} name={displayName} size="size-8" />
                  <span className="truncate text-sm text-muted-foreground">{displayName}</span>
                </div>
                <div className="flex items-center gap-2">
                  <ThemeSwitcher />
                  <LogoutButton />
                </div>
              </div>
            </div>
          ) : null}
        </header>

        <main className="mx-auto min-h-[calc(100vh-72px)] w-full max-w-[1440px] px-4 py-6 pb-24 sm:px-6 md:py-8 md:pb-10">
          {children}
        </main>

        <footer className="hidden border-t border-border/70 bg-card/50 md:block">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between px-6 py-5 text-xs text-muted-foreground">
            <span>Hawaiian-Philippine Company · Customer portal</span>
            <span>All times are Philippine Standard Time (UTC+8)</span>
          </div>
        </footer>

        <nav
          aria-label="Customer quick navigation"
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-card/95 px-2 pb-[env(safe-area-inset-bottom)] pt-2 shadow-[0_-4px_16px_rgba(46,27,14,0.06)] backdrop-blur md:hidden"
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={activeItem === item.id ? "page" : undefined}
              onClick={() => navigate(item.id)}
              className={
                "min-h-12 rounded-md px-1 py-2 text-center text-xs font-medium transition-colors " +
                (activeItem === item.id ? "text-primary" : "text-muted-foreground")
              }
            >
              {item.label.replace(/\s*\(\d+\)$/, "")}
            </button>
          ))}
        </nav>
      </div>
    );
  }

  const mobileHeaderClass = isDriver
    ? "bg-primary text-white"
    : "border-b border-border/70 bg-card text-foreground";
  const mainBottomPadding = isDriver ? "pb-24 md:pb-8" : "pb-8";

  return (
    <div className="min-h-screen bg-background md:flex">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[88px] flex-col border-r border-border bg-primary text-primary-foreground md:flex lg:w-60 lg:bg-card lg:text-foreground">
        <div className="flex min-h-[104px] items-center gap-3 px-5 py-5 lg:px-6">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white text-base font-bold text-primary lg:bg-primary lg:text-white">
            HC
          </span>
          <div className="hidden min-w-0 lg:block">
            <p className="truncate text-lg font-bold leading-tight text-primary">HPCoTrack</p>
            <p className="mt-1 text-[9px] font-semibold uppercase tracking-wide text-muted-foreground">
              Hawaiian-Philippine Co.
            </p>
          </div>
          <span className="sr-only lg:hidden">HPCoTrack</span>
        </div>

        <div className="hidden px-6 pb-3 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground lg:block">
          {roleLabel(role)} workspace
        </div>

        <nav aria-label="Management workspace" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-4">
          {items.map((item) => (
            <NavButton
              key={item.id}
              item={item}
              active={activeItem === item.id}
              compact
              onClick={() => navigate(item.id)}
            />
          ))}
        </nav>

        <div className="mt-auto border-t border-border px-3 py-4 lg:px-5">
          <div className="flex items-center justify-center lg:justify-between">
            <LogoutButton
              iconOnly
              className="w-full justify-center text-primary-foreground hover:bg-white/10 md:text-primary-foreground md:hover:bg-white/10 lg:justify-start lg:text-foreground lg:hover:bg-accent"
            />
            <span className="hidden lg:block">
              <ThemeSwitcher />
            </span>
          </div>
          <div className="mt-3 hidden border-t border-border pt-3 lg:block">
            <p className="truncate text-sm font-medium text-foreground">{displayName}</p>
            <p className="mt-1 text-xs text-muted-foreground">{roleLabel(role)}</p>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1 md:pl-[88px] lg:pl-60">
        <header className="hidden h-[78px] items-center justify-between border-b border-border/70 bg-card px-6 lg:px-8 md:flex">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-foreground">
              HPCoTrack <span className="px-1 text-muted-foreground">/</span>
              <span className="font-normal text-muted-foreground">{roleLabel(role)} workspace</span>
              <span className="px-1 text-muted-foreground">/</span>
              <span className="font-normal text-muted-foreground">{activeLabel}</span>
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3 text-xs text-muted-foreground">
            <CalendarDays size={15} aria-hidden="true" />
            <time>{getManilaDisplayDate()}</time>
          </div>
        </header>

        <header className={"flex min-h-[68px] items-center justify-between gap-3 px-4 md:hidden " + mobileHeaderClass}>
          <Link href="/protected" className="text-xl font-bold tracking-tight">HPCoTrack</Link>
          <div className="flex items-center gap-2">
            {isDriver ? <span className="text-[10px] font-semibold tracking-wide text-white/80">DRIVER</span> : null}
            {isDriver ? (
              <LogoutButton className="text-white hover:bg-white/10" />
            ) : (
              <button
                type="button"
                className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-expanded={mobileMenuOpen}
                aria-controls="management-mobile-menu"
                onClick={() => setMobileMenuOpen((open) => !open)}
              >
                {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
                <span>{mobileMenuOpen ? "Close" : "Menu"}</span>
              </button>
            )}
          </div>
        </header>

        {mobileMenuOpen && !isDriver ? (
          <div id="management-mobile-menu" className="border-b border-border bg-card px-3 py-3 md:hidden">
            <nav aria-label="Management workspace" className="grid grid-cols-2 gap-1">
              {items.map((item) => (
                <NavButton
                  key={item.id}
                  item={item}
                  active={activeItem === item.id}
                  onClick={() => navigate(item.id)}
                />
              ))}
            </nav>
            <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
              <span className="truncate text-sm text-muted-foreground">{displayName} · {roleLabel(role)}</span>
              <div className="flex items-center gap-2">
                <ThemeSwitcher />
                <LogoutButton />
              </div>
            </div>
          </div>
        ) : null}

        <main className={"mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 md:px-7 md:py-8 lg:px-8 " + mainBottomPadding}>
          {children}
        </main>

        <footer className="hidden border-t border-border/70 bg-card/50 md:block">
          <div className="flex items-center justify-between gap-4 px-7 py-5 text-xs text-muted-foreground lg:px-8">
            <span>HPCoTrack · {isDriver ? "Driver workspace" : "Internal business operations"}</span>
            <span>All times are Philippine Standard Time (UTC+8)</span>
          </div>
        </footer>
      </div>

      {isDriver ? (
        <nav
          aria-label="Driver quick navigation"
          className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-2 border-t border-border bg-card/95 px-2 pb-[env(safe-area-inset-bottom)] pt-2 shadow-[0_-4px_16px_rgba(46,27,14,0.06)] backdrop-blur md:hidden"
        >
          {items.map((item) => {
            const Icon = navigationIcons[item.id] ?? LayoutDashboard;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={activeItem === item.id ? "page" : undefined}
                onClick={() => navigate(item.id)}
                className={
                  "flex min-h-12 flex-col items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium " +
                  (activeItem === item.id ? "text-primary" : "text-muted-foreground")
                }
              >
                <Icon size={17} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      ) : null}
    </div>
  );
}
