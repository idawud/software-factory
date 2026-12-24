// What you can decide about a task once an agent has worked on it. Every decision is also kept as feedback.
import { existsSync } from 'node:fs';
import { get } from './db.ts';
import { closeSpace, createFixes, twins } from './debug.ts';
import { addFiles, copyLinks } from './files.ts';
import { finishedTask, maybeLearn } from './jobs.ts';
import { capture } from './proc.ts';
import * as store from './store.ts';
import { UserError } from './store.ts';
import { stopTask, tick } from './runner.ts';
import * as ws from './workspace.ts';
import type { Gate, LineRole, Repo, SplitItem, Task } from './types.ts';

const busy = new Set<number>();
async function exclusive<T>(id: number, fn: () => Promise<T>): Promise<T> {
  if (busy.has(id)) throw new UserError('Still working on your last click.');
  busy.add(id);
  try { return await fn(); } finally { busy.delete(id); }
}

function inReview(id: number, gate?: Gate): { t: Task; r: Repo } {
  const t = store.needTask(id);
  if (t.status !== 'review' || (gate && t.gate !== gate)) throw new UserError('This task is not waiting for that decision.');
  return { t, r: store.repo(t.repoId)! };
}

/** Anything you changed by hand in the working copy after the agent stopped. The most precise feedback there is. */
async function myEdits(t: Task) {
  const run = store.lastOf(t.id, 'implement');
  if (!run?.tree || !t.workDir || !existsSync(t.workDir)) return;
  const tree = await ws.snapshot(t);
  if (tree === run.tree) return;
  const files = await ws.diffTrees(t.workDir, run.tree, tree);
  store.feedback({ taskId: t.id, runId: run.id, repoId: t.repoId, agentId: run.agentId, kind: 'my_edits', text: files.map((f) => f.path).join('\n'), data: { patch: files.map((f) => f.patch).join('').slice(0, 100_000) } });
  store.updateRun(run.id, { tree });
}

export const accept = (id: number, note: string) => exclusive(id, async () => {
  const { t, r } = inReview(id);
  if (t.gate !== 'final' && store.lastRun(id)?.role !== 'review') throw new UserError('There is no finished result to accept yet.');
  if (!t.workDir || !existsSync(t.workDir)) throw new UserError('There is no result to accept yet.');
  await myEdits(t);
  const run = store.lastOf(id, 'implement');
  const files = await ws.taskDiff(t);
  await ws.accept(t, r);
  await ws.cleanUp(t, r, false);
  const sendBacks = get(`SELECT COUNT(*) AS n FROM feedback WHERE task_id = ? AND kind = 'send_back'`, id)!.n;
  store.updateTask(id, { status: 'accepted', gate: null, workDir: null });
  store.feedback({ taskId: id, runId: run?.id, repoId: r.id, agentId: run?.agentId, kind: 'accept', text: note, data: { sendBacks, runs: store.runsOf(id).length, files: files.map(({ path, status, add, del }) => ({ path, status, add, del })), patch: files.map((f) => f.patch).join('').slice(0, 200_000) } });
  store.settleParent(t.parentId);
  finishedTask(id);
  tick();
});

export const sendBack = (id: number, o: { text: string; tags?: string[]; agentId?: string | null; files?: unknown }) => exclusive(id, async () => {
  const { t } = inReview(id);
  const run = store.lastRun(id);
  if (!o.text.trim() && t.gate) throw new UserError('Say what should change.');
  const roleId = t.gate === 'final' ? 'implement' : t.gate === 'split' ? 'foreman' : t.kind === 'debug' ? 'debugger' : t.gate ?? run?.role ?? 'implement';
  if (roleId === 'implement') await myEdits(t);
  addFiles(id, o.files);
  if (o.agentId !== undefined && o.agentId !== t.agentId) store.updateTask(id, { agentId: o.agentId, model: null });
  if (o.text.trim()) {
    const about = store.lastOf(id, roleId as LineRole) ?? run;
    store.feedback({ taskId: id, runId: about?.id, repoId: t.repoId, agentId: about?.agentId, kind: run?.question ? 'answer' : 'send_back', text: o.text, tags: o.tags, data: { question: run?.question || undefined, role: roleId, nextAgent: o.agentId || undefined } });
  }
  store.updateTask(id, { fixes: 0 });
  store.enqueue(id, { kind: 'followup', text: o.text.trim(), role: roleId as LineRole });
  maybeLearn();
  tick();
});

