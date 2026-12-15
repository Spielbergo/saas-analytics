// Security register — pure types + helpers (client-safe). Built for evidence-gathering ahead of a SOC 2-style
// review: what controls exist, when each was added, who owns it, when it was last reviewed, plus recurring
// reviews and an automatic change log. SOC 2 "criteria" refs are the Trust Services Criteria (CC = common criteria).

export type ControlStatus = "implemented" | "in_progress" | "planned" | "provider" | "retired";
export const STATUS_LABEL: Record<ControlStatus, string> = {
  implemented: "Implemented", in_progress: "In progress", planned: "Planned", provider: "Provider-managed", retired: "Retired",
};
export const CATEGORIES = ["Access control", "Data protection", "Application security", "Monitoring & logging", "Secrets & keys", "Availability & backup", "Governance"] as const;
export type Category = (typeof CATEGORIES)[number];

export type Control = {
  id: string;
  title: string;
  category: Category;
  status: ControlStatus;
  criteria: string; // e.g. "CC6.1"
  description: string;
  dateAdded: string | null; // YYYY-MM-DD; null = not recorded yet
  owner: string;
  evidence: string; // where to prove it: a setting, file, screenshot, URL
  lastReviewed: string | null;
};

export type ReviewTask = {
  id: string;
  title: string;
  everyDays: number;
  description: string;
  lastDone: string | null; // YYYY-MM-DD
  history: { at: string; by: string; note: string }[];
};

export type ChangeEntry = { at: string; by: string; what: string };
export type AccessEntry = { at: string; email: string | null; route: string; method: string; ip: string | null; ua: string | null; result: "ok" | "denied" };

export type SecurityData = { controls: Control[]; reviews: ReviewTask[]; changes: ChangeEntry[]; seeded: boolean };

const c = (id: string, title: string, category: Category, criteria: string, description: string, evidence: string, o: Partial<Control> = {}): Control => ({
  id, title, category, criteria, description, evidence, status: "implemented", dateAdded: null, owner: "Scott", lastReviewed: null, ...o,
});

/** Starting register, from what the app does today. Dates are left blank unless known — fill the real ones in. */
export const SEED_CONTROLS: Control[] = [
  c("admin-allowlist", "Admin allow-list", "Access control", "CC6.1", "Only emails in ALLOWED_ADMIN_EMAILS can use the dashboard; anyone else is signed out.", "lib/allowedAdmins.ts; Vercel env ALLOWED_ADMIN_EMAILS"),
  c("token-check", "Server-side login check on every API call", "Access control", "CC6.1", "Each API route verifies the Supabase session token and the allow-list before returning data.", "lib/adminAuth.ts; app/api/*"),
  c("cron-secret", "Scheduled jobs require a secret", "Access control", "CC6.1, CC6.6", "Cron endpoints refuse requests without CRON_SECRET (constant-time comparison; fails closed if unset).", "lib/cronAuth.ts"),
  c("session-refresh", "Session refresh and expiry handling", "Access control", "CC6.1", "Expired sessions are refreshed or the user is sent to sign in again.", "lib/seoClient.ts", { dateAdded: "2026-11-20" }),
  c("secret-key-server", "Database secret key never reaches the browser", "Secrets & keys", "CC6.1, CC6.7", "SUPABASE_SECRET_KEY is server-only; only the publishable key is public.", "No NEXT_PUBLIC_ secrets; Vercel env settings"),
  c("rls-admin", "Row-level security on admin tables", "Data protection", "CC6.1, CC6.3", "Admin tables have RLS on with no public policies; usage functions are executable by service_role only.", "sql/admin_tables.sql, sql/crm_data.sql"),
  c("pii-mask", "Personal data masked in exports by default", "Data protection", "C1.1, P4", "Markdown/JSON exports mask names and emails unless 'include personal data' is switched on.", "lib/exportReport.ts"),
  c("no-ga4-pii", "No personal data sent to Google Analytics", "Data protection", "P6, C1.1", "Tracking events carry no names, emails or user ids.", "docs/ga4-events.md"),
  c("alert-pii-toggle", "Alert and digest PII switch", "Data protection", "C1.1", "ALERT_INCLUDE_PII=false keeps names/emails out of Slack and email.", "lib/alerts.ts"),
  c("ssrf-limit", "Server fetches limited to your own site", "Application security", "CC6.6", "The schema checker only fetches pages on your own host, so it can't be used to reach other addresses.", "app/api/seo/schema/route.ts"),
  c("sec-headers", "Security headers and no-index", "Application security", "CC6.6, CC6.7", "X-Frame-Options, nosniff, HSTS, referrer and permissions policies; X-Robots-Tag noindex.", "next.config.js", { dateAdded: "2026-11-22" }),
  c("api-no-store", "API responses are not cached", "Application security", "CC6.7", "Cache-Control: no-store on /api/* so subscriber data isn't cached by browsers or CDNs.", "next.config.js", { dateAdded: "2026-11-22" }),
  c("secrets-out-of-repo", "Secrets kept out of source control", "Secrets & keys", "CC6.1, CC8.1", ".env.local and .seo-cache are git-ignored and excluded from shared zips.", ".gitignore"),
  c("https", "HTTPS everywhere", "Data protection", "CC6.7", "Traffic is encrypted in transit; HSTS is enforced.", "Vercel / next.config.js", { status: "provider" }),
  c("auth-rate-limit", "Login brute-force protection", "Access control", "CC6.1", "Supabase Auth rate-limits sign-in attempts.", "Supabase dashboard → Auth → Rate limits", { status: "provider" }),
  c("encryption-rest", "Encryption at rest", "Data protection", "CC6.1, C1.1", "Database storage is encrypted by the provider.", "Supabase security documentation", { status: "provider" }),
  c("access-log", "Admin access log", "Monitoring & logging", "CC7.2", "Logs who opened sensitive data (and denied attempts) with time, route and IP.", "Security tab → Access log", { dateAdded: "2026-12-06" }),
  c("security-register", "Security register and review reminders", "Governance", "CC1.1, CC3.2", "This register, recurring reviews and automatic change log.", "Security tab", { dateAdded: "2026-12-06" }),
  c("mfa-admin", "Two-factor sign-in on admin and provider accounts", "Access control", "CC6.1", "2FA on Supabase, Vercel, GitHub, Resend and the dashboard login.", "Account security settings", { status: "planned" }),
  c("repo-private", "Source repository private", "Access control", "CC6.1, CC8.1", "GitHub repo set to private; history checked for secrets.", "GitHub → Settings", { status: "planned" }),
  c("vercel-sensitive", "Sensitive env vars + deployment protection", "Secrets & keys", "CC6.1", "Secrets marked Sensitive in Vercel; previews protected.", "Vercel → Settings", { status: "planned" }),
  c("dep-scan", "Dependency vulnerability scanning", "Application security", "CC7.1", "npm audit / Dependabot alerts reviewed regularly.", "GitHub → Security", { status: "planned" }),
  c("backups", "Database backups and restore test", "Availability & backup", "A1.2, A1.3", "Supabase backups enabled and a restore test performed.", "Supabase → Backups", { status: "planned" }),
  c("incident-plan", "Incident response plan", "Governance", "CC7.3, CC7.4", "Written steps for suspected data exposure: contain, assess, notify, learn.", "docs/", { status: "planned" }),
];

