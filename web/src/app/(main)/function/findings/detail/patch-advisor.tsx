"use client";

import * as React from "react";

import {
  BadgeCheckIcon,
  BrainIcon,
  DownloadIcon,
  ExternalLinkIcon,
  LockIcon,
  PlayIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  ShieldAlertIcon,
  WrenchIcon,
  ZapIcon,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import type { FindingReference, PatchApplyEvent, PatchProposal, Severity } from "@/lib/types";

const FIX_STATUS_META: Record<PatchProposal["status"], { label: string; className: string }> = {
  unfixed: { label: "Unfixed", className: "border-rose-500/50 text-rose-500" },
  applied: { label: "Applied", className: "border-amber-500/50 text-amber-500" },
  verified: { label: "Verified fixed", className: "border-emerald-500/50 text-emerald-500" },
};

function CodeBlock({ title, body, tone }: { title: string; body: string; tone: "before" | "after" }) {
  const toneClass =
    tone === "before"
      ? "border-rose-500/40 bg-rose-500/5"
      : "border-emerald-500/40 bg-emerald-500/5";
  const titleClass = tone === "before" ? "text-rose-500" : "text-emerald-500";
  return (
    <div className={`overflow-hidden rounded-md border ${toneClass}`}>
      <div className={`border-b px-3 py-1.5 font-mono text-[11px] font-semibold tracking-wider ${titleClass}`}>
        {title}
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">{body}</pre>
    </div>
  );
}

function hasCommands(raw: string): boolean {
  try {
    const v = JSON.parse(raw || "[]");
    return Array.isArray(v) && v.length > 0;
  } catch {
    return false;
  }
}

export function PatchAdvisor({ findingId, severity }: { findingId: string; severity: Severity }) {
  const [proposal, setProposal] = React.useState<PatchProposal | null>(null);
  const [events, setEvents] = React.useState<PatchApplyEvent[]>([]);
  const [loaded, setLoaded] = React.useState(false);
  const [generating, setGenerating] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [host, setHost] = React.useState("");
  const [user, setUser] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmLow, setConfirmLow] = React.useState(false);
  const [references, setReferences] = React.useState<FindingReference[]>([]);
  const [autoAppliable, setAutoAppliable] = React.useState(false);
  const [memoryCount, setMemoryCount] = React.useState(0);
  const [verifying, setVerifying] = React.useState(false);

  const load = React.useCallback(() => {
    api
      .getPatchProposal(findingId)
      .then((r) => {
        setProposal(r.proposal);
        setEvents(r.events ?? []);
        setAutoAppliable(r.auto_appliable ?? false);
        setMemoryCount(r.memory_count ?? 0);
      })
      .catch(() => setProposal(null))
      .finally(() => setLoaded(true));
    api
      .findingReferences(findingId)
      .then((r) => setReferences(r.references ?? []))
      .catch(() => setReferences([]));
  }, [findingId]);
  React.useEffect(() => {
    load();
  }, [load]);

  const generate = React.useCallback(async () => {
    setGenerating(true);
    try {
      const r = await api.generatePatchProposal(findingId);
      setProposal(r.proposal);
      toast.success(t("Patch proposal generated"));
      load();
    } catch (e) {
      toast.error(t("Generation failed: {error}", { error: (e as Error).message }));
    } finally {
      setGenerating(false);
    }
  }, [findingId]);

  const runApply = React.useCallback(
    async (action: "apply" | "rollback") => {
      setBusy(true);
      try {
        const body = { host, user, password, confirm_low_confidence: confirmLow };
        const r =
          action === "apply"
            ? await api.applyPatchProposal(findingId, body)
            : await api.rollbackPatchProposal(findingId, body);
        setProposal(r.proposal);
        if (r.event) setEvents((prev) => [...prev, r.event as PatchApplyEvent]);
        if (action === "apply") {
          if (r.applied) toast.success(t("Fix applied and health check passed"));
          else toast.error(t("Apply did not complete — see the log (auto-rollback was attempted)"));
        } else {
          if (!r.applied) toast.success(t("Rolled back"));
          else toast.error(t("Rollback failed — see the log"));
        }
      } catch (e) {
        toast.error(t("Request failed: {error}", { error: (e as Error).message }));
      } finally {
        setBusy(false);
      }
    },
    [findingId, host, user, password, confirmLow],
  );

  const verify = React.useCallback(async () => {
    setVerifying(true);
    try {
      const r = await api.verifyPatchProposal(findingId);
      setProposal(r.proposal);
      if (r.verified) toast.success(t("Fix verified — the vulnerability no longer responds"));
      else toast.error(t("Verification failed — see the log"));
      load();
    } catch (e) {
      toast.error(t("Verification failed: {error}", { error: (e as Error).message }));
    } finally {
      setVerifying(false);
    }
  }, [findingId, load]);

  const fixMeta = proposal ? FIX_STATUS_META[proposal.status] : null;
  const topCVSS = references.find((r) => r.cvss !== undefined && r.cvss !== null);
  const lowConfidence = proposal !== null && proposal.confidence < 70;
  const executable = proposal !== null && hasCommands(proposal.apply_commands);
  const credsReady = host.trim() !== "" && user.trim() !== "" && password !== "";
  const applyDisabled = busy || !credsReady || (lowConfidence && !confirmLow);

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
            <WrenchIcon className="size-4" />
            {t("Patch advisor")}
            <Badge variant="outline" className="uppercase">
              {severity}
            </Badge>
            {fixMeta && (
              <Badge variant="outline" className={fixMeta.className}>
                {t("Fix status: {label}", { label: fixMeta.label })}
              </Badge>
            )}
            {proposal && (
              <Badge variant="outline">
                {proposal.kind === "code" ? t("Code fix") : t("Config / live-host fix")}
              </Badge>
            )}
            {topCVSS && (
              <Badge variant="outline" className="border-rose-500/50 text-rose-500">
                CVSS {topCVSS.cvss?.toFixed(1)}
              </Badge>
            )}
            {proposal && autoAppliable && proposal.status === "unfixed" && (
              <Badge variant="outline" className="border-amber-500/50 text-amber-500">
                <ZapIcon className="mr-1 size-3" />
                {t("Auto-appliable (low risk)")}
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!loaded ? (
            <p className="text-sm text-muted-foreground">{t("Loading…")}</p>
          ) : !proposal ? (
            <>
              <p className="text-sm text-muted-foreground">
                {t(
                  "No patch proposal yet. Generate one from this finding's evidence — generation only drafts the fix, nothing is applied.",
                )}
              </p>
              <div>
                <Button onClick={generate} disabled={generating}>
                  <WrenchIcon className="mr-1.5 size-4" />
                  {generating ? t("Generating…") : t("Generate patch")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">{t("Confidence")}</span>
                  <span className="font-mono text-sm font-semibold">{proposal.confidence}%</span>
                </div>
                <div className="h-2 w-40 overflow-hidden rounded-full bg-muted">
                  <div
                    className={lowConfidence ? "h-full bg-rose-500" : "h-full bg-emerald-500"}
                    style={{ width: `${proposal.confidence}%` }}
                  />
                </div>
                {lowConfidence && (
                  <span className="flex items-center gap-1 text-xs text-rose-500">
                    <LockIcon className="size-3.5" />
                    {t("Below 70% — apply needs explicit confirmation")}
                  </span>
                )}
              </div>

              <div>
                <div className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground">
                  {t("AI RECOMMENDATION")}
                </div>
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{proposal.summary}</p>
                {proposal.target && (
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    {t("Target")}: {proposal.target}
                  </p>
                )}
              </div>

              {references.length > 0 && (
                <div>
                  <div className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground">
                    {t("References")}
                  </div>
                  <div className="flex flex-col gap-1">
                    {references.map((r) => (
                      <div key={r.cve} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold">{r.cve}</span>
                        {r.cvss !== undefined && r.cvss !== null && (
                          <Badge variant="outline">CVSS {r.cvss.toFixed(1)}</Badge>
                        )}
                        <a
                          href={r.nvd_url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-0.5 text-cyan-500 hover:underline"
                        >
                          NVD <ExternalLinkIcon className="size-3" />
                        </a>
                        <a
                          href={r.exploitdb_url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-0.5 text-cyan-500 hover:underline"
                        >
                          Exploit-DB <ExternalLinkIcon className="size-3" />
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {memoryCount > 0 && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <BrainIcon className="size-3.5" />
                  {t("{count} verified fix(es) for this vulnerability class are remembered and seed future generations", {
                    count: memoryCount,
                  })}
                </p>
              )}

              <div className="grid gap-3 lg:grid-cols-2">
                <CodeBlock title="BEFORE" body={proposal.before} tone="before" />
                <CodeBlock title="AFTER" body={proposal.after} tone="after" />
              </div>

              {proposal.apply_steps && (
                <div>
                  <div className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground">
                    {t("Apply steps")}
                  </div>
                  <pre className="rounded-md border p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                    {proposal.apply_steps}
                  </pre>
                </div>
              )}
              {proposal.rollback_steps && (
                <div>
                  <div className="mb-1 text-xs font-semibold tracking-wider text-muted-foreground">
                    {t("Rollback steps")}
                  </div>
                  <pre className="rounded-md border p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                    {proposal.rollback_steps}
                  </pre>
                </div>
              )}

              <p className="flex items-start gap-1.5 text-xs text-amber-500">
                <ShieldAlertIcon className="mt-0.5 size-3.5 shrink-0" />
                {t(
                  "Applying runs the proposal's commands over SSH against the finding's own asset only, then verifies the health check. Any failure triggers an automatic rollback.",
                )}
              </p>

              {proposal.status === "applied" && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button onClick={verify} disabled={verifying}>
                    <BadgeCheckIcon className="mr-1.5 size-4" />
                    {verifying ? t("Verifying…") : t("Verify fix")}
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {t("Re-checks the health check against the host — no credentials needed.")}
                  </span>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="ghost"
                  onClick={() => api.downloadPatchProposalPatch(findingId).catch((e) => toast.error((e as Error).message))}
                >
                  <DownloadIcon className="mr-1.5 size-4" />
                  {t("Download .patch")}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => api.downloadPatchReport(findingId).catch((e) => toast.error((e as Error).message))}
                >
                  <DownloadIcon className="mr-1.5 size-4" />
                  {t("Patch report (Markdown)")}
                </Button>
              </div>

              {executable && proposal.status !== "verified" && (
                <div className="flex flex-col gap-3 rounded-md border p-3">
                  <div className="text-xs font-semibold tracking-wider text-muted-foreground">
                    {t("Apply on the live host (SSH — credentials are used once, never stored)")}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Input
                      placeholder={t("Host (must be a finding asset)")}
                      value={host}
                      onChange={(e) => setHost(e.target.value)}
                      className="w-52"
                    />
                    <Input
                      placeholder={t("SSH user")}
                      value={user}
                      onChange={(e) => setUser(e.target.value)}
                      className="w-36"
                    />
                    <Input
                      type="password"
                      placeholder={t("SSH password")}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-44"
                    />
                  </div>
                  {lowConfidence && proposal.status === "unfixed" && (
                    <label className="flex items-center gap-2 text-xs text-rose-500">
                      <input
                        type="checkbox"
                        checked={confirmLow}
                        onChange={(e) => setConfirmLow(e.target.checked)}
                      />
                      {t("I reviewed this low-confidence proposal and accept the risk")}
                    </label>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {proposal.status === "unfixed" && (
                      <Button onClick={() => runApply("apply")} disabled={applyDisabled}>
                        <PlayIcon className="mr-1.5 size-4" />
                        {busy ? t("Working…") : t("Apply fix")}
                      </Button>
                    )}
                    {proposal.status === "applied" && (
                      <Button onClick={() => runApply("rollback")} disabled={busy || !credsReady} variant="outline">
                        <RotateCcwIcon className="mr-1.5 size-4" />
                        {busy ? t("Working…") : t("Roll back")}
                      </Button>
                    )}
                    <Button onClick={generate} disabled={generating} variant="ghost">
                      <RefreshCwIcon className="mr-1.5 size-4" />
                      {generating ? t("Generating…") : t("Regenerate")}
                    </Button>
                  </div>
                </div>
              )}
              {!executable && (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={generate} disabled={generating} variant="outline">
                    <RefreshCwIcon className="mr-1.5 size-4" />
                    {generating ? t("Generating…") : t("Regenerate")}
                  </Button>
                  <Button disabled title={t("This proposal is display-only")}>
                    {t("Apply fix")}
                  </Button>
                  <Button disabled variant="outline" title={t("Verification needs an applied, executable proposal")}>
                    {t("Verify fix")}
                  </Button>
                </div>
              )}
              {proposal.model && (
                <p className="text-[11px] text-muted-foreground">
                  {t("Generated by {model}", { model: proposal.model })}
                </p>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {events.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("Apply log")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {events.map((ev) => (
              <div key={ev.id} className="overflow-hidden rounded-md border">
                <div
                  className={`flex items-center gap-2 border-b px-3 py-1.5 font-mono text-[11px] font-semibold tracking-wider ${
                    ev.ok ? "text-emerald-500" : "text-rose-500"
                  }`}
                >
                  <span className="uppercase">{ev.action}</span>
                  <span>{ev.ok ? "OK" : "FAILED"}</span>
                  <span className="font-normal text-muted-foreground">{ev.created_at}</span>
                </div>
                <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">{ev.log}</pre>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
