import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://deliverytrack-eta.vercel.app",
  "http://localhost:3000",
]);

function corsHeaders(origin: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };

  if (origin && allowedOrigins.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

function respond(
  body: Record<string, unknown>,
  status: number,
  origin: string | null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function resolveDefaultKey(
  jsonEnvName: string,
  legacyEnvName: string,
): string | null {
  const legacy = Deno.env.get(legacyEnvName);
  if (legacy) return legacy;

  const raw = Deno.env.get(jsonEnvName);
  if (!raw) return null;

  try {
    const keys = JSON.parse(raw) as Record<string, string>;
    return keys.default ?? Object.values(keys)[0] ?? null;
  } catch {
    return null;
  }
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("Origin");

  if (request.method === "OPTIONS") {
    if (origin && !allowedOrigins.has(origin)) {
      return respond({ error: "Origin not allowed." }, 403, null);
    }
    return new Response("ok", { headers: corsHeaders(origin) });
  }

  if (request.method !== "POST") {
    return respond({ error: "Method not allowed." }, 405, origin);
  }

  if (origin && !allowedOrigins.has(origin)) {
    return respond({ error: "Origin not allowed." }, 403, null);
  }

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return respond({ error: "Authentication is required." }, 401, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey = resolveDefaultKey(
    "SUPABASE_PUBLISHABLE_KEYS",
    "SUPABASE_ANON_KEY",
  );
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !publishableKey || !serviceRoleKey) {
    return respond(
      { error: "Secure account invitation is not configured on the server." },
      500,
      origin,
    );
  }

  const userClient = createClient(supabaseUrl, publishableKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { Authorization: authorization },
    },
  });

  const { data: authData, error: authError } = await userClient.auth.getUser();
  const user = authData.user;

  if (authError || !user) {
    return respond({ error: "Your session is invalid or expired. Sign in again." }, 401, origin);
  }

  const { data: callerProfile, error: profileError } = await userClient
    .from("profiles")
    .select("role,status")
    .eq("id", user.id)
    .maybeSingle();

  if (
    profileError ||
    !callerProfile ||
    callerProfile.role !== "admin" ||
    callerProfile.status !== true
  ) {
    return respond({ error: "Only an active administrator can invite staff or delivery personnel." }, 403, origin);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return respond({ error: "The request body must be valid JSON." }, 400, origin);
  }

  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const contactNumber =
    typeof body.contactNumber === "string" ? body.contactNumber.trim() : "";
  const role = body.role;

  if (fullName.length < 2 || fullName.length > 120) {
    return respond({ error: "Enter a full name between 2 and 120 characters." }, 400, origin);
  }

  if (
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return respond({ error: "Enter a valid email address." }, 400, origin);
  }

  if (contactNumber.length > 30) {
    return respond({ error: "Contact number must be 30 characters or fewer." }, 400, origin);
  }

  if (role !== "staff" && role !== "delivery") {
    return respond({ error: "Only staff and delivery accounts can be created here." }, 400, origin);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });

  const { data: inviteData, error: inviteError } =
    await adminClient.auth.admin.inviteUserByEmail(email, {
      data: {
        full_name: fullName,
        contact_number: contactNumber || null,
      },
      redirectTo: "https://deliverytrack-eta.vercel.app/protected",
    });

  if (inviteError || !inviteData.user) {
    const message = inviteError?.message.toLowerCase().includes("already")
      ? "An account with this email address already exists."
      : "Supabase could not send the account invitation. Check the email address and Auth email settings.";
    return respond({ error: message }, 409, origin);
  }

  const invitedUserId = inviteData.user.id;

  const { error: roleError } = await adminClient
    .from("profiles")
    .update({
      username: fullName,
      role,
      status: true,
    })
    .eq("id", invitedUserId);

  if (roleError) {
    await adminClient.auth.admin.deleteUser(invitedUserId);
    return respond(
      { error: "The invitation was created but the account role could not be assigned. The new account was rolled back." },
      500,
      origin,
    );
  }

  // The signup trigger creates a customer record for every Auth user.
  // A staff or delivery account must not appear in the customer directory.
  const { error: customerCleanupError } = await adminClient
    .from("customers")
    .delete()
    .eq("user_id", invitedUserId);

  if (customerCleanupError) {
    await adminClient.auth.admin.deleteUser(invitedUserId);
    return respond(
      { error: "The account could not be finalized. The invitation was rolled back." },
      500,
      origin,
    );
  }

  return respond(
    {
      invited: true,
      userId: invitedUserId,
      email,
      role,
      message: "Invitation sent. The user must accept the email invitation and set their password.",
    },
    201,
    origin,
  );
});
