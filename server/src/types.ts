export type AgentKind = 'claude' | 'codex' | 'opencode' | 'custom';

export interface AgentConfig {
  command?: string;
  model?: string;
  instructions?: string;
  extraArgs?: string[];
  env?: Record<string, string>;
  /** claude */
  permissionMode?: 'acceptEdits' | 'default' | 'plan' | 'auto' | 'dontAsk';
  allowedTools?: string[];
  maxBudgetUsd?: number | null;
  /** codex */
  sandbox?: 'read-only' | 'workspace-write' | 'danger-full-access';
  localProvider?: '' | 'ollama' | 'lmstudio';
  /** opencode */
  autoApprove?: boolean;
  /** custom */
  args?: string[];
  resumeArgs?: string[];
  promptVia?: 'stdin' | 'arg' | 'file';
}

export interface Agent {
  id: string;
  name: string;
  kind: AgentKind;
  config: AgentConfig;
}

export interface Repo {
  id: number;
  name: string;
  path: string;
  isGit: boolean;
  baseBranch: string;
  setupCmd: string;
  /** Starts the app itself, such as "npm run dev". */
  runCmd: string;
  checks: string[];
  notes: string;
  /** Files git ignores that a working copy still needs, such as .env */
  copyFiles: string[];
  runIn: 'computer' | 'container';
}

export type LineRole = 'triage' | 'design' | 'spec' | 'implement' | 'review';
export type RoleId = 'foreman' | LineRole | 'debugger' | 'mapper' | 'coach' | 'scorer';

export interface Role {
  id: RoleId;
  name: string;
  about: string;
  /** null: the agent of the task */
  agentId: string | null;
  model: string | null;
  instructions: string;
  versionId: number | null;
}

export type Flow = 'auto' | 'full' | 'quick';
/** What a task in review is waiting for. */
export type Gate = 'design' | 'spec' | 'split' | 'final' | 'culprit' | null;

export interface Triage { clear: boolean; question?: string; size: 'small' | 'medium' | 'large'; needs_spec: boolean; needs_design: boolean; other_repos: string[]; duplicate_of?: number | null; reason: string }
export interface Finding { severity: 'must' | 'should' | 'nit'; file?: string; line?: number; text: string }
export interface Review { verdict: 'approve' | 'changes'; summary: string; findings: Finding[] }
export interface DesignOption { name: string; html: string }
export interface Design { options: DesignOption[]; chosen: number | null; note?: string }
export interface SplitItem { repoId: number; title: string; details: string; after: number[] }
export interface Split { reason: string; items: SplitItem[] }
/** A repo inside an investigation: where its copy is, and which commit that copy was made from. */
export interface Place { repoId: number; folder: string; commit: string | null }
export interface Clue { repoId: number | null; file: string; line: number | null; text: string; code: { from: number; lines: string[] } | null; /** The agent named a file that is not there. */ missing: boolean }
export interface Report {
  found: boolean; sure: 'high' | 'medium' | 'low'; title: string; cause: string; culprit: (Clue & { partId: string | null }) | null;
  evidence: Clue[]; /** Parts of the map from where it shows to where it goes wrong. */ trail: string[]; reproduced: string; ruledOut: string[]; next: string; fixes: SplitItem[];
}
/** What makes a task an investigation: it looks for a cause and changes nothing. */
export interface Debug {
  mapId: number | null; /** Parts of the map to look in. */ partIds: string[]; /** Where the problem shows. */ startId: string | null;
  /** Look at the folders as they are, with changes that are not committed. */ uncommitted: boolean;
  /** Investigations of the same problem by different agents share this number. */ group: number | null;
  places: Place[]; report: Report | null;
}
export interface FileInfo { id: number; name: string; /** The name an agent sees, unique within the task. */ path: string; size: number; kind: 'image' | 'text' | 'other' }
export interface Source { kind: 'github' | 'schedule'; ref: string; url?: string; trusted: boolean }

export type TaskStatus = 'backlog' | 'queued' | 'working' | 'review' | 'split' | 'accepted' | 'discarded';
export type RunStatus = 'running' | 'done' | 'failed' | 'stopped' | 'interrupted';

export interface Task {
  id: number;
  kind: 'build' | 'debug';
  debug: Debug | null;
  title: string;
  body: string;
  repoId: number;
  agentId: string | null;
  model: string | null;
  priority: number;
  status: TaskStatus;
  workDir: string | null;
  branch: string | null;
  baseCommit: string | null;
  /** "system" is a folder with a copy of several repos. */
  mode: 'worktree' | 'clone' | 'copy' | 'system' | null;
  createdAt: number;
  updatedAt: number;
  queuedAt: number | null;
  next: NextRun | null;
  flow: Flow;
  gate: Gate;
  triage: Triage | null;
  design: Design | null;
  spec: string;
  /** You approved this plan. */
  specOk: boolean;
  review: Review | null;
  split: Split | null;
  /** Rounds the factory has already sent back by itself since you last decided something. */
  fixes: number;
  parentId: number | null;
  source: Source | null;
  /** True when the foreman should look across repos before anything else happens. */
  multi: boolean;
  prUrl: string | null;
  merged: boolean;
}

/** What the queue should do when this task's turn comes. */
export interface NextRun {
  kind: 'start' | 'followup';
  text: string;
  role?: LineRole | 'foreman' | 'debugger';
}

export interface Run {
  id: number;
  taskId: number;
  role: RoleId;
  versionId: number | null;
  n: number;
  kind: 'start' | 'followup';
  agentId: string;
  agent: Agent;
  model: string | null;
  sessionId: string | null;
  prompt: string;
  status: RunStatus;
  phase: string;
  exitCode: number | null;
  finalText: string;
  question: string;
  error: string;
  costUsd: number | null;
  sessionCostUsd: number | null;
  tokensIn: number;
  tokensOut: number;
  tree: string | null;
  startedAt: number;
  endedAt: number | null;
}

/** One vocabulary for every agent CLI. */
export type AgentEvent =
  | { type: 'session'; id: string; model?: string }
  | { type: 'text'; text: string; sub?: boolean }
  | { type: 'thinking'; text: string }
  | { type: 'tool'; toolId: string; name: string; summary: string; detail?: string; sub?: boolean }
  | { type: 'tool_result'; toolId: string; ok: boolean; text: string }
  | { type: 'usage'; tokensIn: number; tokensOut: number; costUsd?: number; sessionCostUsd?: number }
  | { type: 'result'; ok: boolean; text: string }
  | { type: 'note'; level: 'info' | 'warn' | 'error'; text: string };

export interface Settings {
  factoryName: string;
  defaultAgentId: string;
  defaultFlow: Flow;
  /** "always": every task gets a plan, and no code is written before you approve it. */
  approveSpec: 'always' | 'large' | 'never';
  maxParallel: number;
  timeLimitMinutes: number;
  maxFixes: number;
  dailyCapUsd: number | null;
  dailyCapTokens: number | null;
  /** Ask the coach for suggestions after this many new pieces of feedback. 0 turns it off. */
  learnEvery: number;
  containerImage: string;
  containerMemory: string;
  autoBackup: boolean;
  paused: boolean;
  theme: 'system' | 'light' | 'dark';
}