export const SEED_REVIEWS: ReviewTask[] = [
  { id: "access-review", title: "Review who has access", everyDays: 90, description: "Admin allow-list, and members of Supabase, Vercel, GitHub, Resend, Google Cloud. Remove anyone who shouldn't have it.", lastDone: null, history: [] },
  { id: "rotate-secrets", title: "Rotate secrets", everyDays: 180, description: "Supabase secret key, Helcim token, CRON_SECRET, Resend key, PageSpeed key, Meta tokens.", lastDone: null, history: [] },
  { id: "dep-audit", title: "Dependency vulnerability check", everyDays: 30, description: "Run `npm audit` / review Dependabot alerts and update vulnerable packages.", lastDone: null, history: [] },
  { id: "access-log-review", title: "Review the admin access log", everyDays: 30, description: "Look for denied attempts, unfamiliar IPs or odd hours on this tab's Access log.", lastDone: null, history: [] },
  { id: "provider-settings", title: "Review Supabase and Vercel security settings", everyDays: 90, description: "RLS still on, no public tables, Deployment Protection, env var scopes, auth settings.", lastDone: null, history: [] },
  { id: "backup-test", title: "Test restoring a backup", everyDays: 180, description: "Restore a Supabase backup into a scratch project and confirm the data is intact.", lastDone: null, history: [] },
  { id: "vendors", title: "Review vendors and where data goes", everyDays: 365, description: "Supabase, Vercel, Resend, Helcim, Google, Meta: still needed? Data shared? Terms/DPAs on file?", lastDone: null, history: [] },
  { id: "incident-drill", title: "Incident response walk-through", everyDays: 365, description: "Talk through a 'customer data was exposed' scenario against the written plan.", lastDone: null, history: [] },
];

export type DueState = "never" | "overdue" | "soon" | "ok";
export const dayDiff = (a: string, b: string) => Math.round((new Date(a + "T12:00:00Z").getTime() - new Date(b + "T12:00:00Z").getTime()) / 86_400_000);
export const today = () => new Date().toISOString().slice(0, 10);

export function reviewDue(r: ReviewTask, now = today()): { state: DueState; dueOn: string | null; daysLeft: number | null } {
  if (!r.lastDone) return { state: "never", dueOn: null, daysLeft: null };
  const due = new Date(new Date(r.lastDone + "T12:00:00Z").getTime() + r.everyDays * 86_400_000).toISOString().slice(0, 10);
  const left = dayDiff(due, now);
  return { state: left < 0 ? "overdue" : left <= 14 ? "soon" : "ok", dueOn: due, daysLeft: left };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const s = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
export function cleanControl(raw: unknown, existing?: Control): Control {
  const r = (raw ?? {}) as Partial<Control>;
  const title = s(r.title, 120);
  if (!title) throw new Error("title is required");
  const status = (Object.keys(STATUS_LABEL) as ControlStatus[]).includes(r.status as ControlStatus) ? (r.status as ControlStatus) : "planned";
  const cat = (CATEGORIES as readonly string[]).includes(String(r.category)) ? (r.category as Category) : "Governance";
  const date = (v: unknown) => (typeof v === "string" && DATE.test(v) ? v : null);
  return {
    id: existing?.id ?? (s(r.id, 60).replace(/[^a-z0-9-]/gi, "-").toLowerCase() || `c-${Date.now().toString(36)}`),
    title, category: cat, status, criteria: s(r.criteria, 40), description: s(r.description, 600), evidence: s(r.evidence, 300),
    owner: s(r.owner, 60) || "Scott", dateAdded: date(r.dateAdded), lastReviewed: date(r.lastReviewed),
  };
}
