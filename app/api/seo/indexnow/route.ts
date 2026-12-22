import { NextResponse } from "next/server";
import { errorResponse, requireAdmin } from "@/lib/adminAuth";
import { checkKeyFile, getIndexNowState, submitIndexNow } from "@/lib/seo/indexnow";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const state = await getIndexNowState();
    const check = new URL(request.url).searchParams.get("check") ? await checkKeyFile() : null;
    return NextResponse.json({ state, check });
  } catch (err) {
    return errorResponse("/api/seo/indexnow", err);
  }
}

export async function POST(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  try {
    const body = await request.json().catch(() => ({}));
    const result = await submitIndexNow(body?.mode === "all" ? "all" : "new");
    return NextResponse.json({ result, state: await getIndexNowState() });
  } catch (err) {
    return errorResponse("/api/seo/indexnow", err);
  }
}
