import type { AgentEvent } from '../types.ts';
import { toolSummary } from './claude.ts';
import { clip, tryJson, withInstructions, type Adapter } from './types.ts';

export const opencode: Adapter = {
  defaultCommand: 'opencode',
  canResume: () => true,
  asksPermission: false,

  launch({ agent, model, prompt, resume, cwd, readOnly, contained, images }) {
    const c = agent.config;
    const args = ['run', '--format', 'json', '--dir', cwd];
    if (resume) args.push('--session', resume);
    if (model) args.push('--model', model);
    if (readOnly && !contained) args.push('--agent', 'plan');
    else if (c.autoApprove || contained) args.push('--auto');
    args.push(...images.map((f) => `--file=${f}`));
    args.push(...(c.extraArgs ?? []));
    return { cmd: c.command || 'opencode', args, stdin: resume ? prompt : withInstructions(agent, prompt), sessionId: resume, env: { ...c.env } };
  },

  parser() {
    let session = '', last = '', cost = 0;
    return (line) => {
      const m = tryJson(line);
      if (!m) return line.trim() ? [{ type: 'note', level: 'info', text: clip(line) }] : [];
      const out: AgentEvent[] = [];
      if (m.sessionID && m.sessionID !== session) out.push({ type: 'session', id: (session = m.sessionID) });
      const p = m.part ?? {};
      if (m.type === 'text' && p.text?.trim()) { last = p.text; out.push({ type: 'text', text: clip(p.text) }); }
      else if (m.type === 'reasoning') out.push({ type: 'thinking', text: clip(p.text) });
      else if (m.type === 'tool_use') {
        const id = p.callID ?? p.id;
        out.push({ type: 'tool', toolId: id, name: p.tool, ...toolSummary(p.tool, p.state?.input) });
        out.push({ type: 'tool_result', toolId: id, ok: p.state?.status !== 'error', text: clip(p.state?.output ?? p.state?.error) });
      } else if (m.type === 'step_finish') {
        cost += p.cost ?? 0;
        out.push({ type: 'usage', tokensIn: p.tokens?.input ?? 0, tokensOut: p.tokens?.output ?? 0, costUsd: cost });
        if (p.reason === 'stop') out.push({ type: 'result', ok: true, text: clip(last) });
      } else if (m.type === 'error') out.push({ type: 'result', ok: false, text: clip(m.error?.data?.message ?? m.error?.name ?? m.error) });
      return out;
    };
  },
};
