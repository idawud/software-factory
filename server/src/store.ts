import { adapters, presets } from './adapters/index.ts';
import { changed, send } from './bus.ts';
import { all, get, run, tx } from './db.ts';
import { redact, redactDeep } from './redact.ts';
import { ROLES } from './roles.ts';
import type { Agent, AgentEvent, Debug, NextRun, Repo, Role, RoleId, Run, Settings, Task, TaskStatus } from './types.ts';

export const now = () => Date.now();
export class UserError extends Error {}

// ── settings ──────────────────────────────────────────────────────────
const DEFAULTS: Settings = {
  factoryName: 'My factory', defaultAgentId: 'claude', defaultFlow: 'auto', approveSpec: 'always', maxParallel: 2, timeLimitMinutes: 45, maxFixes: 2,
  dailyCapUsd: null, dailyCapTokens: null, learnEvery: 10, containerImage: 'software-factory-agents', containerMemory: '4g', autoBackup: true, paused: false, theme: 'system',
};

export function settings(): Settings {
  const s: any = { ...DEFAULTS };
  for (const r of all('SELECT key, value FROM settings')) s[r.key] = JSON.parse(r.value);
  return s;
}
export function saveSettings(patch: Partial<Settings>) {
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULTS)) continue;
    if (k === 'defaultAgentId' && !agent(String(v))) throw new UserError('That agent does not exist any more.');
    if ((k === 'maxParallel' || k === 'timeLimitMinutes') && !(Number.isFinite(v) && Number(v) >= 1)) throw new UserError('Use a number of 1 or more.');
    if ((k === 'maxFixes' || k === 'learnEvery') && !(Number.isFinite(v) && Number(v) >= 0)) throw new UserError('Use 0 or a higher number.');
    if ((k === 'dailyCapUsd' || k === 'dailyCapTokens') && v !== null && !(Number.isFinite(v) && Number(v) > 0)) throw new UserError('Use a number above 0, or leave it empty for no limit.');
    if (k === 'containerImage' && !/^[\w][\w./:@-]*$/.test(String(v))) throw new UserError('That is not a valid image name.');
    if (k === 'containerMemory' && !/^\d+[mg]$/i.test(String(v))) throw new UserError('Write the memory limit like 4g or 512m.');
    run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, JSON.stringify(v));
  }
  changed();
}

// ── agents ────────────────────────────────────────────────────────────
const toAgent = (r: any): Agent => ({ id: r.id, name: r.name, kind: r.kind, config: JSON.parse(r.config) });
export const agents = () => all('SELECT * FROM agents ORDER BY position').map(toAgent);
export const agent = (id: string): Agent | undefined => { const r = get('SELECT * FROM agents WHERE id = ?', id); return r && toAgent(r); };

export function saveAgent(a: Partial<Agent>): Agent {
  if (!a.name?.trim()) throw new UserError('Give the agent a name.');
  if (!a.kind || !(a.kind in adapters)) throw new UserError('Unknown kind of agent.');
  if (a.kind === 'custom' && !a.config?.command?.trim()) throw new UserError('Enter the command that starts this agent.');
  let id = a.id;
  if (id && agent(id)) {
    const before = agent(id)!;
    run('UPDATE agents SET name = ?, config = ? WHERE id = ?', a.name.trim(), JSON.stringify(a.config ?? {}), id);
    if ((before.config.instructions ?? '') !== (a.config?.instructions ?? '')) addVersion(`agent:${id}`, a.config?.instructions ?? '', 'you', before.config.instructions ?? '');
  } else {
    const base = a.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agent';
    id = base;
    for (let i = 2; agent(id); i++) id = `${base}-${i}`;
    run('INSERT INTO agents (id, name, kind, config, position, created_at) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM agents), ?)', id, a.name.trim(), a.kind, JSON.stringify(a.config ?? {}), now());
  }
  changed();
  return agent(id)!;
}

