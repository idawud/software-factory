import type { AgentConfig, AgentKind } from '../types.ts';
import { claude } from './claude.ts';
import { codex } from './codex.ts';
import { custom } from './custom.ts';
import { opencode } from './opencode.ts';
import type { Adapter } from './types.ts';

export const adapters: Record<AgentKind, Adapter> = { claude, codex, opencode, custom };

export interface Preset { key: string; name: string; kind: AgentKind; about: string; config: AgentConfig }

export const presets: Preset[] = [
  {
    key: 'claude', name: 'Claude Code', kind: 'claude',
    about: 'Uses the login of the claude command. Permission requests come to your Inbox.',
    config: { command: 'claude', permissionMode: 'acceptEdits', allowedTools: [], maxBudgetUsd: 5 },
  },
  {
    key: 'codex', name: 'Codex', kind: 'codex',
    about: 'Uses the login of the codex command. Works inside the Codex sandbox and does not stop to ask.',
    config: { command: 'codex', sandbox: 'workspace-write' },
  },
  {
    key: 'local', name: 'Local model', kind: 'codex',
    about: 'A model on this computer through Ollama or LM Studio, driven by the codex command.',
    config: { command: 'codex', sandbox: 'workspace-write', localProvider: 'ollama', model: 'gpt-oss:20b' },
  },
  {
    key: 'local-claude', name: 'Local model with Claude Code', kind: 'claude',
    about: 'A model in Ollama, driven by the claude command instead of codex.',
    config: {
      command: 'claude', model: 'qwen3-coder', permissionMode: 'acceptEdits', allowedTools: [], maxBudgetUsd: null,
      env: { ANTHROPIC_BASE_URL: 'http://localhost:11434', ANTHROPIC_AUTH_TOKEN: 'ollama', ANTHROPIC_API_KEY: '' },
    },
  },
  {
    key: 'opencode', name: 'OpenCode', kind: 'opencode',
    about: 'Uses the providers set up in the opencode command, cloud or local.',
    config: { command: 'opencode', autoApprove: false },
  },
  {
    key: 'custom', name: 'Custom command', kind: 'custom',
    about: 'Any other agent that takes a prompt and edits files in its folder.',
    config: { command: '', args: [], promptVia: 'stdin' },
  },
];
