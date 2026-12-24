import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { capture } from './proc.ts';
import { TMP, WORK } from './paths.ts';
import { packageManager, runCommands } from './runcmds.ts';
import type { DesignOption, Place, Repo, Task } from './types.ts';

/** The parts of a task that say where its working copy is. Replays and scans use the same functions with their own. */
export type Space = Pick<Task, 'workDir' | 'baseCommit' | 'mode'>;

const SAFE = ['-c', 'core.longpaths=true', '-c', 'core.quotepath=off'];
const NOPE = new Set(['node_modules', '.venv', 'venv', '__pycache__', '.git', '.gradle', '.dart_tool']);

export async function git(cwd: string, args: string[], timeoutMs = 120_000): Promise<string> {
  const r = await capture('git', [...SAFE, ...args], { cwd, timeoutMs });
  if (r.missing) throw new Error('Git is not installed, or not on the PATH.');
  if (r.code !== 0) throw new Error((r.err || r.out).trim() || `git ${args[0]} failed`);
  return r.out;
}
const tryGit = (cwd: string, args: string[]) => git(cwd, args).then((s) => s.trim(), () => null);

// When a container could write to the working copy, its .git folder cannot be trusted: a changed setting there could
// make git run a program on this computer. So the app keeps its own copy of .git next to the folder and uses only that.
const shadow = (dir: string) => `${dir}.git`;
const at = (dir: string) => (existsSync(shadow(dir)) ? [`--git-dir=${shadow(dir)}`, `--work-tree=${dir}`] : []);
const wgit = (dir: string, args: string[], ms?: number) => git(dir, [...at(dir), ...args], ms);

/** Never part of the result: the factory's own notes, and files such as .env that were only lent to the working copy. */
const NOTES = '.factory';
function lent(dir: string): string[] {
  try { return JSON.parse(readFileSync(`${dir}.lent.json`, 'utf8')); } catch { return []; }
}
const only = (dir: string) => ['--', '.', `:(exclude,glob)**/${NOTES}/**`, ...lent(dir).map((f) => `:(exclude,literal)${f}`)];

/** Commit settings that work even on a machine where git has no name or email yet, and never open a prompt. */
async function identity(cwd: string): Promise<string[]> {
  const off = ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=' + join(TMP, 'no-hooks')];
  return (await tryGit(cwd, ['config', 'user.email'])) ? off : [...off, '-c', 'user.name=Software Factory', '-c', 'user.email=factory@localhost'];
}

export interface FolderInfo { path: string; name: string; isGit: boolean; branch: string; branches: string[]; setupCmd: string; checks: string[]; runCmd: string; runCmds: string[] }

/** Looks at a folder and suggests sensible settings. Everything it suggests can be edited. */
export async function inspect(path: string): Promise<FolderInfo> {
  const p = realpathSync(resolve(path));
  if (!statSync(p).isDirectory()) throw new Error('That path is a file, not a folder.');
  const isGit = (await tryGit(p, ['rev-parse', '--verify', 'HEAD'])) !== null;
  const branch = isGit ? ((await tryGit(p, ['symbolic-ref', '--short', 'HEAD'])) ?? '') : '';
  const branches = isGit ? ((await tryGit(p, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])) ?? '').split('\n').filter((b) => b && !b.startsWith('factory/')) : [];
  const runCmds = runCommands(p);
  return { path: p, name: basename(p) || p, isGit, branch, branches, ...suggest(p), runCmd: runCmds[0] ?? '', runCmds };
}

