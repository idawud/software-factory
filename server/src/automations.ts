// Things that add tasks by themselves: a schedule, or issues on GitHub.
import { changed } from './bus.ts';
import { all, get, run as sql } from './db.ts';
import { list, str } from './json.ts';
import { capture } from './proc.ts';
import { tick } from './runner.ts';
import * as store from './store.ts';
import { UserError } from './store.ts';
import type { Flow } from './types.ts';
import { githubRepo } from './workspace.ts';

export interface AutoConfig {
  repoId: number; agentId: string | null; flow: Flow; run: boolean;
  /** schedule */
  repeat?: 'hours' | 'daily' | 'weekdays' | 'weekly'; time?: string; day?: number; hours?: number; text?: string; inOrder?: boolean; catchUp?: boolean;
  /** github */
  label?: string; minutes?: number; seen?: number[];
}
export interface Automation { id: number; name: string; kind: 'schedule' | 'github'; enabled: boolean; config: AutoConfig; nextAt: number | null; lastAt: number | null; lastResult: string }

const toAuto = (r: any): Automation => ({ id: r.id, name: r.name, kind: r.kind, enabled: !!r.enabled, config: JSON.parse(r.config), nextAt: r.next_at, lastAt: r.last_at, lastResult: r.last_result });
export const automations = () => all('SELECT * FROM automations ORDER BY id').map(toAuto);
const one = (id: number) => { const r = get('SELECT * FROM automations WHERE id = ?', id); if (!r) throw new UserError('That automation does not exist any more.'); return toAuto(r); };

/** The next time after `from`, in this computer's own time zone. */
export function nextTime(kind: Automation['kind'], c: AutoConfig, from: number): number {
  if (kind === 'github') return from + Math.max(5, c.minutes || 15) * 60_000;
  if (c.repeat === 'hours') return from + Math.max(1, c.hours || 1) * 3_600_000;
  const [h, m] = (c.time ?? '09:00').split(':').map(Number);
  const d = new Date(from);
  d.setHours(h, m, 0, 0);
  for (let i = 0; i < 9; i++) {
    const day = d.getDay();
    if (d.getTime() > from && (c.repeat === 'daily' || (c.repeat === 'weekdays' && day >= 1 && day <= 5) || (c.repeat === 'weekly' && day === (c.day ?? 1)))) return d.getTime();
    d.setDate(d.getDate() + 1);
    d.setHours(h, m, 0, 0); // again, because the clock may have changed overnight
  }
  return from + 86_400_000;
}

export async function saveAutomation(id: number | null, p: { name?: string; kind?: Automation['kind']; enabled?: boolean; config?: Partial<AutoConfig> }) {
  const old = id ? one(id) : null;
  const kind = old?.kind ?? p.kind;
  if (kind !== 'schedule' && kind !== 'github') throw new UserError('Unknown kind of automation.');
  const c = { agentId: null, flow: store.settings().defaultFlow, run: kind === 'schedule', ...old?.config, ...p.config } as AutoConfig;
  const name = (p.name ?? old?.name ?? '').trim();
  if (!name) throw new UserError('Give the automation a name.');
  const repo = store.repo(c.repoId);
  if (!repo) throw new UserError('Choose a repo.');
  if (kind === 'schedule') {
    if (!c.text?.trim()) throw new UserError('Write at least one task.');
    if (c.repeat !== 'hours' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(c.time ?? '')) throw new UserError('Choose a time.');
  } else {
    // Only people with access to a repository can add labels, so a label is what keeps strangers from giving you work.
    if (!c.label?.trim()) throw new UserError('Choose a label. Only issues with that label are imported.');
    if (!old && !(await githubRepo(repo.path))) throw new UserError(`${repo.name} has no GitHub address as its "origin" remote.`);
  }
  const enabled = p.enabled ?? old?.enabled ?? true;
  const timing = !old || p.config || (p.enabled && !old.enabled);
  const next = enabled ? (timing ? (kind === 'github' ? store.now() : nextTime(kind, c, store.now())) : old!.nextAt) : null;
  if (id) sql('UPDATE automations SET name = ?, enabled = ?, config = ?, next_at = ? WHERE id = ?', name, enabled ? 1 : 0, JSON.stringify(c), next, id);
  else id = sql('INSERT INTO automations (name, kind, enabled, config, next_at, created_at) VALUES (?, ?, ?, ?, ?, ?)', name, kind, enabled ? 1 : 0, JSON.stringify(c), next, store.now()).id;
  changed();
  return { id };
}
export const deleteAutomation = (id: number) => { sql('DELETE FROM automations WHERE id = ?', id); changed(); };

