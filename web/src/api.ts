import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Agent, AgentConfig, Clue, Debug, FileInfo, Finding, Flow, Repo, Report, Role, RoleId, Run, Settings, SplitItem, Task } from '../../server/src/types.ts';

export type { Agent, AgentConfig, Clue, Debug, FileInfo, Finding, Flow, Repo, Report, Role, RoleId, Settings, SplitItem };
export interface TaskRow extends Task {
  deps: number[]; children: number[]; blockedBy: number[]; cost: number | null;
  run?: { id: number; n: number; role: RoleId; status: Run['status']; phase: string; agentId: string; agentName: string; question: string; error: string; startedAt: number; endedAt: number | null; checksRun: number; checksFailed: number };
}
export interface Approval { id: number; runId: number; taskId: number; tool: string; input: any; status: string; answer: any; createdAt: number }
export interface Preset { key: string; name: string; kind: Agent['kind']; about: string; config: AgentConfig }
export interface State {
  settings: Settings; agents: Agent[]; repos: Repo[]; presets: Preset[]; roles: Role[]; tasks: TaskRow[]; approvals: Approval[];
  apps: AppRow[];
  maps: { id: number; name: string; parts: number; drift: boolean }[]; suggestions: number; busyJobs: JobRow[];
  today: { cost: number; runs: number; tokens: number }; cap: string; home: string; platform: string;
}
export interface AppRow { repoId: number; command: string; running: boolean; startedAt: number; endedAt: number | null; code: number | null; stopped: boolean; url: string }
export interface JobRow { id: number; kind: string; title: string; status: string; ref: string; detail: string; error: string; costUsd: number | null; tokens: number; agent: string; startedAt: number; endedAt: number | null }
export interface Ev { id: number; ts: number; type: string; text?: string; level?: string; name?: string; summary?: string; detail?: string; ok?: boolean; toolId?: string; approvalId?: number; sub?: boolean }
export interface Check { id: number; command: string; exitCode: number | null; output: string; ms: number }
export interface RunDetail extends Run { events: Ev[]; checks: Check[] }
export interface Feedback { id: number; taskId: number | null; taskTitle: string | null; repo: string | null; runId: number | null; agentId: string | null; kind: string; text: string; tags: string[]; data: any; createdAt: number }
export interface Detail {
  task: TaskRow; files: FileInfo[]; twins: number[]; runs: RunDetail[]; approvals: Approval[]; feedback: Feedback[]; line: { role: RoleId; agent: string }[]; lastChecks: Check[];
  scores: { id: number; name: string; score: number; reason: string; threshold: number }[]; usedBy: string[];
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch('/api' + path, { method, headers: { 'x-factory': '1', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch { throw new Error('The factory is not running. Start it again, then reload this page.'); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Request failed (${r.status})`);
  return data;
}

type Handler = (type: string, data: any) => void;
const handlers = new Set<Handler>();
let source: EventSource | null = null;
export function useStream(fn: Handler) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const h: Handler = (t, d) => ref.current(t, d);
    handlers.add(h);
    if (!source) {
      source = new EventSource('/api/stream');
      const emit: Handler = (t, d) => handlers.forEach((x) => x(t, d));
      for (const t of ['changed', 'event', 'notify', 'test', 'build', 'output']) source.addEventListener(t, (e) => emit(t, JSON.parse((e as MessageEvent).data)));
      source.onopen = () => emit('online', {});
      source.onerror = () => emit('offline', {});
    }
    return () => void handlers.delete(h);
  }, []);
}

export function useAppState() {
  const [state, setState] = useState<State | null>(null);
  const [online, setOnline] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const load = useCallback(() => api<State>('GET', '/state').then((s) => { setState(s); setOnline(true); }, () => setOnline(false)), []);
  useEffect(() => { void load(); }, [load]);
  useStream((t) => {
    if (t === 'offline') return setOnline(false);
    if (t !== 'changed' && t !== 'online') return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(load, 120);
  });
  return { state, online, reload: load };
}

export const Ctx = createContext<{ state: State; reload: () => Promise<unknown>; toast: (text: string, bad?: boolean) => void }>(null!);
export const useApp = () => useContext(Ctx);

/** Runs a request, reports a failure on screen, and blocks double clicks while it runs. */
export function useAct() {
  const { toast, reload } = useApp();
  const [busy, setBusy] = useState(false);
  const act = useCallback(async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try { await fn(); await reload(); if (done) toast(done); return true; }
    catch (e) { toast((e as Error).message, true); return false; }
    finally { setBusy(false); }
  }, [toast, reload]);
  return { act, busy };
}

export function useHash() {
  const [h, set] = useState(location.hash || '#/tasks');
  useEffect(() => { const f = () => set(location.hash || '#/tasks'); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h;
}

export const money = (n: number | null | undefined) => (n == null ? '' : n > 0 && n < 0.01 ? 'under $0.01' : `$${n.toFixed(2)}`);
export const count = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export function span(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}
export function when(ts: number) {
  const d = new Date(ts), days = Math.round((new Date(ts).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return days === 0 ? `today at ${time}` : days === 1 ? `tomorrow at ${time}` : `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} at ${time}`;
}
/** Loads something for one screen and keeps it current. */
export function useLoad<T>(path: string | null) {
  const [data, set] = useState<T | null>(null);
  const load = useCallback(() => (path ? api<T>('GET', path).then(set, () => {}) : Promise.resolve()), [path]);
  useEffect(() => { void load(); }, [load]);
  useStream((t) => { if (t === 'changed' || t === 'online') void load(); });
  return [data, load] as const;
}
export function ago(ts: number) {
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.floor(m / 60)} h ago`;
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
export function useNow(on: boolean) {
  const [, tick] = useState(0);
  useEffect(() => { if (!on) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [on]);
  return Date.now();
}
