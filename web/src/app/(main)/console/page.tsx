"use client";

import * as React from "react";

import { CheckIcon, CircleIcon, TerminalIcon, XIcon, ZapIcon } from "lucide-react";

import { t } from "@/i18n";
import { api } from "@/lib/api";
import { formatTokens } from "@/lib/format";
import { setVisibleInterval } from "@/lib/polling";
import type { Activity, InterceptPending, Task, TaskNode } from "@/lib/types";
import { cn } from "@/lib/utils";

// ── NEXUS CONSOLE ─────────────────────────────────────────────────────────────
// One-screen live view in the ALIEN PENTEST style: task status and findings
// pinned in the header, goals as a phase rail on the left, every agent action
// streaming into a single terminal pane, and interception approvals surfaced
// inline with Approve / Deny actions instead of hiding in a sub-screen.

type FilterKey = "all" | "tool" | "text" | "result" | "intercept" | "error";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "ALL" },
  { key: "tool", label: "TOOL" },
  { key: "text", label: "TEXT" },
  { key: "result", label: "RESULT" },
  { key: "intercept", label: "APPROVAL" },
  { key: "error", label: "ERRORS" },
];

function kindVisible(kind: string, isError: boolean | undefined, f: FilterKey): boolean {
  switch (f) {
    case "all":
      return true;
    case "tool":
      return kind === "tool_use" || kind === "tool_result";
    case "text":
      return kind === "text" || kind === "thinking" || kind === "user";
    case "result":
      return kind === "result" || kind === "round" || kind === "intent";
    case "intercept":
      return kind === "intercept_request";
    case "error":
      return !!isError;
  }
}

function kindColor(kind: string, isError?: boolean): string {
  if (isError) return "text-red-400";
  switch (kind) {
    case "tool_use":
      return "text-cyan-300";
    case "tool_result":
      return "text-zinc-400";
    case "text":
      return "text-zinc-100";
    case "thinking":
      return "text-zinc-500 italic";
    case "result":
      return "text-emerald-300";
    case "round":
      return "text-violet-300";
    case "intent":
      return "text-amber-300";
    case "intercept_request":
      return "text-amber-400 font-semibold";
    case "user":
      return "text-sky-300";
    default:
      return "text-zinc-300";
  }
}

// Rough USD estimate at Claude Sonnet list prices: input $3/M (cache reads
// $0.30/M), output $15/M. An estimate only.
function estimateCostUSD(tokens?: Task["tokens"]): number {
  if (!tokens) return 0;
  const uncached = Math.max(0, tokens.input_tokens - tokens.cache_read_tokens);
  return (uncached * 3 + tokens.cache_read_tokens * 0.3 + tokens.output_tokens * 15) / 1_000_000;
}

