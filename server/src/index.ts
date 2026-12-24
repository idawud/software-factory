import { execFile, spawn } from 'node:child_process';
import { copyFileSync, createReadStream, existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { dirname, extname, join, normalize, parse, sep } from 'node:path';
import * as actions from './actions.ts';
import * as apps from './apps.ts';
import { presets } from './adapters/index.ts';
import * as auto from './automations.ts';
import { answer, bridge, readJson } from './bridge.ts';
import { addClient, changed, send } from './bus.ts';
import { buildImage, containerStatus } from './container.ts';
import { BACKUPS, db, get } from './db.ts';
import * as debug from './debug.ts';
import { detect, doctor } from './doctor.ts';
import { setBaseUrl } from './drive.ts';
import * as files from './files.ts';
import { arrange } from './graph.ts';
import * as jobs from './jobs.ts';
import * as maps from './maps.ts';
import { DIST, HOME } from './paths.ts';
import * as runner from './runner.ts';
import * as secrets from './secrets.ts';
import * as store from './store.ts';
import { UserError } from './store.ts';
import { parseList } from './tasklist.ts';
import type { RoleId } from './types.ts';
import * as ws from './workspace.ts';

const PORT = Number(process.env.PORT || process.env.FACTORY_PORT || 4400);
const WEB = join(DIST, 'web');
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' };

// ── what the screens show ─────────────────────────────────────────────
function summary(t: ReturnType<typeof store.tasks>[number]) {
  const r = store.lastRun(t.id);
  const checks = r ? store.checksOf(r.id) : [];
  return {
    ...t,
    // The report has code in it, so lists get only its outcome.
    debug: t.debug && { ...t.debug, places: [], report: t.debug.report && { ...t.debug.report, cause: '', culprit: t.debug.report.culprit && { ...t.debug.report.culprit, code: null }, evidence: [], ruledOut: [], fixes: [] } },
    // Mock-ups can be large, so lists only say that they exist.
    design: t.design && { options: t.design.options.map((o) => ({ name: o.name, html: '' })), chosen: t.design.chosen, note: t.design.note },
    deps: store.deps(t.id), children: store.children(t.id).map((c) => c.id),
    blockedBy: t.status === 'queued' || t.status === 'backlog' ? store.blockers(t.id) : [],
    cost: get('SELECT SUM(cost_usd) AS c FROM runs WHERE task_id = ?', t.id)!.c as number | null,
    run: r && { id: r.id, n: r.n, role: r.role, status: r.status, phase: r.phase, agentId: r.agentId, agentName: r.agent.name, question: r.question, error: r.error, startedAt: r.startedAt, endedAt: r.endedAt, checksRun: checks.length, checksFailed: checks.filter((c) => c.exitCode !== 0).length },
  };
}

function state() {
  return {
    settings: store.settings(), agents: store.agents(), repos: store.repos(), presets, roles: store.roles(),
    tasks: store.tasks().map(summary), approvals: store.pendingApprovals(),
    maps: maps.maps().map((m) => ({ id: m.id, name: m.name, parts: m.graph.nodes.length, drift: !!m.drift })),
    suggestions: get(`SELECT COUNT(*) AS n FROM lessons WHERE status = 'proposed'`)!.n, busyJobs: jobs.jobs(20).filter((j) => j.status === 'running' || j.status === 'waiting'),
    apps: apps.appList(), today: store.today(), cap: store.capReached(), home: HOME, platform: process.platform,
  };
}

function taskDetail(id: number) {
  const t = store.needTask(id);
  const checks = store.lastOf(id, 'implement');
  return {
    task: { ...summary(t), design: t.design, debug: t.debug }, files: files.filesOf(id).map(({ stored: _s, ...f }) => f), twins: debug.twins(t).map((x) => x.id),
    // Which agent each step would use if it ran now.
    line: (['triage', 'design', 'spec', 'implement', 'review'] as const).map((r) => ({ role: r, agent: runner.agentFor(t, r).agent?.name ?? 'No agent' })),
    lastChecks: checks ? store.checksOf(checks.id) : [], scores: jobs.scoresOf(id), usedBy: maps.usersOf(t.repoId),
    runs: store.runsOf(id).map((r) => ({ ...r, events: store.events(r.id), checks: store.checksOf(r.id) })),
    approvals: store.approvalsOf(id), feedback: store.feedbackLog(100, id),
  };
}

// ── folders ───────────────────────────────────────────────────────────
function listDirs(path?: string) {
  if (path === '' && process.platform === 'win32') {
    const drives = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((d) => `${d}:\\`).filter((d) => existsSync(d));
    return { path: '', parent: null, dirs: drives.map((d) => ({ name: d, path: d, isGit: false })) };
  }
  const p = normalize(path || homedir());
  let names;
  try { names = readdirSync(p, { withFileTypes: true }); } catch { throw new UserError('That folder cannot be opened.'); }
  const dirs = names.filter((d) => (d.isDirectory() || d.isSymbolicLink()) && !d.name.startsWith('.') && !d.name.startsWith('$') && d.name !== 'node_modules')
    .map((d) => ({ name: d.name, path: join(p, d.name), isGit: existsSync(join(p, d.name, '.git')) }))
    .filter((d) => { try { return statSync(d.path).isDirectory(); } catch { return false; } })
    .sort((a, b) => a.name.localeCompare(b.name));
  const root = parse(p).root;
  return { path: p, parent: p === root ? (process.platform === 'win32' ? '' : null) : dirname(p), dirs, isGit: existsSync(join(p, '.git')) };
}

function openFolder(path: string) {
  const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(cmd, [path], { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

// ── backups ───────────────────────────────────────────────────────────
const stamp = () => new Date().toISOString().slice(0, 23).replace(/[T:.]/g, '-');
function backup(kind: 'manual' | 'daily') {
  const name = `${kind}-${stamp()}.db`;
  db.prepare('VACUUM INTO ?').run(join(BACKUPS, name));
  const old = backups().filter((b) => b.name.startsWith('daily-')).slice(7);
  for (const b of old) rmSync(join(BACKUPS, b.name), { force: true });
  return name;
}
const backups = () => readdirSync(BACKUPS).filter((f) => f.endsWith('.db')).map((f) => { const s = statSync(join(BACKUPS, f)); return { name: f, size: s.size, at: s.mtimeMs }; }).sort((a, b) => b.at - a.at);
const knownBackup = (name: string) => { if (!backups().some((b) => b.name === name)) throw new UserError('That backup does not exist any more.'); return join(BACKUPS, name); };

// ── routes ────────────────────────────────────────────────────────────
type H = (p: string[], b: any, q: URLSearchParams) => unknown | Promise<unknown>;
/** What the history says about a request, for the ones worth remembering. */
type Note = string | ((p: string[], b: any, out: any) => [string, string]);
const routes: [string, RegExp, H, Note?][] = [];
const on = (m: string, path: string, h: H, note?: Note) => routes.push([m, new RegExp('^' + path.replace(/:id/g, '([^/]+)') + '$'), h, note]);
const about = (action: string) => ([id]: string[]): [string, string] => [action, `#${id} ${store.task(Number(id))?.title ?? ''}`];
const num = (s: string) => Number(s);

on('GET', '/api/state', () => state());
on('GET', '/api/runs', () => store.recentRuns().map(({ prompt: _p, finalText: _f, agent, ...r }) => ({ ...r, agentName: agent.name, title: store.task(r.taskId)?.title, repoId: store.task(r.taskId)?.repoId })));
on('GET', '/api/tasks/:id', ([id]) => taskDetail(num(id)));
on('GET', '/api/tasks/:id/diff', async ([id]) => {
  const t = store.needTask(num(id));
  if (t.workDir) return ws.taskDiff(t);
  const r = store.repo(t.repoId);
  if (t.branch && t.baseCommit && r) return ws.diffTrees(r.path, t.baseCommit, t.branch).catch(() => []);
  return [];
});
on('POST', '/api/tasks', (_p, b) => {
  // One task written out, or a list with one task per line.
  const one = typeof b.title === 'string';
  const items = one ? [{ title: b.title.trim(), body: String(b.body ?? '') }].filter((x) => x.title) : parseList(String(b.text ?? ''));
  if (!items.length) throw new UserError('Write at least one task.');
  if (items.length > 200) throw new UserError('Add up to 200 tasks at a time.');
  const ids: number[] = [];
  if (b.multi && store.repos().length < 2) throw new UserError('Register a second repo before you plan work across repos.');
  for (const it of items) ids.push(store.createTask({ ...it, repoId: num(b.repoId) || store.repos()[0]?.id, agentId: b.agentId, model: b.model, priority: num(b.priority ?? 0), flow: b.flow, multi: !!b.multi }));
  files.shareFiles(ids.map((id, i) => ({ id, body: items[i].title + '\n' + items[i].body })), b.files);
  if (b.inOrder) ids.forEach((id, i) => i && store.setDeps(id, [ids[i - 1]]));
  else if (b.after?.length) ids.forEach((id) => store.setDeps(id, b.after.map(Number)));
  if (b.run) ids.forEach((id) => store.enqueue(id));
  changed();
  runner.tick();
  return { ids };
}, (_p, _b, out) => ['Added tasks', out.ids.map((i: number) => '#' + i).join(', ')]);
on('PATCH', '/api/tasks/:id', ([id], b) => {
  const t = store.needTask(num(id));
  if (t.status === 'working') throw new UserError('Stop the task before changing it.');
  const patch: any = {};
  for (const k of ['title', 'body', 'agentId', 'model', 'priority', 'flow']) if (k in b) patch[k] = b[k];
  if (patch.flow && !['auto', 'full', 'quick'].includes(patch.flow)) throw new UserError('Unknown way of working.');
  if ('title' in patch && !String(patch.title).trim()) throw new UserError('A task needs a title.');
  if ((patch.title ?? t.title) !== t.title || (patch.body ?? t.body) !== t.body)
    store.feedback({ taskId: t.id, repoId: t.repoId, kind: 'task_edit', text: [patch.title ?? t.title, patch.body ?? t.body].filter(Boolean).join('\n\n'), data: { before: { title: t.title, body: t.body } } });
  // A plan belongs to the text it was made for.
  if (((patch.title ?? t.title) !== t.title || (patch.body ?? t.body) !== t.body) && t.spec && !store.lastOf(t.id, 'implement') && !(t.status === 'review' && t.gate === 'spec')) Object.assign(patch, { spec: '', specOk: false });
  if (patch.agentId !== undefined && patch.agentId !== t.agentId && !('model' in b)) patch.model = null;
  store.updateTask(t.id, patch);
  if (Array.isArray(b.files)) files.setFiles(t.id, b.files);
  if (b.deps) store.setDeps(t.id, b.deps.map(Number));
  runner.tick();
});
on('DELETE', '/api/tasks/:id', ([id]) => actions.remove(num(id)), (p) => ['Deleted a task', '#' + p[0]]);
on('POST', '/api/tasks/:id/run', ([id]) => { store.enqueue(num(id)); runner.tick(); });
on('POST', '/api/tasks/:id/stop', ([id]) => runner.stopTask(num(id)), about('Stopped a task'));
on('POST', '/api/tasks/:id/accept', ([id], b) => actions.accept(num(id), String(b.text ?? '')), about('Accepted work'));
on('POST', '/api/tasks/:id/send-back', ([id], b) => actions.sendBack(num(id), { text: String(b.text ?? ''), tags: b.tags, agentId: b.agentId, files: b.files }), about('Sent work back'));
on('POST', '/api/tasks/:id/discard', ([id], b) => actions.discard(num(id), { text: String(b.text ?? ''), tags: b.tags }), about('Discarded work'));
on('POST', '/api/tasks/:id/spec', ([id], b) => actions.approveSpec(num(id), String(b.text ?? '')), about('Approved a plan'));
on('POST', '/api/tasks/:id/design', ([id], b) => actions.chooseDesign(num(id), num(b.choice), String(b.text ?? '')), about('Chose a design'));
on('POST', '/api/tasks/:id/split', ([id], b) => actions.approveSplit(num(id), (b.items ?? []).map((x: any) => ({ repoId: num(x.repoId), title: String(x.title ?? ''), details: String(x.details ?? ''), after: (x.after ?? []).map(Number) }))), about('Approved a split'));
on('POST', '/api/debug', (_p, b) => {
  const ids = debug.startDebug(b);
  for (const id of ids) { files.addFiles(id, b.files); store.enqueue(id); }
  changed();
  runner.tick();
  return { ids };
}, (_p, b, out) => ['Started an investigation', `${out.ids.map((i: number) => '#' + i).join(', ')} ${b.title}`]);
on('POST', '/api/tasks/:id/culprit', ([id], b) => actions.approveCulprit(num(id), {
  items: (b.items ?? []).map((x: any) => ({ repoId: num(x.repoId), title: String(x.title ?? ''), details: String(x.details ?? ''), after: (x.after ?? []).map(Number) })),
  agentId: b.agentId || null, flow: ['auto', 'full', 'quick'].includes(b.flow) ? b.flow : store.settings().defaultFlow, run: !!b.run,
}), about('Approved a culprit'));
on('DELETE', '/api/files/:id', ([id]) => files.forget(num(id)));
on('POST', '/api/repos/:id/start', ([id]) => apps.startApp(num(id)), ([id]) => ['Started an app', store.repo(num(id))?.name ?? id]);
on('POST', '/api/repos/:id/stop', ([id]) => apps.stopApp(num(id)), ([id]) => ['Stopped an app', store.repo(num(id))?.name ?? id]);
on('GET', '/api/repos/:id/output', ([id]) => ({ text: apps.appOutput(num(id)) }));
on('POST', '/api/tasks/:id/merge', ([id]) => actions.merge(num(id)), about('Merged work'));
on('POST', '/api/tasks/:id/pull-request', ([id]) => actions.pullRequest(num(id)), about('Opened a pull request'));
on('POST', '/api/tasks/:id/open', ([id]) => {
  const t = store.needTask(num(id));
  if (!t.workDir || !existsSync(t.workDir)) throw new UserError('This task has no working copy at the moment.');
  openFolder(t.workDir);
});
on('POST', '/api/approvals/:id', ([id], b) => answer(num(id), b), ([id], b) => [b.allow ? 'Allowed a request' : 'Denied a request', (() => { const a = store.approval(num(id)); return a ? `${a.tool}: ${a.input?.command ?? a.input?.file_path ?? ''}` : ''; })()]);
on('POST', '/api/stop-all', () => runner.stopAll(), 'Stopped everything');

on('GET', '/api/folders', (_p, _b, q) => listDirs(q.get('path') ?? undefined));
on('GET', '/api/inspect', async (_p, _b, q) => {
  try { return await ws.inspect(q.get('path') ?? ''); } catch (e: any) { throw new UserError(e.code === 'ENOENT' ? 'There is no folder at that path.' : e.message); }
});
on('POST', '/api/repos', async (_p, b) => {
  const f = await ws.inspect(String(b.path ?? '')).catch(() => { throw new UserError('There is no folder at that path.'); });
  if (f.path.startsWith(HOME)) throw new UserError('That folder belongs to the factory itself.');
  return store.saveRepo({ name: b.name || f.name, path: f.path, isGit: f.isGit, baseBranch: b.baseBranch ?? f.branch, setupCmd: b.setupCmd ?? f.setupCmd, runCmd: b.runCmd ?? f.runCmd, checks: b.checks ?? f.checks, notes: b.notes ?? '', copyFiles: b.copyFiles ?? [], runIn: b.runIn ?? 'computer' });
}, (_p, _b, out) => ['Registered a repo', out.path]);
on('PATCH', '/api/repos/:id', ([id], b) => {
  const r = store.repo(num(id));
  if (!r) throw new UserError('That repo is not registered any more.');
  return store.saveRepo({ ...r, ...b, id: r.id, path: r.path, isGit: r.isGit });
}, (_p, _b, out) => ['Changed a repo', out.name]);
on('DELETE', '/api/repos/:id', ([id]) => { store.deleteRepo(num(id)); apps.stopApp(num(id)); }, 'Removed a repo');

on('POST', '/api/agents', (_p, b) => store.saveAgent({ ...b, id: undefined }), (_p, _b, out) => ['Added an agent', out.name]);
on('PATCH', '/api/agents/:id', ([id], b) => store.saveAgent({ ...store.agent(id), ...b, id }), (_p, _b, out) => ['Changed an agent', out.name]);
on('DELETE', '/api/agents/:id', ([id]) => store.deleteAgent(id), (p) => ['Removed an agent', p[0]]);
on('GET', '/api/agents/:id/detect', ([id]) => { const a = store.agent(id); if (!a) throw new UserError('Unknown agent.'); return detect(a); });
const testing = new Set<string>();
on('POST', '/api/agents/:id/test', ([id]) => {
  const a = store.agent(id);
  if (!a) throw new UserError('Unknown agent.');
  if (testing.has(id)) throw new UserError('This test is already running.');
  testing.add(id);
  void doctor(a, (step) => send('test', { agentId: id, step }))
    .then((ok) => send('test', { agentId: id, done: true, ok }), (e) => send('test', { agentId: id, done: true, ok: false, error: e.message }))
    .finally(() => testing.delete(id));
});

on('PATCH', '/api/settings', (_p, b) => { store.saveSettings(b); runner.tick(); void jobs.pump(); }, (_p, b) => ['Changed settings', Object.entries(b).map(([k, v]) => `${k}: ${v}`).join(', ')]);

on('PATCH', '/api/roles/:id', ([id], b) => store.saveRole(id as RoleId, b), (p) => ['Changed a role', store.role(p[0] as RoleId)?.name ?? p[0]]);
on('GET', '/api/versions', (_p, _b, q) => store.versionStats(q.get('target') ?? ''));
on('POST', '/api/versions/restore', (_p, b) => {
  const v = store.versions(String(b.target)).find((x) => x.id === num(b.id));
  if (!v) throw new UserError('That version does not exist.');
  store.setText(v.target, v.text, 'rollback');
}, (_p, b) => ['Went back to earlier instructions', store.targetName(String(b.target))]);

on('GET', '/api/maps/:id', ([id]) => { const m = maps.map(num(id)); return { ...m, skill: maps.skill(m), folder: maps.skillFolder(m) }; });
on('POST', '/api/maps', (_p, b) => ({ id: maps.saveMap(null, b) }), (_p, b) => ['Added a map', b.name]);
on('PATCH', '/api/maps/:id', ([id], b) => ({ id: maps.saveMap(num(id), { name: b.name, about: b.about, graph: b.graph, rules: b.rules, ...('drift' in b ? { drift: b.drift } : {}) }) }));
on('POST', '/api/maps/:id/arrange', ([id]) => { const m = maps.map(num(id)); arrange(m.graph); maps.saveMap(m.id, { graph: m.graph }); });
on('DELETE', '/api/maps/:id', ([id]) => maps.deleteMap(num(id)), 'Deleted a map');
on('POST', '/api/maps/:id/scan', ([id], b) => ({ job: jobs.scan(num(id), (b.repoIds ?? []).map(Number)) }));
on('POST', '/api/maps/:id/install', ([id]) => ({ files: maps.installSkill(num(id)) }));

on('GET', '/api/jobs', () => jobs.jobs());
on('POST', '/api/jobs/:id/stop', ([id]) => jobs.stopJobs('You stopped this.', num(id)));

on('GET', '/api/learning', () => ({ lessons: jobs.lessons(), scorers: jobs.scorers(), waiting: jobs.newSignals() }));
on('POST', '/api/learning/look', () => ({ job: jobs.learn() }));
on('POST', '/api/lessons/:id/replay', ([id], b) => ({ job: jobs.replay(num(id), num(b.count)) }));
on('POST', '/api/lessons/:id/decide', ([id], b) => jobs.decideLesson(num(id), !!b.approve, typeof b.text === 'string' ? b.text : undefined), ([id], b) => [b.approve ? 'Accepted a suggestion' : 'Turned down a suggestion', jobs.lessons().find((l) => l.id === num(id))?.title ?? '']);
on('POST', '/api/scorers', (_p, b) => jobs.saveScorer(null, b), 'Added a scorer');
on('PATCH', '/api/scorers/:id', ([id], b) => jobs.saveScorer(num(id), b), 'Changed a scorer');
on('DELETE', '/api/scorers/:id', ([id]) => jobs.deleteScorer(num(id)), 'Deleted a scorer');

on('GET', '/api/automations', () => auto.automations());
on('POST', '/api/automations', (_p, b) => auto.saveAutomation(null, b), (_p, b) => ['Added an automation', b.name]);
on('PATCH', '/api/automations/:id', ([id], b) => auto.saveAutomation(num(id), b), 'Changed an automation');
on('DELETE', '/api/automations/:id', ([id]) => auto.deleteAutomation(num(id)), 'Deleted an automation');
on('POST', '/api/automations/:id/run', async ([id]) => ({ result: await auto.runNow(num(id)) }));

on('GET', '/api/secrets', () => ({ keeper: secrets.keeper(), secrets: secrets.listSecrets() }));
on('POST', '/api/secrets', (_p, b) => {
  const name = String(b.name ?? '').trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new UserError('Use letters, digits and underscores for the name, as for an environment variable.');
  if (!b.value && !secrets.listSecrets().some((s) => s.name === name)) throw new UserError('Enter a value.');
  try { secrets.saveSecret({ name, value: b.value || undefined, repoIds: Array.isArray(b.repoIds) ? b.repoIds.map(Number) : null, forAgent: !!b.forAgent }); } catch (e) { throw new UserError((e as Error).message); }
}, (_p, b) => ['Saved a secret', b.name]);
on('DELETE', '/api/secrets/:id', ([name]) => secrets.deleteSecret(name), (p) => ['Deleted a secret', p[0]]);

on('GET', '/api/container', () => containerStatus());
let building = false;
on('POST', '/api/container/build', () => {
  if (building) throw new UserError('The image is already being built.');
  building = true;
  void buildImage((line) => send('build', { line })).then((ok) => { building = false; send('build', { done: true, ok }); });
}, 'Built the container image');

on('GET', '/api/backups', () => backups());
on('POST', '/api/backups', () => ({ name: backup('manual') }), 'Made a backup');
on('POST', '/api/backups/restore', (_p, b) => { copyFileSync(knownBackup(String(b.name)), join(HOME, 'restore.db')); }, (_p, b) => ['Prepared a restore', b.name]);
on('GET', '/api/audit', () => store.auditLog());
on('GET', '/api/feedback', () => store.feedbackLog(1000));

// ── server ────────────────────────────────────────────────────────────
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

async function handle(req: IncomingMessage, res: ServerResponse) {
  // This app can run commands, so only pages served by this app may talk to it.
  if (!HOSTS.has(req.headers.host ?? '')) { res.writeHead(403); return res.end('Open this app at http://localhost:' + PORT); }
  const origin = req.headers.origin;
  const foreign = (origin && !HOSTS.has(origin.replace(/^http:\/\//, ''))) || (req.method !== 'GET' && req.headers['x-factory'] !== '1');
  if (foreign) { res.writeHead(403); return res.end('Blocked'); }

  const url = new URL(req.url!, 'http://localhost');
  if (await bridge(req, res)) return;
  if (url.pathname === '/api/stream') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    res.write(': hello\n\n');
    return addClient(res);
  }
  if (url.pathname === '/api/feedback/export') {
    res.writeHead(200, { 'content-type': 'application/x-ndjson', 'content-disposition': 'attachment; filename="factory-feedback.jsonl"' });
    return res.end(store.feedbackLog(1_000_000).reverse().map((f) => JSON.stringify(f)).join('\n') + '\n');
  }
  const file = url.pathname.match(/^\/api\/files\/(\d+)$/);
  if (file && req.method === 'GET') {
    if (req.headers['sec-fetch-site'] === 'cross-site') { res.writeHead(403); return res.end('Blocked'); }
    return files.serve(Number(file[1]), res);
  }
  if (url.pathname === '/api/files' && req.method === 'POST') {
    const out = await files.receive(req, url.searchParams.get('name') ?? '').then((f) => [200, f] as const, (e) => { if (!(e instanceof UserError)) console.error(e); return [e instanceof UserError ? 400 : 500, { error: (e as Error).message }] as const; });
    res.writeHead(out[0], { 'content-type': 'application/json' });
    return void res.end(JSON.stringify(out[1]));
  }
  for (const [method, re, h, note] of routes) {
    const m = method === req.method && url.pathname.match(re);
    if (!m) continue;
    try {
      const body = req.method === 'GET' ? {} : await readJson(req);
      const params = m.slice(1).map(decodeURIComponent);
      const out: any = await h(params, body, url.searchParams);
      if (note) { const [action, detail] = typeof note === 'string' ? [note, params[0] ? '#' + params[0] : ''] : note(params, body, out); store.audit('You', action, detail); }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(out ?? { ok: true }));
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      res.writeHead(e instanceof UserError ? 400 : 500, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: (e as Error).message }));
    }
    return;
  }
  if (url.pathname.startsWith('/api/')) { res.writeHead(404); return res.end(); }

  let page = normalize(join(WEB, decodeURIComponent(url.pathname)));
  if (!page.startsWith(WEB + sep) || !existsSync(page) || statSync(page).isDirectory()) page = join(WEB, 'index.html');
  res.writeHead(200, {
    'content-type': MIME[extname(page)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
    // Nothing on a page can load from or send to anywhere else. Mock-ups made by agents inherit this too.
    'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  createReadStream(page).pipe(res);
}

const server = createServer((req, res) => {
  handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); });
});

const link = `http://localhost:${PORT}`;
function openBrowser() {
  if (process.env.FACTORY_NO_OPEN) return;
  if (process.platform === 'win32') execFile('cmd', ['/c', 'start', '', link], () => {});
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [link], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') { console.log(`Port ${PORT} is already in use. If the factory is running, open ${link}. Otherwise set FACTORY_PORT to another number.`); openBrowser(); }
  else console.error(e.message);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  // Recovery runs only once the port is ours, so a second copy cannot disturb the first.
  store.boot();
  secrets.loadKnown();
  setBaseUrl(`http://127.0.0.1:${PORT}`);
  console.log(`Software Factory is running at ${link}\nData folder: ${HOME}\nPress Ctrl+C to stop.`);
  openBrowser();
  runner.tick();
  auto.startAutomations();
  const daily = () => { try { if (store.settings().autoBackup && !backups().some((b) => b.name.startsWith('daily-') && Date.now() - b.at < 86_400_000)) { backup('daily'); files.sweep(); } } catch (e) { console.error(e); } };
  daily();
  files.sweep();
  // Also what lets work start again after midnight, when a daily limit was reached.
  setInterval(() => { daily(); runner.tick(); void jobs.pump(); }, 60_000).unref();
});

let closing = false;
async function close() {
  if (closing) process.exit(1);
  closing = true;
  console.log('\nStopping. Running tasks are kept and can be continued later.');
  await Promise.all([runner.shutdown(), apps.stopApps()]);
  process.exit(0);
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const) process.on(s, close);
