import { useEffect, useRef, useState } from 'react';
import { api, plural, span, useAct, useApp, useNow, useStream, type Repo } from './api.ts';
import { StartDebug } from './debug.tsx';
import { History } from './roles.tsx';
import { Dialog, Field, Icon, Page } from './ui.tsx';

interface Dir { name: string; path: string; isGit: boolean }
interface Listing { path: string; parent: string | null; dirs: Dir[]; isGit?: boolean }

export function Repos() {
  const { state } = useApp();
  const [adding, setAdding] = useState(false);
  const [edit, setEdit] = useState<Repo | null>(null);
  const [debug, setDebug] = useState<Repo | null>(null);
  return (
    <Page title="Repos" actions={<button className="primary" onClick={() => setAdding(true)}>Register repo</button>}>
      {!state.repos.length ? (
        <div className="empty"><h2>No repos registered</h2><p>Point the factory at any folder on this computer. Agents work on a separate copy, so your own files stay as they are until you accept a result.</p><button className="primary" onClick={() => setAdding(true)}>Register repo</button></div>
      ) : (
        <ul className="cards">
          {state.repos.map((r) => {
            const open = state.tasks.filter((t) => t.kind === 'build' && t.repoId === r.id && !['accepted', 'discarded'].includes(t.status)).length;
            return (
              <li key={r.id} className="card">
                <div className="card-head"><h2>{r.name}</h2><div className="actions"><button onClick={() => setDebug(r)}>Debug</button><button onClick={() => setEdit(r)}>Edit</button></div></div>
                <p className="path">{r.path}</p>
                <p>{r.isGit ? `Git, starts from ${r.baseBranch || 'the current branch'}` : 'Folder without git'}. {r.checks.length ? plural(r.checks.length, 'check') : 'No checks'}. {plural(open, 'open task')}.{r.runIn === 'container' ? ' Runs in a container.' : ''}</p>
                <RunApp r={r} onSet={() => setEdit(r)} />
              </li>
            );
          })}
        </ul>
      )}
      {adding && <AddRepo onClose={() => setAdding(false)} />}
      {edit && <EditRepo repo={edit} onClose={() => setEdit(null)} />}
      {debug && <StartDebug repoId={debug.id} onClose={() => setDebug(null)} />}
    </Page>
  );
}

