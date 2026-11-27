import { redirect } from "next/navigation";
import { Suspense } from "react";

import { createClient } from "@/lib/supabase/server";
import { AdminDashboard } from "@/components/dashboard/admin-dashboard";
import { CustomerDashboard } from "@/components/dashboard/customer-dashboard";
import { DeliveryDashboard } from "@/components/dashboard/delivery-dashboard";
import type { AppRole } from "@/components/dashboard/types";

async function AuthenticatedWorkspace() {
  const supabase = await createClient();
  const { data: claimsData, error: claimsError } = await supabase.auth.getClaims();

  const userId = claimsData?.claims?.sub;
  if (claimsError || typeof userId !== "string") {
    redirect("/auth/login");
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id,username,role,status")
    .eq("id", userId)
    .maybeSingle();

  if (profileError || !profile || !profile.status) {
    redirect("/auth/login");
  }

  const role = profile.role as AppRole;
  const displayName = profile.username || "User";

  if (role === "admin" || role === "staff") {
    return <AdminDashboard userId={userId} role={role} displayName={displayName} />;
  }

  if (role === "delivery") {
    return <DeliveryDashboard userId={userId} displayName={displayName} />;
  }

  return <CustomerDashboard userId={userId} displayName={displayName} />;
}

function WorkspaceFallback() {
  return (
    <div className="rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground" role="status">
      Loading workspace...
    </div>
  );
}

export default function ProtectedPage() {
  return (
    <Suspense fallback={<WorkspaceFallback />}>
      <AuthenticatedWorkspace />
    </Suspense>
  );
}
