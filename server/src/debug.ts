// Investigations: an agent looks for the cause of a problem in one repo, or across the parts of a system map.
// It works in a throwaway copy, so it can run things and add logging. Nothing changes until you approve a fix.
import { appList, appOutput } from './apps.ts';
import { drive } from './drive.ts';
import { copyLinks, filesText, forAgent } from './files.ts';
import { list, str } from './json.ts';
import { linkText } from './graph.ts';
import { map, mapsFor, maps, neighbours, skill, skillFolder, type SystemMap } from './maps.ts';
import { roleHeader, section } from './prompts.ts';
import { redact } from './redact.ts';
import { FORMAT } from './roles.ts';
import * as store from './store.ts';
import { UserError } from './store.ts';
import type { Clue, Debug, Place, Repo, Report, Run, SplitItem, Task } from './types.ts';
import * as ws from './workspace.ts';

export type Log = Parameters<typeof drive>[1]['log'];

/** The map of an investigation, or null when it is about one repo or the map was deleted. */
export const mapOf = (d: Debug): SystemMap | null => (d.mapId ? maps().find((m) => m.id === d.mapId) ?? null : null);
const partsOf = (d: Debug) => { const g = mapOf(d)?.graph; return g ? g.nodes.filter((n) => !d.partIds.length || d.partIds.includes(n.id)) : []; };

/** The repos an investigation looks in. */
export function reposOf(t: Task): Repo[] {
  const d = t.debug!;
  const ids = d.mapId ? [...new Set(partsOf(d).map((n) => n.repoId))] : [t.repoId];
  return ids.map((id) => (id ? store.repo(id) : undefined)).filter((r): r is Repo => !!r);
}

export function startDebug(b: any): number[] {
  const title = str(b.title, 300);
  if (!title) throw new UserError('Say in a few words what goes wrong.');
  const mapId = Number(b.mapId) || null;
  let repoId = Number(b.repoId) || 0, partIds: string[] = [], startId: string | null = null;
  if (mapId) {
    const g = map(mapId).graph;
    const linked = g.nodes.filter((n) => n.repoId && store.repo(n.repoId));
    if (!linked.length) throw new UserError('No part of this map is linked to a repo yet. Select a part on the map and choose its repo first.');
    const asked = list(b.partIds).map(String);
    partIds = linked.filter((n) => !asked.length || asked.includes(n.id)).map((n) => n.id);
    if (!partIds.length) throw new UserError('Choose at least one part to look in.');
    startId = g.nodes.some((n) => n.id === b.startId) ? b.startId : null;
    repoId = linked.find((n) => n.id === startId && partIds.includes(n.id))?.repoId ?? linked.find((n) => partIds.includes(n.id))!.repoId!;
  }
  if (!store.repo(repoId)) throw new UserError('Choose a repo or a system map.');
  const agents: (string | null)[] = [...new Set(list(b.agentIds).map(String))].filter((id) => store.agent(id));
  if (!agents.length) agents.push(null);
  const make = (agentId: string | null) => store.createTask({
    title, body: str(b.body, 200_000), repoId, agentId, model: agents.length === 1 ? str(b.model, 200) : null, flow: 'quick',
    debug: { mapId, partIds, startId, uncommitted: b.uncommitted === true, group: null, places: [], report: null },
  });
  const ids = agents.map(make);
  if (ids.length > 1) for (const id of ids) store.updateTask(id, { debug: { ...store.task(id)!.debug!, group: ids[0] } });
  return ids;
}

/** Other agents looking into the same problem. */
export const twins = (t: Task) => (t.debug?.group ? store.tasks().filter((x) => x.id !== t.id && x.debug?.group === t.debug!.group) : []);