export async function runNow(id: number): Promise<string> {
  const a = one(id);
  let result: string;
  try { result = a.kind === 'schedule' ? schedule(a) : await github(a); }
  catch (e) { result = `Failed: ${(e as Error).message}`; }
  // The settings may have been edited while this was running, so only the outcome is written.
  sql('UPDATE automations SET last_at = ?, last_result = ?, next_at = CASE WHEN enabled = 1 THEN ? ELSE NULL END WHERE id = ?', store.now(), result.slice(0, 500), nextTime(a.kind, a.config, store.now()), id);
  changed();
  tick();
  return result;
}

function schedule(a: Automation): string {
  const c = a.config;
  // A schedule must not pile up work that nobody has looked at.
  const open = store.tasks().filter((t) => t.source?.kind === 'schedule' && t.source.ref === `schedule:${a.id}` && !['accepted', 'discarded'].includes(t.status));
  if (open.length) return `Skipped, because ${open.map((t) => '#' + t.id).join(', ')} from last time ${open.length === 1 ? 'is' : 'are'} still open.`;
  const items = parseList(c.text ?? '');
  const ids = items.map((it) => store.createTask({ ...it, repoId: c.repoId, agentId: c.agentId, flow: c.flow, source: { kind: 'schedule', ref: `schedule:${a.id}`, trusted: true } }));
  if (c.inOrder) ids.forEach((t, i) => i && store.setDeps(t, [ids[i - 1]]));
  if (c.run) ids.forEach((t) => store.enqueue(t));
  store.audit(a.name, 'Added tasks', ids.map((t) => '#' + t).join(', '));
  return `Added ${ids.length} ${ids.length === 1 ? 'task' : 'tasks'}`;
}

async function github(a: Automation): Promise<string> {
  const c = a.config;
  const repo = store.repo(c.repoId);
  if (!repo) throw new Error('Its repo is not registered any more.');
  const where = await githubRepo(repo.path);
  if (!where) throw new Error('The repo has no GitHub address as its "origin" remote.');
  const r = await capture('gh', ['issue', 'list', '--repo', where, '--label', c.label!, '--state', 'open', '--limit', '50', '--json', 'number,title,body,url'], { cwd: repo.path, timeoutMs: 60_000 });
  if (r.missing) throw new Error('The GitHub command "gh" is not installed.');
  if (r.code !== 0) throw new Error(r.err.trim().split('\n')[0] || 'gh failed.');
  const seen = new Set(c.seen ?? []);
  const ids: number[] = [];
  for (const i of list(JSON.parse(r.out || '[]')).reverse()) {
    if (!Number.isInteger(i.number) || seen.has(i.number)) continue;
    seen.add(i.number);
    const id = store.createTask({ title: str(i.title, 200) || `Issue ${i.number}`, body: str(i.body, 20_000), repoId: c.repoId, agentId: c.agentId, flow: c.flow, source: { kind: 'github', ref: `${where}#${i.number}`, url: str(i.url, 300), trusted: false } });
    if (c.run) store.enqueue(id);
    ids.push(id);
  }
  if (ids.length) {
    sql('UPDATE automations SET config = json_set(config, ?, json(?)) WHERE id = ?', '$.seen', JSON.stringify([...seen].slice(-2000)), a.id);
    store.audit(a.name, 'Imported issues', ids.map((t) => '#' + t).join(', '));
  }
  return ids.length ? `Added ${ids.length} ${ids.length === 1 ? 'task' : 'tasks'}` : 'Nothing new';
}

/** One task per line. Indented lines belong to the task above them. */
export function parseList(text: string): { title: string; body: string }[] {
  const out: { title: string; body: string }[] = [];
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    if (!raw.trim()) continue;
    const line = raw.trim().replace(/^(?:[-*•]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)/, '');
    if (/^\s{2,}|^\t/.test(raw) && out.length) out.at(-1)!.body += (out.at(-1)!.body ? '\n' : '') + raw.trim();
    else if (line) out.push({ title: line, body: '' });
  }
  return out;
}

let busy = false;
export async function heartbeat() {
  if (busy) return;
  busy = true;
  try { for (const a of automations()) if (a.enabled && a.nextAt && a.nextAt <= store.now()) await runNow(a.id); }
  finally { busy = false; }
}

/** What was due while the app was closed: run it once if you asked for that, otherwise wait for the next time. */
export function startAutomations() {
  for (const a of automations()) {
    if (a.enabled && a.nextAt && a.nextAt < store.now() && a.kind === 'schedule' && !a.config.catchUp)
      sql('UPDATE automations SET next_at = ?, last_result = ? WHERE id = ?', nextTime(a.kind, a.config, store.now()), 'Missed, because the factory was closed', a.id);
  }
  setInterval(() => void heartbeat(), 20_000).unref();
  void heartbeat();
}
