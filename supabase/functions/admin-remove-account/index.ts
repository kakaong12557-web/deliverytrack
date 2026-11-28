import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://deliverytrack-eta.vercel.app",
  "https://deliverytrack-m4zw08ivi.vercel.app",
  "https://deliverytrack-5a31jzrf4.vercel.app",
  "http://localhost:3000",
]);

function isAllowedOrigin(origin: string | null): boolean {
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;

  // Vercel creates a new hostname for each deployment. Restrict wildcard support
  // to HTTPS deployments whose hostname begins with this exact project slug.
  try {
    const parsed = new URL(origin);
    return parsed.protocol === "https:" &&
      /^deliverytrack-[a-z0-9-]+\\.vercel\\.app$/i.test(parsed.hostname);
  } catch {
    return false;
  }
}

function headers(origin: string | null): HeadersInit {
  const result: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin && isAllowedOrigin(origin)) {
    result["Access-Control-Allow-Origin"] = origin;
  }
  return result;
}

function respond(body: Record<string, unknown>, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers(origin), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("Origin");
  if (request.method === "OPTIONS") {
    if (!isAllowedOrigin(origin)) return respond({ error: "Origin not allowed." }, 403, null);
    return new Response("ok", { headers: headers(origin) });
  }
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405, origin);
  if (origin && !allowedOrigins.has(origin)) return respond({ error: "Origin not allowed." }, 403, null);

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return respond({ error: "Authentication is required." }, 401, origin);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? (() => {
    try {
      const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}") as Record<string, string>;
      return keys.default ?? Object.values(keys)[0] ?? null;
    } catch { return null; }
  })();
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return respond({ error: "Secure account management is not configured." }, 500, origin);

  const callerClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: authData, error: authError } = await callerClient.auth.getUser();
  if (authError || !authData.user) return respond({ error: "Your session is invalid or expired. Sign in again." }, 401, origin);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
  const { data: callerProfile, error: callerProfileError } = await adminClient
    .from("profiles").select("role,status").eq("id", authData.user.id).maybeSingle();
  if (callerProfileError || !callerProfile || callerProfile.role !== "admin" || callerProfile.status !== true) {
    return respond({ error: "Only an active administrator can remove account access." }, 403, origin);
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return respond({ error: "The request body must be valid JSON." }, 400, origin); }
  const targetUserId = typeof body.targetUserId === "string" ? body.targetUserId.trim() : "";
  if (!targetUserId || targetUserId.length > 100) return respond({ error: "A valid target account is required." }, 400, origin);
  if (targetUserId === authData.user.id) return respond({ error: "You cannot remove your own administrator access." }, 400, origin);

  const { data: targetProfile, error: targetError } = await adminClient
    .from("profiles").select("id,role,status,username").eq("id", targetUserId).maybeSingle();
  if (targetError || !targetProfile) return respond({ error: "The selected account was not found." }, 404, origin);
  if (targetProfile.role === "admin") return respond({ error: "Administrator accounts are protected and cannot be removed here." }, 403, origin);
  if (!["customer", "delivery"].includes(targetProfile.role)) return respond({ error: "Only customer and delivery personnel accounts can be removed." }, 400, origin);
  if (!targetProfile.status) return respond({ error: "This account is already inactive." }, 409, origin);

  // Keep the Auth and profile rows as historical references. Ban the identity and
  // deactivate the profile instead of deleting rows referenced by orders, deliveries,
  // proofs, GPS records, payments, and audit history.
  const { error: banError } = await adminClient.auth.admin.updateUserById(targetUserId, {
    ban_duration: "876000h",
  });
  if (banError) return respond({ error: "Supabase could not revoke this account's sign-in access." }, 500, origin);

  const { error: profileUpdateError } = await adminClient
    .from("profiles").update({ status: false }).eq("id", targetUserId);
  if (profileUpdateError) {
    await adminClient.auth.admin.updateUserById(targetUserId, { ban_duration: "none" });
    return respond({ error: "The account was banned but its profile could not be updated. The ban was rolled back; please retry." }, 500, origin);
  }

  return respond({
    removed: true,
    userId: targetUserId,
    role: targetProfile.role,
    message: "Login access removed. Historical business records were retained.",
  }, 200, origin);
});