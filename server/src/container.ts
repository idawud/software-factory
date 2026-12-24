// Runs an agent, its setup and its checks inside a Docker container that sees only the working copy.
import { existsSync, mkdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { DIST } from './paths.ts';
import { capture, childEnv } from './proc.ts';
import { settings } from './store.ts';

export const HOME_VOLUME = 'software-factory-home';
const docker = () => process.env.FACTORY_DOCKER || 'docker';

export interface Box { name: string; dir: string; cwd: string; runDir: string | null }
const inside = (base: string, at: string, path: string) => { const r = relative(base, path); return r ? `${at}/${r.split(sep).join('/')}` : at; };

/** Turns a command for this computer into the same command inside a container. */
export function wrap(cmd: string, args: string[], env: Record<string, string>, box: Box): { cmd: string; args: string[]; env: Record<string, string> } {
  const s = settings();
  const swap = (v: string) => {
    let out = v.replaceAll(box.dir, '/work');
    if (box.runDir) out = out.replaceAll(box.runDir, '/factory');
    // Paths below a mounted folder also need forward slashes.
    return /^\/(work|factory)/.test(out) ? out.replaceAll('\\', '/') : out;
  };
  const full: Record<string, string> = {};
  // A model server on this computer has another name from inside a container.
  for (const [k, v] of Object.entries(env)) full[k] = v.replace(/\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/, '//host.docker.internal');
  if (args.includes('--local-provider')) full.CODEX_OSS_BASE_URL ??= `http://host.docker.internal:${args[args.indexOf('--local-provider') + 1] === 'lmstudio' ? 1234 : 11434}/v1`;
  full.HOME = '/home/agent';
  const out = [
    'run', '--rm', '-i', '--init', '--name', box.name,
    '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '1024', '--memory', s.containerMemory,
    '--add-host', 'host.docker.internal:host-gateway',
    '--mount', `type=bind,source=${box.dir},target=/work`,
    '--mount', `type=volume,source=${HOME_VOLUME},target=/home/agent`,
    '--workdir', inside(box.dir, '/work', box.cwd),
  ];
  if (box.runDir) out.push('--mount', `type=bind,source=${box.runDir},target=/factory,readonly`);
  if (process.getuid && process.getgid) out.push('--user', `${process.getuid()}:${process.getgid()}`);
  // Values travel through the environment, so they do not show up in the process list.
  for (const k of Object.keys(full)) out.push('--env', k);
  return { cmd: docker(), args: [...out, s.containerImage, cmd, ...args.map(swap)], env: full };
}

export const killBox = (name: string) => { void capture(docker(), ['kill', name], { timeoutMs: 20_000 }); };

export async function containerStatus(): Promise<{ state: 'none' | 'off' | 'noimage' | 'ready'; login: string }> {
  const s = settings();
  const login = `docker run -it --rm -v ${HOME_VOLUME}:/home/agent ${s.containerImage} claude`;
  const v = await capture(docker(), ['version', '--format', '{{.Server.Version}}'], { timeoutMs: 15_000 });
  if (v.missing) return { state: 'none', login };
  if (v.code !== 0) return { state: 'off', login };
  const i = await capture(docker(), ['image', 'inspect', s.containerImage, '--format', '{{.Id}}'], { timeoutMs: 15_000 });
  return { state: i.code === 0 ? 'ready' : 'noimage', login };
}

export function buildImage(onLine: (s: string) => void): Promise<boolean> {
  const dir = join(DIST, '..', 'docker');
  if (!existsSync(join(dir, 'Dockerfile'))) mkdirSync(dir, { recursive: true });
  return new Promise((resolve) => {
    const c = spawn(docker(), ['build', '--progress', 'plain', '-t', settings().containerImage, dir], { env: childEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const on = (d: Buffer) => { const l = d.toString().trim().split('\n').at(-1); if (l) onLine(l.slice(0, 300)); };
    c.stdout.on('data', on);
    c.stderr.on('data', on);
    c.on('error', () => resolve(false));
    c.on('close', (code) => resolve(code === 0));
  });
}
