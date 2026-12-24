// Checks one agent on this computer: is it installed, does it answer, does it remember, can it ask permission, does it stop.
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { adapters } from './adapters/index.ts';
import { LOGS, TMP } from './paths.ts';
import { capture, killTree } from './proc.ts';
import { drive, dropRunDir } from './drive.ts';
import type { Agent, AgentEvent } from './types.ts';
import { git } from './workspace.ts';

export interface Step { key: string; label: string; state: 'running' | 'ok' | 'fail' | 'skip'; detail: string }

/** Permission requests made during a test are answered here instead of in the Inbox. */
export const testTokens = new Map<string, { asked: number }>();

export interface Detected { found: boolean; version: string; problem: string; models: string[] }

/** Is the command installed, and for local models: is the model server running, and does it have the model? */
export async function detect(agent: Agent): Promise<Detected> {
  const cmd = agent.config.command || adapters[agent.kind].defaultCommand;
  if (!cmd) return { found: false, version: '', problem: 'Set a command first', models: [] };
  const [r, server] = await Promise.all([capture(cmd, ['--version'], { timeoutMs: 20_000 }), localServer(agent)]);
  // On Windows a missing command can be reported by the shell instead of as an error code.
  const missing = r.missing || (r.code !== 0 && /not recognized|not found|ENOENT/i.test(r.err));
  if (missing) return { found: false, version: '', problem: `${cmd} is not installed`, models: server?.models ?? [] };
  return { found: true, version: (r.out || r.err).trim().split('\n')[0].slice(0, 80), problem: server?.problem ?? '', models: server?.models ?? [] };
}

async function localServer(agent: Agent): Promise<{ problem: string; models: string[] } | null> {
  const c = agent.config;
  const base = c.env?.ANTHROPIC_BASE_URL;
  const ollama = c.localProvider === 'ollama' || /:11434\b/.test(base ?? '');
  if (!ollama && c.localProvider !== 'lmstudio') return null;
  const name = ollama ? 'Ollama' : 'LM Studio';
  const url = ollama ? `${(base || 'http://127.0.0.1:11434').replace('//localhost', '//127.0.0.1').replace(/\/$/, '')}/api/tags` : 'http://127.0.0.1:1234/v1/models';
  try {
    const j: any = await (await fetch(url, { signal: AbortSignal.timeout(3000) })).json();
    const models: string[] = ollama ? (j.models ?? []).map((m: any) => m.name) : (j.data ?? []).map((m: any) => m.id);
    const want = c.model?.trim();
    const has = !want || models.some((m) => m === want || m === `${want}:latest`);
    return { models, problem: has ? '' : `${want} is not in ${name} yet${ollama ? `. Run: ollama pull ${want}` : ''}` };
  } catch { return { models: [], problem: `${name} is not running` }; }
}

export async function doctor(agent: Agent, onStep: (s: Step) => void): Promise<boolean> {
  const adapter = adapters[agent.kind];
  const dir = join(TMP, `test-${randomBytes(4).toString('hex')}`);
  mkdirSync(dir, { recursive: true });
  let failed = false;
  const step = async (key: string, label: string, fn: () => Promise<string | { skip: string }>) => {
    if (failed) return;
    onStep({ key, label, state: 'running', detail: '' });
    try {
      const d = await fn();
      onStep(typeof d === 'string' ? { key, label, state: 'ok', detail: d } : { key, label, state: 'skip', detail: d.skip });
    } catch (e) {
      failed = true;
      onStep({ key, label, state: 'fail', detail: (e as Error).message });
    }
  };

  const model = agent.config.model?.trim() || null;
  const ask = async (prompt: string, resume: string | null, o: { stopAfterMs?: number } = {}) => {
    const token = randomBytes(24).toString('hex');
    testTokens.set(token, { asked: 0 });
    const l = { runId: -Date.now(), token, child: null as any, box: null, halt: null };
    const seen: AgentEvent[] = [];
    const limit = setTimeout(() => l.child && killTree(l.child), o.stopAfterMs ?? 180_000);
    try {
      const r = await drive(l, { agent, model, prompt, resume, cwd: dir, log: (e) => seen.push(e) });
      return { ...r, seen, asked: testTokens.get(token)!.asked };
    } finally {
      clearTimeout(limit);
      testTokens.delete(token);
      dropRunDir(l.runId);
      rmSync(join(LOGS, `run-${l.runId}.log`), { force: true });
    }
  };

  try {
    await step('found', 'Installed', async () => {
      const d = await detect(agent);
      if (!d.found || d.problem) throw new Error(`${d.problem}.`);
      return d.version || 'Found';
    });
    writeFileSync(join(dir, 'README.md'), 'A test folder made by Software Factory.\n');
    await git(dir, ['init', '-q']);

    let session: string | null = null;
    await step('answers', 'Answers a prompt', async () => {
      const r = await ask('Remember the word "lathe". Reply with only the word READY and use no tools.', null);
      if (!r.ok) throw new Error(r.why);
      if (!r.finalText.trim()) throw new Error('It ran, but sent no reply that the app could read.');
      session = r.sessionId;
      return r.finalText.trim().slice(0, 120);
    });
    await step('remembers', 'Continues a session', async () => {
      if (!adapter.canResume(agent)) return { skip: 'Set follow-up arguments to use this. Until then, follow-ups start with a handover note.' };
      const r = await ask('Which word did I ask you to remember? Reply with only that word.', session);
      if (!r.ok) throw new Error(r.why);
      if (!/lathe/i.test(r.finalText)) throw new Error(`It answered "${r.finalText.trim().slice(0, 80)}", so it did not continue the same session.`);
      return 'Remembered the first message';
    });
    await step('writes', 'Creates a file', async () => {
      const r = await ask('Create a file called made-by-agent.txt in this folder with the text: ok', null);
      if (!r.ok) throw new Error(r.why);
      if (!existsSync(join(dir, 'made-by-agent.txt'))) throw new Error('It finished without creating the file. Check its permission or sandbox setting.');
      return 'made-by-agent.txt';
    });
    await step('asks', 'Asks for permission', async () => {
      if (!adapter.asksPermission) return { skip: agent.kind === 'codex' ? 'Codex does not ask. Its sandbox sets the limits.' : 'This kind of agent does not ask through the app.' };
      if (!['acceptEdits', 'default', undefined].includes(agent.config.permissionMode)) return { skip: 'Not used in the permission mode you chose.' };
      const r = await ask(`Run exactly this shell command once: node -e "require('fs').writeFileSync('asked.txt','yes')"`, null);
      if (!r.ok) throw new Error(r.why);
      if (!r.asked) throw new Error('No permission request arrived. Your own settings may already allow this command, which is fine if you meant that.');
      return 'The request reached the app';
    });
    await step('stops', 'Stops when told', async () => {
      const t0 = Date.now();
      await ask('Count slowly from 1 to 500, one number per line, with a sentence about each number.', null, { stopAfterMs: 2500 });
      const ms = Date.now() - t0;
      if (ms > 12_000) throw new Error(`It took ${Math.round(ms / 1000)} seconds to stop.`);
      return `Stopped within ${Math.max(1, Math.round((ms - 2500) / 1000))} s`;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  return !failed;
}
