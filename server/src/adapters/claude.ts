import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentEvent } from '../types.ts';
import { DIST } from '../paths.ts';
import { clip, tryJson, type Adapter } from './types.ts';

export function toolSummary(name: string, input: any): { summary: string; detail?: string } {
  const i = input ?? {};
  if (typeof i.command === 'string') return { summary: i.command, detail: i.description };
  if (i.file_path) {
    const detail = i.old_string != null ? `- ${clip(i.old_string, 3000)}\n+ ${clip(i.new_string, 3000)}` : i.content != null ? clip(i.content, 6000) : undefined;
    return { summary: String(i.file_path), detail };
  }
  if (i.pattern) return { summary: String(i.pattern), detail: i.path };
  if (i.url || i.query) return { summary: String(i.url ?? i.query) };
  if (i.description) return { summary: String(i.description), detail: clip(i.prompt, 4000) };
  const s = JSON.stringify(i);
  return s.length > 160 ? { summary: s.slice(0, 160) + '…', detail: clip(i) } : { summary: s === '{}' ? '' : s };
}

const blockText = (c: any): string =>
  typeof c === 'string' ? c : Array.isArray(c) ? c.map((b) => b?.text ?? (b?.type === 'image' ? '[image]' : '')).join('\n') : '';

export const claude: Adapter = {
  defaultCommand: 'claude',
  canResume: () => true,
  asksPermission: true,

  launch({ agent, model, prompt, resume, runDir, bridge, readOnly, contained }) {
    const c = agent.config;
    const sessionId = resume ?? randomUUID();
    const mode = c.permissionMode || 'acceptEdits';
    const args = [
      '-p', '--output-format', 'stream-json', '--verbose',
      resume ? '--resume' : '--session-id', sessionId,
      '--permission-mode', contained ? 'bypassPermissions' : readOnly && mode === 'acceptEdits' ? 'default' : mode,
    ];
    if (bridge && !contained) {
      const mcp = join(runDir, 'mcp.json');
      writeFileSync(mcp, JSON.stringify({
        mcpServers: {
          factory: {
            type: 'stdio',
            command: process.execPath,
            args: [join(DIST, 'approve-mcp.mjs')],
            env: { FACTORY_URL: bridge.url, FACTORY_TOKEN: bridge.token },
          },
        },
      }), { mode: 0o600 });
      args.push('--mcp-config', mcp, '--permission-prompt-tool', 'mcp__factory__approve');
    }
    if (model) args.push('--model', model);
    if (c.maxBudgetUsd) args.push('--max-budget-usd', String(c.maxBudgetUsd));
    if (c.instructions?.trim()) {
      const f = join(runDir, 'instructions.md');
      writeFileSync(f, c.instructions);
      args.push('--append-system-prompt-file', f);
    }
    if (readOnly) args.push('--disallowedTools', 'Edit', 'Write', 'NotebookEdit');
    if (c.allowedTools?.length) args.push('--allowedTools', ...c.allowedTools);
    args.push(...(c.extraArgs ?? []));
    return {
      cmd: c.command || 'claude',
      args,
      stdin: prompt,
      sessionId,
      // You may take hours to answer a request in the Inbox, so the tool call must not time out first.
      env: { MCP_TOOL_TIMEOUT: '86400000', ...c.env },
    };
  },

  parser() {
    return (line) => {
      const m = tryJson(line);
      if (!m) return line.trim() ? [{ type: 'note', level: 'warn', text: clip(line) }] : [];
      const sub = !!m.parent_tool_use_id;
      const out: AgentEvent[] = [];
      switch (m.type) {
        case 'system':
          if (m.subtype === 'init') {
            out.push({ type: 'session', id: m.session_id, model: m.model });
            for (const s of m.mcp_servers ?? [])
              if (s.name === 'factory' && s.status === 'failed')
                out.push({ type: 'note', level: 'warn', text: 'The approval link to this app did not start, so permission requests will be denied.' });
          } else if (m.subtype === 'api_retry') {
            out.push({ type: 'note', level: 'warn', text: `The model service returned "${m.error}". Retry ${m.attempt} of ${m.max_retries}.` });
          } else if (m.subtype === 'permission_denied') {
            out.push({ type: 'note', level: 'warn', text: `Permission denied: ${m.tool_name ?? 'tool'}` });
          }
          break;
        case 'assistant':
          for (const b of m.message?.content ?? []) {
            if (b.type === 'text' && b.text?.trim()) out.push({ type: 'text', text: clip(b.text), sub });
            else if (b.type === 'thinking' && b.thinking?.trim()) out.push({ type: 'thinking', text: clip(b.thinking) });
            else if (b.type === 'tool_use') out.push({ type: 'tool', toolId: b.id, name: b.name, sub, ...toolSummary(b.name, b.input) });
          }
          break;
        case 'user':
          for (const b of Array.isArray(m.message?.content) ? m.message.content : [])
            if (b.type === 'tool_result') out.push({ type: 'tool_result', toolId: b.tool_use_id, ok: !b.is_error, text: clip(blockText(b.content)) });
          break;
        case 'result': {
          const u = m.usage ?? {};
          out.push({
            type: 'usage',
            tokensIn: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
            tokensOut: u.output_tokens ?? 0,
            sessionCostUsd: m.total_cost_usd,
          });
          const ok = !m.is_error && (m.subtype ?? 'success') === 'success';
          const why = m.subtype === 'error_max_budget_usd' ? 'Stopped at the budget limit set for this agent.'
            : m.subtype === 'error_max_turns' ? 'Stopped at the turn limit.' : (m.errors ?? []).join('\n');
          out.push({ type: 'result', ok, text: clip(m.result || why || '') });
          break;
        }
      }
      return out;
    };
  },
};
