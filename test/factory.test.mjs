import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const T = mkdtempSync(join(tmpdir(), 'factory-'));
const PORT = 4471;
const url = `http://127.0.0.1:${PORT}`;
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim();
let srv;

async function boot() {
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(ROOT, 'dist/server.mjs')], { env: { ...process.env, FACTORY_HOME: join(T, 'home'), FACTORY_PORT: String(PORT), FACTORY_NO_OPEN: '1', FACTORY_KEYFILE_ONLY: '1', FACTORY_SKILLS_HOME: join(T, 'skills'), PATH: `${join(T, 'bin')}${delimiter}${process.env.PATH}` }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.on('data', (d) => /running at/.test(d) && r()));
}
async function api(method, path, body, headers = {}) {
  const r = await fetch(url + '/api' + path, { method, headers: { 'x-factory': '1', 'content-type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : method === 'GET' ? undefined : '{}' });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
const task = async (id) => (await api('GET', `/tasks/${id}`)).task;
async function until(id, ok, ms = 20_000) {
  const t0 = Date.now();
  for (;;) {
    const t = await task(id);
    if (ok(t)) return t;
    if (Date.now() - t0 > ms) throw new Error(`Task ${id} stayed ${t.status} (${t.run?.status} ${t.run?.error})`);
    await new Promise((r) => setTimeout(r, 60));
  }
}
const review = (id) => until(id, (t) => t.status === 'review');
const add = async (text, o) => (await api('POST', '/tasks', { text, repoId: repo.id, run: true, ...o })).ids;

const app = join(T, 'my app'); // the space is on purpose
const plain = join(T, 'plain');
let repo, folder;

before(async () => {
  mkdirSync(app); mkdirSync(plain); mkdirSync(join(T, 'bin'));
  git(app, 'init', '-q', '-b', 'main');
  writeFileSync(join(app, 'a.txt'), 'one\n');
  writeFileSync(join(app, 'check.mjs'), `import { existsSync } from 'node:fs'; if (existsSync('bad.txt')) { console.log('bad.txt must not exist'); process.exit(1); } console.log('all good');`);
  git(app, 'add', '.'); git(app, 'commit', '-qm', 'start');
  writeFileSync(join(plain, 'notes.txt'), 'first\r\nsecond\r\n');
  await boot();
  await api('POST', '/agents', { name: 'Fake', kind: 'custom', config: { command: process.execPath, args: [join(ROOT, 'test/fake-agent.mjs')], resumeArgs: [join(ROOT, 'test/fake-agent.mjs'), '--resume'] } });
  await api('POST', '/agents', { name: 'Other', kind: 'custom', config: { command: process.execPath, args: [join(ROOT, 'test/fake-agent.mjs')] } });
  await api('PATCH', '/settings', { defaultAgentId: 'fake', maxParallel: 3, defaultFlow: 'quick', learnEvery: 0, approveSpec: 'large' });
  repo = await api('POST', '/repos', { path: app, checks: ['node check.mjs'], setupCmd: '' });
  folder = await api('POST', '/repos', { path: plain, checks: [] });
});
after(async () => { srv.kill('SIGTERM'); await new Promise((r) => srv.on('exit', r)); rmSync(T, { recursive: true, force: true }); });

test('five pasted tasks run, each in its own copy, and your files stay untouched', async () => {
  const ids = await add('- write b1.txt with "1"\n- write b2.txt with "2"\n1. write b3.txt with "3"\n* [ ] write b4.txt with "4"\nwrite b5.txt with "5"\n    and append "two" to a.txt');
  assert.equal(ids.length, 5);
  for (const [i, id] of ids.entries()) {
    const t = await review(id);
    assert.equal(t.run.status, 'done');
    assert.equal(t.run.checksFailed, 0);
    const d = await api('GET', `/tasks/${id}/diff`);
    assert.deepEqual(d.map((f) => f.path).sort(), i === 4 ? ['a.txt', 'b5.txt'] : [`b${i + 1}.txt`]);
  }
  assert.equal(git(app, 'status', '--porcelain'), '');
  assert.equal(readFileSync(join(app, 'a.txt'), 'utf8'), 'one\n');
});

test('accepting commits the work on its own branch and removes the copy', async () => {
  const t = await task(1);
  await api('POST', '/tasks/1/accept', {});
  const after = await task(1);
  assert.equal(after.status, 'accepted');
  assert.equal(git(app, 'show', `${t.branch}:b1.txt`), '1');
  assert.equal(git(app, 'branch', '--show-current'), 'main');
  assert.ok(!existsSync(t.workDir));
  assert.equal((await api('GET', '/tasks/1/diff')).length, 1);
});

test('a failed check goes back to the agent by itself, up to the limit', async () => {
  const [id, no] = await add('write bad.txt with "x"\nwrite bad.txt with "stubborn"');
  const t = await review(id);
  assert.deepEqual([t.run.n, t.run.checksFailed, t.gate], [2, 0, 'final']);
  assert.deepEqual((await api('GET', `/tasks/${id}/diff`)).map((f) => f.path), ['good.txt']);
  const u = await review(no);
  assert.deepEqual([u.run.n, u.run.checksFailed, u.gate], [3, 1, 'final']);
});

test('send back continues the task; another agent gets a handover note', async () => {
  const [id] = await add('write c.txt with "first"');
  await review(id);
  await api('POST', `/tasks/${id}/send-back`, { text: 'append "second" to c.txt', tags: ['Missed something'], agentId: null });
  let d = (await until(id, (t) => t.status === 'review' && t.run.n === 2), await api('GET', `/tasks/${id}`));
  assert.equal(readFileSync(join(d.task.workDir, 'c.txt'), 'utf8'), 'first\nsecond\n');
  await api('POST', `/tasks/${id}/send-back`, { text: 'append "third" to c.txt', agentId: 'other' });
  d = (await until(id, (t) => t.status === 'review' && t.run.n === 3), await api('GET', `/tasks/${id}`));
  assert.equal(d.runs[2].agent.name, 'Other');
  assert.ok(d.runs[2].events.some((e) => /Handed over from Fake to Other/.test(e.text)));
  assert.match(readFileSync(join(d.task.workDir, 'c.txt'), 'utf8'), /third/);
});

test('a question stops the run and your answer continues it', async () => {
  const [id] = await add('Please ask first, then write price.txt with "9"');
  const t = await review(id);
  assert.equal(t.run.question, 'Are prices in pounds or cents?');
  await api('POST', `/tasks/${id}/send-back`, { text: 'In cents' });
  await until(id, (x) => x.status === 'review' && x.run.n === 2 && !x.run.question);
  const fb = await api('GET', '/feedback');
  assert.ok(fb.some((f) => f.kind === 'answer' && f.text === 'In cents' && /pounds or cents/.test(f.data.question)));
});

test('tasks in order wait for acceptance and build on each other', async () => {
  const [a, b] = await add('write step1.txt with "1"\nwrite step2.txt with "2"', { inOrder: true });
  await review(a);
  assert.deepEqual((await task(b)).blockedBy, [a]);
  await api('POST', `/tasks/${a}/accept`, {});
  const t = await review(b);
  assert.ok(existsSync(join(t.workDir, 'step1.txt')));
  assert.deepEqual((await api('GET', `/tasks/${b}/diff`)).map((f) => f.path), ['step2.txt']);
  await assert.rejects(api('PATCH', `/tasks/${a}`, { deps: [b] }), /already waits/);
});

test('your own edits before accepting are recorded', async () => {
  const [id] = await add('write mine.txt with "agent"');
  const t = await review(id);
  writeFileSync(join(t.workDir, 'mine.txt'), 'agent, fixed by me\n');
  await api('POST', `/tasks/${id}/accept`, {});
  const f = (await api('GET', '/feedback')).find((x) => x.kind === 'my_edits' && x.taskId === id);
  assert.match(f.data.patch, /\+agent, fixed by me/);
  assert.equal(git(app, 'show', `${t.branch}:mine.txt`), 'agent, fixed by me');
});

test('a folder without git gets the changes written back, line endings kept', async () => {
  const [id, late] = await add('write new.txt with "hello"\nwrite notes.txt with "mine"', { repoId: folder.id });
  await review(id); await review(late);
  assert.ok(!existsSync(join(plain, 'new.txt')));
  await api('POST', `/tasks/${id}/accept`, {});
  assert.equal(readFileSync(join(plain, 'new.txt'), 'utf8'), 'hello\n');
  assert.equal(readFileSync(join(plain, 'notes.txt'), 'utf8'), 'first\r\nsecond\r\n');
  assert.ok(!existsSync(join(plain, '.git')));
  writeFileSync(join(plain, 'notes.txt'), 'changed meanwhile\r\n');
  await assert.rejects(api('POST', `/tasks/${late}/accept`, {}), /has changed since/);
  assert.equal(readFileSync(join(plain, 'notes.txt'), 'utf8'), 'changed meanwhile\r\n');
});

const helpers = () => execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' }).split('\n').filter((l) => l.includes(`child of ${join(T, 'home/work')}`)).length;

test('stop ends the agent and everything it started', async () => {
  const [id] = await add('hang');
  await until(id, (t) => t.status === 'working' && t.run.phase === 'Agent working');
  await new Promise((r) => setTimeout(r, 600));
  if (process.platform === 'linux') assert.equal(helpers(), 1); // the agent did start a helper program
  await api('POST', `/tasks/${id}/stop`, {});
  assert.equal((await review(id)).run.status, 'stopped');
  await new Promise((r) => setTimeout(r, 300));
  if (process.platform === 'linux') assert.equal(helpers(), 0);
});

test('a crash is reported with its reason, and missing commands are explained', async () => {
  const [id] = await add('crash');
  assert.match((await review(id)).run.error, /Something broke inside the agent/);
  const a = await api('POST', '/agents', { name: 'Nowhere', kind: 'custom', config: { command: 'no-such-agent-cli' } });
  const [id2] = await add('anything', { agentId: a.id });
  assert.match((await review(id2)).run.error, /no-such-agent-cli.*not found/);
});

test('secrets are removed from the log', async () => {
  const [id] = await add('leak');
  await review(id);
  const s = JSON.stringify(await api('GET', `/tasks/${id}`)) + readdirSync(join(T, 'home/logs')).map((f) => readFileSync(join(T, 'home/logs', f), 'utf8')).join('');
  assert.ok(!s.includes('ghp_abcdef') && !s.includes('supersecretvalue'));
  assert.ok(s.includes('[secret removed]'));
});

test('other web pages cannot use the app', async () => {
  await assert.rejects(fetch(url + '/api/stop-all', { method: 'POST' }).then((r) => { if (r.status === 403) throw new Error('403'); }), /403/);
  assert.equal((await fetch(url + '/api/state', { headers: { origin: 'http://evil.example' } })).status, 403);
  const status = await new Promise((r) => request({ port: PORT, host: '127.0.0.1', path: '/api/state', headers: { host: 'evil.example' } }, (x) => r(x.statusCode)).end());
  assert.equal(status, 403);
  assert.equal((await fetch(url + '/bridge/ask', { method: 'POST', headers: { 'x-factory': '1' }, body: '{}' })).status, 401);
});

test('discard removes the branch and keeps the evidence', async () => {
  const [id] = await add('write junk.txt with "j"');
  const t = await review(id);
  await api('POST', `/tasks/${id}/discard`, { text: 'Not needed', tags: ['Wrong approach'] });
  assert.equal(git(app, 'branch', '--list', t.branch), '');
  const f = (await api('GET', '/feedback')).find((x) => x.kind === 'discard' && x.taskId === id);
  assert.match(f.data.patch, /junk\.txt/);
  assert.deepEqual(f.tags, ['Wrong approach']);
});

// ── the full line ─────────────────────────────────────────────────────
const detail = (id) => api('GET', `/tasks/${id}`);
const roles = (d) => d.runs.map((r) => r.role);

test('a big task gets a plan to approve, then code, checks and review', async () => {
  const [id] = await add('big change: write big.txt with "1"', { flow: 'auto' });
  let t = await review(id);
  assert.equal(t.gate, 'spec');
  await assert.rejects(api('POST', `/tasks/${id}/accept`, {}), /no finished result/);
  await api('POST', `/tasks/${id}/send-back`, { text: 'Make it shorter' });
  t = await until(id, (x) => x.gate === 'spec' && x.run.n === 3);
  assert.match(t.spec, /Short version/);
  await api('POST', `/tasks/${id}/spec`, { text: t.spec + '\nKeep the old route.' });
  await until(id, (x) => x.gate === 'final');
  const d = await detail(id);
  assert.deepEqual(roles(d), ['triage', 'spec', 'spec', 'implement', 'review']);
  assert.equal(d.task.review.verdict, 'approve');
  assert.ok(d.feedback.some((f) => f.kind === 'spec_edit' && /Keep the old route/.test(f.text)));
  await api('POST', `/tasks/${id}/accept`, {});
});

test('a reviewer sends a real problem back by itself', async () => {
  const [id] = await add('write x.txt with "BUG"', { flow: 'auto' });
  await until(id, (x) => x.gate === 'final');
  const d = await detail(id);
  assert.deepEqual(roles(d), ['triage', 'implement', 'review', 'implement', 'review']);
  assert.match(d.runs[3].prompt, /Remove the word BUG/);
  assert.equal(d.task.review.verdict, 'approve');
});

test('small tasks skip the plan and the review', async () => {
  const [id] = await add('tiny: write t.txt with "1"', { flow: 'auto' });
  await until(id, (x) => x.gate === 'final');
  assert.deepEqual(roles(await detail(id)), ['triage', 'implement']);
});

test('triage can ask, and an unreadable answer gets a second chance', async () => {
  const [q, m] = await add('unclear: write u.txt with "1"\ntiny mumble: write m.txt with "1"', { flow: 'auto' });
  assert.equal((await review(q)).run.question, 'Which colour?');
  await api('POST', `/tasks/${q}/send-back`, { text: 'blue' });
  await until(q, (x) => x.gate === 'final');
  assert.deepEqual(roles(await detail(q)), ['triage', 'triage', 'implement']);
  await until(m, (x) => x.gate === 'final');
  assert.equal((await task(m)).triage.size, 'small');
});

test('a role that may only look has its changes undone', async () => {
  await api('PATCH', '/settings', { approveSpec: 'always' });
  const [id] = await add('meddle tiny: write ok.txt with "1"', { flow: 'full' });
  await until(id, (x) => x.gate === 'spec');
  await api('POST', `/tasks/${id}/spec`, { text: 'Plan' });
  await until(id, (x) => x.gate === 'final');
  assert.deepEqual((await api('GET', `/tasks/${id}/diff`)).map((f) => f.path), ['ok.txt']);
  await api('PATCH', '/settings', { approveSpec: 'large' });
});

test('design options are offered, and the one you choose reaches the coder', async () => {
  const [id] = await add('new screen: write s.txt with "1"', { flow: 'auto' });
  await until(id, (x) => x.gate === 'design');
  const d = await detail(id);
  assert.deepEqual(d.task.design.options.map((o) => o.name), ['List first', 'Map first']);
  await api('POST', `/tasks/${id}/design`, { choice: 1, text: 'Bigger pins' });
  const t = await until(id, (x) => x.gate === 'final');
  assert.match(readFileSync(join(t.workDir, '.factory/design/chosen.html'), 'utf8'), /Map/);
  assert.deepEqual((await api('GET', `/tasks/${id}/diff`)).map((f) => f.path), ['s.txt']);
});

test('each role can use its own agent, and the task agent does the coding', async () => {
  await api('PATCH', '/roles/review', { agentId: 'other' });
  const [id] = await add('write r.txt with "1"', { flow: 'auto' });
  await until(id, (x) => x.gate === 'final');
  assert.deepEqual((await detail(id)).runs.map((r) => r.agent.name), ['Fake', 'Fake', 'Other']);
  await api('PATCH', '/roles/review', { agentId: null });
});

test('a task across repos is split, ordered, and told about the contract', async () => {
  const [id] = await add('across: change the orders route', { flow: 'auto' });
  let t = await until(id, (x) => x.gate === 'split');
  assert.deepEqual(t.split.items.map((x) => x.repoId), [repo.id, folder.id]);
  const { ids: [a, b] } = await api('POST', `/tasks/${id}/split`, { items: t.split.items });
  assert.equal((await task(id)).status, 'split');
  await until(a, (x) => x.gate === 'final');
  assert.deepEqual((await task(b)).blockedBy, [a]);
  await api('POST', `/tasks/${a}/accept`, {});
  await until(b, (x) => x.gate === 'final');
  const log = readFileSync(join(T, 'home/logs', `run-${(await detail(b)).runs.find((r) => r.role === 'implement').id}.log`), 'utf8');
  assert.match(log, /Wrote client.txt/);
  await api('POST', `/tasks/${b}/accept`, {});
  assert.equal((await task(id)).status, 'accepted');
  assert.equal(readFileSync(join(plain, 'client.txt'), 'utf8'), 'uses v2\n');
});

// ── system map ────────────────────────────────────────────────────────
const job = async () => { for (;;) { const [j] = await api('GET', '/jobs'); if (!['waiting', 'running'].includes(j.status)) return j; await new Promise((r) => setTimeout(r, 60)); } };

test('a scan draws the map, the map becomes a skill, and agents get it', async () => {
  const { id } = await api('POST', '/maps', { name: 'Shop' });
  await api('POST', `/maps/${id}/scan`, { repoIds: [repo.id, folder.id] });
  assert.equal((await job()).status, 'done');
  let m = await api('GET', `/maps/${id}`);
  assert.deepEqual(m.graph.nodes.map((n) => n.name), ['My App', 'Plain', 'Orders DB']);
  assert.equal(m.graph.nodes[0].repoId, repo.id);
  assert.equal(m.graph.links.length, 2);
  assert.match(m.skill, /^---\nname: system-shop\ndescription: "/);
  assert.match(m.skill, /Plain calls My App: POST \/orders \(defined in `openapi.yaml`\)/);
  assert.match(m.skill, /1\. Orders DB\n2\. My App\n3\. Plain/);
  const { files } = await api('POST', `/maps/${id}/install`, {});
  assert.ok(files.every((f) => existsSync(f) && f.startsWith(join(T, 'skills'))));
  const [t] = await add('write map.txt with "1"');
  const x = await review(t);
  assert.match(readFileSync(join(x.workDir, '.factory/skills/system-shop/SKILL.md'), 'utf8'), /# Shop/);
  // Drift: remove a part and add one that the code does not have.
  const g = m.graph;
  await api('PATCH', `/maps/${id}`, { graph: { nodes: [...g.nodes.filter((n) => n.name !== 'Orders DB'), { name: 'Old service', kind: 'service', repoId: repo.id }], links: g.links.filter((l) => l.kind === 'calls') } });
  await api('POST', `/maps/${id}/scan`, { repoIds: [repo.id] });
  await job();
  m = await api('GET', `/maps/${id}`);
  assert.deepEqual([m.drift.addNodes.map((n) => n.name), m.drift.addLinks.length, m.drift.goneNodes.length], [['Orders DB'], 1, 1]);
});

// ── learning ──────────────────────────────────────────────────────────
test('feedback becomes a suggestion, a replay tests it, you accept it, and you can go back', async () => {
  await api('POST', '/learning/look', {});
  assert.equal((await job()).detail, '1 suggestion');
  let [l] = (await api('GET', '/learning')).lessons;
  assert.equal(l.target, 'role:implement');
  assert.equal(l.canReplay, '');
  await api('POST', `/lessons/${l.id}/replay`, { count: 2 });
  assert.equal((await job()).status, 'done');
  [l] = (await api('GET', '/learning')).lessons;
  assert.deepEqual(l.replays.map((r) => [r.variant, r.status, r.score, r.checksOk]), [['before', 'done', 0.4, 1], ['after', 'done', 0.9, 1], ['before', 'done', 0.4, 1], ['after', 'done', 0.9, 1]]);
  assert.equal(git(app, 'worktree', 'list').split('\n').filter((x) => /replay/.test(x)).length, 0);
  await api('POST', `/lessons/${l.id}/decide`, { approve: true });
  const [t] = await add('write learnt.txt with "1"');
  await review(t);
  assert.deepEqual((await api('GET', `/tasks/${t}/diff`)).map((f) => f.path), ['NOTES.md', 'learnt.txt']);
  await api('POST', `/tasks/${t}/accept`, {});
  let v = await api('GET', '/versions?target=role:implement');
  assert.deepEqual(v.map((x) => [x.source, x.tasks, x.first]), [['lesson', 1, 1], ['initial', v[1].tasks, v[1].first]]);
  assert.ok(v[1].tasks > 0);
  await api('POST', '/versions/restore', { target: 'role:implement', id: v[1].id });
  v = await api('GET', '/versions?target=role:implement');
  assert.equal(v[0].source, 'rollback');
  assert.equal((await api('GET', '/state')).roles.find((r) => r.id === 'implement').instructions, v[2].text);
  await assert.rejects(api('POST', `/lessons/${l.id}/decide`, { approve: true }), /already decided/);
});

test('finished work is scored when a scorer is on', async () => {
  const { scorers } = await api('GET', '/learning');
  assert.ok(scorers.every((s) => !s.enabled));
  await api('PATCH', `/scorers/${scorers[0].id}`, { enabled: true });
  const [t] = await add('write scored.txt with "1"');
  await review(t);
  await api('POST', `/tasks/${t}/accept`, {});
  await job();
  assert.deepEqual((await detail(t)).scores.map((s) => s.score), [0.4]);
  assert.ok((await api('GET', '/feedback')).some((f) => f.kind === 'low_score' && f.taskId === t));
  await api('PATCH', `/scorers/${scorers[0].id}`, { enabled: false });
});

// ── automations, GitHub, limits, secrets, backup ──────────────────────
test('a schedule adds its tasks, but not again while they are open', async () => {
  const { id } = await api('POST', '/automations', { name: 'Morning tidy', kind: 'schedule', config: { repoId: repo.id, repeat: 'daily', time: '07:30', text: 'write daily.txt with "1"', flow: 'quick', run: true } });
  const next = new Date((await api('GET', '/automations'))[0].nextAt);
  assert.deepEqual([next.getHours(), next.getMinutes()], [7, 30]);
  assert.ok(next > new Date());
  assert.equal((await api('POST', `/automations/${id}/run`, {})).result, 'Added 1 task');
  assert.match((await api('POST', `/automations/${id}/run`, {})).result, /still open/);
  await api('PATCH', `/automations/${id}`, { enabled: false });
  assert.equal((await api('GET', '/automations'))[0].nextAt, null);
});

test('GitHub issues are imported once, marked as not trusted, and end in a pull request', async () => {
  const bare = join(T, 'github.com', 'me', 'shop.git');
  mkdirSync(bare, { recursive: true });
  git(bare, 'init', '-q', '--bare');
  git(app, 'remote', 'add', 'origin', 'https://github.com/me/shop.git');
  git(app, 'config', `url.${bare}.insteadOf`, 'https://github.com/me/shop.git');
  writeFileSync(join(T, 'bin/gh'), `#!${process.execPath}
const fs = require('fs'); const a = process.argv.slice(2).join(' ');
fs.appendFileSync(${JSON.stringify(join(T, 'gh.log'))}, a + '\\n');
if (a.startsWith('issue list')) console.log(JSON.stringify([{ number: 7, title: 'tiny: write gh.txt with "1"', body: 'Thanks @someone', url: 'https://github.com/me/shop/issues/7' }]));
else { fs.appendFileSync(${JSON.stringify(join(T, 'gh.log'))}, fs.readFileSync(0, 'utf8')); console.log('https://github.com/me/shop/pull/8'); }
`, { mode: 0o755 });
  await assert.rejects(api('POST', '/automations', { name: 'Issues', kind: 'github', config: { repoId: repo.id } }), /label/);
  const { id } = await api('POST', '/automations', { name: 'Issues', kind: 'github', config: { repoId: repo.id, label: 'factory', flow: 'auto' } });
  assert.equal((await api('POST', `/automations/${id}/run`, {})).result, 'Added 1 task');
  assert.equal((await api('POST', `/automations/${id}/run`, {})).result, 'Nothing new');
  const t = (await api('GET', '/state')).tasks.find((x) => x.source?.kind === 'github');
  assert.deepEqual([t.status, t.source.trusted, t.source.ref], ['backlog', false, 'me/shop#7']);
  await api('POST', `/tasks/${t.id}/run`, {});
  await until(t.id, (x) => x.gate === 'final');
  await api('POST', `/tasks/${t.id}/accept`, {});
  assert.equal((await api('POST', `/tasks/${t.id}/pull-request`, {})).url, 'https://github.com/me/shop/pull/8');
  assert.match(readFileSync(join(T, 'gh.log'), 'utf8'), /pr create --repo me\/shop --head factory\/.* --base main[\s\S]*Closes #7/);
  assert.match(git(bare, 'branch', '--list'), /factory\//);
});

test('accepted work merges only when it is safe', async () => {
  const [id] = await add('write merged.txt with "1"');
  await review(id);
  await api('POST', `/tasks/${id}/accept`, {});
  writeFileSync(join(app, 'a.txt'), 'being edited\n');
  await assert.rejects(api('POST', `/tasks/${id}/merge`, {}), /not committed/);
  git(app, 'checkout', '-q', 'a.txt');
  assert.equal((await api('POST', `/tasks/${id}/merge`, {})).into, 'main');
  assert.ok(existsSync(join(app, 'merged.txt')));
});

test('secrets are encrypted, go only where you say, and never reach the log', async () => {
  await api('POST', '/secrets', { name: 'FOR_AGENT', value: 'agent-value-123', repoIds: null, forAgent: true });
  await api('POST', '/secrets', { name: 'FOR_CHECKS', value: 'check-value-456', repoIds: [repo.id], forAgent: false });
  const before = (await api('GET', '/state')).repos.find((r) => r.id === repo.id);
  await api('PATCH', `/repos/${repo.id}`, { checks: [`node -e "console.log('check sees', process.env.FOR_CHECKS, process.env.FOR_CHECKS === 'check-' + 'value-456')"`] });
  const [id] = await add('show env, write env.txt with "1"');
  await review(id);
  const d = await detail(id);
  const s = JSON.stringify(d);
  assert.match(s, /agent sees \[secret removed\] and nothing/);
  assert.match(d.runs[0].checks[0].output, /check sees \[secret removed\] true/);
  assert.ok(!readFileSync(join(T, 'home/factory.db')).includes('agent-value-123'));
  assert.ok(!JSON.stringify(await api('GET', '/secrets')).includes('value-'));
  await api('PATCH', `/repos/${repo.id}`, { checks: before.checks });
});

test('what setup leaves behind is not part of the result', async () => {
  await api('PATCH', `/repos/${repo.id}`, { setupCmd: `node -e "const f=require('fs');f.mkdirSync('node_modules/x',{recursive:true});f.writeFileSync('node_modules/x/i.js','1');f.writeFileSync('lock.txt','1')"` });
  const [id] = await add('write after-setup.txt with "1"');
  const t = await review(id);
  assert.ok(existsSync(join(t.workDir, 'node_modules/x/i.js')));
  assert.deepEqual((await api('GET', `/tasks/${id}/diff`)).map((f) => f.path), ['after-setup.txt']);
  await api('PATCH', `/repos/${repo.id}`, { setupCmd: '' });
});

test('files git ignores can be lent to the working copy, and never end up in the result', async () => {
  writeFileSync(join(app, '.env'), 'PORT=1\n');
  await api('PATCH', `/repos/${repo.id}`, { copyFiles: ['.env', 'missing.txt'] });
  const [id] = await add('write lent.txt with "1"');
  const t = await review(id);
  assert.ok(existsSync(join(t.workDir, '.env')));
  assert.deepEqual((await api('GET', `/tasks/${id}/diff`)).map((f) => f.path), ['lent.txt']);
  await assert.rejects(api('PATCH', `/repos/${repo.id}`, { copyFiles: ['../outside'] }), /inside the repo/);
  await api('PATCH', `/repos/${repo.id}`, { copyFiles: [] });
  rmSync(join(app, '.env'));
});

test('backup, history, and other pages stay out', async () => {
  const { name } = await api('POST', '/backups', {});
  assert.ok((await api('GET', '/backups')).some((b) => b.name === name && b.size > 0));
  await assert.rejects(api('POST', '/backups/restore', { name: '../factory.db' }), /does not exist/);
  const h = await api('GET', '/audit');
  for (const a of ['Registered a repo', 'Accepted work', 'Approved a plan', 'Accepted a suggestion', 'Merged work', 'Saved a secret']) assert.ok(h.some((x) => x.action === a), a);
  const page = await fetch(url + '/');
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
});

test('after a crash, unfinished work can be continued', async () => {
  const [id] = await add('hang');
  await until(id, (t) => t.run?.phase === 'Agent working');
  await add('hang\nhang\nhang');
  const kids = process.platform === 'win32' ? [] : execFileSync('pgrep', ['-P', String(srv.pid)], { encoding: 'utf8' }).trim().split('\n').map(Number);
  srv.kill('SIGKILL');
  await new Promise((r) => srv.on('exit', r));
  for (const k of kids) try { process.kill(-k, 'SIGKILL'); } catch { /* already gone */ }
  await boot();
  const t = await task(id);
  assert.equal(t.status, 'review');
  assert.equal(t.run.status, 'interrupted');
  assert.equal((await api('GET', '/state')).settings.paused, true);
});

test('a backup can be restored', async () => {
  const { name } = await api('POST', '/backups', {});
  const n = (await api('GET', '/state')).tasks.length;
  await api('POST', '/tasks', { text: 'added after the backup', repoId: repo.id });
  await api('POST', '/backups/restore', { name });
  srv.kill('SIGTERM');
  await new Promise((r) => srv.on('exit', r));
  await boot();
  assert.equal((await api('GET', '/state')).tasks.length, n);
  assert.ok((await api('GET', '/backups')).some((b) => b.name.startsWith('before-restore')));
});