function suggest(p: string): { setupCmd: string; checks: string[] } {
  const has = (f: string) => existsSync(join(p, f));
  const win = process.platform === 'win32';
  try {
    if (has('package.json')) {
      const s = JSON.parse(readFileSync(join(p, 'package.json'), 'utf8')).scripts ?? {};
      const pm = packageManager(has);
      const setupCmd = pm === 'npm' ? (has('package-lock.json') ? 'npm ci' : 'npm install') : `${pm} install`;
      const real = (k: string) => s[k] && !/no test specified/.test(s[k]);
      return { setupCmd, checks: ['build', 'lint', 'typecheck', 'test'].filter(real).map((k) => `${pm} run ${k}`) };
    }
    if (has('pubspec.yaml')) {
      const flutter = /sdk:\s*flutter/.test(readFileSync(join(p, 'pubspec.yaml'), 'utf8'));
      return flutter ? { setupCmd: 'flutter pub get', checks: ['flutter analyze', 'flutter test'] } : { setupCmd: 'dart pub get', checks: ['dart analyze', 'dart test'] };
    }
    if (has('gradlew')) return { setupCmd: '', checks: [win ? 'gradlew.bat test' : './gradlew test'] };
    if (has('pom.xml')) return { setupCmd: '', checks: ['mvn -q test'] };
    if (has('Cargo.toml')) return { setupCmd: '', checks: ['cargo test'] };
    if (has('go.mod')) return { setupCmd: '', checks: ['go build ./...', 'go test ./...'] };
    if (readdirSync(p).some((f) => /\.(sln|slnx|csproj)$/.test(f))) return { setupCmd: 'dotnet restore', checks: ['dotnet build', 'dotnet test'] };
    if (has('uv.lock')) return { setupCmd: 'uv sync', checks: ['uv run pytest'] };
    if (has('pyproject.toml') || has('requirements.txt')) return { setupCmd: '', checks: has('tests') ? ['python -m pytest'] : [] };
  } catch { /* suggestions only */ }
  return { setupCmd: '', checks: [] };
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36).replace(/-+$/, '') || 'task';

export interface Prepared { workDir: string; branch: string | null; baseCommit: string; mode: 'worktree' | 'clone' | 'copy'; notes: string[] }

const wipe = (dir: string) => { for (const p of [dir, shadow(dir), `${dir}.lent.json`]) rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };

/**
 * Gives a task its own copy of the code, so agents never touch the files you are working on.
 * With `replayAt`, the copy starts from an old commit and gets no branch.
 */
