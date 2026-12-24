import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { HOME } from './paths.ts';

const FILE = join(HOME, 'factory.db');
export const BACKUPS = join(HOME, 'backups');
mkdirSync(BACKUPS, { recursive: true });

// A restore is prepared by the app and swapped in here, before the database is opened.
const RESTORE = join(HOME, 'restore.db');
if (existsSync(RESTORE)) {
  if (existsSync(FILE)) renameSync(FILE, join(BACKUPS, `before-restore-${Date.now()}.db`));
  for (const x of ['-wal', '-shm']) rmSync(FILE + x, { force: true });
  renameSync(RESTORE, FILE);
}

export const db = new DatabaseSync(FILE);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, config TEXT NOT NULL,
  position INTEGER NOT NULL, created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS repos (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL UNIQUE, is_git INTEGER NOT NULL,
  base_branch TEXT NOT NULL DEFAULT '', setup_cmd TEXT NOT NULL DEFAULT '', checks TEXT NOT NULL DEFAULT '[]',
  notes TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
  repo_id INTEGER NOT NULL REFERENCES repos(id), agent_id TEXT, model TEXT,
  priority INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'backlog',
  work_dir TEXT, branch TEXT, base_commit TEXT, mode TEXT, next TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, queued_at INTEGER);

CREATE TABLE IF NOT EXISTS task_deps (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  depends_on INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, depends_on));

CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  n INTEGER NOT NULL, kind TEXT NOT NULL, agent_id TEXT NOT NULL, agent TEXT NOT NULL, model TEXT,
  session_id TEXT, prompt TEXT NOT NULL, status TEXT NOT NULL, phase TEXT NOT NULL DEFAULT '',
  exit_code INTEGER, final_text TEXT NOT NULL DEFAULT '', question TEXT NOT NULL DEFAULT '',
  error TEXT NOT NULL DEFAULT '', cost_usd REAL, session_cost_usd REAL,
  tokens_in INTEGER NOT NULL DEFAULT 0, tokens_out INTEGER NOT NULL DEFAULT 0, tree TEXT,
  started_at INTEGER NOT NULL, ended_at INTEGER);
CREATE INDEX IF NOT EXISTS runs_task ON runs(task_id);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  ts INTEGER NOT NULL, data TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_run ON events(run_id);

CREATE TABLE IF NOT EXISTS checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  command TEXT NOT NULL, exit_code INTEGER, output TEXT NOT NULL DEFAULT '', ms INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  tool TEXT NOT NULL, input TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', answer TEXT,
  created_at INTEGER NOT NULL, resolved_at INTEGER);

-- Everything you say to the factory, kept so later phases can learn from it.
-- No foreign keys on purpose: deleting a task must not delete what was learned.
CREATE TABLE IF NOT EXISTS feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER, run_id INTEGER, repo_id INTEGER, agent_id TEXT,
  kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]',
  data TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL);
