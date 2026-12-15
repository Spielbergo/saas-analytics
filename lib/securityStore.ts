import "server-only";
import { kvGet, kvSet } from "./adminStore";
import {
  SEED_CONTROLS, SEED_REVIEWS, cleanControl, reviewDue, today,
  type AccessEntry, type ChangeEntry, type Control, type ReviewTask, type SecurityData,
} from "./security";

const KEY = "security_register";
const LOG_KEY = "admin_access_log";
const LOG_CAP = 500;
const CHANGE_CAP = 500;

type Stored = { controls: Control[]; reviews: ReviewTask[]; changes: ChangeEntry[] };

export async function getSecurity(): Promise<SecurityData> {
  const s = await kvGet<Stored | null>(KEY, null);
  if (!s) return { controls: SEED_CONTROLS, reviews: SEED_REVIEWS, changes: [], seeded: true };
  // Pick up controls/reviews added to the starter list in later versions without touching edited ones.
  const have = new Set(s.controls.map((c) => c.id));
  const haveR = new Set(s.reviews.map((r) => r.id));
  return {
    controls: [...s.controls, ...SEED_CONTROLS.filter((c) => !have.has(c.id))],
    reviews: [...s.reviews, ...SEED_REVIEWS.filter((r) => !haveR.has(r.id))],
    changes: s.changes ?? [],
    seeded: false,
  };
}

async function save(d: SecurityData, by: string, what: string) {
  const changes = [{ at: new Date().toISOString(), by, what }, ...d.changes].slice(0, CHANGE_CAP);
  await kvSet(KEY, { controls: d.controls, reviews: d.reviews, changes } satisfies Stored);
}

const describe = (a: Control | undefined, b: Control) => {
  if (!a) return `Added control “${b.title}” (${b.status})`;
  const diffs = (["title", "status", "category", "criteria", "description", "dateAdded", "owner", "evidence", "lastReviewed"] as const).filter((k) => a[k] !== b[k]);
  return diffs.length ? `Edited “${b.title}”: ${diffs.map((k) => (k === "status" ? `status ${a.status} → ${b.status}` : k)).join(", ")}` : "";
};

export async function upsertControl(raw: unknown, by: string) {
  const d = await getSecurity();
  const incoming = raw as { id?: string };
  const existing = d.controls.find((c) => c.id === incoming?.id);
  const next = cleanControl(raw, existing);
  const what = describe(existing, next);
  d.controls = existing ? d.controls.map((c) => (c.id === next.id ? next : c)) : [...d.controls, next];
  if (what) await save(d, by, what);
  return getSecurity();
}

export async function completeReview(id: string, note: string, by: string, on?: string) {
  const d = await getSecurity();
  const r = d.reviews.find((x) => x.id === id);
  if (!r) throw new Error("review not found");
  const date = on && /^\d{4}-\d{2}-\d{2}$/.test(on) ? on : today();
  r.lastDone = date;
  r.history = [{ at: date, by, note: note.trim().slice(0, 400) }, ...r.history].slice(0, 40);
  await save(d, by, `Completed review “${r.title}” on ${date}`);
  return getSecurity();
}

export async function upsertReview(input: { id?: string; title: string; everyDays: number; description?: string }, by: string) {
  const d = await getSecurity();
  const title = input.title.trim().slice(0, 120);
  if (!title) throw new Error("title is required");
  const every = Math.min(730, Math.max(7, Math.round(Number(input.everyDays) || 90)));
  const ex = d.reviews.find((r) => r.id === input.id);
  if (ex) { ex.title = title; ex.everyDays = every; ex.description = (input.description ?? ex.description).slice(0, 400); }
  else d.reviews.push({ id: `r-${Date.now().toString(36)}`, title, everyDays: every, description: (input.description ?? "").slice(0, 400), lastDone: null, history: [] });
  await save(d, by, `${ex ? "Edited" : "Added"} review “${title}” (every ${every} days)`);
  return getSecurity();
}

export const overdueReviews = (d: SecurityData) => d.reviews.filter((r) => ["never", "overdue"].includes(reviewDue(r).state)).length;

// ---------- admin access log ----------

const recent = new Map<string, number>();
const ipOf = (req: Request) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || null;
const SENSITIVE = /^\/api\/(metrics|crm|login-days|security|conversations)$/;

/** Record a sensitive read or any denied attempt. Throttled so a page load doesn't flood the log. Never throws. */
export async function logAccess(request: Request, email: string | null, result: "ok" | "denied") {
  try {
    const url = new URL(request.url);
    const route = url.pathname;
    if (result === "ok" && !SENSITIVE.test(route)) return;
    const ip = ipOf(request);
    const key = result === "ok" ? `ok|${email}|${route}` : `denied|${ip}|${route}`;
    const now = Date.now();
    if (now - (recent.get(key) ?? 0) < (result === "ok" ? 15 * 60_000 : 60_000)) return;
    recent.set(key, now);
    const log = await kvGet<AccessEntry[]>(LOG_KEY, []);
    log.unshift({ at: new Date(now).toISOString(), email, route, method: request.method, ip, ua: request.headers.get("user-agent")?.slice(0, 120) ?? null, result });
    await kvSet(LOG_KEY, log.slice(0, LOG_CAP));
  } catch { /* logging must never break a request */ }
}

export const getAccessLog = () => kvGet<AccessEntry[]>(LOG_KEY, []);