export async function prepare(task: Pick<Task, 'id' | 'title'>, repo: Repo, depBranches: string[], replay?: { at: string; label: string; loose?: string[] }): Promise<Prepared> {
  const dir = join(WORK, replay ? replay.label : `${task.id}-${slug(task.title)}`);
  wipe(dir);
  const notes: string[] = [];
  const boxed = repo.runIn === 'container';

  if (repo.isGit) {
    await tryGit(repo.path, ['worktree', 'prune']);
    let branch: string | null = replay ? null : `factory/${task.id}-${slug(task.title)}`;
    if (branch && (await tryGit(repo.path, ['rev-parse', '--verify', `refs/heads/${branch}`]))) branch += `-${Date.now().toString(36)}`;
    const [first, ...rest] = depBranches;
    const base = replay?.at ?? first ?? (repo.baseBranch || 'HEAD');
    if (boxed) {
      const commit = (await git(repo.path, ['rev-parse', '--verify', `${base}^{commit}`])).trim();
      const root = (await git(repo.path, ['rev-parse', '--show-toplevel'])).trim();
      await git(repo.path, ['clone', '-q', '--no-hardlinks', '--no-checkout', root, dir], 600_000);
      // Commits on branches made by the factory are not in a fresh clone, so fetch them by name.
      for (const b of depBranches) await git(dir, ['fetch', '-q', 'origin', `+refs/heads/${b}:refs/remotes/origin/${b}`]);
      await git(dir, branch ? ['checkout', '-q', '-b', branch, commit] : ['checkout', '-q', '--detach', commit]);
      await git(dir, ['remote', 'remove', 'origin']);
      cpSync(join(dir, '.git'), shadow(dir), { recursive: true });
    } else await git(repo.path, ['worktree', 'add', ...(branch ? ['-b', branch] : ['--detach']), dir, base]);
    if (first) notes.push(`Started from ${first}, the work of the task this one waited for.`);
    if (rest.length && !boxed) {
      const id = await identity(dir);
      for (const b of rest) {
        try { await git(dir, [...id, 'merge', '--no-edit', b]); notes.push(`Merged ${b}.`); }
        catch { await tryGit(dir, ['merge', '--abort']); notes.push(`${b} conflicts with the other work, so it was left out.`); }
      }
    } else if (rest.length) notes.push(`${rest.join(', ')} could not be merged in, because this repo runs in a container.`);
    const prefix = (await git(repo.path, ['rev-parse', '--show-prefix'])).trim();
    const lentFiles: string[] = [];
    for (const f of repo.copyFiles) {
      const from = join(repo.path, f), to = join(dir, prefix, f);
      if (!existsSync(from)) { notes.push(`${f} was not found, so it was not copied.`); continue; }
      if (existsSync(to)) continue;
      mkdirSync(dirname(to), { recursive: true });
      cpSync(from, to, { recursive: true });
      lentFiles.push((prefix + f).replaceAll('\\', '/'));
    }
    if (lentFiles.length) { writeFileSync(`${dir}.lent.json`, JSON.stringify(lentFiles)); notes.push(`Copied ${lentFiles.join(', ')}.`); }
    copyLoose(repo.path, join(dir, prefix), replay?.loose);
    return { workDir: dir, branch, baseCommit: (await wgit(dir, ['rev-parse', 'HEAD'])).trim(), mode: boxed ? 'clone' : 'worktree', notes };
  }

  cpSync(repo.path, dir, { recursive: true, filter: (src) => src === repo.path || !NOPE.has(basename(src)), verbatimSymlinks: true });
  mkdirSync(dir, { recursive: true });
  const id = await identity(dir);
  await git(dir, ['init', '-q']);
  await git(dir, ['config', 'core.autocrlf', 'false']);
  await git(dir, ['add', '-A']);
  await git(dir, [...id, 'commit', '-q', '--allow-empty', '-m', 'Before the task']);
  if (boxed) cpSync(join(dir, '.git'), shadow(dir), { recursive: true });
  return { workDir: dir, branch: null, baseCommit: (await git(dir, ['rev-parse', 'HEAD'])).trim(), mode: 'copy', notes };
}

/** Where the agent should stand: the same subfolder of the worktree that was registered. */
export async function agentCwd(space: Space, repo: Repo): Promise<string> {
  if (space.mode === 'copy') return space.workDir!;
  const prefix = (await git(repo.path, ['rev-parse', '--show-prefix'])).trim();
  return prefix ? join(space.workDir!, prefix) : space.workDir!;
}

/** The state of a folder right now, as a commit that no branch points to, and the new files that git does not know yet. */
export async function asItIs(repo: Repo): Promise<{ at: string; loose: string[]; changed: boolean }> {
  const head = (await git(repo.path, ['rev-parse', 'HEAD'])).trim();
  // This makes a commit from the changed files without touching the folder, the branch or the list of stashes.
  const at = (await tryGit(repo.path, [...(await identity(repo.path)), 'stash', 'create'])) || head;
  const loose = (await git(repo.path, ['ls-files', '--others', '--exclude-standard', '-z'])).split('\0').filter(Boolean).slice(0, 2000);
  return { at, loose, changed: at !== head || loose.length > 0 };
}

function copyLoose(from: string, to: string, files: string[] = []) {
  for (const f of files) {
    try {
      const st = lstatSync(join(from, f));
      if (!st.isFile() || st.size > 20_000_000) continue;
      mkdirSync(dirname(join(to, f)), { recursive: true });
      cpSync(join(from, f), join(to, f));
    } catch { /* it was removed in the meantime */ }
  }
}

export const folderOf = (r: { name: string }) => r.name.replace(/[^\w.-]+/g, '-');