/** Makes the throwaway copy: of the repo, or of every repo the chosen parts are in. */
export async function openSpace(t: Task, log: (e: any) => void): Promise<Task> {
  const d = t.debug!;
  const rs = reposOf(t);
  if (!rs.length) throw new Error('The repos of this investigation are not registered any more.');
  if (d.uncommitted) log({ type: 'step', text: 'Including changes that are not committed' });
  let places: Place[];
  if (d.mapId) {
    const s = await ws.gather(`debug-${t.id}`, rs, { uncommitted: d.uncommitted });
    places = s.places;
    store.updateTask(t.id, { workDir: s.dir, mode: 'system', baseCommit: null });
    log({ type: 'step', text: `Made a throwaway copy of ${rs.map((r) => r.name).join(', ')}` });
  } else {
    const r = rs[0];
    const now = r.isGit && d.uncommitted ? await ws.asItIs(r) : null;
    const p = await ws.prepare(t, r, [], { at: now?.at ?? (r.baseBranch || 'HEAD'), label: `debug-${t.id}`, loose: now?.loose });
    places = [{ repoId: r.id, folder: '', commit: r.isGit ? p.baseCommit : null }];
    store.updateTask(t.id, { workDir: p.workDir, mode: p.mode, baseCommit: p.baseCommit });
    log({ type: 'step', text: 'Made a throwaway copy of the code' });
    for (const n of p.notes) log({ type: 'note', level: 'info', text: n });
  }
  store.updateTask(t.id, { debug: { ...d, places } });
  return store.task(t.id)!;
}

export async function closeSpace(t: Task) {
  if (!t.workDir) return;
  if (t.mode === 'system') await ws.ungather(t.workDir, store.repos());
  else await ws.cleanUp({ ...t, branch: null }, store.repo(t.repoId), false);
}

/** Notes next to the code: the maps as skills, and what the apps you started from here have printed. */
export function writeNotes(t: Task, cwd: string): string[] {
  const own = mapOf(t.debug!);
  for (const m of own ? [own] : mapsFor(t.repoId)) ws.writeNote(cwd, `skills/${skillFolder(m)}/SKILL.md`, skill(m));
  const logs: string[] = [];
  const started = new Set(appList().map((a) => a.repoId));
  for (const r of reposOf(t)) {
    if (!started.has(r.id) || !appOutput(r.id).trim()) continue;
    const f = `logs/${ws.folderOf(r)}.log`;
    ws.writeNote(cwd, f, appOutput(r.id));
    logs.push(f);
  }
  return logs;
}

export function debugPrompt(t: Task, logs: string[]): string {
  const d = t.debug!, m = mapOf(d), rs = reposOf(t);
  const lines: string[] = [];
  if (m) {
    const at = new Map(m.graph.nodes.map((n) => [n.id, n]));
    const start = d.startId ? at.get(d.startId) : null;
    lines.push(`The system is ${m.name}. ${m.about}`.trim(), `Read .factory/skills/${skillFolder(m)}/SKILL.md first. It says what each part does, who calls whom and how to start them.`);
    if (start) {
      const near = m.graph.links.filter((l) => l.from === start.id || l.to === start.id).map((l) => `- ${linkText(l, (id) => at.get(id)!.name, '')}`);
      lines.push(`The problem shows up in ${start.name}. Start there and follow the links.${near.length ? `\n${near.join('\n')}` : ''}`);
    }
    lines.push(`This folder holds a copy of these repos:\n${d.places.map((p) => {
      const r = rs.find((x) => x.id === p.repoId);
      const parts = m.graph.nodes.filter((n) => n.repoId === p.repoId && d.partIds.includes(n.id)).map((n) => n.name + (n.path ? ` (${n.path})` : ''));
      return r ? `- ${r.name}, in ./${p.folder}. Parts: ${parts.join(', ')}.${r.runCmd ? ` To start it: ${r.runCmd}` : ''}` : '';
    }).filter(Boolean).join('\n')}`);
    const notes = rs.filter((r) => r.notes.trim()).map((r) => `About ${r.name}:\n${r.notes.trim()}`);
    lines.push(...notes);
  } else {
    const r = rs[0];
    if (r?.notes.trim()) lines.push(r.notes.trim());
    if (r?.runCmd) lines.push(`To start it: ${r.runCmd}`);
    if (r?.checks.length) lines.push(`Its checks:\n${r.checks.map((c) => `- ${c}`).join('\n')}`);
    const near = r ? neighbours(r.id) : [];
    if (near.length) lines.push(`It is part of a larger system. The other parts are not in this folder:\n${near.join('\n')}`);
  }
  if (d.uncommitted && d.places.some((p) => p.commit)) lines.push('My changes that are not committed are included. Where the newest commit in a copy starts with "WIP on", "git diff HEAD^1 HEAD" shows them. Look at these first, because they are the newest code.');
  return [
    roleHeader('debugger'),
    section('Problem', `${t.title}\n\n${forAgent(t.id, t.body)}`),
    section('Attached files', filesText(t.id)),
    section('Recent output', logs.length ? `What my running apps printed last is in:\n${logs.map((f) => `- .factory/${f}`).join('\n')}` : ''),
    section('Where to look', lines.join('\n\n')),
    section('Rules', `You are in a throwaway copy that was made for this investigation.
- You may run things, add logging and write a test here to learn more. Nothing you change is kept, so describe the fix instead of making it.
- Do not push, and do not change files outside this folder.
- Do not change shared data or call real outside services. Use local ones or a stand-in.
- Stop every program you started before you finish.
- If you cannot go on without something from me, stop and end your reply with one line that starts with "QUESTION:".

${FORMAT.debugger}`),
  ].filter(Boolean).join('\n\n');
}

