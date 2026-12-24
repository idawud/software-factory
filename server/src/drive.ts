// One agent process from start to finish.
import { appendFile, mkdirSync, rmSync } from 'node:fs';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { adapters } from './adapters/index.ts';
import { killBox, wrap, type Box } from './container.ts';
import { LOGS, TMP } from './paths.ts';
import { childEnv, endLeftovers, killTree, onLines, start, startShell } from './proc.ts';
import { redact } from './redact.ts';
import * as store from './store.ts';
import type { Agent, AgentEvent, RunStatus } from './types.ts';

/** Something that can be stopped while it runs. */
export interface Handle { runId: number; token: string; child: ChildProcess | null; box: string | null; halt: { status: RunStatus; reason: string } | null }

let baseUrl = '';
export const setBaseUrl = (u: string) => (baseUrl = u);

export interface DriveInput {
  agent: Agent; model: string | null; prompt: string; resume: string | null; cwd: string; log: (e: AgentEvent) => void;
  readOnly?: boolean; unattended?: boolean; secrets?: Record<string, string>;
  /** The working copy to mount, when this runs in a container. */
  containerDir?: string | null;
  /** Pictures to show the agent, relative to its folder. */
  images?: string[];
}
export interface Usage { tokensIn: number; tokensOut: number; costUsd: number | null; sessionCostUsd: number | null }
export interface DriveResult { ok: boolean; why: string; code: number | null; sessionId: string | null; model: string | null; finalText: string; usage: Usage }

export const runDirOf = (id: number) => join(TMP, String(id));
export const dropRunDir = (id: number) => rmSync(runDirOf(id), { recursive: true, force: true });

/** `spentBefore` is what a continued session had already cost, because Claude Code reports the running total. */
export async function drive(l: Handle, o: DriveInput, spentBefore = 0): Promise<DriveResult> {
  const runDir = runDirOf(l.runId);
  mkdirSync(runDir, { recursive: true, mode: 0o700 });
  const adapter = adapters[o.agent.kind];
  const contained = !!o.containerDir;
  let agent = o.agent;
  if (contained && agent.kind !== 'custom') agent = { ...agent, config: { ...agent.config, command: adapter.defaultCommand } }; // a path on this computer means nothing in there
  const plan = adapter.launch({ agent, model: o.model, prompt: o.prompt, resume: o.resume, cwd: o.cwd, runDir, bridge: o.unattended ? null : { url: baseUrl, token: l.token }, readOnly: !!o.readOnly, contained, images: o.images ?? [] });
  let run = { cmd: plan.cmd, args: plan.args, env: { ...o.secrets, ...plan.env } };
  if (contained) {
    const box: Box = { name: `factory-${Math.abs(l.runId)}-${Date.now().toString(36)}`, dir: o.containerDir!, cwd: o.cwd, runDir };
    run = wrap(run.cmd, run.args, run.env, box);
    l.box = box.name;
  }
  const parse = adapter.parser();
  const rawLog = join(LOGS, `run-${l.runId}.log`);

  let sessionId = plan.sessionId, model: string | null = null, stderr = '';
  let result: Extract<AgentEvent, { type: 'result' }> | null = null;
  const texts: string[] = [];
  const usage: Usage = { tokensIn: 0, tokensOut: 0, costUsd: null, sessionCostUsd: null };

  const child = start(run.cmd, run.args, { cwd: o.cwd, env: run.env });
  l.child = child;
  const code = await new Promise<number | null>((resolve, reject) => {
    child.on('error', (e: NodeJS.ErrnoException) =>
      reject(new Error(e.code === 'ENOENT' ? `The command "${run.cmd}" was not found. Install it, or set its full path on the Agents screen.` : e.message)));
    onLines(child.stdout!, (line) => {
      appendFile(rawLog, redact(line) + '\n', () => {});
      for (const e of parse(line)) {
        if (e.type === 'session') { sessionId = e.id; model = e.model ?? model; store.updateRun(l.runId, { sessionId, ...(model ? { model } : {}) }); }
        else if (e.type === 'usage') { usage.tokensIn += e.tokensIn; usage.tokensOut += e.tokensOut; usage.costUsd = e.costUsd ?? usage.costUsd; usage.sessionCostUsd = e.sessionCostUsd ?? usage.sessionCostUsd; }
        else if (e.type === 'result') result = e;
        else {
          if (e.type === 'text' && !e.sub) texts.push(e.text);
          o.log(e);
        }
      }
    });
    onLines(child.stderr!, (line) => {
      stderr = (stderr + line + '\n').slice(-8000);
      appendFile(rawLog, redact(`[stderr] ${line}`) + '\n', () => {});
    });
    child.stdin!.on('error', () => { /* the agent closed its input early; its exit code says why */ });
    if (plan.stdin != null) child.stdin!.write(plan.stdin);
    child.stdin!.end();
    child.on('close', (c) => resolve(c));
    // A server that the agent forgot to stop can keep the output open. The agent itself is done, so do not wait for that.
    child.on('exit', () => setTimeout(() => { endLeftovers(child); child.stdout?.destroy(); child.stderr?.destroy(); }, 5000).unref());
  }).finally(() => { l.child = null; l.box = null; endLeftovers(child); });

  if (usage.costUsd === null && usage.sessionCostUsd !== null) usage.costUsd = Math.max(0, usage.sessionCostUsd - spentBefore);
  const r = result as Extract<AgentEvent, { type: 'result' }> | null;
  const finalText = r?.text || (o.agent.kind === 'custom' ? texts.slice(-400).join('\n') : texts.at(-1) ?? '');
  const ok = r ? r.ok : code === 0;
  const why = ok ? '' : (r && !r.ok && r.text) || stderr.replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').slice(-15).join('\n') || `The agent ended with code ${code}.`;
  return { ok, why, code, sessionId, model, finalText, usage };
}

/** Runs one of your own commands: setup or a check. */
export function shell(l: Handle, command: string, cwd: string, env: Record<string, string>, containerDir: string | null): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    if (containerDir) {
      const box: Box = { name: `factory-${Math.abs(l.runId)}-${Date.now().toString(36)}`, dir: containerDir, cwd, runDir: null };
      const w = wrap('sh', ['-c', command], env, box);
      l.box = box.name;
      child = spawn(w.cmd, w.args, { cwd, env: childEnv(w.env), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
    } else child = startShell(command, cwd, env);
    l.child = child;
    let out = '';
    const add = (d: string) => { out = (out + d).slice(-200_000); };
    child.stdout!.setEncoding('utf8').on('data', add);
    child.stderr!.setEncoding('utf8').on('data', add);
    const end = (code: number | null, extra = '') => { l.child = null; l.box = null; resolve({ code, out: (out + extra).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '') }); };
    child.on('error', (e) => end(127, e.message));
    child.on('close', (code) => end(code));
  });
}

export function halt(l: Handle, status: RunStatus, reason: string) {
  if (l.halt) return;
  l.halt = { status, reason };
  if (l.box) killBox(l.box);
  if (l.child) killTree(l.child);
}

/** Agent settings are stored with every run so results can be compared later, but not their secrets. */
export function withoutSecrets(a: Agent): Agent {
  const env = Object.fromEntries(Object.entries(a.config.env ?? {}).map(([k, v]) => [k, /KEY|TOKEN|SECRET|PASS/i.test(k) && v ? '[hidden]' : v]));
  return { ...a, config: { ...a.config, ...(a.config.env ? { env } : {}) } };
}
