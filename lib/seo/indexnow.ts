import "server-only";
import { kvGet, kvSet } from "../adminStore";
import { seoSiteUrl } from "./config";
import { loadLatestCrawl } from "./crawlJob";
import { normUrl } from "./urlNorm";
import type { IndexNowState } from "./types";

/**
 * IndexNow: tells Bing, Yandex, Naver, Seznam and others (NOT Google) about new/changed pages.
 * Up to 10,000 URLs per request, free, no account. The key file must live on the SITE being indexed
 * (https://yoursite/<key>.txt containing the key) — that proves you own it.
 */
const ENDPOINT = "https://api.indexnow.org/IndexNow";
const BATCH = 10_000;
const K_LAST = "indexnow_last";
const K_SENT = "indexnow_sent";

export type IndexNowSubmitResult = { ok: boolean; status: number; submitted: number; message: string };

function keyInfo() {
  const key = process.env.INDEXNOW_KEY?.trim() || "";
  const site = seoSiteUrl();
  const keyLocation = process.env.INDEXNOW_KEY_LOCATION?.trim() || (site && key ? `${site.replace(/\/$/, "")}/${key}.txt` : "");
  return { key, keyLocation, site };
}

/** Pages that could be submitted: indexable pages from the last site audit. */
export async function indexNowCandidates(): Promise<string[]> {
  const crawl = await loadLatestCrawl();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of (crawl?.pages ?? []).filter((x) => x.indexable).sort((a, b) => Number(b.inSitemap) - Number(a.inSitemap))) {
    const n = normUrl(p.url);
    if (!seen.has(n)) { seen.add(n); out.push(p.url); }
  }
  return out;
}

export async function getIndexNowState(): Promise<IndexNowState> {
  const { key, keyLocation } = keyInfo();
  const [last, sent, cands] = await Promise.all([
    kvGet<IndexNowState["last"]>(K_LAST, null),
    kvGet<string[]>(K_SENT, []),
    indexNowCandidates().catch(() => [] as string[]),
  ]);
  const sentSet = new Set(sent.map(normUrl));
  return {
    configured: Boolean(key),
    keyFile: key ? `${key}.txt` : null,
    keyLocation: keyLocation || null,
    candidates: cands.length,
    notYetSubmitted: cands.filter((u) => !sentSet.has(normUrl(u))).length,
    last,
  };
}

/** Does https://site/<key>.txt really return the key? (IndexNow rejects submissions otherwise.) */
export async function checkKeyFile(): Promise<{ ok: boolean; message: string }> {
  const { key, keyLocation } = keyInfo();
  if (!key) return { ok: false, message: "INDEXNOW_KEY isn't set." };
  try {
    const r = await fetch(keyLocation, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return { ok: false, message: `${keyLocation} returned ${r.status}. Put a text file there containing only the key.` };
    const body = (await r.text()).trim();
    return body === key ? { ok: true, message: "Key file found and matches." } : { ok: false, message: `${keyLocation} is reachable but its contents don't match INDEXNOW_KEY.` };
  } catch (e) {
    return { ok: false, message: `Couldn't reach ${keyLocation}: ${e instanceof Error ? e.message : "network error"}` };
  }
}

const STATUS_TEXT: Record<number, string> = {
  200: "Accepted.",
  202: "Accepted — the search engines will verify your key file shortly.",
  400: "Rejected: bad request (check the URLs).",
  403: "Rejected: key not valid — the key file isn't reachable or doesn't match INDEXNOW_KEY.",
  422: "Rejected: URLs don't belong to the host, or the key doesn't match the file.",
  429: "Rate limited — too many submissions. Try again later.",
};

/** mode "new" = only pages not submitted before; "all" = every indexable page again (use after big changes). */
export async function submitIndexNow(mode: "new" | "all"): Promise<IndexNowSubmitResult> {
  const { key, keyLocation, site } = keyInfo();
  if (!site) return { ok: false, status: 0, submitted: 0, message: "No site configured — set SEO_SITE_URL." };
  if (!key) return { ok: false, status: 0, submitted: 0, message: "INDEXNOW_KEY isn't set." };
  const host = new URL(site).hostname;

  const sent = new Set((await kvGet<string[]>(K_SENT, [])).map(normUrl));
  let urls = (await indexNowCandidates()).filter((u) => { try { return new URL(u).hostname === host; } catch { return false; } });
  if (mode === "new") urls = urls.filter((u) => !sent.has(normUrl(u)));
  if (urls.length === 0) return { ok: true, status: 0, submitted: 0, message: mode === "new" ? "Nothing new — every audited page was already submitted." : "No audited pages to submit. Run a site audit first." };

  let status = 0;
  let submitted = 0;
  for (let i = 0; i < urls.length; i += BATCH) {
    const chunk = urls.slice(i, i + BATCH);
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key, keyLocation, urlList: chunk }),
      signal: AbortSignal.timeout(30_000),
    });
    status = res.status;
    if (res.status !== 200 && res.status !== 202) {
      const out = { ok: false, status, submitted, message: STATUS_TEXT[status] ?? `IndexNow returned ${status}.` };
      await kvSet(K_LAST, { at: new Date().toISOString(), ...out, mode });
      return out;
    }
    submitted += chunk.length;
  }
  const merged = Array.from(new Set([...sent, ...urls.map(normUrl)])).slice(-5000);
  await kvSet(K_SENT, merged);
  const out = { ok: true, status, submitted, message: STATUS_TEXT[status] ?? "Accepted." };
  await kvSet(K_LAST, { at: new Date().toISOString(), ...out, mode });
  return out;
}
