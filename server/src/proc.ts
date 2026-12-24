import crossSpawn from 'cross-spawn';
import { execFile, spawn, type ChildProcess } from 'node:child_process';

const WIN = process.platform === 'win32';

/** Environment for child agents, without the markers of a session this app may itself have been started from. */
export function childEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra };
  for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_CHILD_SESSION', 'NODE_OPTIONS'])
    if (!(k in extra)) delete env[k];
  return env;
}

/** Starts an agent CLI. cross-spawn finds .cmd shims on Windows and quotes their arguments. */
export function start(cmd: string, args: string[], opts: { cwd: string; env?: Record<string, string> }): ChildProcess {
  return crossSpawn(cmd, args, {
    cwd: opts.cwd,
    env: childEnv(opts.env),
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    detached: !WIN, // own process group, so the whole tree can be stopped
  });
}

export function startShell(command: string, cwd: string, env: Record<string, string> = {}): ChildProcess {
  return spawn(command, { cwd, env: childEnv(env), shell: true, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: !WIN });
}

/** Stops a process and everything it started. */
export function killTree(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode) return;
  if (WIN) {
    execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    return;
  }
  const pid = child.pid;
  const signal = (s: NodeJS.Signals) => { try { process.kill(-pid, s); } catch { /* already gone */ } };
  signal('SIGTERM');
  setTimeout(() => signal('SIGKILL'), 4000).unref();
}

/** Ends what a finished program left running in its own process group. On Windows, children cannot be found once their parent is gone. */
export function endLeftovers(child: ChildProcess) {
  if (WIN || !child.pid) return;
  try { process.kill(-child.pid, 'SIGTERM'); } catch { /* nothing is left */ }
}

export function capture(cmd: string, args: string[], opts: { cwd?: string; timeoutMs?: number; input?: string } = {}): Promise<{ code: number | null; out: string; err: string; missing: boolean }> {
  return new Promise((resolve) => {
    let out = '', err = '', done = false;
    const finish = (code: number | null, missing = false) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ code, out, err, missing });
    };
    const child = crossSpawn(cmd, args, { cwd: opts.cwd, env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: !WIN });
    child.stdin!.on('error', () => { /* it did not want any input */ });
    child.stdin!.end(opts.input ?? '');
    const timer = setTimeout(() => { killTree(child); finish(null); }, opts.timeoutMs ?? 15_000);
    child.stdout!.on('data', (d) => (out += d));
    child.stderr!.on('data', (d) => (err += d));
    child.on('error', (e: NodeJS.ErrnoException) => { err += e.message; finish(null, e.code === 'ENOENT'); });
    child.on('close', (code) => finish(code));
  });
}

/** Splits a stream into lines without breaking multi-byte characters. */
export function onLines(stream: NodeJS.ReadableStream, fn: (line: string) => void) {
  stream.setEncoding('utf8');
  let buf = '';
  stream.on('data', (d: string) => {
    buf += d;
    let i: number;
    while ((i = buf.indexOf('\n')) >= 0) {
      fn(buf.slice(0, i).replace(/\r$/, ''));
      buf = buf.slice(i + 1);
    }
  });
  stream.on('end', () => { if (buf) fn(buf.replace(/\r$/, '')); buf = ''; });
}