/** Copies of several repos side by side, for roles that look across them. With `alive`, they are complete enough to run. */
export async function gather(label: string, repos: Repo[], alive?: { uncommitted: boolean }): Promise<{ dir: string; places: Place[]; done: () => Promise<void> }> {
  const dir = join(WORK, label);
  wipe(dir);
  mkdirSync(dir, { recursive: true });
  const places: Place[] = [];
  for (const r of repos) {
    let folder = folderOf(r);
    for (let i = 2; places.some((p) => p.folder.split('/')[0].toLowerCase() === folder.toLowerCase()); i++) folder = `${folderOf(r)}-${i}`;
    const to = join(dir, folder);
    if (r.isGit) {
      const now = alive?.uncommitted ? await asItIs(r) : null;
      await git(r.path, ['worktree', 'add', '--detach', to, now?.at ?? (r.baseBranch || 'HEAD')]);
      const prefix = (await git(r.path, ['rev-parse', '--show-prefix'])).trim();
      const inner = join(to, prefix);
      copyLoose(r.path, inner, now?.loose);
      for (const f of alive ? r.copyFiles : []) {
        if (!existsSync(join(r.path, f)) || existsSync(join(inner, f))) continue;
        mkdirSync(dirname(join(inner, f)), { recursive: true });
        cpSync(join(r.path, f), join(inner, f), { recursive: true });
      }
      places.push({ repoId: r.id, folder: (folder + '/' + prefix).replace(/\/+$/, ''), commit: (await git(to, ['rev-parse', 'HEAD'])).trim() });
    } else {
      cpSync(r.path, to, { recursive: true, filter: (src) => src === r.path || !NOPE.has(basename(src)), verbatimSymlinks: true });
      places.push({ repoId: r.id, folder, commit: null });
    }
  }
  return { dir, places, done: () => ungather(dir, repos) };
}

/** Git is only ever run from your own repos here, because an agent may have changed the copies. */
export async function ungather(dir: string, repos: Repo[]) {
  try { wipe(dir); } catch { /* a program may still have a file open on Windows */ }
  for (const r of repos) if (r.isGit && existsSync(r.path)) await tryGit(r.path, ['worktree', 'prune']);
}

/** A few lines around a place in the code, as they were before any agent touched the copy. Null when there is no such file. */
export async function linesAt(repo: Repo, commit: string | null, file: string, line: number | null, around = 4): Promise<{ from: number; lines: string[] } | null> {
  let text: string | null = null;
  if (commit) text = await git(repo.path, ['show', `${commit}:./${file}`]).catch(() => null);
  if (text === null) {
    try {
      const p = realpathSync(join(repo.path, file));
      if (!p.startsWith(realpathSync(repo.path) + sep) || !statSync(p).isFile() || statSync(p).size > 5_000_000) return null;
      text = readFileSync(p, 'utf8');
    } catch { return null; }
  }
  if (text.includes('\0')) return { from: 1, lines: [] };
  const all = text.replace(/\r/g, '').split('\n');
  if (line === null || line < 1 || line > all.length) return { from: 1, lines: [] };
  const from = Math.max(1, line - around);
  return { from, lines: all.slice(from - 1, line + around).map((l) => l.slice(0, 400)) };
}

/** Records the current state of the files, including new ones, and returns its git tree id. */
export async function snapshot(space: Space): Promise<string> {
  const dir = space.workDir!;
  await wgit(dir, ['add', '-A', ...only(dir)]);
  return (await wgit(dir, ['write-tree'])).trim();
}

/** Files that the setup command made and git does not ignore, such as an unlisted node_modules, are not the agent's work. */
export async function lendNew(space: Space, before: string): Promise<string[]> {
  const dir = space.workDir!;
  const after = await snapshot(space);
  if (after === before) return [];
  const names = async (args: string[]) => (await wgit(dir, args)).split('\0').filter(Boolean);
  const top = new Set(await names(['ls-tree', '-z', '--name-only', before]));
  const added = await names(['diff', '--name-only', '--diff-filter=A', '-z', before, after]);
  if (!added.length) return [];
  // A whole new folder is one entry, however many files it holds.
  const fresh = [...new Set(added.map((f) => (top.has(f.split('/')[0]) ? f : f.split('/')[0])))];
  writeFileSync(`${dir}.lent.json`, JSON.stringify([...lent(dir), ...fresh]));
  await wgit(dir, ['read-tree', before]);
  return fresh;
}