function fmtElapsed(task: Task, nowSec: number): string {
  if (!task.created_unix) return "";
  const end = task.completed_unix && task.completed_unix > 0 ? task.completed_unix : nowSec;
  const secs = Math.max(0, end - task.created_unix);
  const m = Math.floor(secs / 60);
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

function fmtRemaining(deadlineUnix: number, nowSec: number): string {
  const rem = Math.max(0, deadlineUnix - nowSec);
  const m = Math.floor(rem / 60);
  const s = rem % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function fmtTime(ts?: string): string {
  if (!ts) return "--:--:--";
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? "--:--:--" : d.toLocaleTimeString("ja-JP", { hour12: false });
}

function statusColor(status?: string): string {
  switch (status) {
    case "running":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-400";
    case "paused":
      return "border-amber-500/40 bg-amber-500/10 text-amber-400";
    case "failed":
    case "timeout":
      return "border-red-500/40 bg-red-500/10 text-red-400";
    case "completed":
      return "border-sky-500/40 bg-sky-500/10 text-sky-400";
    default:
      return "border-zinc-500/40 bg-zinc-500/10 text-zinc-400";
  }
}

export default function ConsolePage() {
  const [tasks, setTasks] = React.useState<Task[]>([]);
  const [taskId, setTaskId] = React.useState<string>("");
  const [items, setItems] = React.useState<Activity[]>([]);
  const [goals, setGoals] = React.useState<TaskNode[]>([]);
  const [pending, setPending] = React.useState<InterceptPending[]>([]);
  const [filter, setFilter] = React.useState<FilterKey>("all");
  const [query, setQuery] = React.useState("");
  const [autoScroll, setAutoScroll] = React.useState(true);
  const [deciding, setDeciding] = React.useState<Record<number, boolean>>({});
  const scrollRef = React.useRef<HTMLDivElement>(null);

  // Task list + pending approvals.
  React.useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [tr, pend] = await Promise.all([api.tasks(), api.interceptPending()]);
        if (!alive) return;
        setTasks(tr.tasks);
        setPending(pend);
        setTaskId((cur) => {
          if (cur && tr.tasks.some((x) => x.id === cur)) return cur;
          const running = tr.tasks.find((x) => x.status === "running");
          return (running ?? tr.tasks[0])?.id ?? "";
        });
      } catch {
        /* transient errors — next poll retries */
      }
    };
    void load();
    const stop = setVisibleInterval(load, 4000);
    return () => {
      alive = false;
      stop();
    };
  }, []);

  // Activity stream + goal rail for the selected task.
  React.useEffect(() => {
    if (!taskId) return;
    let alive = true;
    const load = async () => {
      try {
        const [act, fr] = await Promise.all([
          api.activity(taskId, { limit: 300 }),
          api.frontier(taskId).catch(() => [] as TaskNode[]),
        ]);
        if (!alive) return;
        setItems(act.items.filter((a) => a.kind !== "usage"));
        setGoals(fr.filter((n) => n.type === "goal"));
      } catch {
        /* transient errors — next poll retries */
      }
    };
    void load();
    const stop = setVisibleInterval(load, 3000);
    return () => {
      alive = false;
      stop();
    };
  }, [taskId]);

  const task = tasks.find((x) => x.id === taskId);
  const q = query.trim().toLowerCase();
  const visible = items.filter(
    (a) => kindVisible(a.kind, a.is_error, filter) && (!q || (a.summary ?? "").toLowerCase().includes(q)),
  );

  React.useEffect(() => {
    if (autoScroll && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [visible.length, autoScroll]);

  const decide = async (id: number, decision: "allowed" | "denied") => {
    setDeciding((d) => ({ ...d, [id]: true }));
    try {
      await api.interceptDecide(id, decision);
      setPending((cur) => cur.filter((p) => p.id !== id));
    } catch {
      /* the next poll reconciles */
    } finally {
      setDeciding((d) => {
        const n = { ...d };
        delete n[id];
        return n;
      });
    }
  };

  const [nowSec, setNowSec] = React.useState(() => Math.floor(Date.now() / 1000));
  React.useEffect(() => {
    const iv = setInterval(() => setNowSec(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(iv);
  }, []);
  const [extending, setExtending] = React.useState(false);
  const extend = async () => {
    if (!taskId) return;
    setExtending(true);
    try {
      await api.extendTask(taskId, 1800);
    } catch {
      /* the next poll reflects the real state */
    } finally {
      setExtending(false);
    }
  };

  const taskPending = pending.filter((p) => !p.task_id || p.task_id === taskId);
  const totalTokens = task?.tokens ? task.tokens.input_tokens + task.tokens.output_tokens : 0;

  return (
    <div className="flex flex-1 flex-col gap-4 pb-8">
      {/* ── Header: task picker + pinned status ── */}
      <div className="flex flex-wrap items-center gap-3 border-b border-border/70 pb-4">
        <div className="flex items-center gap-2 text-primary">
          <TerminalIcon className="size-5" />
          <h1 className="text-xl font-semibold tracking-tight text-foreground">NEXUS CONSOLE</h1>
        </div>
        <select
          value={taskId}
          onChange={(e) => setTaskId(e.target.value)}
          className="h-9 min-w-52 max-w-md flex-1 rounded-md border bg-background px-2 text-sm"
        >
          {tasks.map((x) => (
            <option key={x.id} value={x.id}>
              #{x.id} {x.name || x.description}
            </option>
          ))}
        </select>
        {task && (
          <span
            className={cn(
              "rounded-full border px-2.5 py-1 text-[11px] font-semibold uppercase",
              statusColor(task.status),
            )}
          >
            {task.status}
            {task.in_flight ? ` · ${task.in_flight} in flight` : ""}
          </span>
        )}
        {task?.findings && (
          <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold">
            <span className="rounded border border-red-500/40 bg-red-500/10 px-2 py-1 text-red-400">
              {task.findings.critical} CRIT
            </span>
            <span className="rounded border border-orange-500/40 bg-orange-500/10 px-2 py-1 text-orange-400">
              {task.findings.high} HIGH
            </span>
            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-amber-400">
              {task.findings.medium} MED
            </span>
            <span className="rounded border border-zinc-500/40 bg-zinc-500/10 px-2 py-1 text-zinc-400">
              {task.findings.low} LOW
            </span>
          </div>
        )}
        {task && (
          <span className="text-[11px] text-muted-foreground">
            GOALS {task.goals_met ?? 0}/{task.goals_total ?? 0} · {formatTokens(totalTokens) || "0"} tokens
          </span>
        )}
        {task?.tokens && totalTokens > 0 && (
          <span className="text-[11px] text-muted-foreground" title={t("Estimated cost at Claude Sonnet list prices")}>
            ≈ ${estimateCostUSD(task.tokens).toFixed(2)}
          </span>
        )}
        {task && (
          <span className="text-[11px] text-muted-foreground">
            {t("Elapsed")} {fmtElapsed(task, nowSec)}
          </span>
        )}
        {task?.deadline_unix && task.deadline_unix > 0 && (task.status === "running" || task.status === "paused") && (
          <span
            className={cn(
              "text-[11px]",
              task.deadline_unix - nowSec < 60 ? "font-semibold text-red-400" : "text-muted-foreground",
            )}
          >
            {t("Remaining")} {fmtRemaining(task.deadline_unix, nowSec)}
          </span>
        )}
        {task && (task.status === "running" || task.status === "paused") && (
          <button
            type="button"
            disabled={extending}
            onClick={() => void extend()}
            className="rounded-md border px-2 py-1 font-mono text-[10px] hover:bg-muted disabled:opacity-50"
          >
            +30m {t("Extend")}
          </button>
        )}
      </div>

      {/* ── Approvals strip (pinned, inline actions) ── */}
      {taskPending.length > 0 && (
        <div className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
            <ZapIcon className="size-4" />
            {t("Pending approvals ({count})", { count: taskPending.length })}
          </div>
          {taskPending.map((p) => {
            const cmd =
              typeof p.tool_input?.command === "string" ? p.tool_input.command : JSON.stringify(p.tool_input ?? {});
            const busy = !!deciding[p.id];
            return (
              <div
                key={p.id}
                className="flex flex-wrap items-center gap-3 rounded-md border border-amber-500/20 bg-background/60 px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium">
                    {p.tool_name} <span className="text-muted-foreground">· {p.agent_name}</span>
                  </div>
                  <div className="truncate font-mono text-[11px] text-muted-foreground" title={cmd}>
                    {cmd}
                  </div>
                  {p.reason && <div className="text-[11px] text-amber-500/90">{p.reason}</div>}
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void decide(p.id, "allowed")}
                    className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <CheckIcon className="size-3.5" />
                    {t("Approve")}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void decide(p.id, "denied")}
                    className="inline-flex h-8 items-center gap-1 rounded-md bg-red-600/90 px-3 text-xs font-semibold text-white transition hover:bg-red-500 disabled:opacity-50"
                  >
                    <XIcon className="size-3.5" />
                    {t("Deny")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Stop reason (when the task is not running) ── */}
      {task &&
        taskPending.length === 0 &&
        (task.status === "paused" || task.status === "timeout" || task.status === "failed" || task.stalled) && (
          <div className="rounded-lg border border-zinc-700 bg-zinc-900/60 px-3 py-2.5 text-xs text-zinc-300">
            {task.status === "timeout" && t("Stopped: the time limit was reached.")}
            {task.status === "failed" && t("Stopped: the task failed. The last activity lines below show where it ended.")}
            {task.status === "paused" && !task.stalled && t("Paused. Resume from the Tasks screen — one button handles both pause kinds.")}
            {task.stalled && t("No recent activity — the task looks stalled.")}
          </div>
        )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[240px_1fr]">
        {/* ── Goal rail ── */}
        <div className="flex flex-col gap-1.5">
          <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">GOALS</div>
          {goals.length === 0 && <div className="text-xs text-muted-foreground">—</div>}
          {goals.map((g) => {
            const met = g.state === "met" || g.state === "satisfied" || g.state === "done";
            const active = !met && g.state !== "pending" && g.state !== "open";
            return (
              <div key={g.id} className="flex items-start gap-2 rounded-md border bg-muted/10 px-2.5 py-2">
                {met ? (
                  <CheckIcon className="mt-0.5 size-3.5 shrink-0 text-emerald-400" />
                ) : active ? (
                  <ZapIcon className="mt-0.5 size-3.5 shrink-0 text-amber-400" />
                ) : (
                  <CircleIcon className="mt-0.5 size-3.5 shrink-0 text-zinc-500" />
                )}
                <div className="min-w-0">
                  <div className="text-[11px] leading-snug">{g.payload}</div>
                  <div className="mt-0.5 text-[9px] uppercase tracking-wide text-muted-foreground">{g.state}</div>
                </div>
              </div>
            );
          })}
          {task?.stalled && (
            <div className="mt-2 rounded-md border border-red-500/30 bg-red-500/5 px-2.5 py-2 text-[11px] text-red-400">
              {t("Task appears stalled — no recent activity.")}
            </div>
          )}
        </div>

        {/* ── Terminal ── */}
        <div className="flex min-h-[520px] flex-col overflow-hidden rounded-lg border border-zinc-800 bg-black">
          <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 px-3 py-2">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                onClick={() => setFilter(f.key)}
                className={cn(
                  "rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold",
                  filter === f.key
                    ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                    : "border-zinc-700 text-zinc-400 hover:text-zinc-200",
                )}
              >
                {f.label}
              </button>
            ))}
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="filter output…"
              className="h-7 min-w-36 flex-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 font-mono text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setAutoScroll((v) => !v)}
              className={cn(
                "rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold",
                autoScroll
                  ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                  : "border-zinc-700 text-zinc-400 hover:text-zinc-200",
              )}
            >
              AUTO SCROLL {autoScroll ? "ON" : "OFF"}
            </button>
          </div>
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-2 font-mono text-[12px] leading-relaxed">
            {visible.map((a, i) => (
              <div key={`${a.seq}-${i}`} className="flex gap-2 whitespace-pre-wrap break-words">
                <span className="shrink-0 text-zinc-600">{fmtTime(a.ts)}</span>
                <span className="w-16 shrink-0 truncate text-zinc-500">{a.worker}</span>
                <span className={cn("w-24 shrink-0 truncate uppercase", kindColor(a.kind, a.is_error))}>
                  {a.tool ?? a.kind}
                </span>
                <span className={cn("min-w-0", kindColor(a.kind, a.is_error))}>{a.summary}</span>
              </div>
            ))}
            {visible.length === 0 && (
              <div className="text-zinc-600">no activity yet — waiting for the agent…</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
