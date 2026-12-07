"use client";

import * as React from "react";

import {
  BadgeCheck,
  Boxes,
  FileDiff,
  Fingerprint,
  FlaskConical,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

const STORAGE_KEY = "nexus-ultimate-ai.control-center.v1";

type Remediation = { id: string; title: string; owner: string; due: string; status: string };
type PluginPolicy = { network: boolean; files: boolean; secrets: boolean; maxSeconds: number };
type State = {
  remediations: Remediation[];
  roles: Record<string, string>;
  plugins: Record<string, PluginPolicy>;
};

const initialState: State = {
  remediations: [],
  roles: { administrator: "manage", approver: "approve", tester: "execute", viewer: "read" },
  plugins: {},
};

function useControlState() {
  const [state, setState] = React.useState<State>(initialState);
  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setState({ ...initialState, ...JSON.parse(raw) });
    } catch {
      // Invalid browser state falls back to safe defaults.
    }
  }, []);
  React.useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);
  return [state, setState] as const;
}

function PanelTitle({ icon: Icon, title, description }: { icon: React.ElementType; title: string; description: string }) {
  return (
    <CardHeader>
      <CardTitle className="flex items-center gap-2"><Icon className="size-5 text-primary" />{title}</CardTitle>
      <CardDescription>{description}</CardDescription>
    </CardHeader>
  );
}

