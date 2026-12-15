import { NextResponse } from "next/server";
import { authenticateAdmin, errorResponse } from "@/lib/adminAuth";
import { completeReview, getAccessLog, getSecurity, upsertControl, upsertReview } from "@/lib/securityStore";

export const dynamic = "force-dynamic";

const payload = async (security?: Awaited<ReturnType<typeof getSecurity>>) => ({ security: security ?? (await getSecurity()), access: await getAccessLog() });

export async function GET(request: Request) {
  const auth = await authenticateAdmin(request);
  if (!auth.ok) return auth.response;
  try { return NextResponse.json(await payload()); } catch (e) { return errorResponse("/api/security", e); }
}

// body: { action: "control", control } | { action: "review", id, note, on? } | { action: "reviewTask", id?, title, everyDays, description? }
export async function POST(request: Request) {
  const auth = await authenticateAdmin(request);
  if (!auth.ok) return auth.response;
  try {
    const b = await request.json();
    let sec;
    if (b.action === "control") sec = await upsertControl(b.control, auth.email);
    else if (b.action === "review") sec = await completeReview(String(b.id ?? ""), String(b.note ?? ""), auth.email, typeof b.on === "string" ? b.on : undefined);
    else if (b.action === "reviewTask") sec = await upsertReview({ id: b.id, title: String(b.title ?? ""), everyDays: Number(b.everyDays), description: b.description }, auth.email);
    else return NextResponse.json({ error: "unknown action" }, { status: 400 });
    return NextResponse.json(await payload(sec));
  } catch (e) {
    if (e instanceof Error && /required|not found/.test(e.message)) return NextResponse.json({ error: e.message }, { status: 400 });
    return errorResponse("/api/security", e);
  }
}