`);

// ── upgrades from earlier versions ────────────────────────────────────
const version = () => Number((db.prepare('PRAGMA user_version').get() as any).user_version);
if (version() < 3 && (db.prepare('SELECT COUNT(*) AS n FROM agents').get() as any).n) db.prepare('VACUUM INTO ?').run(join(BACKUPS, `before-upgrade-${Date.now()}.db`));
if (version() < 2) {
  db.exec(`
  BEGIN;
  ALTER TABLE repos ADD COLUMN copy_files TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE repos ADD COLUMN run_in TEXT NOT NULL DEFAULT 'computer';

  ALTER TABLE tasks ADD COLUMN flow TEXT NOT NULL DEFAULT 'quick';
  ALTER TABLE tasks ADD COLUMN gate TEXT;
  ALTER TABLE tasks ADD COLUMN triage TEXT;
  ALTER TABLE tasks ADD COLUMN design TEXT;
  ALTER TABLE tasks ADD COLUMN spec TEXT NOT NULL DEFAULT '';
  ALTER TABLE tasks ADD COLUMN review TEXT;
  ALTER TABLE tasks ADD COLUMN split TEXT;
  ALTER TABLE tasks ADD COLUMN fixes INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tasks ADD COLUMN parent_id INTEGER;
  ALTER TABLE tasks ADD COLUMN source TEXT;
  ALTER TABLE tasks ADD COLUMN multi INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE tasks ADD COLUMN pr_url TEXT;
  ALTER TABLE tasks ADD COLUMN merged INTEGER NOT NULL DEFAULT 0;
  UPDATE tasks SET gate = 'final' WHERE status = 'review';

  ALTER TABLE runs ADD COLUMN role TEXT NOT NULL DEFAULT 'implement';
  ALTER TABLE runs ADD COLUMN version_id INTEGER;

  CREATE TABLE roles (id TEXT PRIMARY KEY, agent_id TEXT, model TEXT);

  -- Every wording an instruction has had. The newest row for a target is the one in use.
  CREATE TABLE versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT NOT NULL, n INTEGER NOT NULL, text TEXT NOT NULL,
    source TEXT NOT NULL, lesson_id INTEGER, created_at INTEGER NOT NULL);
  CREATE INDEX versions_target ON versions(target, id);

  CREATE TABLE maps (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', graph TEXT NOT NULL, rules TEXT NOT NULL DEFAULT '',
    drift TEXT, installed_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);

  -- Work an agent does for the factory itself: scans, suggestions, scores and replays.
  CREATE TABLE jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, agent TEXT NOT NULL,
    ref TEXT, detail TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', cost_usd REAL, tokens INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL, ended_at INTEGER);

  CREATE TABLE scorers (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, rubric TEXT NOT NULL, sample INTEGER NOT NULL DEFAULT 100,
    threshold REAL NOT NULL DEFAULT 0.7, enabled INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE TABLE scores (
    id INTEGER PRIMARY KEY AUTOINCREMENT, scorer_id INTEGER NOT NULL REFERENCES scorers(id) ON DELETE CASCADE, task_id INTEGER NOT NULL,
    score REAL NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL);

  CREATE TABLE lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT, target TEXT NOT NULL, title TEXT NOT NULL, why TEXT NOT NULL, evidence TEXT NOT NULL,
    before TEXT NOT NULL, after TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'proposed', created_at INTEGER NOT NULL, decided_at INTEGER);
  CREATE TABLE replays (
    id INTEGER PRIMARY KEY AUTOINCREMENT, lesson_id INTEGER NOT NULL REFERENCES lessons(id) ON DELETE CASCADE, task_id INTEGER NOT NULL,
    variant TEXT NOT NULL, status TEXT NOT NULL, checks_ok INTEGER, score REAL, reason TEXT NOT NULL DEFAULT '', cost_usd REAL, tokens INTEGER,
    ms INTEGER, patch TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);

  CREATE TABLE automations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, config TEXT NOT NULL,
    next_at INTEGER, last_at INTEGER, last_result TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);

  CREATE TABLE secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL, repo_ids TEXT, for_agent INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
  CREATE TABLE audit (id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
  PRAGMA user_version = 2;
  COMMIT;`);
}
if (version() < 3) {
  db.exec(`
  BEGIN;
  ALTER TABLE repos ADD COLUMN run_cmd TEXT NOT NULL DEFAULT '';
  ALTER TABLE tasks ADD COLUMN kind TEXT NOT NULL DEFAULT 'build';
  ALTER TABLE tasks ADD COLUMN debug TEXT;
  ALTER TABLE tasks ADD COLUMN spec_ok INTEGER NOT NULL DEFAULT 0;

  -- Files you attach. The contents are in the "files" folder; one file can belong to several tasks.
  CREATE TABLE files (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, stored TEXT NOT NULL, size INTEGER NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL);
  CREATE TABLE task_files (
    task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE, PRIMARY KEY (task_id, file_id));
  PRAGMA user_version = 3;
  COMMIT;`);
}

type Param = string | number | null;
const cache = new Map<string, ReturnType<typeof db.prepare>>();
const prep = (sql: string) => {
  let s = cache.get(sql);
  if (!s) cache.set(sql, (s = db.prepare(sql)));
  return s;
};
export const all = <T = any>(sql: string, ...p: Param[]) => prep(sql).all(...p) as T[];
export const get = <T = any>(sql: string, ...p: Param[]) => prep(sql).get(...p) as T | undefined;
export const run = (sql: string, ...p: Param[]) => {
  const r = prep(sql).run(...p);
  return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
};
export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