function DryRunPanel() {
  const [command, setCommand] = React.useState("");
  const [result, setResult] = React.useState<{ risk: string; reasons: string[] } | null>(null);
  function analyze() {
    const value = command.toLowerCase();
    const reasons: string[] = [];
    if (/\b(rm|del|drop|truncate|shutdown|reboot)\b/.test(value)) reasons.push("Destructive operation detected");
    if (/\b(curl|wget|nc|ncat|ssh|scp)\b/.test(value)) reasons.push("External network activity detected");
    if (/\b(password|token|secret|credential|\.ssh)\b/.test(value)) reasons.push("Sensitive material may be accessed");
    if (/\b(nmap|masscan|ffuf|sqlmap|nuclei)\b/.test(value)) reasons.push("Active security-testing tool detected");
    setResult({ risk: reasons.length >= 3 ? "critical" : reasons.length >= 2 ? "high" : reasons.length ? "medium" : "low", reasons });
  }
  return <Card><PanelTitle icon={FlaskConical} title="Execution Dry Run" description="Preview risk before a command reaches an execution worker." /><CardContent className="space-y-4"><Textarea value={command} onChange={(e) => setCommand(e.target.value)} placeholder="Enter a proposed command or execution plan" className="min-h-32 font-mono" /><Button onClick={analyze} disabled={!command.trim()}>Analyze without executing</Button>{result && <div className="rounded-lg border p-4"><div className="mb-2 flex items-center gap-2"><span className="font-medium">Risk</span><Badge variant={result.risk === "low" ? "secondary" : "destructive"}>{result.risk}</Badge></div>{result.reasons.length ? <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">{result.reasons.map((r) => <li key={r}>{r}</li>)}</ul> : <p className="text-sm text-muted-foreground">No high-risk pattern was detected. Scope approval is still required.</p>}</div>}</CardContent></Card>;
}

function DiffPanel() {
  const [before, setBefore] = React.useState("");
  const [after, setAfter] = React.useState("");
  const [diff, setDiff] = React.useState<{ added: string[]; removed: string[] } | null>(null);
  const lines = (v: string) => new Set(v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean));
  function compare() { const a = lines(before); const b = lines(after); setDiff({ added: [...b].filter((x) => !a.has(x)), removed: [...a].filter((x) => !b.has(x)) }); }
  return <Card><PanelTitle icon={FileDiff} title="Continuous Difference Review" description="Compare asset, endpoint, port, or finding snapshots without starting a scan." /><CardContent className="space-y-4"><div className="grid gap-4 lg:grid-cols-2"><Textarea value={before} onChange={(e) => setBefore(e.target.value)} placeholder="Previous snapshot — one item per line" className="min-h-48 font-mono" /><Textarea value={after} onChange={(e) => setAfter(e.target.value)} placeholder="Current snapshot — one item per line" className="min-h-48 font-mono" /></div><Button onClick={compare}>Compare snapshots</Button>{diff && <div className="grid gap-4 lg:grid-cols-2"><div className="rounded-lg border border-emerald-500/30 p-4"><h3 className="mb-2 font-medium text-emerald-500">Added ({diff.added.length})</h3>{diff.added.map((x) => <div key={x} className="font-mono text-sm">+ {x}</div>)}</div><div className="rounded-lg border border-amber-500/30 p-4"><h3 className="mb-2 font-medium text-amber-500">Removed ({diff.removed.length})</h3>{diff.removed.map((x) => <div key={x} className="font-mono text-sm">− {x}</div>)}</div></div>}</CardContent></Card>;
}

function IntegrityPanel() {
  const [evidence, setEvidence] = React.useState("");
  const [previous, setPrevious] = React.useState("");
  const [digest, setDigest] = React.useState("");
  async function hash() { const bytes = new TextEncoder().encode(`${previous}\n${evidence}`); const value = await crypto.subtle.digest("SHA-256", bytes); setDigest([...new Uint8Array(value)].map((b) => b.toString(16).padStart(2, "0")).join("")); }
  return <Card><PanelTitle icon={Fingerprint} title="Evidence Integrity" description="Create a SHA-256 chain link for exported evidence. No evidence leaves the browser." /><CardContent className="space-y-4"><Input value={previous} onChange={(e) => setPrevious(e.target.value)} placeholder="Previous digest (optional)" className="font-mono" /><Textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Paste evidence or a canonical export" className="min-h-48 font-mono" /><Button onClick={hash} disabled={!evidence}>Create chain digest</Button>{digest && <div className="break-all rounded-lg border bg-muted/40 p-4 font-mono text-sm">{digest}</div>}</CardContent></Card>;
}

function RemediationPanel({ state, setState }: { state: State; setState: React.Dispatch<React.SetStateAction<State>> }) {
  const [title, setTitle] = React.useState(""); const [owner, setOwner] = React.useState(""); const [due, setDue] = React.useState("");
  function add() { if (!title.trim()) return; setState((s) => ({ ...s, remediations: [...s.remediations, { id: crypto.randomUUID(), title: title.trim(), owner: owner.trim(), due, status: "open" }] })); setTitle(""); }
  return <Card><PanelTitle icon={BadgeCheck} title="Remediation Workflow" description="Track ownership, due dates, and verification state for reported findings." /><CardContent className="space-y-4"><div className="grid gap-3 md:grid-cols-4"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Finding or fix" /><Input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Owner" /><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /><Button onClick={add}><Plus className="size-4" />Add</Button></div><div className="space-y-2">{state.remediations.map((item) => <div key={item.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3"><button className="min-w-0 flex-1 text-left font-medium" onClick={() => setState((s) => ({ ...s, remediations: s.remediations.map((x) => x.id === item.id ? { ...x, status: x.status === "verified" ? "open" : "verified" } : x) }))}>{item.title}</button><span className="text-sm text-muted-foreground">{item.owner || "Unassigned"}</span><span className="text-sm text-muted-foreground">{item.due || "No due date"}</span><Badge variant={item.status === "verified" ? "default" : "secondary"}>{item.status}</Badge><Button size="icon" variant="ghost" onClick={() => setState((s) => ({ ...s, remediations: s.remediations.filter((x) => x.id !== item.id) }))}><Trash2 className="size-4" /></Button></div>)}{!state.remediations.length && <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">No remediation items yet.</p>}</div></CardContent></Card>;
}

function RBACPanel({ state, setState }: { state: State; setState: React.Dispatch<React.SetStateAction<State>> }) {
  return <Card><PanelTitle icon={Users} title="RBAC Policy Simulator" description="Model least-privilege roles before connecting an identity provider." /><CardContent className="grid gap-3 md:grid-cols-2">{Object.entries(state.roles).map(([role, permission]) => <div key={role} className="flex items-center gap-3 rounded-lg border p-3"><div className="flex-1"><div className="font-medium capitalize">{role}</div><div className="text-xs text-muted-foreground">Effective permission</div></div><select value={permission} onChange={(e) => setState((s) => ({ ...s, roles: { ...s.roles, [role]: e.target.value } }))} className="rounded-md border bg-background px-3 py-2 text-sm"><option value="read">Read only</option><option value="execute">Execute tests</option><option value="approve">Approve actions</option><option value="manage">Full management</option></select></div>)}</CardContent></Card>;
}

function PluginPanel({ state, setState }: { state: State; setState: React.Dispatch<React.SetStateAction<State>> }) {
  const [name, setName] = React.useState("");
  function add() { const key = name.trim(); if (!key) return; setState((s) => ({ ...s, plugins: { ...s.plugins, [key]: { network: false, files: false, secrets: false, maxSeconds: 30 } } })); setName(""); }
  function update(key: string, patch: Partial<PluginPolicy>) { setState((s) => ({ ...s, plugins: { ...s.plugins, [key]: { ...s.plugins[key], ...patch } } })); }
  return <Card><PanelTitle icon={Boxes} title="Plugin Sandbox Permissions" description="Default-deny capability profiles for custom tools and plugins." /><CardContent className="space-y-4"><div className="flex gap-2"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Plugin or tool name" /><Button onClick={add}><Plus className="size-4" />Add policy</Button></div>{Object.entries(state.plugins).map(([key, policy]) => <div key={key} className="grid items-center gap-3 rounded-lg border p-4 md:grid-cols-[1fr_auto_auto_auto_160px_auto]"><div className="font-medium">{key}</div>{(["network", "files", "secrets"] as const).map((cap) => <Label key={cap} className="flex items-center gap-2 capitalize"><Switch checked={policy[cap]} onCheckedChange={(value) => update(key, { [cap]: value })} />{cap}</Label>)}<Label className="flex items-center gap-2"><Input type="number" min={1} max={3600} value={policy.maxSeconds} onChange={(e) => update(key, { maxSeconds: Number(e.target.value) })} className="w-20" />seconds</Label><Button size="icon" variant="ghost" onClick={() => setState((s) => { const plugins = { ...s.plugins }; delete plugins[key]; return { ...s, plugins }; })}><Trash2 className="size-4" /></Button></div>)}{!Object.keys(state.plugins).length && <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">No plugin has capabilities by default.</p>}</CardContent></Card>;
}

export default function NexusControlPage() {
  const [state, setState] = useControlState();
  return <div className="space-y-6 p-4 md:p-6"><div className="flex flex-wrap items-start justify-between gap-4"><div><div className="mb-2 flex items-center gap-2"><ShieldCheck className="size-6 text-primary" /><h1 className="text-2xl font-semibold">NEXUS Control Center</h1></div><p className="max-w-3xl text-muted-foreground">Safety planning, evidence integrity, remediation, access policy, and plugin isolation for authorized assessments.</p></div><Badge variant="outline">Local-first · default deny</Badge></div><Tabs defaultValue="dry-run"><TabsList className="h-auto flex-wrap justify-start"><TabsTrigger value="dry-run">Dry Run</TabsTrigger><TabsTrigger value="diff">Differences</TabsTrigger><TabsTrigger value="integrity">Evidence</TabsTrigger><TabsTrigger value="remediation">Remediation</TabsTrigger><TabsTrigger value="rbac">RBAC</TabsTrigger><TabsTrigger value="plugins">Plugins</TabsTrigger></TabsList><TabsContent value="dry-run"><DryRunPanel /></TabsContent><TabsContent value="diff"><DiffPanel /></TabsContent><TabsContent value="integrity"><IntegrityPanel /></TabsContent><TabsContent value="remediation"><RemediationPanel state={state} setState={setState} /></TabsContent><TabsContent value="rbac"><RBACPanel state={state} setState={setState} /></TabsContent><TabsContent value="plugins"><PluginPanel state={state} setState={setState} /></TabsContent></Tabs></div>;
}
