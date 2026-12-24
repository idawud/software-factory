import type { AgentEvent } from '../types.ts';
import { clip, tryJson, withInstructions, type Adapter } from './types.ts';

export const codex: Adapter = {
  defaultCommand: 'codex',
  canResume: () => true,
  asksPermission: false, // codex exec works inside its sandbox and never stops to ask

  launch({ agent, model, prompt, resume, cwd, readOnly, contained, images }) {
    const c = agent.config;
    const args = ['exec', '--json', '--skip-git-repo-check', '-C', cwd, '--sandbox', contained ? 'danger-full-access' : readOnly ? 'read-only' : c.sandbox || 'workspace-write'];
    if (c.localProvider) args.push('--oss', '--local-provider', c.localProvider);
    if (model) args.push('--model', model);
    args.push(...(c.extraArgs ?? []));
    if (resume) args.push('resume', resume);
    // Most local models cannot see, and some servers refuse the whole request then. They still get the file names.
    if (!c.localProvider) args.push(...images.map((f) => `--image=${f}`));
    args.push('-');
    return { cmd: c.command || 'codex', args, stdin: resume ? prompt : withInstructions(agent, prompt), sessionId: resume, env: { ...c.env } };
  },

  parser() {
    let last = '';
    return (line) => {
      const m = tryJson(line);
      if (!m) return line.trim() ? [{ type: 'note', level: 'info', text: clip(line) }] : [];
      const out: AgentEvent[] = [];
      const it = m.item;
      switch (m.type) {
        case 'thread.started':
          out.push({ type: 'session', id: m.thread_id });
          break;
        case 'item.started':
          if (it?.type === 'command_execution') out.push({ type: 'tool', toolId: it.id, name: 'Command', summary: it.command });
          else if (it?.type === 'mcp_tool_call') out.push({ type: 'tool', toolId: it.id, name: `${it.server}: ${it.tool}`, summary: clip(it.arguments, 160) });
          break;
        case 'item.completed':
          if (it?.type === 'agent_message') { last = it.text ?? ''; out.push({ type: 'text', text: clip(last) }); }
          else if (it?.type === 'reasoning') out.push({ type: 'thinking', text: clip(it.text) });
          else if (it?.type === 'command_execution') out.push({ type: 'tool_result', toolId: it.id, ok: it.exit_code === 0, text: clip(it.aggregated_output) });
          else if (it?.type === 'mcp_tool_call') out.push({ type: 'tool_result', toolId: it.id, ok: it.status !== 'failed', text: clip(it.error?.message ?? it.result) });
          else if (it?.type === 'file_change') {
            const files = (it.changes ?? []).map((c: any) => `${c.kind} ${c.path}`);
            out.push({ type: 'tool', toolId: it.id, name: 'Edit', summary: files.join(', '), detail: files.length > 1 ? files.join('\n') : undefined });
            out.push({ type: 'tool_result', toolId: it.id, ok: it.status !== 'failed', text: '' });
          } else if (it?.type === 'web_search') out.push({ type: 'tool', toolId: it.id, name: 'Web search', summary: it.query ?? '' });
          else if (it?.type === 'error') out.push({ type: 'note', level: 'warn', text: clip(it.message) });
          break;
        case 'turn.completed':
          out.push({ type: 'usage', tokensIn: m.usage?.input_tokens ?? 0, tokensOut: m.usage?.output_tokens ?? 0 });
          out.push({ type: 'result', ok: true, text: clip(last) });
          break;
        case 'turn.failed':
          out.push({ type: 'result', ok: false, text: clip(m.error?.message ?? 'The run failed.') });
          break;
        case 'error':
          out.push({ type: 'note', level: 'warn', text: clip(m.message) });
          break;
      }
      return out;
    };
  },
};