/** Puts the files back as they were at a snapshot. Returns false when nothing had changed. */
export async function restore(space: Space, tree: string): Promise<boolean> {
  if ((await snapshot(space)) === tree) return false;
  await wgit(space.workDir!, ['read-tree', '--reset', '-u', tree]);
  return true;
}

/** A place for the factory's notes to an agent. Never part of the result. */
export function writeNote(cwd: string, name: string, text: string) {
  const f = join(noteFolder(cwd, dirname(name)), basename(name));
  if (lstatSync(f, { throwIfNoEntry: false })?.isSymbolicLink()) rmSync(f);
  writeFileSync(f, text);
}

/** Makes a folder for notes. A link that an agent put in its place could lead outside the copy, so links are removed. */
export function noteFolder(cwd: string, name = '.'): string {
  let at = cwd;
  for (const part of [NOTES, ...name.split(/[\\/]/)]) {
    if (!part || part === '.') continue;
    at = join(at, part);
    const st = lstatSync(at, { throwIfNoEntry: false });
    if (st && !st.isDirectory()) rmSync(at, { force: true });
    if (!st?.isDirectory()) mkdirSync(at);
  }
  return at;
}

export function readDesigns(cwd: string): DesignOption[] {
  const dir = join(cwd, NOTES, 'design');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /\.html?$/i.test(f)).sort().slice(0, 6).flatMap((f) => {
    const p = join(dir, f);
    const st = lstatSync(p);
    if (!st.isFile() || st.size > 600_000) return []; // a link could point anywhere on this computer
    const html = readFileSync(p, 'utf8');
    return [{ name: (html.match(/<title>([^<]{1,80})/i)?.[1] ?? f).trim(), html }];
  });
}

export interface FileDiff { path: string; status: string; add: number; del: number; patch: string }