export function deleteAgent(id: string) {
  if (settings().defaultAgentId === id) throw new UserError('This is the default agent. Choose another default first.');
  if (get('SELECT 1 FROM runs WHERE agent_id = ? AND status = ?', id, 'running')) throw new UserError('This agent is working right now. Stop its task first.');
  tx(() => {
    run('UPDATE tasks SET agent_id = NULL WHERE agent_id = ?', id);
    run('UPDATE roles SET agent_id = NULL WHERE agent_id = ?', id);
    run('DELETE FROM agents WHERE id = ?', id);
  });
  changed();
}

// ── roles, and every wording their instructions have had ──────────────
export interface Version { id: number; target: string; n: number; text: string; source: 'initial' | 'you' | 'lesson' | 'rollback'; lessonId: number | null; createdAt: number }
const toVersion = (r: any): Version => ({ id: r.id, target: r.target, n: r.n, text: r.text, source: r.source, lessonId: r.lesson_id, createdAt: r.created_at });
export const versions = (target: string): Version[] => all('SELECT * FROM versions WHERE target = ? ORDER BY id DESC', target).map(toVersion);
const newest = (target: string): Version | undefined => { const r = get('SELECT * FROM versions WHERE target = ? ORDER BY id DESC LIMIT 1', target); return r && toVersion(r); };

function addVersion(target: string, text: string, source: Version['source'], before = '', lessonId: number | null = null) {
  const last = newest(target);
  // The wording from before the first change is kept too, so it is always possible to go back to it.
  if (!last && before) run('INSERT INTO versions (target, n, text, source, created_at) VALUES (?, 1, ?, ?, ?)', target, before, 'initial', now() - 1);
  const n = (newest(target)?.n ?? 0) + 1;
  run('INSERT INTO versions (target, n, text, source, lesson_id, created_at) VALUES (?, ?, ?, ?, ?, ?)', target, n, text, source, lessonId, now());
  if (source === 'you') feedback({ kind: 'instructions', text, data: { target, before: last?.text ?? before }, ...(target.startsWith('repo:') ? { repoId: Number(target.slice(5)) } : {}) });
}

export function roles(): Role[] {
  const saved = new Map(all('SELECT * FROM roles').map((r) => [r.id, r]));
  return ROLES.map((d) => {
    const v = newest(`role:${d.id}`);
    const r: any = saved.get(d.id);
    return { id: d.id, name: d.name, about: d.about, agentId: r?.agent_id ?? null, model: r?.model ?? null, instructions: v?.text ?? d.instructions, versionId: v?.id ?? null };
  });
}
export const role = (id: RoleId) => roles().find((r) => r.id === id)!;

export function saveRole(id: RoleId, p: { agentId?: string | null; model?: string | null; instructions?: string }) {
  const r = role(id);
  if (!r) throw new UserError('Unknown role.');
  if (p.agentId && !agent(p.agentId)) throw new UserError('That agent does not exist any more.');
  run('INSERT INTO roles (id, agent_id, model) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET agent_id = excluded.agent_id, model = excluded.model',
    id, p.agentId === undefined ? r.agentId : p.agentId, p.model === undefined ? r.model : p.model?.trim() || null);
  if (p.instructions !== undefined && p.instructions.trim() !== r.instructions.trim()) setText(`role:${id}`, p.instructions.trim(), 'you');
  changed();
}