/** For another agent, or one that cannot continue its session. */
export function debugHandover(t: Task, logs: string[], prev: Run | undefined, text: string): string {
  const said = store.feedbackLog(50, t.id).filter((f) => ['send_back', 'answer'].includes(f.kind) && f.text && f.text !== text).reverse().map((f) => `- ${forAgent(t.id, f.text)}`);
  return [
    debugPrompt(t, logs),
    section('Where things stand', [
      'This has been looked into before. The copy may still hold logging or tests from that.',
      prev?.finalText ? `The last message was:\n${prev.finalText.slice(0, 12_000)}` : '',
      said.length ? `Earlier remarks from me:\n${said.join('\n')}` : '',
    ].filter(Boolean).join('\n\n')),
    section('What I want now', forAgent(t.id, text) || 'Carry on with the investigation.'),
  ].filter(Boolean).join('\n\n');
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const same = (a: string, b: string) => !!plain(a) && plain(a) === plain(b);

/** Turns the agent's answer into a report, and looks up every place it names in the original code. */
export async function readReport(t: Task, data: any, raw: string): Promise<Report> {
  const d = t.debug!, m = mapOf(d), rs = reposOf(t);
  if (!data) return { found: false, sure: 'low', title: '', cause: raw.trim().slice(0, 8000), culprit: null, evidence: [], trail: [], reproduced: '', ruledOut: [], next: 'The answer was not in the form the app reads, so this is what the agent wrote. Ask it to look again, or use another agent.', fixes: [] };
  const only = rs.length === 1 ? rs[0] : undefined;
  const repoBy = (name: unknown) => rs.find((r) => r.name.toLowerCase() === str(name).toLowerCase()) ?? rs.find((r) => same(r.name, str(name)));
  const partBy = (name: unknown) => (str(name) && m ? m.graph.nodes.find((n) => same(n.name, str(name))) : undefined);

  /** Agents write paths in different ways: absolute, from the shared folder, or from the repo. */
  const locate = (repoName: unknown, file: unknown): { repo: Repo | undefined; path: string } => {
    let p = str(file, 500).replaceAll('\\', '/').replace(/^file:\/\//, '');
    const dir = (t.workDir ?? '').replaceAll('\\', '/');
    if (dir && p.toLowerCase().startsWith(dir.toLowerCase() + '/')) p = p.slice(dir.length + 1);
    p = p.replace(/^(\.\/)+/, '');
    let repo = repoBy(repoName) ?? only;
    for (const x of [...d.places].sort((a, b) => b.folder.length - a.folder.length)) if (x.folder && p.toLowerCase().startsWith(x.folder.toLowerCase() + '/')) { repo = rs.find((r) => r.id === x.repoId) ?? repo; p = p.slice(x.folder.length + 1); break; }
    if (/^([a-zA-Z]:|\/)|(^|\/)\.\.(\/|$)/.test(p)) p = '';
    return { repo, path: p };
  };
  const clue = async (c: any): Promise<Clue> => {
    const { repo, path } = locate(c?.repo, c?.file);
    let line = Number.isInteger(c?.line) && c.line > 0 ? c.line : null;
    let file = path;
    const tail = file.match(/^(.*?):(\d+)(?:[:-]\d+)*$/); // "total.ts:12" with the line inside the path
    if (tail) { file = tail[1]; line ??= Number(tail[2]); }
    const code = repo && file ? await ws.linesAt(repo, d.places.find((p) => p.repoId === repo.id)?.commit ?? null, file, line) : null;
    return { repoId: repo?.id ?? null, file, line, text: redact(str(c?.text, 2000)), code: code && { from: code.from, lines: code.lines.map(redact) }, missing: !!file && !code };
  };

  const evidence: Clue[] = [];
  for (const e of list(data.evidence).slice(0, 12)) { const c = await clue(typeof e === 'string' ? { text: e } : e); if (c.text || c.file) evidence.push(c); }
  const c0 = data.culprit && typeof data.culprit === 'object' ? await clue(data.culprit) : null;
  const part = partBy(data.culprit?.part) ?? (c0?.repoId ? m?.graph.nodes.filter((n) => n.repoId === c0.repoId && (!n.path || c0.file.startsWith(n.path.replaceAll('\\', '/').replace(/^\.\/|\/+$/g, '') + '/'))).sort((a, b) => b.path.length - a.path.length)[0] : undefined);
  const culprit = c0 && (c0.file || part) ? { ...c0, partId: part?.id ?? null } : null;
  const trail = [...new Set(list(data.trail).map((n) => partBy(n)?.id).filter((x): x is string => !!x))];
  if (culprit?.partId && trail.length && trail.at(-1) !== culprit.partId) trail.push(...(trail.includes(culprit.partId) ? [] : [culprit.partId]));
  const found = data.found !== false && !!(culprit || str(data.cause)) && !!(str(data.title) || str(data.cause));
  const cause = redact(str(data.cause, 8000)), title = redact(str(data.title, 300));
  const fallback = culprit?.repoId ?? only?.id ?? 0;
  const fixes: SplitItem[] = list(data.fixes).slice(0, 10).map((f) => ({ repoId: repoBy(f?.repo)?.id ?? fallback, title: redact(str(f?.title, 200)), details: redact(str(f?.details)), after: list(f?.after).filter((n) => Number.isInteger(n)) })).filter((f) => f.title);
  fixes.forEach((f, i) => { f.after = f.after.filter((n) => n >= 0 && n < i); });
  if (found && !fixes.length) fixes.push({ repoId: fallback, title: `Fix: ${title || t.title}`.slice(0, 200), details: cause, after: [] });
  return {
    found, sure: ['high', 'medium', 'low'].includes(data.sure) ? data.sure : 'low', title: title || (found ? 'Cause found' : ''), cause, culprit, evidence, trail,
    reproduced: redact(str(data.reproduced, 3000)), ruledOut: list(data.ruled_out).map((x) => redact(str(x, 500))).filter(Boolean).slice(0, 20), next: redact(str(data.next, 3000)), fixes: found ? fixes : [],
  };
}

const place = (c: Clue, many: boolean) => `${many && c.repoId ? `${store.repo(c.repoId)?.name}: ` : ''}\`${c.file}${c.line ? `:${c.line}` : ''}\``;

/** What a fix task is told, so that its agent does not have to find the cause again. */
export function fixBody(t: Task, item: SplitItem): string {
  const r = t.debug!.report!;
  const many = reposOf(t).length > 1;
  const by = store.lastOf(t.id, 'debugger')?.agent.name ?? 'an agent';
  return [
    item.details.trim(),
    '## What causes it',
    r.cause && r.cause !== item.details.trim() ? r.cause : r.title,
    r.culprit?.file ? `**Where:** ${place(r.culprit, many)}` : '',
    r.evidence.length ? `**Evidence**\n${r.evidence.map((e) => `- ${e.file ? `${place(e, many)} ` : ''}${e.text.replace(/\s*\n\s*/g, ' ')}`).join('\n')}` : '',
    r.reproduced ? `**How to see it happen**\n${r.reproduced}` : '',
    `Found by ${by} while looking into #${t.id}: ${t.title}. Check that the cause is right before you change anything.`,
  ].filter(Boolean).join('\n\n');
}

/** Turns an approved culprit into tasks, one for each repo that has to change. */
export function createFixes(t: Task, o: { items: SplitItem[]; agentId: string | null; flow: Task['flow'] }): number[] {
  for (const x of o.items) if (!store.repo(x.repoId) || !x.title?.trim()) throw new UserError('Each fix needs a repo and a title.');
  const ids = o.items.map((x) => store.createTask({ title: x.title, body: fixBody(t, x), repoId: x.repoId, agentId: o.agentId, flow: o.flow, priority: t.priority, parentId: t.id }));
  o.items.forEach((x, i) => {
    const after = (x.after ?? []).filter((n) => n >= 0 && n < i).map((n) => ids[n]);
    if (after.length) store.setDeps(ids[i], after);
    copyLinks(t.id, ids[i]);
  });
  return ids;
}