/** The saved run command: start the app, watch what it prints, stop it. */
function RunApp({ r, onSet }: { r: Repo; onSet: () => void }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const app = state.apps.find((a) => a.repoId === r.id);
  const now = useNow(!!app?.running);
  const [open, setOpen] = useState(false);
  if (!r.runCmd && !app?.running) return <p><button className="link" onClick={onSet}>Set a run command</button></p>;
  const ended = app && !app.running && (app.stopped ? 'Stopped' : app.code === 0 ? 'Ended' : `Ended with ${app.code === null ? 'an error' : `code ${app.code}`}`);
  return (
    <div className="app-run">
      <div className="app-run-head">
        <code>{app?.running ? app.command : r.runCmd}</code>
        {app?.running ? <span className="status good">Running for {span(now - app.startedAt)}</span> : ended && <span className={`status ${app.stopped || app.code === 0 ? 'quiet' : 'bad'}`}>{ended}</span>}
        {app?.url && <a href={app.url} target="_blank" rel="noreferrer">{app.url.replace(/^https?:\/\//, '')}</a>}
        <span className="spring" />
        {app && <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide output' : 'Show output'}</button>}
        {app?.running ? <button disabled={busy} className="danger-text" onClick={() => act(() => api('POST', `/repos/${r.id}/stop`, {}))}>Stop app</button>
          : <button disabled={busy} onClick={async () => { if (await act(() => api('POST', `/repos/${r.id}/start`, {}))) setOpen(true); }}>Start app</button>}
      </div>
      {open && app && <Output key={app.startedAt} repoId={r.id} />}
    </div>
  );
}

function Output({ repoId }: { repoId: number }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLPreElement>(null);
  const low = useRef(true);
  const load = () => api<{ text: string }>('GET', `/repos/${repoId}/output`).then((x) => setText(x.text), () => {});
  useEffect(() => { void load(); }, []); // eslint-disable-line
  useStream((t, d) => { if (t === 'output' && d.repoId === repoId) setText((x) => (x + d.text).slice(-200_000)); if (t === 'online') void load(); });
  // Follows the newest line unless you have scrolled up to read.
  useEffect(() => { const el = box.current; if (el && low.current) el.scrollTop = el.scrollHeight; }, [text]);
  return <pre ref={box} className="output" tabIndex={0} aria-label="Output" onScroll={(e) => { const el = e.currentTarget; low.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30; }}>{text || 'Nothing printed yet.'}</pre>;
}

function AddRepo({ onClose }: { onClose: () => void }) {
  const { toast } = useApp();
  const [list, setList] = useState<Listing | null>(null);
  const [path, setPath] = useState('');
  const [found, setFound] = useState<(Omit<Repo, 'id'> & { branch: string; branches: string[]; runCmds: string[] }) | null>(null);
  const go = (p?: string) => api<Listing>('GET', '/folders' + (p === undefined ? '' : `?path=${encodeURIComponent(p)}`)).then((l) => { setList(l); setPath(l.path); }, (e) => toast(e.message, true));
  useEffect(() => { void go(); }, []);
  const choose = (p: string) => api('GET', `/inspect?path=${encodeURIComponent(p)}`).then((f) => setFound({ ...f, baseBranch: f.branch, notes: '', copyFiles: [], runIn: 'computer' }), (e) => toast(e.message, true));
  if (found) return <RepoForm title="Register repo" repo={found} branches={found.branches} runCmds={found.runCmds} onClose={onClose} onBack={() => setFound(null)} save={(r) => api('POST', '/repos', r)} done="Repo registered" />;
  return (
    <Dialog title="Register repo" onClose={onClose} wide>
      <form className="pathbar" onSubmit={(e) => { e.preventDefault(); void choose(path); }}>
        <button type="button" className="icon-btn" aria-label="Up one folder" disabled={list?.parent == null} onClick={() => go(list!.parent!)}><Icon name="up" /></button>
        <input aria-label="Folder path" value={path} onChange={(e) => setPath(e.target.value)} placeholder="Paste a folder path" />
        <button className="primary" disabled={!path.trim()}>Use this folder</button>
      </form>
      <ul className="folders">
        {list?.dirs.map((d) => (
          <li key={d.path}><button type="button" onClick={() => go(d.path)}><Icon name="folder" />{d.name}</button>{d.isGit && <span className="muted">git</span>}<button type="button" className="link" onClick={() => choose(d.path)}>Use<span className="sr"> {d.name}</span></button></li>
        ))}
        {list && !list.dirs.length && <li className="muted pad">No folders inside this one.</li>}
      </ul>
    </Dialog>
  );
}

function EditRepo({ repo, onClose }: { repo: Repo; onClose: () => void }) {
  const { act, busy } = useAct();
  const [found, setFound] = useState<{ branches: string[]; runCmds: string[] }>({ branches: [], runCmds: [] });
  useEffect(() => { api('GET', `/inspect?path=${encodeURIComponent(repo.path)}`).then(setFound, () => {}); }, [repo.path]);
  return <RepoForm title={`Edit ${repo.name}`} repo={repo} branches={found.branches} runCmds={found.runCmds} onClose={onClose} save={(r) => api('PATCH', `/repos/${repo.id}`, r)} done="Saved"
    extra={<button type="button" className="danger-text" disabled={busy} onClick={async () => { if (await act(() => api('DELETE', `/repos/${repo.id}`), 'Removed from the factory. Your files were not touched.')) onClose(); }}>Remove from factory</button>} />;
}

function RepoForm({ title, repo, branches, runCmds, onClose, onBack, save, done, extra }: { title: string; repo: Omit<Repo, 'id'>; branches: string[]; runCmds: string[]; onClose: () => void; onBack?: () => void; save: (r: any) => Promise<unknown>; done: string; extra?: React.ReactNode }) {
  const { act, busy } = useAct();
  const [f, set] = useState({ name: repo.name, baseBranch: repo.baseBranch, setupCmd: repo.setupCmd, runCmd: repo.runCmd, checks: repo.checks.join('\n'), notes: repo.notes, copyFiles: repo.copyFiles.join('\n'), runIn: repo.runIn });
  return (
    <Dialog title={title} onClose={onClose} wide>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act(() => save({ ...f, path: repo.path, checks: f.checks.split('\n').filter((l) => l.trim()) }), done)) onClose(); }}>
        <p className="path">{repo.path}</p>
        {!repo.isGit && <p className="hint">This folder has no git history. Each task gets a copy of the folder, and accepted changes are written back to it.</p>}
        <div className="fields">
          <Field label="Name"><input value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>
          {repo.isGit && <Field label="Start tasks from"><select value={f.baseBranch} onChange={(e) => set({ ...f, baseBranch: e.target.value })}><option value="">Whatever is checked out</option>{[...new Set([f.baseBranch, ...branches])].filter(Boolean).map((b) => <option key={b}>{b}</option>)}</select></Field>}
        </div>
        <div className="field">
          <Field label="Run command" hint="Starts this app. You can start and stop it on the Repos screen, and agents use it when they need to see the app run."><input className="mono" value={f.runCmd} onChange={(e) => set({ ...f, runCmd: e.target.value })} placeholder="npm run dev" /></Field>
          {runCmds.some((c) => c !== f.runCmd) && <div className="tags" role="group" aria-label="Commands found in this folder"><span className="hint">Found here:</span>{runCmds.map((c) => <button type="button" key={c} className="mono" aria-pressed={f.runCmd === c} onClick={() => set({ ...f, runCmd: c })}>{c}</button>)}</div>}
        </div>
        <Field label="Setup command" hint="Runs once in each new working copy, before the agent starts."><input className="mono" value={f.setupCmd} onChange={(e) => set({ ...f, setupCmd: e.target.value })} placeholder="npm ci" /></Field>
        <Field label="Checks" hint="One command per line. The app runs these itself after every run and shows you the result."><textarea className="mono" rows={3} value={f.checks} onChange={(e) => set({ ...f, checks: e.target.value })} placeholder={'npm run lint\nnpm test'} /></Field>
        <Field label="Notes for agents" hint="Added to every task for this repo."><textarea rows={4} value={f.notes} onChange={(e) => set({ ...f, notes: e.target.value })} placeholder="What this code does, conventions to follow, things to leave alone" /></Field>
        {'id' in repo && <History target={`repo:${(repo as Repo).id}`} onRestored={onClose} />}
        <details className="more"><summary>More settings</summary>
          {repo.isGit && <Field label="Files to copy" hint="Files that git ignores but the code needs, one per line. They are lent to each working copy and never committed."><textarea className="mono" rows={2} value={f.copyFiles} onChange={(e) => set({ ...f, copyFiles: e.target.value })} placeholder=".env" /></Field>}
          <Field label="Where agents run" hint="In a container, agents and checks see only the working copy, so they work without asking for permission. Set it up in Settings first."><select value={f.runIn} onChange={(e) => set({ ...f, runIn: e.target.value as Repo['runIn'] })}><option value="computer">On this computer</option><option value="container">In a Docker container</option></select></Field>
        </details>
        <div className="dialog-foot">{extra}<span className="spring" />{onBack && <button type="button" onClick={onBack}>Choose another folder</button>}<button className="primary" disabled={busy}>{onBack ? 'Register repo' : 'Save changes'}</button></div>
      </form>
    </Dialog>
  );
}