/** The text a target has now. Targets are written "role:implement", "repo:3" or "agent:claude". */
export function getText(target: string): string | null {
  const [kind, id] = split2(target);
  if (kind === 'role') return ROLES.some((r) => r.id === id) ? role(id as RoleId).instructions : null;
  if (kind === 'repo') return repo(Number(id))?.notes ?? null;
  if (kind === 'agent') return agent(id) ? (agent(id)!.config.instructions ?? '') : null;
  return null;
}
export function setText(target: string, text: string, source: Version['source'], lessonId: number | null = null) {
  const [kind, id] = split2(target);
  const before = getText(target);
  if (before === null) throw new UserError('What this changes does not exist any more.');
  if (kind === 'repo') run('UPDATE repos SET notes = ? WHERE id = ?', text, Number(id));
  if (kind === 'agent') { const a = agent(id)!; run('UPDATE agents SET config = ? WHERE id = ?', JSON.stringify({ ...a.config, instructions: text }), id); }
  addVersion(target, text, source, before, lessonId);
  changed();
}
const split2 = (t: string): [string, string] => [t.slice(0, t.indexOf(':')), t.slice(t.indexOf(':') + 1)];
export function targetName(target: string) {
  const [kind, id] = split2(target);
  return kind === 'role' ? `${ROLES.find((r) => r.id === id)?.name ?? id} instructions` : kind === 'repo' ? `Notes for ${repo(Number(id))?.name ?? 'a removed repo'}` : `${agent(id)?.name ?? id} instructions`;
}

/** How tasks went while each wording was in use. */
export function versionStats(target: string) {
  const [kind, id] = split2(target);
  const vs = versions(target).reverse();
  // For the debugger, a culprit that you approved is what an accepted task is for the others.
  const [good, by] = target === 'role:debugger' ? ['culprit', 'debugger'] : ['accept', 'implement'];
  const done = all(`SELECT f.task_id, f.repo_id, f.agent_id, f.data, (SELECT MIN(started_at) FROM runs r WHERE r.task_id = f.task_id AND r.role = ?) AS t0 FROM feedback f WHERE f.kind = ?`, by, good)
    .filter((f) => f.t0 && (kind !== 'repo' || f.repo_id === Number(id)) && (kind !== 'agent' || f.agent_id === id));
  return vs.map((v, i) => {
    const mine = done.filter((f) => (i === 0 || f.t0 >= v.createdAt) && (i === vs.length - 1 || f.t0 < vs[i + 1].createdAt));
    return { ...v, tasks: mine.length, first: mine.filter((f) => !JSON.parse(f.data).sendBacks).length };
  }).reverse();
}

// ── history: who changed what ─────────────────────────────────────────
export const audit = (who: string, action: string, detail = '') => { run('INSERT INTO audit (who, action, detail, created_at) VALUES (?, ?, ?, ?)', who, action, redact(detail).slice(0, 500), now()); };
export const auditLog = () => all('SELECT id, who, action, detail, created_at AS createdAt FROM audit ORDER BY id DESC LIMIT 1000');

// ── repos ─────────────────────────────────────────────────────────────
const toRepo = (r: any): Repo => ({ id: r.id, name: r.name, path: r.path, isGit: !!r.is_git, baseBranch: r.base_branch, setupCmd: r.setup_cmd, runCmd: r.run_cmd, checks: JSON.parse(r.checks), notes: r.notes, copyFiles: JSON.parse(r.copy_files), runIn: r.run_in });
export const repos = () => all('SELECT * FROM repos ORDER BY name COLLATE NOCASE').map(toRepo);
export const repo = (id: number): Repo | undefined => { const r = get('SELECT * FROM repos WHERE id = ?', id); return r && toRepo(r); };

