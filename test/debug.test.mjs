// Run commands, attachments, plan approval, investigations and the diagram tools.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { buildSync } from 'esbuild';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const T = mkdtempSync(join(tmpdir(), 'factory-new-'));
const PORT = 4472;
const url = `http://127.0.0.1:${PORT}`;
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let srv, repo, other, plain;
const app = join(T, 'my app'), api2 = join(T, 'orders-api'), loose = join(T, 'plain');

async function api(method, path, body) {
  const r = await fetch(url + '/api' + path, { method, headers: { 'x-factory': '1', 'content-type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
const upload = async (name, content) => { const r = await fetch(`${url}/api/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'x-factory': '1' }, body: content }); const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
const detail = (id) => api('GET', `/tasks/${id}`);
const task = async (id) => (await detail(id)).task;
async function until(id, ok, ms = 20_000) {
  const t0 = Date.now();
  for (;;) {
    const t = await task(id);
    if (ok(t)) return t;
    if (Date.now() - t0 > ms) throw new Error(`#${id} stayed ${t.status}/${t.gate} (${t.run?.status} ${t.run?.error})`);
    await sleep(50);
  }
}
const said = (d) => d.runs.at(-1).events.filter((e) => e.type === 'text').map((e) => e.text).join('\n');
const add = async (text, o) => (await api('POST', '/tasks', { text, repoId: repo.id, run: true, ...o })).ids;
const debug = async (title, o) => (await api('POST', '/debug', { title, repoId: repo.id, ...o })).ids;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

before(async () => {
  for (const [dir, name] of [[app, 'app'], [api2, 'api']]) {
    mkdirSync(join(dir, 'src'), { recursive: true });
    git(dir, 'init', '-q', '-b', 'main');
    writeFileSync(join(dir, 'a.txt'), `one ${name}\nsecond\n`);
    writeFileSync(join(dir, 'src/total.ts'), Array.from({ length: 20 }, (_x, i) => `line ${i + 1}`).join('\n') + '\n');
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: { start: 'node .', dev: 'node dev.js', test: 'echo' } }));
    git(dir, 'add', '.'); git(dir, 'commit', '-qm', 'start');
  }
  mkdirSync(loose);
  writeFileSync(join(loose, 'a.txt'), 'loose\n');
  srv = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(ROOT, 'dist/server.mjs')], { env: { ...process.env, FACTORY_HOME: join(T, 'home'), FACTORY_PORT: String(PORT), FACTORY_NO_OPEN: '1', FACTORY_KEYFILE_ONLY: '1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => srv.stdout.on('data', (d) => /running at/.test(d) && r()));
  const fake = join(ROOT, 'test/fake-agent.mjs');
  await api('POST', '/agents', { name: 'Fake', kind: 'custom', config: { command: process.execPath, args: [fake], resumeArgs: [fake, '--resume'] } });
  await api('POST', '/agents', { name: 'Other', kind: 'custom', config: { command: process.execPath, args: [fake] } });
  await api('PATCH', '/settings', { defaultAgentId: 'fake', maxParallel: 3, defaultFlow: 'quick', learnEvery: 0, approveSpec: 'never' });
  repo = await api('POST', '/repos', { path: app, checks: [], setupCmd: '' });
  other = await api('POST', '/repos', { path: api2, checks: [], setupCmd: '', runCmd: 'npm run serve' });
  plain = await api('POST', '/repos', { path: loose, checks: [], setupCmd: '' });
});
after(async () => { srv.kill('SIGTERM'); await new Promise((r) => srv.on('exit', r)); rmSync(T, { recursive: true, force: true }); });

// ── run commands ──────────────────────────────────────────────────────
test('a run command is suggested when a repo is registered, saved, and can be changed', async () => {
  assert.deepEqual((await api('GET', `/inspect?path=${encodeURIComponent(app)}`)).runCmds, ['npm run dev', 'npm start']);
  assert.equal(repo.runCmd, 'npm run dev');
  assert.equal(other.runCmd, 'npm run serve');
  assert.equal((await api('PATCH', `/repos/${other.id}`, { runCmd: '  npm start ' })).runCmd, 'npm start');
  assert.equal((await api('PATCH', `/repos/${other.id}`, { notes: 'Takes orders' })).runCmd, 'npm start');
});

test('run commands are found for many kinds of project', async () => {
  const cases = {
    dotnet: [{ 'Shop.sln': '', 'src/Api/Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web"></Project>', 'src/Core/Core.csproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>', 'test/T.csproj': '<Project Sdk="Microsoft.NET.Sdk"><OutputType>Exe</OutputType><PackageReference Include="Microsoft.NET.Test.Sdk"/></Project>' }, ['dotnet run --project src/Api/Api.csproj']],
    flutter: [{ 'pubspec.yaml': 'dependencies:\n  flutter:\n    sdk: flutter\n' }, ['flutter run']],
    spring: [{ 'pom.xml': '<artifactId>spring-boot-starter-parent</artifactId>' }, ['mvn spring-boot:run']],
    gradle: [{ 'build.gradle.kts': 'plugins { id("org.springframework.boot") version "3" }', gradlew: '' }, [process.platform === 'win32' ? 'gradlew.bat bootRun' : './gradlew bootRun']],
    go: [{ 'go.mod': 'module x', 'cmd/server/main.go': '' }, ['go run ./cmd/server']],
    rust: [{ 'Cargo.toml': '[package]', 'src/main.rs': '' }, ['cargo run']],
    django: [{ 'manage.py': '', 'uv.lock': '' }, ['uv run python manage.py runserver']],
    fastapi: [{ 'app/main.py': '', 'requirements.txt': 'fastapi\n' }, ['uvicorn app.main:app --reload']],
    pnpm: [{ 'package.json': '{"scripts":{"dev":"vite"}}', 'pnpm-lock.yaml': '', 'compose.yaml': '' }, ['pnpm run dev', 'docker compose up']],
    make: [{ Makefile: 'run:\n\techo\nstart := no\n' }, ['make run']],
    library: [{ 'package.json': '{"scripts":{"test":"x"}}', 'Lib.csproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>' }, []],
    broken: [{ 'package.json': '{ not json' }, []],
  };
  for (const [name, [files, want]] of Object.entries(cases)) {
    for (const [f, text] of Object.entries(files)) { const p = join(T, 'kinds', name, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); }
    assert.deepEqual((await api('GET', `/inspect?path=${encodeURIComponent(join(T, 'kinds', name))}`)).runCmds, want, name);
  }
});

test('an app starts with its run command, shows its output and address, and stops with everything it started', async () => {
  writeFileSync(join(T, 'serve.mjs'), `import { spawn } from 'node:child_process'; spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)//kid-of-app-${process.pid}'], { stdio: 'ignore' }); console.log('\\x1b[32mReady\\x1b[0m on http://localhost:5173/ in', process.cwd()); console.log('API_KEY="supersecretvalue"'); setInterval(() => {}, 1000);`);
  await assert.rejects(api('POST', `/repos/${plain.id}/start`), /Set a run command/);
  await api('PATCH', `/repos/${plain.id}`, { runCmd: `"${process.execPath}" "${join(T, 'serve.mjs')}"` });
  await api('POST', `/repos/${plain.id}/start`);
  await assert.rejects(api('POST', `/repos/${plain.id}/start`), /already running/);
  let a;
  for (let i = 0; i < 60 && !(a = (await api('GET', '/state')).apps[0])?.url; i++) await sleep(50);
  assert.deepEqual([a.running, a.url], [true, 'http://localhost:5173/']);
  const { text } = await api('GET', `/repos/${plain.id}/output`);
  assert.match(text, /^Ready on http:\/\/localhost:5173\/ in .*plain/);
  assert.ok(!text.includes('supersecretvalue'));
  const kids = () => execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' }).split('\n').filter((l) => l.includes(`//kid-of-app-${process.pid}`) && !l.includes('ps -eo')).length;
  if (process.platform === 'linux') assert.ok(kids() >= 1);
  await api('POST', `/repos/${plain.id}/stop`);
  for (let i = 0; i < 60 && (await api('GET', '/state')).apps[0].running; i++) await sleep(50);
  a = (await api('GET', '/state')).apps[0];
  assert.deepEqual([a.running, a.stopped, a.url], [false, true, '']);
  if (process.platform === 'linux') assert.equal(kids(), 0);
  // The last output stays available, and an app that fails says so.
  await api('PATCH', `/repos/${plain.id}`, { runCmd: 'no-such-program-here' });
  await api('POST', `/repos/${plain.id}/start`);
  for (let i = 0; i < 60 && (await api('GET', '/state')).apps[0].running; i++) await sleep(50);
  a = (await api('GET', '/state')).apps[0];
  assert.ok(!a.stopped && a.code !== 0);
});

// ── attachments ───────────────────────────────────────────────────────
test('a task takes Markdown and files; agents get the files, the result does not', async () => {
  const shot = await upload('Screenshot 2026.png', PNG), twin = await upload('Screenshot 2026.png', PNG);
  const log = await upload('server.log', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Fehler: ä total = 0\r\n', 'utf16le')]));
  assert.deepEqual([shot.kind, log.kind], ['image', 'text']);
  const { ids: [id] } = await api('POST', '/tasks', { title: 'write shot.txt with "1"', body: `## Look\n\n![the total](attachment:${shot.id})\n\n- a\n  - b`, files: [shot.id, twin.id, log.id, 99999], repoId: repo.id, run: true });
  const t = await until(id, (x) => x.gate === 'final');
  assert.match(t.body, /^## Look\n\n!\[the total\]\(attachment:\d+\)\n\n- a\n {2}- b$/);
  const dir = join(t.workDir, '.factory/files');
  assert.deepEqual(readdirSync(dir).sort(), ['Screenshot-2026-2.png', 'Screenshot-2026.png', 'server.log']);
  assert.equal(readFileSync(join(dir, 'server.log'), 'utf8'), 'Fehler: ä total = 0\r\n'); // from UTF-16, as PowerShell writes it
  assert.deepEqual((await api('GET', `/tasks/${id}/diff`)).map((f) => f.path), ['shot.txt']);
  assert.deepEqual((await detail(id)).files.map((f) => f.name), ['Screenshot 2026.png', 'Screenshot 2026.png', 'server.log']);
  // A file with a remark reaches the agent too.
  const more = await upload('after.png', PNG);
  await api('POST', `/tasks/${id}/send-back`, { text: `append "x" to shot.txt ![](attachment:${more.id})`, files: [more.id] });
  await until(id, (x) => x.gate === 'final' && x.run.n === 2);
  assert.ok(existsSync(join(dir, 'after.png')));
  // Taking a file away.
  await api('PATCH', `/tasks/${id}`, { files: [log.id] });
  assert.deepEqual((await detail(id)).files.map((f) => f.id), [log.id]);
});

test('in a list, a file goes to the task that shows it, or to all of them', async () => {
  const a = await upload('one.png', PNG), b = await upload('all.log', 'x');
  const ids = await add(`first\n  See ![one](attachment:${a.id})\n\n  \`\`\`\n    kept\n  \`\`\`\nsecond\n  - nested\n    - deeper`, { files: [a.id, b.id], run: false });
  const [x, y] = await Promise.all(ids.map(detail));
  assert.deepEqual([x.files.map((f) => f.name), y.files.map((f) => f.name)], [['one.png', 'all.log'], ['all.log']]);
  assert.match(x.task.body, /```\n {2}kept\n```$/);
  assert.equal(y.task.body, '- nested\n  - deeper');
});

test('files are served so that nothing in them can run in the app', async () => {
  const page = await upload('evil.html', '<script>fetch("/api/stop-all")</script>'), svg = await upload('evil.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), bin = await upload('../../dump<1>.bin', Buffer.from([0, 1, 2, 3])), pic = await upload('p.png', PNG);
  const get = async (f, h) => { const r = await fetch(`${url}/api/files/${f.id}`, { headers: h }); return [r.status, r.headers.get('content-type'), r.headers.get('content-disposition')?.split(';')[0], /sandbox/.test(r.headers.get('content-security-policy') ?? '')]; };
  assert.deepEqual(await get(page), [200, 'text/plain; charset=utf-8', 'inline', true]);
  assert.deepEqual(await get(svg), [200, 'text/plain; charset=utf-8', 'inline', true]);
  assert.deepEqual(await get(bin), [200, 'application/octet-stream', 'attachment', true]);
  assert.deepEqual(await get(pic), [200, 'image/png', 'inline', true]);
  assert.equal((await get(pic, { 'sec-fetch-site': 'cross-site' }))[0], 403);
  assert.ok(!/[/\\<>]/.test(bin.name));
  await assert.rejects(upload('empty.txt', ''), /is empty/);
  await assert.rejects(upload('huge.log', Buffer.alloc(50_000_001, 97)), /up to 50 MB/);
  assert.equal((await fetch(`${url}/api/files?name=x`, { method: 'POST', body: 'x' })).status, 403);
  // Only a file that no task uses can be thrown away.
  await api('DELETE', `/files/${pic.id}`);
  assert.equal((await get(pic))[0], 404);
  const used = (await detail(1)).files[0];
  await api('DELETE', `/files/${used.id}`);
  assert.equal((await get(used))[0], 200);
});

// ── plan approval ─────────────────────────────────────────────────────
test('with plan approval on, no way of working reaches the code before you approve the plan', async () => {
  await api('PATCH', '/settings', { approveSpec: 'always' });
  for (const [flow, before] of [['quick', ['spec']], ['auto', ['triage', 'spec']], ['full', ['triage', 'spec']]]) {
    const [id] = await add('tiny: write plan.txt with "1"', { flow });
    let t = await until(id, (x) => x.status === 'review');
    let d = await detail(id);
    assert.deepEqual([t.gate, d.runs.map((r) => r.role)], ['spec', before], flow);
    assert.deepEqual(await api('GET', `/tasks/${id}/diff`), []);
    await assert.rejects(api('POST', `/tasks/${id}/accept`), /no finished result/);
    // Asking for changes makes a new plan, which needs approval again.
    await api('POST', `/tasks/${id}/send-back`, { text: 'Make it shorter' });
    t = await until(id, (x) => x.status === 'review' && x.run.n === before.length + 1);
    assert.deepEqual([t.gate, t.specOk], ['spec', false]);
    await api('POST', `/tasks/${id}/spec`, { text: t.spec });
    await until(id, (x) => x.gate === 'final');
    d = await detail(id);
    assert.equal(d.runs.filter((r) => r.role === 'implement').length, 1);
    // Later rounds do not need a new plan.
    await api('POST', `/tasks/${id}/send-back`, { text: 'append "2" to plan.txt' });
    await until(id, (x) => x.gate === 'final' && x.run.n > d.runs.length);
    assert.equal((await detail(id)).runs.filter((r) => r.role === 'spec').length, 2);
  }
});

test('an approved plan does not cover a task that was rewritten afterwards', async () => {
  await api('PATCH', '/settings', { paused: true });
  const [id] = await add('write old.txt with "1"');
  await api('PATCH', '/settings', { paused: false });
  let t = await until(id, (x) => x.gate === 'spec');
  await api('PATCH', '/settings', { paused: true });
  await api('POST', `/tasks/${id}/spec`, { text: t.spec });
  assert.equal((await task(id)).specOk, true);
  await api('PATCH', `/tasks/${id}`, { title: 'write new.txt with "1"' });
  await api('PATCH', '/settings', { paused: false });
  t = await until(id, (x) => x.gate === 'spec');
  assert.deepEqual((await detail(id)).runs.map((r) => r.role), ['spec', 'spec']);
  await api('PATCH', '/settings', { approveSpec: 'never' });
});

// ── investigations ────────────────────────────────────────────────────
test('a culprit in one repo is shown with its code, and approving it makes a fix task', async () => {
  const shot = await upload('wrong.png', PNG);
  const [id] = await debug('The total is wrong', { body: 'culprit my app|src/total.ts|12\nfix my app|Correct the total|', files: [shot.id] });
  const t = await until(id, (x) => x.gate === 'culprit');
  const r = t.debug.report;
  assert.deepEqual([t.kind, r.found, r.sure, r.culprit.file, r.culprit.line, r.culprit.missing], ['debug', true, 'high', 'src/total.ts', 12, false]);
  assert.deepEqual(r.culprit.code, { from: 8, lines: Array.from({ length: 9 }, (_x, i) => `line ${i + 8}`) });
  assert.match(said(await detail(id)), /Files: wrong\.png/);
  assert.equal(git(app, 'status', '--porcelain'), '');
  assert.equal(git(app, 'branch', '--list', 'factory/*debug*'), '');
  const copy = t.workDir;
  assert.ok(existsSync(copy));
  const { ids: [fix] } = await api('POST', `/tasks/${id}/culprit`, { items: r.fixes.map((f) => ({ ...f, details: 'write fixed.txt with "2"' })), run: true });
  const f = await until(fix, (x) => x.gate === 'final');
  assert.deepEqual([f.parentId, f.title, f.kind], [id, 'Correct the total', 'build']);
  assert.match(f.body, /^write fixed\.txt with "2"\n\n## What causes it\n\nIt says \*\*one\*\*[\s\S]*\*\*Where:\*\* `src\/total\.ts:12`[\s\S]*Found by Fake while looking into #\d+: The total is wrong/);
  assert.deepEqual((await detail(fix)).files.map((x) => x.name), ['wrong.png']);
  assert.deepEqual((await api('GET', `/tasks/${fix}/diff`)).map((x) => x.path), ['fixed.txt']); // nothing of what the debugger changed
  assert.equal((await task(id)).status, 'accepted');
  assert.ok(!existsSync(copy));
  assert.ok(!git(app, 'worktree', 'list').includes('debug-'));
  assert.ok((await api('GET', '/feedback')).some((x) => x.kind === 'culprit' && x.taskId === id));
  await assert.rejects(api('POST', `/tasks/${id}/culprit`, { items: r.fixes }), /not waiting/);
});

test('a fix waits for plan approval like any other task', async () => {
  await api('PATCH', '/settings', { approveSpec: 'always' });
  const [id] = await debug('Wrong again', { body: 'culprit my app|a.txt|1' });
  const t = await until(id, (x) => x.gate === 'culprit');
  assert.equal(t.debug.report.fixes[0].title, 'Fix: The first line is wrong'); // the agent suggested none
  const { ids: [fix] } = await api('POST', `/tasks/${id}/culprit`, { items: t.debug.report.fixes, flow: 'quick', run: true });
  assert.equal((await until(fix, (x) => x.status === 'review')).gate, 'spec');
  await api('PATCH', '/settings', { approveSpec: 'never' });
});

test('no culprit, no fix: you add what you know and the agent goes on in the same copy', async () => {
  const [id] = await debug('Something is off');
  let t = await until(id, (x) => x.gate === 'culprit');
  assert.deepEqual([t.debug.report.found, t.debug.report.next, t.debug.report.fixes], [false, 'Send me the server log.', []]);
  await assert.rejects(api('POST', `/tasks/${id}/culprit`, { items: [{ repoId: repo.id, title: 'x' }] }), /no culprit/);
  const log = await upload('late.log', 'boom');
  await api('POST', `/tasks/${id}/send-back`, { text: 'Here it is. culprit my app|./a.txt:2|2', files: [log.id] });
  t = await until(id, (x) => x.gate === 'culprit' && x.run.n === 2);
  assert.match(said(await detail(id)), /logging added by the debugger/); // the same copy as before
  assert.match(said(await detail(id)), /Files: late\.log/);
  assert.deepEqual([t.debug.report.found, t.debug.report.culprit.file, t.debug.report.culprit.line], [true, 'a.txt', 2]);
  await api('POST', `/tasks/${id}/discard`, { text: 'Never mind', tags: ['Wrong culprit'] });
  t = await task(id);
  assert.deepEqual([t.status, t.workDir], ['discarded', null]);
  await api('DELETE', `/tasks/${id}`);
});

test('questions, unreadable answers and files that do not exist are handled', async () => {
  const [q] = await debug('I need to know');
  let t = await until(q, (x) => x.status === 'review');
  assert.equal(t.run.question, 'Which browser do you use?');
  await api('POST', `/tasks/${q}/send-back`, { text: 'Firefox. culprit my app|ghost.ts|3' });
  t = await until(q, (x) => x.gate === 'culprit');
  assert.deepEqual([t.debug.report.culprit.missing, t.debug.report.culprit.code], [true, null]);
  const [x] = await debug('ramble');
  t = await until(x, (y) => y.gate === 'culprit');
  assert.equal(t.debug.report.found, false);
  assert.match(t.debug.report.cause, /I think it is the database/);
  const [esc] = await debug('outside', { body: 'culprit my app|../../secret.txt|1' });
  t = await until(esc, (y) => y.gate === 'culprit');
  assert.deepEqual([t.debug.report.culprit, t.debug.report.found], [null, true]);
});

test('changes that are not committed can be looked at too, and stay as they were', async () => {
  writeFileSync(join(app, 'a.txt'), 'edited just now\n');
  writeFileSync(join(app, 'brand new.txt'), 'untracked\n');
  const before = git(app, 'status', '--porcelain');
  const [plainId, withId] = [(await debug('as committed'))[0], (await debug('as it is', { uncommitted: true, body: 'culprit my app|brand new.txt|1' }))[0]];
  await until(plainId, (x) => x.gate === 'culprit');
  const t = await until(withId, (x) => x.gate === 'culprit');
  assert.match(said(await detail(plainId)), /a\.txt says one app/);
  assert.match(said(await detail(withId)), /brand new\.txt[\s\S]*a\.txt says edited just now/);
  assert.deepEqual(t.debug.report.culprit.code.lines, ['untracked', '']);
  assert.equal(git(app, 'status', '--porcelain'), before);
  assert.equal(git(app, 'stash', 'list'), '');
  rmSync(join(app, 'brand new.txt')); git(app, 'checkout', '-q', 'a.txt');
  for (const id of [plainId, withId]) await api('POST', `/tasks/${id}/discard`, {});
});

test('several agents look at the same problem; approving one closes the others', async () => {
  const ids = await debug('Two heads', { agentIds: ['fake', 'other'], body: 'culprit my app|a.txt|1' });
  assert.equal(ids.length, 2);
  for (const id of ids) await until(id, (x) => x.gate === 'culprit');
  const [a, b] = await Promise.all(ids.map(detail));
  assert.deepEqual([a.runs[0].agent.name, b.runs[0].agent.name, a.twins, b.twins], ['Fake', 'Other', [ids[1]], [ids[0]]]);
  await api('POST', `/tasks/${ids[1]}/culprit`, { items: b.task.debug.report.fixes, run: false });
  assert.deepEqual((await Promise.all(ids.map(task))).map((t) => t.status), ['discarded', 'accepted']);
  assert.ok(!readdirSync(join(T, 'home/work')).some((f) => ids.some((id) => f === `debug-${id}`)));
});

test('a system is searched across its repos, along the drawing, and the fixes come in order', async () => {
  const { id: map } = await api('POST', '/maps', { name: 'Shop' });
  const g = { nodes: [{ id: 'web', kind: 'ui', name: 'Plain', repoId: plain.id }, { id: 'api', kind: 'service', name: 'Orders', repoId: other.id }, { id: 'q', kind: 'topic', name: 'order-placed' }, { id: 'bill', kind: 'worker', name: 'Billing', repoId: repo.id, path: 'src' }], links: [{ id: 'l1', from: 'web', to: 'api', kind: 'calls', what: 'POST /orders' }, { id: 'l2', from: 'api', to: 'q', kind: 'publishes', what: 'order' }, { id: 'l3', from: 'q', to: 'bill', kind: 'delivers', what: 'order' }] };
  await api('PATCH', `/maps/${map}`, { graph: g });
  await assert.rejects(api('POST', '/debug', { title: 'x', mapId: map, partIds: ['q'] }), /at least one part/);
  const [id] = (await api('POST', '/debug', { title: 'Bills say 0', mapId: map, startId: 'web', body: 'culprit my app|$PWD/orders-api/src/total.ts|3|Orders\nfix orders-api|Send the total|\nfix my app|Read the total|0' })).ids;
  const t = await until(id, (x) => x.gate === 'culprit');
  const d = await detail(id), r = t.debug.report;
  assert.match(said(d), /Folder: my-app, orders-api, plain/);
  // The path wins over the repo the agent named, and the file is found inside that repo.
  assert.deepEqual([r.culprit.repoId, r.culprit.file, r.culprit.partId, r.culprit.code.lines[2]], [other.id, 'src/total.ts', 'api', 'line 3']);
  assert.deepEqual(r.trail, ['web', 'api']);
  assert.deepEqual(r.fixes.map((f) => [f.repoId, f.after]), [[other.id, []], [repo.id, [0]]]);
  const { ids } = await api('POST', `/tasks/${id}/culprit`, { items: r.fixes.map((f, i) => ({ ...f, details: `write fix${i}.txt with "1"` })), run: true });
  await until(ids[0], (x) => x.gate === 'final');
  assert.deepEqual((await task(ids[1])).blockedBy, [ids[0]]);
  assert.match((await task(ids[0])).body, /\*\*Where:\*\* orders-api: `src\/total\.ts:3`/);
  for (const p of [app, api2]) assert.ok(!git(p, 'worktree', 'list').includes(`debug-${id}`), p);
  assert.ok(!existsSync(join(T, 'home/work', `debug-${id}`)));
  // What a running app printed goes along.
  await api('PATCH', `/repos/${plain.id}`, { runCmd: `node -e "console.log('last words')"` });
  await api('POST', `/repos/${plain.id}/start`);
  for (let i = 0; i < 60 && (await api('GET', '/state')).apps.some((a) => a.running); i++) await sleep(50);
  const [again] = (await api('POST', '/debug', { title: 'Once more', mapId: map, partIds: ['web', 'api'] })).ids;
  await until(again, (x) => x.gate === 'culprit');
  assert.match(said(await detail(again)), /Folder: orders-api, plain\nFiles: \. Logs: last words/);
});

test('investigations stay out of the task lists of other parts of the app', async () => {
  const s = await api('GET', '/state');
  assert.ok(s.tasks.some((t) => t.kind === 'debug' && t.debug.report?.found && t.debug.report.evidence.length === 0)); // lists get no code
  await assert.rejects(api('POST', '/debug', { title: '', repoId: repo.id }), /what goes wrong/);
  await assert.rejects(api('POST', '/debug', { title: 'x', repoId: 999 }), /Choose a repo/);
});

// ── drawing ───────────────────────────────────────────────────────────
const graphModule = async () => { const out = join(T, 'graph.mjs'); buildSync({ entryPoints: [join(ROOT, 'server/src/graph.ts')], outfile: out, format: 'esm', bundle: true, logLevel: 'error' }); return import(pathToFileURL(out)); };

test('a drawing keeps async, direction, protocol, boundaries, notes and flows, and the skill explains them', async () => {
  const { id } = await api('POST', '/maps', { name: 'Async shop' });
  const nodes = [
    { id: 'b', kind: 'boundary', name: 'Payments', about: 'Own network', x: 0, y: 0, w: 500, h: 300 }, { id: 'n', kind: 'note', name: 'Note', about: 'Old jobs still run' },
    { id: 'o', kind: 'service', name: 'orders', repoId: other.id, tech: '.NET' }, { id: 't', kind: 'topic', name: 'order-placed', tech: 'Kafka' }, { id: 'w', kind: 'worker', name: 'billing', repoId: repo.id, inside: 'b' },
    { id: 'm', kind: 'mobile', name: 'app' }, { id: 'c', kind: 'cache', name: 'sessions' },
  ];
  const links = [
    { id: '1', from: 'm', to: 'o', kind: 'calls', what: 'POST /orders', protocol: 'gRPC', where: 'orders.proto' }, { id: '2', from: 'o', to: 't', kind: 'publishes', what: 'order placed', notes: 'In order per customer.' }, { id: '3', from: 't', to: 'w', kind: 'delivers', what: 'order placed' },
    { id: '4', from: 'm', to: 'o', kind: 'streams', what: 'live status', dir: 'both', protocol: 'WebSocket' }, { id: '5', from: 'o', to: 'w', kind: 'calls', what: 'refund', async: true }, { id: '6', from: 'o', to: 'n', kind: 'calls' },
  ];
  await api('PATCH', `/maps/${id}`, { graph: { nodes, links, flows: [{ id: 'f', name: 'Place an order', steps: ['1', '2', '3', 'gone'] }], lines: 'step' } });
  const { graph: g, skill } = await api('GET', `/maps/${id}`);
  assert.deepEqual([g.links.length, g.links[3].dir, g.links[1].async, g.links[4].async, g.flows[0].steps, g.lines, g.nodes.find((n) => n.id === 'w').inside], [5, 'both', true, true, ['1', '2', '3'], 'step', 'b']);
  assert.match(skill, /\| order-placed \| topic \| Kafka \|/);
  assert.match(skill, /- Payments \(Own network\): billing/);
  assert.match(skill, /app calls orders: POST \/orders \(gRPC, defined in `orders\.proto`\)/);
  assert.match(skill, /app streams to orders: live status \(WebSocket, in both directions\)/);
  assert.match(skill, /orders calls billing: refund \(does not wait for an answer\)/);
  assert.match(skill, /\*\*order-placed\*\*, a topic, where every subscriber gets each message\. Written by orders \(order placed\)\. Read by billing \(order placed\)\. In order per customer\./);
  assert.match(skill, /### Place an order\n\n1\. app calls orders: POST \/orders[^\n]*\n2\. orders publishes to order-placed: order placed\n3\. order-placed delivers to billing/);
  assert.match(skill, /order placed, provided by orders, used by billing through order-placed/);
  assert.match(skill, /- orders: `npm start`/); // from the repo, because the part has no command of its own
  assert.match(skill, /## Notes from the drawing\n\n- Old jobs still run/);
  assert.ok(!/\| Note \||\| Payments \|/.test(skill));
  // Someone who changes the orders repo hears that billing depends on it, through the topic.
  const [x] = await add('write reach.txt with "1"', { repoId: other.id });
  await until(x, (t) => t.gate === 'final');
  assert.deepEqual((await detail(x)).usedBy, ['Plain', 'Billing', 'app', 'billing']);
});

test('maps from the earlier version keep their meaning', async () => {
  const { clean } = await graphModule();
  const g = clean({ nodes: [{ id: 'a', kind: 'service', name: 'A', repoId: null, path: '', about: '', run: '', x: 1.4, y: 2 }, { id: 'q', kind: 'queue', name: 'Q', x: 0, y: 0 }], links: [{ id: 'l', from: 'a', to: 'q', kind: 'receives', what: 'x', where: '' }, { id: 'k', from: 'a', to: 'q', kind: 'nonsense' }] }, new Set());
  assert.deepEqual([g.links[0].async, g.links[0].dir, g.links[1].kind, g.links[1].async, g.nodes[0].x, g.nodes[0].inside, g.flows, g.lines], [true, 'one', 'calls', false, 1, null, [], 'curve']);
});

test('every template and any scan can be laid out without overlaps, inside its boundaries', async () => {
  const { TEMPLATES, fromTemplate, arrange, clean, mermaid, SIZE, newNode, newLink } = await graphModule();
  const graphs = Object.keys(TEMPLATES).map((k) => [k, fromTemplate(k)]);
  // A tangle: loops, links across boundaries, a boundary in a boundary, an empty one.
  const n = (id, kind, inside = null) => newNode({ id, kind, name: id, inside });
  const l = (from, to, kind = 'calls') => newLink({ from, to, kind });
  const wild = clean({ nodes: [n('in', 'service', 'inner'), n('outer', 'boundary'), n('inner', 'boundary', 'outer'), n('empty', 'boundary'), n('x', 'service'), n('y', 'worker', 'outer'), n('z', 'queue'), n('memo', 'note')], links: [l('x', 'in'), l('in', 'y'), l('y', 'x'), l('y', 'z', 'sends'), l('x', 'z', 'receives')] }, new Set());
  arrange(wild);
  graphs.push(['tangle', wild]);
  for (const [name, g] of graphs) {
    const box = (p) => ({ x: p.x, y: p.y, w: p.w || SIZE.w, h: p.h || SIZE.h });
    const at = new Map(g.nodes.map((p) => [p.id, p]));
    const within = (p, b) => { for (let q = p; q; q = at.get(q.inside)) if (q.inside === b.id) return true; return false; };
    for (const a of g.nodes) {
      if (a.inside) { const o = box(at.get(a.inside)), i = box(a); assert.ok(i.x > o.x && i.y > o.y && i.x + i.w < o.x + o.w && i.y + i.h < o.y + o.h, `${name}: ${a.name} sticks out`); }
      for (const b of g.nodes) if (a.id < b.id && !within(a, b) && !within(b, a)) { const p = box(a), q = box(b); assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, `${name}: ${a.name} and ${b.name} overlap`); }
    }
    assert.equal((mermaid(g).match(/subgraph/g) ?? []).length, (mermaid(g).match(/^\s*end$/gm) ?? []).length);
  }
  const looped = clean({ nodes: [{ id: 'a', kind: 'boundary', inside: 'b' }, { id: 'b', kind: 'boundary', inside: 'a' }] }, new Set());
  assert.ok(looped.nodes.some((p) => p.inside === null));
  assert.match(mermaid(fromTemplate('reply')), /-\.->\|"request"\|/);
  const { id } = await api('POST', '/maps', { name: 'From a template', template: 'micro' });
  assert.equal((await api('GET', `/maps/${id}`)).graph.nodes.filter((p) => p.kind === 'boundary').length, 2);
});
