// A pretend command-line agent for tests: reads a prompt on standard input, plays the role it is given and follows simple orders in the task.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

let p = '';
for await (const c of process.stdin) p += c;
const resumed = process.argv.includes('--resume');
const title = p.match(/# Task\n(?:The text below[^\n]*\n\n)?([^\n]*)/)?.[1] ?? '';
const role = p.match(/^Your role: (\w+)/)?.[1] ?? (/"needs_spec"/.test(p) ? 'Triage' : /"verdict"/.test(p) ? 'Review' : /Reply with the plan itself/.test(p) ? 'Spec' : 'Implement');
const say = (s) => console.log(s);
const json = (o) => say('Here is my answer.\n```json\n' + JSON.stringify(o, null, 1) + '\n```');
const note = (f) => (existsSync(`.factory/${f}`) ? readFileSync(`.factory/${f}`, 'utf8') : '');

if (/meddle/.test(title) && role !== 'Implement') writeFileSync('meddled.txt', 'I should not do this\n');

const roles = {
  Triage() {
    if (/mumble/.test(title) && !/could not be read/.test(p)) return say('It is fine, just do it.');
    if (/unclear/.test(title) && !/blue/.test(p)) return json({ clear: false, question: 'Which colour?', size: 'small' });
    json({ clear: true, size: /tiny/.test(title) || !title ? 'small' : /big/.test(title) ? 'large' : 'medium', needs_spec: /big/.test(title), needs_design: /screen/.test(title), other_repos: /across/.test(title) ? ['plain'] : [], reason: 'Looked at the code.' });
  },
  Spec() { say(/shorter/.test(p) ? '## Plan\nShort version.' : '## Plan\n1. Change the file.\n2. Test it.'); },
  Design() {
    mkdirSync('.factory/design', { recursive: true });
    writeFileSync('.factory/design/option-1.html', '<title>List first</title><h1>List</h1>');
    writeFileSync('.factory/design/option-2.html', '<title>Map first</title><h1>Map</h1>');
    say('Two options.');
  },
  Review() {
    const d = note('change.diff');
    json(/^\+.*BUG/m.test(d) ? { verdict: 'changes', summary: 'One problem.', findings: [{ severity: 'must', file: 'x.txt', line: 1, text: 'Remove the word BUG' }] } : { verdict: 'approve', summary: 'Looks right.', findings: [{ severity: 'nit', text: 'Could be shorter' }] });
  },
  Foreman() {
    say(`Folders: ${readdirSync('.').filter((f) => f !== '.factory').sort().join(', ')}`);
    json({ reason: 'The API comes first.', tasks: [{ repo: 'my app', title: 'write api.txt with "v2"', details: 'Provide the route', after: [] }, { repo: 'plain', title: 'write client.txt with "uses v2"', details: 'Call the route', after: [0] }] });
  },
  Mapper() {
    json({ nodes: [{ name: 'My App', kind: 'service', repo: 'my app', about: 'Takes orders' }, { name: 'Plain', kind: 'ui', repo: 'plain', about: 'The site', run: 'npm start' }, { name: 'Orders DB', kind: 'database' }], links: [{ from: 'Plain', to: 'My App', kind: 'calls', what: 'POST /orders', where: 'openapi.yaml' }, { from: 'My App', to: 'Orders DB', kind: 'reads', what: 'orders table' }, { from: 'Nobody', to: 'My App' }] });
  },
  Coach() {
    const ids = [...p.matchAll(/^\[(\d+)\]/gm)].map((m) => Number(m[1]));
    json({ proposals: [{ target: 'role:implement', title: 'Always write notes', why: 'You asked for notes more than once.', evidence: ids.slice(-3), text: 'Follow the conventions of the code. Always add NOTES.md.' }, { target: 'role:nonsense', title: 'x', evidence: ids, text: 'y' }, { target: 'role:spec', title: 'No evidence', evidence: [999999], text: 'z' }] });
  },
  Scorer() { const a = note('attempt.diff') || note('change.diff'); json({ score: /NOTES\.md/.test(a) ? 0.9 : 0.4, reason: /NOTES\.md/.test(a) ? 'Has notes.' : 'No notes.' }); },
  async Implement() {
    say(`\x1b[32mWorking\x1b[0m${resumed ? ' (continued)' : ''}`);
    if (/^hang/.test(title)) { spawn(process.execPath, ['-e', `setTimeout(()=>{},60000) // child of ${process.cwd()}`], { stdio: 'ignore' }); await new Promise((r) => setTimeout(r, 60_000)); }
    if (/crash/.test(title)) { console.error('Something broke inside the agent'); process.exit(3); }
    if (/leak/.test(p)) say('GITHUB_TOKEN=' + 'ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789 password in env: API_KEY="supersecretvalue"');
    if (/show env/.test(title)) say(`agent sees ${process.env.FOR_AGENT ?? 'nothing'} and ${process.env.FOR_CHECKS ?? 'nothing'}`);
    if (/ask first/.test(p) && !/cents/.test(p)) return say('I need to know one thing.\nQUESTION: Are prices in pounds or cents?');
    for (const m of p.matchAll(/write (\S+) with "([^"]*)"/g)) { writeFileSync(m[1], m[2] + '\n'); say(`Wrote ${m[1]}`); }
    for (const m of p.matchAll(/append "([^"]*)" to (\S+)/g)) { appendFileSync(m[2], m[1] + '\n'); say(`Changed ${m[2]}`); }
    if (/Remove the word BUG/.test(p)) writeFileSync('x.txt', 'clean\n');
    if (/These checks failed/.test(p) && existsSync('bad.txt') && !/stubborn/.test(readFileSync('bad.txt', 'utf8'))) { const { rmSync } = await import('node:fs'); rmSync('bad.txt'); writeFileSync('good.txt', 'fixed\n'); }
    if (/Always add NOTES\.md/.test(p)) writeFileSync('NOTES.md', 'notes\n');
    say('Summary: finished the task.');
  },
};
await roles[role]();
