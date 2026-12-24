// The queue, and the line each task moves along: triage, design, spec, implement, checks, review.
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { adapters } from './adapters/index.ts';
import { changed, send } from './bus.ts';
import { run as sql } from './db.ts';
import { drive, dropRunDir, halt, shell, withoutSecrets, type DriveResult, type Handle } from './drive.ts';
import { extractJson, list, str } from './json.ts';
import { stopJobs } from './jobs.ts';
import { mapsFor, skill, skillFolder } from './maps.ts';
import { followUp, foremanPrompt, handover, prompt } from './prompts.ts';
import { redact } from './redact.ts';
import { READ_ONLY } from './roles.ts';
import { secretEnv } from './secrets.ts';
import * as store from './store.ts';
import type { Agent, Finding, Gate, LineRole, NextRun, Repo, Review, RunStatus, Split, Task, Triage } from './types.ts';
import * as ws from './workspace.ts';

interface Live extends Handle { taskId: number; activeMs: number }
const live = new Map<number, Live>(); // by task id
export const liveByToken = (token: string) => [...live.values()].find((l) => l.token === token);
export const activeCount = () => live.size;

let closing = false;
class Halted extends Error {}

/** Starts queued tasks while there is room: highest priority first, then oldest. */
export function tick() {
  const s = store.settings();
  if (closing || s.paused || store.capReached()) return;
  const ready = store.tasks()
    .filter((t) => t.status === 'queued' && !live.has(t.id) && !store.blockers(t.id).length)
    .sort((a, b) => b.priority - a.priority || (a.queuedAt ?? 0) - (b.queuedAt ?? 0) || a.id - b.id);
  for (const t of ready) {
    if (live.size >= s.maxParallel) break;
    void work(t).catch((e) => console.error(e));
  }
}

