"use client";

import { useState } from "react";
import { seoFetch } from "@/lib/seoClient";
import type { IndexNowState } from "@/lib/seo/types";
import { Card, ErrorNote, Notice, RunButton } from "./common";

export function IndexNowPanel({ initial, hasCrawl }: { initial?: IndexNowState; hasCrawl: boolean }) {
  const [state, setState] = useState<IndexNowState | undefined>(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setBusy("check"); setError(null); setMsg(null);
    try {
      const r = await seoFetch<{ state: IndexNowState; check: { ok: boolean; message: string } | null }>("/api/seo/indexnow?check=1");
      setState(r.state);
      if (r.check) setMsg({ ok: r.check.ok, text: r.check.message });
    } catch (e) { setError(e instanceof Error ? e.message : "Check failed"); } finally { setBusy(null); }
  }

  async function submit(mode: "new" | "all") {
    setBusy(mode); setError(null); setMsg(null);
    try {
      const r = await seoFetch<{ result: { ok: boolean; submitted: number; message: string }; state: IndexNowState }>("/api/seo/indexnow", { method: "POST", body: JSON.stringify({ mode }) });
      setState(r.state);
      setMsg({ ok: r.result.ok, text: r.result.submitted ? `${r.result.submitted} page${r.result.submitted === 1 ? "" : "s"} sent. ${r.result.message}` : r.result.message });
    } catch (e) { setError(e instanceof Error ? e.message : "Submit failed"); } finally { setBusy(null); }
  }

  const last = state?.last;
  return (
    <Card
      title="Submit pages to Bing & others (IndexNow)"
      subtitle="Sends every indexable page from your last audit in one request (up to 10,000). Covers Bing, Yandex, Naver and Seznam — not Google, which ignores IndexNow."
      action={
        state?.configured ? (
          <div className="flex flex-wrap gap-2">
            <RunButton onClick={check} busy={busy === "check"} disabled={!!busy}>Check key file</RunButton>
            <RunButton onClick={() => submit("new")} busy={busy === "new"} disabled={!!busy || !hasCrawl}>
              Submit new pages{state.notYetSubmitted ? ` (${state.notYetSubmitted})` : ""}
            </RunButton>
            <RunButton onClick={() => submit("all")} busy={busy === "all"} disabled={!!busy || !hasCrawl}>Resubmit all</RunButton>
          </div>
        ) : undefined
      }
    >
      {!state?.configured && (
        <Notice>
          Setup (2 minutes): 1) make up a key — 8–128 letters/numbers, e.g. run <code className="font-mono text-xs">openssl rand -hex 16</code>.
          2) On your main site, add a text file at <code className="font-mono text-xs">/&lt;key&gt;.txt</code> (in Next.js: <code className="font-mono text-xs">public/&lt;key&gt;.txt</code>) containing only the key.
          3) Set <code className="font-mono text-xs">INDEXNOW_KEY=&lt;key&gt;</code> here (local <code className="font-mono text-xs">.env.local</code> and Vercel), redeploy/restart, and come back.
        </Notice>
      )}
      {state?.configured && (
        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted">Key file expected at <code className="font-mono text-xs">{state.keyLocation}</code></p>
          <p>{hasCrawl ? `${state.candidates} indexable pages in the last audit · ${state.notYetSubmitted} not submitted yet.` : "Run a site audit first — it supplies the page list."}</p>
          {last && <p className="text-muted">Last submission {new Date(last.at).toLocaleString()}: {last.ok ? `${last.submitted} pages` : "failed"} — {last.message}</p>}
        </div>
      )}
      {msg && <p className={`mt-3 text-sm ${msg.ok ? "text-success" : "text-danger"}`}>{msg.text}</p>}
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </Card>
  );
}