export function saveRepo(r: Omit<Repo, 'id'> & { id?: number }): Repo {
  const checks = JSON.stringify((r.checks ?? []).map((c) => c.trim()).filter(Boolean));
  const copy = JSON.stringify((r.copyFiles ?? []).map((c) => c.trim()).filter(Boolean));
  if ((r.copyFiles ?? []).some((c) => /^([a-zA-Z]:|[\\/])|(^|[\\/])\.\.([\\/]|$)/.test(c.trim()))) throw new UserError('Files to copy must be inside the repo.');
  const runIn = r.runIn === 'container' ? 'container' : 'computer';
  if (!r.name?.trim()) throw new UserError('Give the repo a name.');
  let id = r.id;
  if (id) {
    const before = repo(id)!;
    run('UPDATE repos SET name = ?, base_branch = ?, setup_cmd = ?, run_cmd = ?, checks = ?, copy_files = ?, run_in = ? WHERE id = ?', r.name.trim(), r.baseBranch ?? '', r.setupCmd ?? '', r.runCmd?.trim() ?? '', checks, copy, runIn, id);
    if ((r.notes ?? '') !== before.notes) setText(`repo:${id}`, r.notes ?? '', 'you');
  } else {
    if (get('SELECT 1 FROM repos WHERE path = ?', r.path)) throw new UserError('That folder is already registered.');
    id = run('INSERT INTO repos (name, path, is_git, base_branch, setup_cmd, run_cmd, checks, notes, copy_files, run_in, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      r.name.trim(), r.path, r.isGit ? 1 : 0, r.baseBranch ?? '', r.setupCmd ?? '', r.runCmd?.trim() ?? '', checks, r.notes ?? '', copy, runIn, now()).id;
  }
  changed();
  return repo(id!)!;
}
export function deleteRepo(id: number) {
  const open = get(`SELECT COUNT(*) AS n FROM tasks WHERE repo_id = ? AND status IN ('queued', 'working', 'review')`, id)!.n;
  if (open) throw new UserError(`${open} ${open === 1 ? 'task is' : 'tasks are'} still open for this repo. Finish or discard ${open === 1 ? 'it' : 'them'} first.`);
  tx(() => { run('DELETE FROM tasks WHERE repo_id = ?', id); run('DELETE FROM repos WHERE id = ?', id); });
  changed();
}

// ── tasks ─────────────────────────────────────────────────────────────
const j = (s: string | null) => (s ? JSON.parse(s) : null);
const toTask = (r: any): Task => ({
  id: r.id, kind: r.kind, debug: j(r.debug), title: r.title, body: r.body, repoId: r.repo_id, agentId: r.agent_id, model: r.model, priority: r.priority, status: r.status,
  workDir: r.work_dir, branch: r.branch, baseCommit: r.base_commit, mode: r.mode, next: j(r.next),
  createdAt: r.created_at, updatedAt: r.updated_at, queuedAt: r.queued_at,
  flow: r.flow, gate: r.gate, triage: j(r.triage), design: j(r.design), spec: r.spec, specOk: !!r.spec_ok, review: j(r.review), split: j(r.split), fixes: r.fixes,
  parentId: r.parent_id, source: j(r.source), multi: !!r.multi, prUrl: r.pr_url, merged: !!r.merged,
});
export const tasks = () => all('SELECT * FROM tasks ORDER BY id').map(toTask);
export const task = (id: number): Task | undefined => { const r = get('SELECT * FROM tasks WHERE id = ?', id); return r && toTask(r); };
export const deps = (id: number) => all('SELECT depends_on AS id FROM task_deps WHERE task_id = ? ORDER BY depends_on', id).map((r) => r.id as number);
export const needTask = (id: number) => { const t = task(id); if (!t) throw new UserError('That task does not exist any more.'); return t; };

export function createTask(t: { title: string; body?: string; repoId: number; agentId?: string | null; model?: string | null; priority?: number; flow?: Task['flow']; parentId?: number | null; source?: Task['source']; multi?: boolean; debug?: Debug }): number {
  if (!repo(t.repoId)) throw new UserError('Choose a repo for the task.');
  const id = run('INSERT INTO tasks (title, body, repo_id, agent_id, model, priority, flow, parent_id, source, multi, kind, debug, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    t.title.trim(), t.body?.trim() ?? '', t.repoId, t.agentId || null, t.model?.trim() || null, t.priority ?? 0,
    ['auto', 'full', 'quick'].includes(t.flow!) ? t.flow! : settings().defaultFlow, t.parentId ?? null, t.source ? JSON.stringify(t.source) : null, t.multi ? 1 : 0, t.debug ? 'debug' : 'build', t.debug ? JSON.stringify(t.debug) : null, now(), now()).id;
  if (!t.source && !t.parentId) feedback({ taskId: id, repoId: t.repoId, kind: 'task', text: [t.title, t.body].filter(Boolean).join('\n\n') });
  return id;
}

const COLS: Record<string, string> = { title: 'title', body: 'body', agentId: 'agent_id', model: 'model', priority: 'priority', status: 'status', workDir: 'work_dir', branch: 'branch', baseCommit: 'base_commit', mode: 'mode', queuedAt: 'queued_at', next: 'next', flow: 'flow', gate: 'gate', triage: 'triage', design: 'design', spec: 'spec', specOk: 'spec_ok', review: 'review', split: 'split', fixes: 'fixes', multi: 'multi', prUrl: 'pr_url', merged: 'merged', debug: 'debug' };
const JSON_COLS = new Set(['next', 'triage', 'design', 'review', 'split', 'debug']);
export function updateTask(id: number, patch: Partial<Task>) {
  const keys = Object.keys(patch).filter((k) => k in COLS);
  if (!keys.length) return;
  const vals = keys.map((k) => { const v = (patch as any)[k]; return v == null ? null : JSON_COLS.has(k) ? JSON.stringify(v) : typeof v === 'boolean' ? Number(v) : v; });
  run(`UPDATE tasks SET ${keys.map((k) => `${COLS[k]} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...vals, now(), id);
  changed(id);
}

export function setDeps(id: number, on: number[]) {
  const reach = (from: number, seen = new Set<number>()): Set<number> => { for (const d of deps(from)) if (!seen.has(d)) { seen.add(d); reach(d, seen); } return seen; };
  for (const d of on) if (d === id || reach(d).has(id)) throw new UserError(`Task ${d} already waits for task ${id}, so neither could start.`);
  tx(() => {
    run('DELETE FROM task_deps WHERE task_id = ?', id);
    for (const d of new Set(on)) if (task(d)) run('INSERT INTO task_deps (task_id, depends_on) VALUES (?, ?)', id, d);
  });
  changed(id);
}
export const blockers = (id: number) => deps(id).filter((d) => task(d)?.status !== 'accepted');
export const children = (id: number) => all('SELECT * FROM tasks WHERE parent_id = ? ORDER BY id', id).map(toTask);

/** A split task is finished when all its parts are. */
export function settleParent(id: number | null) {
  if (!id) return;
  const p = task(id);
  if (p?.status !== 'split') return;
  const kids = children(id);
  if (kids.every((k) => k.status === 'accepted' || k.status === 'discarded')) updateTask(id, { status: kids.some((k) => k.status === 'accepted') ? 'accepted' : 'discarded' });
}

export function enqueue(id: number, next?: NextRun) {
  const t = needTask(id);
  if (t.status === 'working') throw new UserError('This task is already running.');
  if (['accepted', 'discarded', 'split'].includes(t.status)) throw new UserError('This task is finished. Add a new one to continue the work.');
  updateTask(id, { status: 'queued' as TaskStatus, queuedAt: now(), next: next ?? t.next ?? { kind: 'start', text: '' } });
}

// ── runs and their events ─────────────────────────────────────────────
const toRun = (r: any): Run => ({
  id: r.id, taskId: r.task_id, role: r.role, versionId: r.version_id, n: r.n, kind: r.kind, agentId: r.agent_id, agent: JSON.parse(r.agent), model: r.model, sessionId: r.session_id, prompt: r.prompt,
  status: r.status, phase: r.phase, exitCode: r.exit_code, finalText: r.final_text, question: r.question, error: r.error, costUsd: r.cost_usd, sessionCostUsd: r.session_cost_usd,
  tokensIn: r.tokens_in, tokensOut: r.tokens_out, tree: r.tree, startedAt: r.started_at, endedAt: r.ended_at,
});
export const runById = (id: number): Run | undefined => { const r = get('SELECT * FROM runs WHERE id = ?', id); return r && toRun(r); };
export const runsOf = (taskId: number) => all('SELECT * FROM runs WHERE task_id = ? ORDER BY id', taskId).map(toRun);
export const lastRun = (taskId: number): Run | undefined => { const r = get('SELECT * FROM runs WHERE task_id = ? ORDER BY id DESC LIMIT 1', taskId); return r && toRun(r); };
export const lastOf = (taskId: number, role: RoleId): Run | undefined => { const r = get('SELECT * FROM runs WHERE task_id = ? AND role = ? ORDER BY id DESC LIMIT 1', taskId, role); return r && toRun(r); };
export const recentRuns = (limit = 200) => all('SELECT * FROM runs ORDER BY id DESC LIMIT ?', limit).map(toRun);
export const events = (runId: number) => all('SELECT id, ts, data FROM events WHERE run_id = ? ORDER BY id', runId).map((e) => ({ id: e.id, ts: e.ts, ...JSON.parse(e.data) }));
export const checksOf = (runId: number) => all('SELECT id, command, exit_code AS exitCode, output, ms FROM checks WHERE run_id = ? ORDER BY id', runId);

const RUN_COLS: Record<string, string> = { sessionId: 'session_id', model: 'model', status: 'status', phase: 'phase', exitCode: 'exit_code', finalText: 'final_text', question: 'question', error: 'error', costUsd: 'cost_usd', sessionCostUsd: 'session_cost_usd', tokensIn: 'tokens_in', tokensOut: 'tokens_out', tree: 'tree', endedAt: 'ended_at' };
export function updateRun(id: number, patch: Partial<Run>) {
  const keys = Object.keys(patch).filter((k) => k in RUN_COLS);
  if (keys.length) run(`UPDATE runs SET ${keys.map((k) => `${RUN_COLS[k]} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => (patch as any)[k] ?? null), id);
}