export function findQuestion(text: string): string {
  const m = text.match(/^[\s*_>#-]*QUESTION:\**\s*([\s\S]+)$/m);
  return m ? m[1].trim() : '';
}

type Step = NextRun & { role: LineRole | 'foreman' };
/** Where the task goes after a step: on to the next one, or to you. */
type Then = Step | { gate: Gate };

/** Who does a step. The agent you chose for a task does the coding; other roles use their own agent if they have one. */
export function agentFor(t: Task, roleId: Step['role']): { agent: Agent | undefined; model: string | null } {
  const r = store.role(roleId);
  const fallback = store.settings().defaultAgentId;
  if (roleId === 'implement') {
    const agent = store.agent(t.agentId ?? r.agentId ?? fallback);
    return { agent, model: (t.model || (t.agentId ? null : r.model) || agent?.config.model)?.trim() || null };
  }
  const agent = store.agent(r.agentId ?? t.agentId ?? fallback);
  return { agent, model: (r.model || (r.agentId ? null : t.model) || agent?.config.model)?.trim() || null };
}

function firstStep(t: Task): Step {
  const n = t.next;
  if (n?.role) return n as Step;
  if (n?.kind === 'followup') return { ...n, role: (store.lastRun(t.id)?.role as Step['role']) ?? 'implement' };
  return { kind: 'start', text: '', role: t.multi ? 'foreman' : t.flow === 'quick' ? 'implement' : 'triage' };
}

async function work(task: Task) {
  const cfg = store.settings();
  const l: Live = { runId: 0, taskId: task.id, token: randomBytes(24).toString('hex'), child: null, box: null, halt: null, activeMs: 0 };
  live.set(task.id, l);
  store.updateTask(task.id, { status: 'working', next: null, gate: null });
  const clock = setInterval(() => {
    // Waiting for your answer does not use up the time limit.
    if (!store.pendingApprovals().some((a) => a.runId === l.runId)) l.activeMs += 1000;
    if (l.activeMs > cfg.timeLimitMinutes * 60_000) halt(l, 'failed', `Stopped at the ${cfg.timeLimitMinutes}-minute time limit.`);
  }, 1000);

  let step: Step | null = firstStep(task);
  let gate: Gate = null;
  try {
    while (step) {
      l.activeMs = 0;
      const then: Then | null = await stage(l, task.id, step);
      if (!then) break; // failed, stopped, or a question for you
      if ('gate' in then) { gate = then.gate; break; }
      if (store.capReached() || closing) {
        store.updateTask(task.id, { status: 'queued', queuedAt: store.now(), next: then });
        return;
      }
      step = then;
    }
    store.updateTask(task.id, { status: 'review', gate });
    const t = store.task(task.id)!;
    const run = store.lastRun(t.id);
    const body = run?.question ? 'Has a question for you' : gate === 'spec' ? 'The plan is ready to approve' : gate === 'design' ? 'Choose a design' : gate === 'split' ? 'The split is ready to approve'
      : run?.status === 'done' ? 'Ready for your review' : run?.status === 'stopped' ? 'Stopped' : 'Needs your help';
    send('notify', { taskId: t.id, title: t.title, body });
  } finally {
    clearInterval(clock);
    live.delete(task.id);
    tick();
  }
}

/** One role's turn. Returns what comes next, or null when the task has to wait for you. */
async function stage(l: Live, taskId: number, step: Step): Promise<Then | null> {
  let task = store.task(taskId)!;
  const repo = store.repo(task.repoId)!;
  const { agent, model } = agentFor(task, step.role);
  const prevAny = store.lastRun(taskId);
  const prev = store.lastOf(taskId, step.role);
  const shown: Agent = agent ?? { id: 'missing', name: 'Missing agent', kind: 'custom', config: {} };
  l.runId = sql('INSERT INTO runs (task_id, role, version_id, n, kind, agent_id, agent, model, prompt, status, phase, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    taskId, step.role, store.role(step.role).versionId, (prevAny?.n ?? 0) + 1, step.kind, shown.id, JSON.stringify(withoutSecrets(shown)), model, redact(step.text), 'running', 'Preparing', store.now()).id;
  changed(taskId);

  const log = (e: Parameters<typeof store.addEvent>[2]) => store.addEvent(l.runId, taskId, e);
  const phase = (p: string) => { store.updateRun(l.runId, { phase: p }); changed(taskId); };
  const halted = () => { if (l.halt) throw new Halted(); };
  let status: RunStatus = 'failed', error = '', then: Then | null = null;
  let scratch: { dir: string; done: () => Promise<void> } | null = null;

  try {
    if (!agent) throw new Error('The agent for this step no longer exists. Choose another one and run it again.');
    const adapter = adapters[agent.kind];
    const readOnly = READ_ONLY.has(step.role);

    // 1. Somewhere to work: a separate copy of the code, or for the foreman a copy of every repo.
    let cwd: string, fresh = false, containerDir: string | null = null, text: string;
    if (step.role === 'foreman') {
      phase('Reading your repos');
      const rs = store.repos();
      scratch = await ws.gather(`plan-${taskId}`, rs);
      cwd = scratch.dir;
      const places = rs.map((r) => ({ repo: r, folder: r.name.replace(/[^\w.-]+/g, '-') }));
      for (const m of new Set(rs.flatMap((r) => mapsFor(r.id)).map((m) => m))) ws.writeNote(cwd, `skills/${skillFolder(m)}/SKILL.md`, skill(m));
      text = foremanPrompt(task, places) + (step.kind === 'followup' ? `\n\n# What I want now\n${prev?.finalText ? `Your last answer was:\n${prev.finalText.slice(0, 6000)}\n\n` : ''}${step.text}` : '');
    } else {
      fresh = !task.workDir || !existsSync(task.workDir);
      if (fresh) {
        const branches = store.deps(taskId).map((d) => store.task(d)!).filter((d) => d.repoId === task.repoId && d.branch).map((d) => d.branch!);
        const p = await ws.prepare(task, repo, branches);
        store.updateTask(taskId, { workDir: p.workDir, branch: p.branch, baseCommit: p.baseCommit, mode: p.mode });
        task = store.task(taskId)!;
        log({ type: 'step', text: p.branch ? `Made a separate working copy on branch ${p.branch}` : 'Made a separate copy of the folder' });
        for (const n of p.notes) log({ type: 'note', level: 'info', text: n });
        halted();
      }
      cwd = await ws.agentCwd(task, repo);
      containerDir = repo.runIn === 'container' ? task.workDir! : null;
      if (fresh && repo.setupCmd.trim()) {
        phase('Setting up');
        log({ type: 'step', text: `Running setup: ${repo.setupCmd}` });
        const clean = await ws.snapshot(task);
        const r = await shell(l, repo.setupCmd, cwd, secretEnv(repo.id, 'commands'), containerDir);
        halted();
        if (r.code !== 0) throw new Error(`The setup command failed (${repo.setupCmd}).\n\n${r.out.slice(-3000)}`);
        const made = await ws.lendNew(task, clean);
        if (made.length) log({ type: 'note', level: 'info', text: `Setup made ${made.slice(0, 5).join(', ')}${made.length > 5 ? ` and ${made.length - 5} more` : ''}. ${made.length === 1 ? 'It is' : 'They are'} left out of the result.` });
      }
      for (const m of mapsFor(repo.id)) ws.writeNote(cwd, `skills/${skillFolder(m)}/SKILL.md`, skill(m));
      if (task.design?.chosen != null) ws.writeNote(cwd, 'design/chosen.html', task.design.options[task.design.chosen].html);
      if (step.role === 'review') ws.writeNote(cwd, 'change.diff', (await ws.taskDiff(task)).map((f) => f.patch).join(''));
      text = '';
    }

    // 2. The agent
    phase('Agent working');
    const canContinue = step.kind === 'followup' && !fresh && !scratch && !!prev?.sessionId && prev.agentId === agent.id && adapter.canResume(agent)
      // A command that can only continue its latest session must not pick up the session of another role.
      && (agent.kind !== 'custom' || prevAny?.id === prev.id || !!agent.config.resumeArgs?.some((a) => a.includes('{session}')));
    const resume = canContinue ? prev!.sessionId : null;
    if (step.role !== 'foreman') text = resume ? followUp(step.role, step.text) : step.kind === 'followup' && prev ? handover(step.role, task, repo, prev, step.text) : prompt(step.role, task, repo);
    if (step.kind === 'followup' && prev && prev.agentId !== agent.id) log({ type: 'step', text: `Handed over from ${prev.agent.name} to ${agent.name}` });
    const before = step.role === 'implement' || scratch ? null : await ws.snapshot(task);
    const base = { agent, cwd, log, readOnly, secrets: secretEnv(repo.id, 'agent'), containerDir };
    let out = await drive(l, { ...base, model, prompt: text, resume }, resume ? prev?.sessionCostUsd ?? 0 : 0);
    halted();
    if (!out.ok && resume && /no conversation found|session .*not found|no rollout found|not found.*session/i.test(out.why) && step.role !== 'foreman') {
      log({ type: 'note', level: 'info', text: 'The earlier session is gone, so the agent starts again with a handover note.' });
      out = await drive(l, { ...base, model, prompt: handover(step.role, task, repo, prev!, step.text), resume: null });
      halted();
    }
    const total = { in: out.usage.tokensIn, out: out.usage.tokensOut, cost: out.usage.costUsd };
    const save = (o: DriveResult) => store.updateRun(l.runId, { exitCode: o.code, sessionId: o.sessionId, model: o.model ?? model, finalText: redact(o.finalText), question: '', costUsd: total.cost, sessionCostUsd: o.usage.sessionCostUsd, tokensIn: total.in, tokensOut: total.out });
    save(out);
    if (!out.ok) throw new Error(out.why);

    if (before && (await ws.restore(task, before)))
      log({ type: 'note', level: 'warn', text: 'This role may not change the code, so its changes were undone.' });

    // 3. Roles that decide something answer in JSON. One more try if it cannot be read.
    let data: any = null;
    if (step.role === 'triage' || step.role === 'review' || step.role === 'foreman') {
      data = extractJson(out.finalText);
      if (!data && adapter.canResume(agent) && out.sessionId) {
        log({ type: 'note', level: 'info', text: 'The answer was not in the expected form, so the agent is asked to repeat it.' });
        const again = await drive(l, { ...base, model, prompt: followUp(step.role, 'Your last reply did not end with the JSON block, so it could not be read. Send it again.'), resume: out.sessionId }, out.usage.sessionCostUsd ?? 0);
        halted();
        total.in += again.usage.tokensIn; total.out += again.usage.tokensOut;
        if (again.usage.costUsd !== null) total.cost = (total.cost ?? 0) + again.usage.costUsd;
        if (again.ok) { out = { ...again, finalText: out.finalText }; data = extractJson(again.finalText); save(out); }
      }
    }

    // 4. What it means for the task
    const question = step.role === 'triage' ? (data && data.clear === false ? str(data.question) : '') : step.role === 'review' || step.role === 'foreman' ? '' : findQuestion(out.finalText);
    if (question) store.updateRun(l.runId, { question: redact(question) });
    else if (step.role === 'implement') then = await checked(l, task, repo, step, cwd, containerDir, phase, log, halted);
    else then = await decide(task, repo, step, out.finalText, data, cwd, log);
    status = 'done';
  } catch (e) {
    if (l.halt) { status = l.halt.status; error = l.halt.reason; } else { status = 'failed'; error = (e as Error).message; }
    then = null;
    log({ type: 'note', level: 'error', text: error });
  } finally {
    sql(`UPDATE approvals SET status = 'expired', resolved_at = ? WHERE run_id = ? AND status = 'pending'`, store.now(), l.runId);
    store.updateRun(l.runId, { status, phase: '', error: redact(error), endedAt: store.now() });
    dropRunDir(l.runId);
    await scratch?.done().catch(() => {});
    changed(taskId);
  }
  return then;
}

/** After coding: the app's own checks, then another agent's review if the task calls for one. */
async function checked(l: Live, task: Task, repo: Repo, _step: Step, cwd: string, containerDir: string | null, phase: (p: string) => void, log: (e: any) => void, halted: () => void): Promise<Then> {
  const tree = await ws.snapshot(task);
  store.updateRun(l.runId, { tree });
  const { maxFixes } = store.settings();
  const failed: { c: string; out: string }[] = [];
  if (await ws.hasPatch(task)) {
    for (const c of repo.checks) {
      phase(`Checking: ${c}`);
      log({ type: 'step', text: `Running check: ${c}` });
      const t0 = Date.now();
      const r = await shell(l, c, cwd, secretEnv(repo.id, 'commands'), containerDir);
      halted();
      sql('INSERT INTO checks (run_id, command, exit_code, output, ms) VALUES (?, ?, ?, ?, ?)', l.runId, c, r.code, redact(r.out.slice(-20_000)), Date.now() - t0);
      log({ type: 'step', text: r.code === 0 ? `Passed: ${c}` : `Failed: ${c}` });
      if (r.code !== 0) failed.push({ c, out: redact(r.out) });
    }
    // A check may leave files behind, such as a coverage report. They are not part of the work.
    await ws.restore(task, tree);
  }
  if (failed.length) {
    if (task.fixes < maxFixes) {
      store.updateTask(task.id, { fixes: task.fixes + 1 });
      return { kind: 'followup', role: 'implement', text: failedChecks(failed.map((f) => ({ command: f.c, output: f.out }))) };
    }
    if (maxFixes) log({ type: 'note', level: 'warn', text: `Still failing after ${maxFixes} automatic ${maxFixes === 1 ? 'fix' : 'fixes'}, so it is over to you.` });
    return { gate: 'final' };
  }
  const wants = task.flow === 'full' || (task.flow === 'auto' && task.triage?.size !== 'small');
  if (wants && (await ws.hasPatch(task))) return { kind: 'start', role: 'review', text: '' };
  return { gate: 'final' };
}

export const failedChecks = (f: { command: string; output: string }[]) =>
  `These checks failed. Fix the cause, not the check.\n\n${f.map((c) => `$ ${c.command}\n${c.output.slice(-4000)}`).join('\n\n')}`;

async function decide(task: Task, repo: Repo, step: Step, text: string, data: any, cwd: string, log: (e: any) => void): Promise<Then> {
  const go = (role: Step['role']): Step => ({ kind: 'start', role, text: '' });
  switch (step.role) {
    case 'triage': {
      const others = store.repos().filter((r) => r.id !== repo.id);
      const tr: Triage = {
        clear: true, size: ['small', 'medium', 'large'].includes(data?.size) ? data.size : 'medium', needs_spec: data?.needs_spec === true, needs_design: data?.needs_design === true,
        other_repos: list(data?.other_repos).map((n) => others.find((r) => r.name.toLowerCase() === str(n).toLowerCase())?.name).filter((n): n is string => !!n),
        duplicate_of: Number.isInteger(data?.duplicate_of) && data.duplicate_of !== task.id && store.task(data.duplicate_of)?.repoId === task.repoId ? data.duplicate_of : null, reason: str(data?.reason, 1000),
      };
      if (!data) log({ type: 'note', level: 'warn', text: 'The triage answer could not be read, so the task carries on as medium-sized.' });
      store.updateTask(task.id, { triage: tr });
      if (tr.other_repos.length && !task.parentId) return go('foreman');
      if (tr.needs_design) return go('design');
      return tr.needs_spec || task.flow === 'full' ? go('spec') : go('implement');
    }
    case 'foreman': {
      const rs = store.repos();
      const raw = list(data?.tasks);
      const items = raw.map((x) => ({ repoId: rs.find((r) => r.name.toLowerCase() === str(x.repo).toLowerCase())?.id ?? 0, title: str(x.title, 200), details: str(x.details), after: list(x.after).filter((n) => Number.isInteger(n)) }));
      if (!items.length || items.some((x) => !x.repoId || !x.title)) throw new Error('The foreman did not return a split that matches your repos. Try again, or say which repos to use.');
      items.forEach((x, i) => { x.after = x.after.filter((n) => n >= 0 && n < i); });
      if (items.length === 1) {
        store.updateTask(task.id, { multi: false, body: [task.body, items[0].details].filter(Boolean).join('\n\n') });
        sql('UPDATE tasks SET repo_id = ? WHERE id = ?', items[0].repoId, task.id);
        if (items[0].repoId !== task.repoId && task.workDir) { await ws.cleanUp(task, repo, true); store.updateTask(task.id, { workDir: null, branch: null }); }
        return go(task.triage || task.flow === 'quick' ? 'implement' : 'triage');
      }
      const split: Split = { reason: str(data.reason, 2000), items };
      store.updateTask(task.id, { split });
      return { gate: 'split' };
    }
    case 'design': {
      const options = ws.readDesigns(cwd).filter((o) => o.name !== 'chosen');
      if (!options.length) throw new Error('The design role finished without writing any mock-ups. Try again, or choose another agent for it.');
      store.updateTask(task.id, { design: { options, chosen: null } });
      return { gate: 'design' };
    }
    case 'spec': {
      const spec = text.trim();
      if (!spec) throw new Error('The spec role sent back an empty plan.');
      store.updateTask(task.id, { spec });
      const { approveSpec } = store.settings();
      return approveSpec === 'always' || (approveSpec === 'large' && task.triage?.size !== 'small' && task.triage?.size !== 'medium') ? { gate: 'spec' } : go('implement');
    }
    case 'review': {
      if (!data) {
        log({ type: 'note', level: 'warn', text: 'The review could not be read, so look at this change yourself with extra care.' });
        store.updateTask(task.id, { review: null });
        return { gate: 'final' };
      }
      const findings: Finding[] = list(data.findings).map((f) => ({ severity: (['must', 'should', 'nit'].includes(f.severity) ? f.severity : 'should') as Finding['severity'], file: str(f.file, 300) || undefined, line: Number.isInteger(f.line) ? f.line : undefined, text: str(f.text, 2000) })).filter((f) => f.text);
      const review: Review = { verdict: data.verdict === 'changes' ? 'changes' : 'approve', summary: str(data.summary, 2000), findings };
      store.updateTask(task.id, { review });
      const must = findings.filter((f) => f.severity === 'must');
      if (must.length && task.fixes < store.settings().maxFixes) {
        store.updateTask(task.id, { fixes: task.fixes + 1 });
        return { kind: 'followup', role: 'implement', text: findingsText(must) };
      }
      return { gate: 'final' };
    }
    default: return { gate: 'final' };
  }
}

export const findingsText = (f: Finding[]) => `A reviewer found problems. Fix each one, or explain in your summary why it is not a problem.\n\n${f.map((x) => `- ${x.file ? `${x.file}${x.line ? `:${x.line}` : ''}: ` : ''}${x.text}`).join('\n')}`;

export function stopTask(id: number) {
  const l = live.get(id);
  if (l) return halt(l, 'stopped', 'You stopped this run.');
  const t = store.needTask(id);
  if (t.status === 'queued') store.updateTask(id, { status: store.lastRun(id) ? 'review' : 'backlog' });
}

export function stopAll() {
  store.saveSettings({ paused: true });
  for (const l of live.values()) halt(l, 'stopped', 'You stopped everything.');
  stopJobs('You stopped everything.');
}

export async function shutdown() {
  closing = true;
  for (const l of live.values()) halt(l, 'interrupted', 'The factory was closed while this was running.');
  stopJobs('The factory was closed.');
  for (let i = 0; i < 50 && live.size; i++) await new Promise((r) => setTimeout(r, 100));
}
