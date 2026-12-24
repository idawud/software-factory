// Your own apps, started with the run command you saved for a repo. They run in the repo's own folder.
import type { ChildProcess } from 'node:child_process';
import { changed, send } from './bus.ts';
import { killTree, startShell } from './proc.ts';
import { redact } from './redact.ts';
import { secretEnv } from './secrets.ts';
import { now, repo, UserError } from './store.ts';

interface App { child: ChildProcess; command: string; out: string; startedAt: number; endedAt: number | null; code: number | null; stopped: boolean; url: string }
const apps = new Map<number, App>(); // by repo id
const KEEP = 200_000;

export const appList = () => [...apps].map(([repoId, a]) => ({ repoId, command: a.command, running: a.endedAt === null, startedAt: a.startedAt, endedAt: a.endedAt, code: a.code, stopped: a.stopped, url: a.endedAt === null ? a.url : '' }));
export const appOutput = (repoId: number) => apps.get(repoId)?.out ?? '';

export function startApp(repoId: number) {
  const r = repo(repoId);
  if (!r) throw new UserError('That repo is not registered any more.');
  if (!r.runCmd) throw new UserError('Set a run command for this repo first.');
  if (apps.get(repoId)?.endedAt === null) throw new UserError(`${r.name} is already running.`);
  const child = startShell(r.runCmd, r.path, { ...secretEnv(repoId, 'commands') });
  const a: App = { child, command: r.runCmd, out: '', startedAt: now(), endedAt: null, code: null, stopped: false, url: '' };
  apps.set(repoId, a);
  const add = (d: string) => {
    const text = redact(d.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''));
    a.out = (a.out + text).slice(-KEEP);
    if (!a.url) {
      const m = a.out.match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d+[^\s"'<>)]*/);
      if (m) { a.url = m[0].replace(/0\.0\.0\.0|\[::1?\]/, 'localhost'); changed(); }
    }
    send('output', { repoId, text });
  };
  const end = (code: number | null, extra = '') => {
    if (a.endedAt !== null) return;
    if (extra) add(extra);
    a.endedAt = now();
    a.code = code;
    changed();
  };
  child.stdout!.setEncoding('utf8').on('data', add);
  child.stderr!.setEncoding('utf8').on('data', add);
  child.on('error', (e) => end(null, e.message));
  child.on('close', (code) => end(code));
  changed();
}

export function stopApp(repoId: number) {
  const a = apps.get(repoId);
  if (!a || a.endedAt !== null) return;
  a.stopped = true;
  killTree(a.child);
}

/** When the factory closes, whatever it started closes too. */
export async function stopApps() {
  const on = [...apps].filter(([, a]) => a.endedAt === null);
  for (const [id] of on) stopApp(id);
  for (let i = 0; i < 50 && on.some(([, a]) => a.endedAt === null); i++) await new Promise((r) => setTimeout(r, 100));
}