export function addEvent(runId: number, taskId: number, e: AgentEvent | { type: 'step'; text: string } | { type: 'approval'; approvalId: number }) {
  const clean = redactDeep(e);
  const ts = now();
  const { id } = run('INSERT INTO events (run_id, ts, data) VALUES (?, ?, ?)', runId, ts, JSON.stringify(clean));
  send('event', { taskId, runId, event: { id, ts, ...clean } });
}

// ── what today has used, and whether that is the limit ────────────────
export function today() {
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  const r = get('SELECT COALESCE(SUM(cost_usd), 0) AS cost, COUNT(*) AS runs, COALESCE(SUM(tokens_in + tokens_out), 0) AS tokens FROM runs WHERE started_at >= ?', day.getTime())!;
  const o = get('SELECT COALESCE(SUM(cost_usd), 0) AS cost, COALESCE(SUM(tokens), 0) AS tokens FROM jobs WHERE started_at >= ?', day.getTime())!;
  return { cost: r.cost + o.cost, runs: r.runs as number, tokens: r.tokens + o.tokens };
}
export function capReached(): string {
  const s = settings();
  if (!s.dailyCapUsd && !s.dailyCapTokens) return '';
  const t = today();
  if (s.dailyCapUsd && t.cost >= s.dailyCapUsd) return `Today's spending limit of $${s.dailyCapUsd} is reached.`;
  if (s.dailyCapTokens && t.tokens >= s.dailyCapTokens) return `Today's limit of ${s.dailyCapTokens.toLocaleString('en')} tokens is reached.`;
  return '';
}