export async function diffTrees(cwd: string, from: string, to: string): Promise<FileDiff[]> {
  const raw = await wgit(cwd, ['diff', '--no-color', '--no-ext-diff', '-M', from, to]);
  return raw.split(/^(?=diff --git )/m).filter(Boolean).map((patch) => {
    const lines = patch.split('\n');
    const pick = (re: RegExp) => lines.find((l) => re.test(l))?.replace(re, '');
    const name = pick(/^\+\+\+ b\//) ?? pick(/^rename to /) ?? pick(/^--- a\//) ?? lines[0].replace(/^diff --git a\/.* b\//, '');
    const status = lines.some((l) => l.startsWith('new file')) ? 'added' : lines.some((l) => l.startsWith('deleted file')) ? 'deleted'
      : lines.some((l) => l.startsWith('rename from')) ? 'renamed' : 'changed';
    let add = 0, del = 0, body = false;
    for (const l of lines) {
      if (l.startsWith('@@')) body = true;
      else if (body && l[0] === '+') add++;
      else if (body && l[0] === '-') del++;
    }
    const max = 60_000;
    return { path: name.trimEnd(), status, add, del, patch: patch.length > max ? patch.slice(0, max) + '\n… cut here because this file is very long' : patch };
  });
}

export async function taskDiff(task: Space, tree?: string): Promise<FileDiff[]> {
  if (task.workDir && existsSync(task.workDir)) return diffTrees(task.workDir, task.baseCommit!, tree ?? (await snapshot(task)));
  return [];
}

export async function hasPatch(task: Space) {
  return !!task.workDir && existsSync(task.workDir) && (await snapshot(task)) !== (await wgit(task.workDir, ['rev-parse', `${task.baseCommit}^{tree}`])).trim();
}

/** Keeps the work: a commit on the task's branch, or the changes applied to a folder without git. */
export async function accept(task: Task, repo: Repo): Promise<void> {
  const dir = task.workDir!;
  await snapshot(task);
  if (task.mode !== 'copy') {
    // An agent may have made commits of its own. They are kept, and whatever is left over becomes one more.
    if ((await wgit(dir, ['write-tree'])).trim() !== (await wgit(dir, ['rev-parse', 'HEAD^{tree}'])).trim()) {
      const id = await identity(dir);
      await git(dir, [...id, ...at(dir), 'commit', '-q', '-m', task.title, '-m', `Software Factory task ${task.id}`]);
    }
    if (task.mode === 'clone') await git(repo.path, ['fetch', '-q', shadow(dir), `+refs/heads/${task.branch}:refs/heads/${task.branch}`]);
  } else {
    const patch = await wgit(dir, ['diff', '--binary', '--no-color', '--no-ext-diff', '--cached', task.baseCommit!]);
    if (patch.trim()) {
      const file = join(dirname(dir), `${task.id}.patch`);
      writeFileSync(file, patch);
      try {
        // The folder may sit inside some other repository, which must not affect how the patch is applied.
        const outside = ['-c', 'core.autocrlf=false', `--git-dir=${existsSync(shadow(dir)) ? shadow(dir) : join(dir, '.git')}`, `--work-tree=${repo.path}`];
        await git(repo.path, [...outside, 'apply', '--check', '--whitespace=nowarn', file]);
        await git(repo.path, [...outside, 'apply', '--whitespace=nowarn', file]);
      } catch (e) {
        throw new Error(`The folder has changed since this task started, so the result does not fit any more. Copy the files you want by hand from ${dir}, or discard this and run the task again.\n\n${(e as Error).message}`);
      } finally { rmSync(file, { force: true }); }
    }
  }
}

/** Removes the working copy. The branch of an accepted task stays; the branch of a discarded one goes. */
export async function cleanUp(task: Space & { branch?: string | null }, repo: Repo | undefined, deleteBranch: boolean) {
  if (task.workDir) {
    if (task.mode === 'worktree' && repo) await tryGit(repo.path, ['worktree', 'remove', '--force', task.workDir]);
    try { wipe(task.workDir); } catch { /* a file may still be open on Windows */ }
    if (task.mode === 'worktree' && repo) await tryGit(repo.path, ['worktree', 'prune']);
  }
  if (deleteBranch && task.branch && repo) await tryGit(repo.path, ['branch', '-D', task.branch]);
}

/** Merges accepted work into the branch you have checked out, if that is safe. */
export async function mergeBranch(repo: Repo, branch: string): Promise<string> {
  const here = await tryGit(repo.path, ['symbolic-ref', '--short', 'HEAD']);
  if (!here) throw new Error('This repo has no branch checked out right now.');
  if (repo.baseBranch && here !== repo.baseBranch) throw new Error(`You have ${here} checked out, not ${repo.baseBranch}. Switch branch first, or merge by hand.`);
  if ((await git(repo.path, ['status', '--porcelain', '--untracked-files=no'])).trim()) throw new Error('This repo has changes that are not committed. Commit or stash them first.');
  try { await git(repo.path, [...(await identity(repo.path)), 'merge', '--no-edit', branch]); }
  catch (e) {
    await tryGit(repo.path, ['merge', '--abort']);
    throw new Error(`${branch} conflicts with ${here}, so nothing was merged. Merge it by hand to settle the conflict.\n\n${(e as Error).message}`);
  }
  return here;
}

/** The GitHub repository a folder belongs to, such as "owner/name". */
export async function githubRepo(path: string): Promise<string | null> {
  const url = await tryGit(path, ['remote', 'get-url', 'origin']);
  return url?.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/)?.[1] ?? null;
}