export const approveSpec = (id: number, text: string) => exclusive(id, async () => {
  const { t } = inReview(id, 'spec');
  const spec = text.trim();
  if (!spec) throw new UserError('The plan is empty.');
  if (spec !== t.spec.trim()) {
    const run = store.lastOf(id, 'spec');
    store.feedback({ taskId: id, runId: run?.id, repoId: t.repoId, agentId: run?.agentId, kind: 'spec_edit', text: spec, data: { before: t.spec, role: 'spec' } });
  }
  store.updateTask(id, { spec, specOk: true, fixes: 0 });
  store.enqueue(id, { kind: 'start', text: '', role: 'implement' });
  tick();
});

export const chooseDesign = (id: number, n: number, note: string) => exclusive(id, async () => {
  const { t } = inReview(id, 'design');
  if (!t.design?.options[n]) throw new UserError('Choose one of the designs.');
  const run = store.lastOf(id, 'design');
  store.updateTask(id, { design: { ...t.design, chosen: n, note: note.trim() }, fixes: 0 });
  store.feedback({ taskId: id, runId: run?.id, repoId: t.repoId, agentId: run?.agentId, kind: 'design', text: note, data: { chosen: t.design.options[n].name, options: t.design.options.map((o) => o.name), role: 'design' } });
  store.enqueue(id, { kind: 'start', text: '', role: t.triage?.needs_spec || t.flow === 'full' ? 'spec' : 'implement' });
  tick();
});

/** Turns a split into real tasks, one for each repo, in the right order. */
export const approveSplit = (id: number, items: SplitItem[]) => exclusive(id, async () => {
  const { t, r } = inReview(id, 'split');
  if (!items.length) throw new UserError('Keep at least one part.');
  for (const x of items) if (!store.repo(x.repoId) || !x.title?.trim()) throw new UserError('Each part needs a repo and a title.');
  const ids = items.map((x) => store.createTask({ title: x.title, body: x.details, repoId: x.repoId, agentId: t.agentId, model: t.model, priority: t.priority, flow: t.flow, parentId: id, source: t.source }));
  ids.forEach((x) => copyLinks(id, x));
  items.forEach((x, i) => store.setDeps(ids[i], x.after.filter((n) => n >= 0 && n < items.length && n !== i).map((n) => ids[n])));
  // Whatever waited for the whole now waits for all of its parts, through the parent.
  await ws.cleanUp(t, r, true);
  store.feedback({ taskId: id, repoId: t.repoId, kind: 'split', text: items.map((x) => `${store.repo(x.repoId)!.name}: ${x.title}`).join('\n'), data: { proposed: t.split, role: 'foreman' } });
  store.updateTask(id, { status: 'split', gate: null, split: { reason: t.split?.reason ?? '', items }, workDir: null, branch: null });
  ids.forEach((x) => store.enqueue(x));
  tick();
  return { ids };
});

export const discard = (id: number, o: { text: string; tags?: string[] }) => exclusive(id, async () => {
  const t = store.needTask(id);
  if (t.kind === 'debug') return closeDebug(t, o);
  if (t.status === 'working') throw new UserError('Stop the task first.');
  if (t.status === 'split') throw new UserError('Discard its parts instead.');
  if (t.status === 'queued') stopTask(id);
  const r = store.repo(t.repoId);
  const run = store.lastOf(id, 'implement') ?? store.lastRun(id);
  const files = await ws.taskDiff(t).catch(() => []);
  store.feedback({ taskId: id, runId: run?.id, repoId: t.repoId, agentId: run?.agentId, kind: 'discard', text: o.text, tags: o.tags, data: { patch: files.map((f) => f.patch).join('').slice(0, 200_000) } });
  await ws.cleanUp(t, r, true);
  store.updateTask(id, { status: 'discarded', gate: null, workDir: null, branch: null });
  store.settleParent(t.parentId);
  maybeLearn();
  tick();
});

async function closeDebug(t: Task, o: { text: string; tags?: string[] }) {
  if (t.status === 'working') throw new UserError('Stop the investigation first.');
  if (['accepted', 'discarded'].includes(t.status)) return;
  if (t.status === 'queued') stopTask(t.id);
  const run = store.lastOf(t.id, 'debugger');
  if (run) store.feedback({ taskId: t.id, runId: run.id, repoId: t.repoId, agentId: run.agentId, kind: 'discard', text: o.text, tags: o.tags, data: { role: 'debugger', culprit: t.debug?.report?.title } });
  await closeSpace(t);
  store.updateTask(t.id, { status: 'discarded', gate: null, workDir: null });
  maybeLearn();
  tick();
}