// ── approvals ─────────────────────────────────────────────────────────
const toApproval = (r: any) => ({ id: r.id, runId: r.run_id, taskId: r.task_id, tool: r.tool, input: JSON.parse(r.input), status: r.status, answer: r.answer ? JSON.parse(r.answer) : null, createdAt: r.created_at, resolvedAt: r.resolved_at });
const A = 'SELECT a.*, r.task_id FROM approvals a JOIN runs r ON r.id = a.run_id';
export const pendingApprovals = () => all(`${A} WHERE a.status = 'pending' ORDER BY a.id`).map(toApproval);
export const approvalsOf = (taskId: number) => all(`${A} WHERE r.task_id = ? ORDER BY a.id`, taskId).map(toApproval);
export const approval = (id: number): ReturnType<typeof toApproval> | undefined => { const r = get(`${A} WHERE a.id = ?`, id); return r && toApproval(r); };

// ── feedback: the raw material for learning ───────────────────────────
export function feedback(f: { taskId?: number; runId?: number; repoId?: number; agentId?: string; kind: string; text?: string; tags?: string[]; data?: unknown }) {
  run('INSERT INTO feedback (task_id, run_id, repo_id, agent_id, kind, text, tags, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    f.taskId ?? null, f.runId ?? null, f.repoId ?? null, f.agentId ?? null, f.kind, redact(f.text ?? ''), JSON.stringify(f.tags ?? []), JSON.stringify(redactDeep(f.data ?? {})), now());
}
export const feedbackLog = (limit = 500, taskId?: number) =>
  all(`SELECT f.*, t.title AS task_title, r.name AS repo_name FROM feedback f LEFT JOIN tasks t ON t.id = f.task_id LEFT JOIN repos r ON r.id = f.repo_id ${taskId ? 'WHERE f.task_id = ' + Number(taskId) : ''} ORDER BY f.id DESC LIMIT ?`, limit)
    .map((f) => ({ id: f.id, taskId: f.task_id, taskTitle: f.task_title, repo: f.repo_name, runId: f.run_id, agentId: f.agent_id, kind: f.kind, text: f.text, tags: JSON.parse(f.tags), data: JSON.parse(f.data), createdAt: f.created_at }));

// ── first start, and recovery after a crash or reboot ─────────────────
export function boot() {
  if (!get('SELECT 1 FROM agents')) {
    for (const key of ['claude', 'codex', 'local']) {
      const p = presets.find((x) => x.key === key)!;
      run('INSERT INTO agents (id, name, kind, config, position, created_at) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM agents), ?)', key, p.name, p.kind, JSON.stringify(p.config), now());
    }
  }
  if (!get('SELECT 1 FROM scorers')) {
    const add = (name: string, rubric: string) => run('INSERT INTO scorers (name, rubric, created_at) VALUES (?, ?, ?)', name, rubric, now());
    add('Did what was asked', 'Does the change do everything the task and the plan asked for, and nothing else? 1 means complete with no extras. 0 means it missed the point.');
    add('Code quality', 'Would an experienced reviewer of this codebase accept this without comments? Look at clarity, fit with existing patterns, error handling and tests.');
  }
  run(`UPDATE approvals SET status = 'expired', resolved_at = ? WHERE status = 'pending'`, now());
  const cut = run(`UPDATE runs SET status = 'interrupted', phase = '', error = 'The factory was closed while this was running.', ended_at = ? WHERE status = 'running'`, now()).changes;
  run(`UPDATE tasks SET status = 'review', gate = NULL WHERE status = 'working'`);
  run(`UPDATE jobs SET status = 'failed', error = 'The factory was closed while this was running.', ended_at = ? WHERE status IN ('running', 'waiting')`, now());
  run(`UPDATE replays SET status = 'failed', reason = 'The factory was closed.' WHERE status IN ('running', 'waiting')`);
  // Work that was waiting stays in the queue, but nothing starts by itself after an unexpected stop.
  if (cut && get(`SELECT 1 FROM tasks WHERE status = 'queued'`)) saveSettings({ paused: true });
}

export function removeTask(id: number) {
  run('DELETE FROM tasks WHERE id = ?', id);
  changed();
}
