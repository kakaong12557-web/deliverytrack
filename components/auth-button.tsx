import Link from "next/link";
import { Button } from "./ui/button";
import { createClient } from "@/lib/supabase/server";
import { LogoutButton } from "./logout-button";

export async function AuthButton() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims;
  const email = typeof user?.email === "string" ? user.email : "Account";

  return user ? (
    <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2 sm:gap-4">
      <span className="max-w-[42vw] truncate text-sm sm:max-w-56" title={email}>
        {email}
      </span>
      <LogoutButton />
    </div>
  ) : (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Button asChild size="sm" variant="outline">
        <Link href="/auth/login">Sign in</Link>
      </Button>
      <Button asChild size="sm">
        <Link href="/auth/sign-up">Register</Link>
      </Button>
    </div>
  );
}
