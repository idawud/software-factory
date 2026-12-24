import type { Agent, AgentEvent } from '../types.ts';

export interface LaunchInput {
  agent: Agent;
  model: string | null;
  prompt: string;
  /** Session to continue, or null for a new one. */
  resume: string | null;
  cwd: string;
  /** Private folder for this run's config files. */
  runDir: string;
  /** How a permission request reaches the Inbox, or null when nobody can answer. */
  bridge: { url: string; token: string } | null;
  /** This role may look at the code but not change it. */
  readOnly: boolean;
  /** Running inside a container, which sets the limits instead of the agent's own prompts and sandbox. */
  contained: boolean;
  /** Pictures that belong to this prompt, relative to the folder. The prompt names them too. */
  images: string[];
}

export interface Launch {
  cmd: string;
  args: string[];
  stdin: string | null;
  env: Record<string, string>;
  sessionId: string | null;
}

export interface Adapter {
  defaultCommand: string;
  /** False when a follow-up has to be sent as a fresh session with a handover note. */
  canResume(agent: Agent): boolean;
  /** True when the CLI can ask for permission part-way through a run. */
  asksPermission: boolean;
  launch(input: LaunchInput): Launch;
  /** Turns one line of output into zero or more events. */
  parser(): (line: string) => AgentEvent[];
}

export const clip = (s: unknown, n = 12_000): string => {
  const t = typeof s === 'string' ? s : s == null ? '' : JSON.stringify(s, null, 2);
  return t.length > n ? t.slice(0, n) + `\n… ${t.length - n} more characters` : t;
};

export function tryJson(line: string): any | null {
  const t = line.trim();
  if (!t.startsWith('{')) return null;
  try { return JSON.parse(t); } catch { return null; }
}

export const withInstructions = (agent: Agent, prompt: string) =>
  agent.config.instructions?.trim() ? `${prompt}\n\nStanding instructions:\n${agent.config.instructions.trim()}` : prompt;
