"use client";

import * as React from "react";

import Link from "next/link";

import { Check, Play, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { t } from "@/i18n";
import { api } from "@/lib/api";
import type { Company, LLMProfile } from "@/lib/types";
import { cn } from "@/lib/utils";

// ── Quick Start ───────────────────────────────────────────────────────────────
// Guided task creation in three steps — target (company + scope), goal, and a
// preflight check — so the create-to-start flow is understandable at a glance
// and the environment mistakes that used to surface mid-run are caught before
// the task starts.

type ScopeKind = "ip" | "cidr" | "domain";

function detectScopeKind(value: string): ScopeKind {
  const v = value.trim();
  if (v.includes("/")) return "cidr";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return "ip";
  return "domain";
}

function ipToInt(ip: string): number | null {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  return m.slice(1).reduce((acc, octet) => acc * 256 + Number(octet), 0);
}

type ScopeLike = { kind?: string; raw?: string; net?: string };

// Returns true/false when the company has IP/CIDR rules to judge against, or
// null when there is nothing to check (no IP in the goal, or no IP rules).
function ipInScope(ip: string, scope: ScopeLike[] | undefined): boolean | null {
  const target = ipToInt(ip);
  if (target === null || !scope) return null;
  let sawIpRule = false;
  for (const r of scope) {
    const raw = r.raw ?? r.net ?? "";
    if (r.kind === "ip") {
      sawIpRule = true;
      if (ipToInt(raw) === target) return true;
    } else if (r.kind === "cidr") {
      sawIpRule = true;
      const [base, bitsText] = raw.split("/");
      const baseInt = ipToInt(base ?? "");
      const bits = Number(bitsText ?? "32");
      if (baseInt !== null && bits >= 0 && bits <= 32) {
        const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
        if (((target & mask) >>> 0) === ((baseInt & mask) >>> 0)) return true;
      }
    }
  }
  return sawIpRule ? false : null;
}

interface Check {
  label: string;
  ok: boolean;
  note?: string;
}

const TIMEOUT_PRESETS = [15, 30, 60, 120];

export function QuickStart({ onCreated }: { onCreated?: () => void }) {
  const [companies, setCompanies] = React.useState<Company[]>([]);
  const [profiles, setProfiles] = React.useState<LLMProfile[]>([]);
  const [backendOk, setBackendOk] = React.useState<boolean | null>(null);

  const [mode, setMode] = React.useState<"existing" | "new">("existing");
  const [companyId, setCompanyId] = React.useState<string>("");
  const [newName, setNewName] = React.useState("");
  const [newScope, setNewScope] = React.useState("");

  const [taskName, setTaskName] = React.useState("");
  const [goal, setGoal] = React.useState("");
  const [profileId, setProfileId] = React.useState<string>("");
  const [timeoutMin, setTimeoutMin] = React.useState(30);

  const [creating, setCreating] = React.useState(false);
  const [createdId, setCreatedId] = React.useState<string>("");
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [cs, ps] = await Promise.all([api.companies(), api.llmProfiles()]);
        if (!alive) return;
        setCompanies(cs);
        setProfiles(ps);
        if (cs.length > 0) setCompanyId(String(cs[0].id));
        const def = ps.find((p) => p.is_default) ?? ps[0];
        if (def) setProfileId(String(def.id));
        setBackendOk(true);
      } catch {
        if (alive) setBackendOk(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const company = companies.find((c) => String(c.id) === companyId);
  const profile = profiles.find((p) => String(p.id) === profileId);
  const goalIp = goal.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)?.[0];

  const checks: Check[] = React.useMemo(() => {
    const list: Check[] = [];
    if (mode === "existing") {
      list.push({
        label: t("Target company selected"),
        ok: !!company,
        note: company ? company.name : undefined,
      });
      list.push({
        label: t("Scope registered on the company"),
        ok: !!company && (company.scope?.length ?? 0) > 0,
        note: company ? `${company.scope?.length ?? 0} rules` : undefined,
      });
    } else {
      list.push({ label: t("New company name entered"), ok: newName.trim().length > 0 });
      list.push({
        label: t("Scope entered (IP / CIDR / domain)"),
        ok: newScope.trim().length > 0,
        note: newScope.trim() ? detectScopeKind(newScope) : undefined,
      });
    }
    list.push({ label: t("Goal entered"), ok: goal.trim().length >= 10 });
    if (mode === "existing") {
      const inScope = goalIp ? ipInScope(goalIp, company?.scope as ScopeLike[] | undefined) : null;
      list.push({
        label: t("Goal target is inside the scope"),
        ok: inScope !== false,
        note: !goalIp ? t("No IP in goal") : inScope === null ? t("No IP rules") : inScope ? goalIp : `${goalIp} — outside scope`,
      });
    }
    list.push({
      label: t("LLM profile with API key"),
      ok: !!profile && !!profile.api_key_hint,
      note: profile ? profile.model : undefined,
    });
    list.push({ label: t("Backend responding"), ok: backendOk === true });
    return list;
  }, [mode, company, newName, newScope, goal, goalIp, profile, backendOk]);

  const allOk = checks.every((c) => c.ok);

  const start = async () => {
    setCreating(true);
    setError("");
    try {
      let cid: number | undefined;
      if (mode === "new") {
        const created = await api.createCompany(newName.trim(), [
          { kind: detectScopeKind(newScope), value: newScope.trim() },
        ]);
        cid = created.id;
      } else if (company) {
        cid = company.id;
      }
      const created = await api.createTask({
        name: taskName.trim(),
        description: goal.trim().slice(0, 300),
        goal: goal.trim(),
        companyIds: cid ? [cid] : [],
        llmProfileIds: profileId ? [Number(profileId)] : [],
        timeoutSeconds: timeoutMin * 60,
        coverageEnabled: true,
      });
      setCreatedId(created.id);
      toast.success(t("Task #{id} created and started", { id: created.id }));
      onCreated?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const inputCls =
    "h-9 w-full rounded-md border bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";
  const stepTitle = "flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-primary";

  return (
    <Card className="mx-4 mb-4 lg:mx-6">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-primary" />
          <span className="text-sm font-semibold">{t("Quick start — create and run a task")}</span>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          {/* STEP 1 — target */}
          <div className="flex flex-col gap-2">
            <div className={stepTitle}>
              <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">1</span>
              {t("Target")}
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setMode("existing")}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs font-medium",
                  mode === "existing" ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground",
                )}
              >
                {t("Existing company")}
              </button>
              <button
                type="button"
                onClick={() => setMode("new")}
                className={cn(
                  "rounded-md border px-2.5 py-1 text-xs font-medium",
                  mode === "new" ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground",
                )}
              >
                {t("New company")}
              </button>
            </div>
            {mode === "existing" ? (
              <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className={inputCls}>
                {companies.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.name}（{c.scope?.length ?? 0} scope）
                  </option>
                ))}
              </select>
            ) : (
              <>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={t("Company name (e.g. My Lab)")}
                  className={inputCls}
                />
                <input
                  value={newScope}
                  onChange={(e) => setNewScope(e.target.value)}
                  placeholder="192.168.56.101 / 192.168.56.0/24 / example.com"
                  className={cn(inputCls, "font-mono")}
                />
              </>
            )}
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {t("The scope is the boundary the agent is allowed to touch. Anything outside it is never scanned.")}
            </p>
          </div>

          {/* STEP 2 — goal */}
          <div className="flex flex-col gap-2">
            <div className={stepTitle}>
              <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">2</span>
              {t("Goal")}
            </div>
            <input
              value={taskName}
              onChange={(e) => setTaskName(e.target.value)}
              placeholder={t("Task name (optional)")}
              className={inputCls}
            />
            <textarea
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder={t("What should the agent do? e.g. Assess 192.168.56.101: enumerate services, verify the critical vulnerabilities, and report with evidence.")}
              rows={4}
              className="w-full rounded-md border bg-background px-2 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <div className="flex flex-wrap items-center gap-2">
              <select value={profileId} onChange={(e) => setProfileId(e.target.value)} className={cn(inputCls, "w-auto flex-1")}>
                {profiles.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.name} — {p.model}
                  </option>
                ))}
              </select>
              <div className="flex gap-1">
                {TIMEOUT_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTimeoutMin(m)}
                    className={cn(
                      "rounded-md border px-2 py-1 font-mono text-[11px]",
                      timeoutMin === m ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground",
                    )}
                  >
                    {m}m
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* STEP 3 — preflight + start */}
          <div className="flex flex-col gap-2">
            <div className={stepTitle}>
              <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-primary-foreground">3</span>
              {t("Preflight check")}
            </div>
            <div className="flex flex-col gap-1.5">
              {checks.map((c) => (
                <div key={c.label} className="flex items-center gap-2 text-xs">
                  {c.ok ? (
                    <Check className="size-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <X className="size-3.5 shrink-0 text-red-400" />
                  )}
                  <span className={c.ok ? "" : "text-muted-foreground"}>{c.label}</span>
                  {c.note && <span className="truncate font-mono text-[10px] text-muted-foreground">{c.note}</span>}
                </div>
              ))}
            </div>
            <Button disabled={!allOk || creating} onClick={() => void start()} className="mt-1 h-10 font-semibold">
              <Play className="size-4" />
              {creating ? t("Creating…") : t("Create task and start")}
            </Button>
            {error && <p className="text-xs text-red-400">{error}</p>}
            {createdId && (
              <p className="text-xs text-emerald-400">
                {t("Task #{id} is running.", { id: createdId })}{" "}
                <Link href="/console" className="underline">
                  {t("Watch it in the Console")}
                </Link>
              </p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