/** You agree with the culprit: the fix becomes a task, and the throwaway copy goes. */
export const approveCulprit = (id: number, o: { items: SplitItem[]; agentId: string | null; flow: Task['flow']; run: boolean }) => exclusive(id, async () => {
  const { t } = inReview(id, 'culprit');
  const report = t.debug?.report;
  if (!report?.found) throw new UserError('There is no culprit to approve yet.');
  if (!o.items.length) throw new UserError('Keep at least one fix.');
  const ids = createFixes(t, o);
  const run = store.lastOf(id, 'debugger');
  const sendBacks = get(`SELECT COUNT(*) AS n FROM feedback WHERE task_id = ? AND kind = 'send_back'`, id)!.n;
  store.feedback({ taskId: id, runId: run?.id, repoId: t.repoId, agentId: run?.agentId, kind: 'culprit', text: report.title, data: { role: 'debugger', culprit: report.culprit && { repoId: report.culprit.repoId, file: report.culprit.file, line: report.culprit.line }, sure: report.sure, sendBacks, fixes: ids } });
  await closeSpace(t);
  store.updateTask(id, { status: 'accepted', gate: null, workDir: null });
  // The same problem does not need a second answer. An agent that is still looking is left alone, so you can compare.
  for (const x of twins(t)) if (['backlog', 'queued', 'review'].includes(x.status)) {
    await closeSpace(x);
    store.updateTask(x.id, { status: 'discarded', gate: null, workDir: null });
  }
  if (o.run) ids.forEach((x) => store.enqueue(x));
  tick();
  return { ids };
});

export const remove = (id: number) => exclusive(id, async () => {
  const t = store.needTask(id);
  if (!['backlog', 'accepted', 'discarded'].includes(t.status)) throw new UserError('Finish or discard the task before deleting it.');
  store.removeTask(id);
});

function accepted(id: number) {
  const t = store.needTask(id);
  const r = store.repo(t.repoId)!;
  if (t.status !== 'accepted' || !t.branch || !r.isGit) throw new UserError('Only accepted work on a git branch can be merged.');
  return { t, r, branch: t.branch };
}

export const merge = (id: number) => exclusive(id, async () => {
  const { r, branch } = accepted(id);
  let into: string;
  try { into = await ws.mergeBranch(r, branch); } catch (e) { throw new UserError((e as Error).message); }
  store.updateTask(id, { merged: true });
  return { into };
});

/** Pushes the branch and opens a pull request with the GitHub command. Only ever runs when you press the button. */
export const pullRequest = (id: number) => exclusive(id, async () => {
  const { t, r, branch } = accepted(id);
  const where = await ws.githubRepo(r.path);
  if (!where) throw new UserError('This repo has no GitHub address as its "origin" remote.');
  try { await ws.git(r.path, ['push', '-u', 'origin', branch], 300_000); } catch (e) { throw new UserError(`The branch could not be pushed.\n\n${(e as Error).message}`); }
  const issue = t.source?.kind === 'github' ? t.source.ref.split('#')[1] : null;
  // An invisible character keeps names in the text from notifying people.
  const quiet = (s: string) => s.replace(/@(?=\w)/g, '@\u200b');
  const body = quiet([store.lastOf(id, 'implement')?.finalText.slice(0, 20_000) || t.body, issue ? `Closes #${issue}` : ''].filter(Boolean).join('\n\n'));
  const c = await capture('gh', ['pr', 'create', '--repo', where, '--head', branch, ...(r.baseBranch ? ['--base', r.baseBranch] : []), '--title', quiet(t.title), '--body-file', '-'], { cwd: r.path, timeoutMs: 120_000, input: body });
  if (c.missing) throw new UserError('The branch is pushed. To open the pull request from here, install the GitHub command "gh" and sign in to it.');
  if (c.code !== 0) throw new UserError(`The branch is pushed, but the pull request could not be opened.\n\n${c.err.trim()}`);
  const url = c.out.match(/https:\/\/\S+/)?.[0] ?? '';
  store.updateTask(id, { prUrl: url || null });
  return { url };
});
