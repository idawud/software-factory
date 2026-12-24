import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { clip, withInstructions, type Adapter } from './types.ts';

/** Any command-line agent. Arguments may use {prompt}, {promptFile}, {model}, {cwd} and {session}. */
export const custom: Adapter = {
  defaultCommand: '',
  canResume: (a) => !!a.config.resumeArgs?.length,
  asksPermission: false,

  launch({ agent, model, prompt, resume, cwd, runDir }) {
    const c = agent.config;
    if (!c.command) throw new Error(`Set a command for "${agent.name}" on the Agents screen.`);
    const full = resume ? prompt : withInstructions(agent, prompt);
    const promptFile = join(runDir, 'prompt.md');
    writeFileSync(promptFile, full);
    const session = resume ?? (c.resumeArgs?.length ? randomUUID() : null);
    const vars: Record<string, string> = { prompt: full, promptFile, model: model ?? '', cwd, session: session ?? '' };
    const template = resume ? c.resumeArgs! : c.args ?? [];
    const via = c.promptVia ?? 'stdin';
    const args = template.map((a) => a.replace(/\{(prompt|promptFile|model|cwd|session)\}/g, (_m, k) => vars[k]));
    const mentions = template.some((a) => /\{prompt(File)?\}/.test(a));
    if (via === 'arg' && !mentions) args.push(full);
    if (via === 'file' && !mentions) args.push(promptFile);
    return { cmd: c.command, args, stdin: via === 'stdin' ? full : null, sessionId: session, env: { ...c.env } };
  },

  parser() {
    // Plain text: colour codes are stripped and each line is shown as it arrives.
    return (line) => {
      const text = line.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').trimEnd();
      return text ? [{ type: 'text', text: clip(text) }] : [];
    };
  },
};
