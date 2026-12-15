import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminAuth";
import { getMetrics } from "@/lib/metrics";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;

  try {
    const metrics = await getMetrics();
    return NextResponse.json(metrics);
  } catch (err) {
    console.error("[/api/metrics] failed:", err);
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json(
      {
        error: "Failed to load metrics",
        // Only useful for local debugging — remove detail before deploying publicly.
        detail: process.env.NODE_ENV !== "production" ? message : undefined,
      },
      { status: 500 }
    );
  }
}
