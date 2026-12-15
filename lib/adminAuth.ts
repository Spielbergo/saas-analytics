import "server-only";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { isAllowedAdmin } from "./allowedAdmins";
import { logAccess } from "./securityStore";

/**
 * Same Bearer-token check the metrics/marketing routes use. Returns a
 * 401 response if the caller isn't an allow-listed admin, or null if OK.
 */
export type AdminCheck = { ok: true; email: string } | { ok: false; response: NextResponse };

/** Verifies the Bearer token + allow-list, and records sensitive reads / denied attempts in the access log. */
export async function authenticateAdmin(request: Request): Promise<AdminCheck> {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
  const deny = async (email: string | null) => {
    await logAccess(request, email, "denied");
    return { ok: false as const, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  };
  if (!token) return deny(null);

  const authClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
  );
  const {
    data: { user },
    error,
  } = await authClient.auth.getUser(token);

  if (error || !user || !isAllowedAdmin(user.email)) return deny(user?.email ?? null);
  await logAccess(request, user.email ?? null, "ok");
  return { ok: true, email: user.email ?? "unknown" };
}

/** Returns a 401 response if the caller isn't an allow-listed admin, or null if OK. */
export async function requireAdmin(request: Request): Promise<NextResponse | null> {
  const r = await authenticateAdmin(request);
  return r.ok ? null : r.response;
}

export function errorResponse(label: string, err: unknown) {
  console.error(`[${label}] failed:`, err);
  return NextResponse.json(
    {
      error: `${label} failed`,
      detail: err instanceof Error ? err.message : "Unknown error",
    },
    { status: 500 }
  );
}
