import { useMemo, useState } from 'react';
import { parseList as split } from '../../server/src/tasklist.ts';
import { ago, api, plural, span, useAct, useApp, useNow, type FileInfo, type Flow, type TaskRow } from './api.ts';
import { Editor } from './editor.tsx';
import { AgentSelect, Dialog, Field, FlowSelect, Md, Page, Status, Tabs } from './ui.tsx';

type Station = 'backlog' | 'queued' | 'working' | 'review' | 'done';
const STATIONS: { key: Station; name: string }[] = [
  { key: 'backlog', name: 'Backlog' }, { key: 'queued', name: 'Queued' }, { key: 'working', name: 'Working' }, { key: 'review', name: 'Needs you' }, { key: 'done', name: 'Done' },
];
const stationOf = (t: TaskRow, waiting: Set<number>): Station => (t.status === 'accepted' || t.status === 'discarded' ? 'done' : t.status === 'split' ? 'working' : t.status === 'working' && waiting.has(t.id) ? 'review' : t.status);

export function Tasks() {
  const { state } = useApp();
  const { act, busy } = useAct();
  const [adding, setAdding] = useState(false);
  const [only, setOnly] = useState<Station | null>(null);
  const [repo, setRepo] = useState('');
  const waiting = useMemo(() => new Set(state.approvals.map((a) => a.taskId)), [state.approvals]);
  const tasks = state.tasks.filter((t) => t.kind === 'build');
  const shown = tasks.filter((t) => !repo || t.repoId === Number(repo));
  const by = Object.fromEntries(STATIONS.map((s) => [s.key, shown.filter((t) => stationOf(t, waiting) === s.key)])) as Record<Station, TaskRow[]>;
  const working = state.tasks.some((t) => t.status === 'working');
  const paused = state.settings.paused;
  const order: Station[] = ['review', 'working', 'queued', 'backlog', 'done'];

  return (
    <Page wide title="Tasks" actions={
      <>
        {state.repos.length > 1 && (
          <select aria-label="Show tasks from" value={repo} onChange={(e) => setRepo(e.target.value)}>
            <option value="">All repos</option>
            {state.repos.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        )}
        {(working || by.queued.length > 0) && !paused && <button className="danger-text" disabled={busy} onClick={() => act(() => api('POST', '/stop-all', {}), 'Everything is stopped and the queue is paused')}>Stop all</button>}
        <button disabled={busy} onClick={() => act(() => api('PATCH', '/settings', { paused: !paused }))}>{paused ? 'Resume queue' : 'Pause queue'}</button>
        <button className="primary" onClick={() => setAdding(true)} disabled={!state.repos.length}>Add tasks</button>
      </>
    }>
      <Line by={by} moving={working} only={only} onPick={(s) => setOnly(only === s ? null : s)} />
      {state.cap && !paused && <p className="banner">{state.cap} Work starts again tomorrow, or when you raise the limit in <a href="#/settings">Settings</a>.</p>}
      {paused && <p className="banner">The queue is paused. Running tasks carry on, but no new ones start until you resume it.</p>}
      {!state.repos.length ? (
        <div className="empty"><h2>Register a repo to start</h2><p>The factory needs to know which folder the work is for. Any folder works, with or without git.</p><a className="button primary" href="#/repos">Go to Repos</a></div>
      ) : !tasks.length ? (
        <div className="empty"><h2>No tasks yet</h2><p>Describe one with screenshots and logs, or paste a list with one task per line. Then choose which agent does the work.</p><button className="primary" onClick={() => setAdding(true)}>Add tasks</button></div>
      ) : (
        order.filter((s) => !only || s === only).map((s) => <Group key={s} name={STATIONS.find((x) => x.key === s)!.name} rows={by[s]} always={only === s} newest={s === 'done'} />)
      )}
      {adding && <AddTasks onClose={() => setAdding(false)} repoId={repo} />}
    </Page>
  );
}

/** The production line: where every task is right now. Doubles as the filter for the list below. */
function Line({ by, moving, only, onPick }: { by: Record<Station, TaskRow[]>; moving: boolean; only: Station | null; onPick: (s: Station) => void }) {
  return (
    <div className={`belt${moving ? ' moving' : ''}`} role="group" aria-label="Show tasks by stage">
      {STATIONS.map((s) => {
        const rows = by[s.key];
        return (
          <button key={s.key} className={`station ${s.key}`} aria-pressed={only === s.key} onClick={() => onPick(s.key)}>
            <span className="tickets" aria-hidden="true">
              {(s.key === 'done' ? rows.slice(-8) : rows.slice(0, 8)).map((t) => <i key={t.id} className={t.status === 'discarded' ? 'off' : t.run?.status === 'failed' && s.key === 'review' ? 'bad' : ''}>{t.id}</i>)}
              {rows.length > 8 && <em>+{rows.length - 8}</em>}
            </span>
            <span className="stop" aria-hidden="true" />
            <span className="station-name">{s.name}</span>
            <span className="station-count">{rows.length}</span>
          </button>
        );
      })}
    </div>
  );
}

function Group({ name, rows, always, newest }: { name: string; rows: TaskRow[]; always: boolean; newest: boolean }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return always ? <p className="muted pad">Nothing here right now.</p> : null;
  const list = newest ? [...rows].sort((a, b) => b.updatedAt - a.updatedAt) : rows;
  const cut = newest && !all && !always ? 5 : Infinity;
  return (
    <section className="group">
      <h2>{name}</h2>
      <ul className="rows">{list.slice(0, cut).map((t) => <Row key={t.id} t={t} />)}</ul>
      {list.length > cut && <button className="link" onClick={() => setAll(true)}>Show all {list.length}</button>}
    </section>
  );
}

function Row({ t }: { t: TaskRow }) {
  const { state } = useApp();
  const now = useNow(t.status === 'working');
  const agent = state.agents.find((a) => a.id === (t.agentId ?? state.settings.defaultAgentId));
  return (
    <li>
      <a href={`#/task/${t.id}`} className="row">
        <span className="num">#{t.id}</span>
        <span className="row-title">{t.title}{t.priority > 0 && <span className="prio">{t.priority > 1 ? 'Urgent' : 'High'}</span>}</span>
        <span className="row-meta">{state.repos.find((r) => r.id === t.repoId)?.name}</span>
        <span className="row-meta">{agent?.name ?? 'No agent'}</span>
        <Status t={t} />
        <span className="row-time">{t.status === 'working' && t.run ? span(now - t.run.startedAt) : ago(t.updatedAt)}</span>
      </a>
    </li>
  );
}

type Draft = { mode: 'one' | 'list'; title: string; body: string; list: string; files: FileInfo[] };
const EMPTY: Draft = { mode: 'one', title: '', body: '', list: '', files: [] };
/** What you were writing stays here when you close the dialog without adding it. */
const memory = { repoId: 0, draft: EMPTY };

export function AddTasks({ onClose, repoId }: { onClose: () => void; repoId?: string }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const [mode, setMode] = useState(memory.draft.mode);
  const [title, setTitle] = useState(memory.draft.title);
  const [body, setBody] = useState(memory.draft.body);
  const [list, setList] = useState(memory.draft.list);
  const [files, setFiles] = useState<FileInfo[]>(memory.draft.files);
  const [attaching, setAttaching] = useState(false);
  memory.draft = { mode, title, body, list, files };
  const [repo, setRepo] = useState(Number(repoId) || (state.repos.some((r) => r.id === memory.repoId) ? memory.repoId : state.repos[0]?.id));
  const [agentId, setAgent] = useState<string | null>(null);
  const [model, setModel] = useState('');
  const [priority, setPriority] = useState(0);
  const [inOrder, setInOrder] = useState(false);
  const [after, setAfter] = useState(0);
  const [flow, setFlow] = useState<Flow>(state.settings.defaultFlow);
  const multi = repo === 0;
  const one = mode === 'one';
  const items = one ? [] : split(list);
  const n = one ? (title.trim() ? 1 : 0) : items.length;
  const agent = state.agents.find((a) => a.id === (agentId ?? state.settings.defaultAgentId));
  const open = state.tasks.filter((t) => t.kind === 'build' && !['accepted', 'discarded'].includes(t.status));
  const submit = async (run: boolean) => {
    if (repo) memory.repoId = repo;
    const ok = await act(() => api('POST', '/tasks', { ...(one ? { title, body } : { text: list }), files: files.map((f) => f.id), repoId: repo, multi, flow, agentId, model, priority, inOrder: inOrder && n > 1, after: after && !(inOrder && n > 1) ? [after] : [], run }), run ? `${plural(n, 'task')} queued` : `${plural(n, 'task')} added to the backlog`);
    if (!ok) return;
    onClose();
    memory.draft = { ...EMPTY, mode };
  };
  return (
    <Dialog title="Add tasks" onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); if (n && !busy && !attaching) void submit(true); }}>
        <Tabs value={mode} onChange={setMode} tabs={[['one', 'One task'], ['list', 'List of tasks']]} />
        {one ? <>
          <Field label="Title"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Add a health check endpoint" /></Field>
          <Editor key="one" label="Details" hint="Paste a screenshot, or drop files such as logs anywhere on the editor." value={body} onChange={setBody} files={files} onFiles={setFiles} onBusy={setAttaching} rows={10} placeholder={'What should change, and how to tell that it is done'} />
        </> : (
          <Editor key="list" list autoFocus label="Tasks" hint={<>One task per line. Indent a line to add detail to the task above it.{files.length > 0 && ' A file goes to the task that shows it, or to every task when none does.'}</>} value={list} onChange={setList} files={files} onFiles={setFiles} onBusy={setAttaching} rows={10}
            placeholder={'Add a health check endpoint\n  Return the version and uptime\nFix the date format on invoices'}
            preview={<ol className="preview-tasks">{items.map((t, i) => <li key={i}><strong>{t.title}</strong>{t.body && <Md text={t.body} />}</li>)}</ol>} />
        )}
        <div className="fields">
          <Field label="Repo"><select value={repo} onChange={(e) => setRepo(Number(e.target.value))}>{state.repos.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}{state.repos.length > 1 && <option value={0}>Several, let the foreman plan it</option>}</select></Field>
          <Field label="How to work"><FlowSelect value={flow} onChange={setFlow} /></Field>
          <Field label="Agent"><AgentSelect value={agentId} onChange={(v) => { setAgent(v); setModel(''); }} /></Field>
          <Field label="Model"><input value={model} onChange={(e) => setModel(e.target.value)} placeholder={agent?.config.model || "The agent's own default"} /></Field>
          <Field label="Priority"><select value={priority} onChange={(e) => setPriority(Number(e.target.value))}><option value={0}>Normal</option><option value={1}>High</option><option value={2}>Urgent</option></select></Field>
        </div>
        {n > 1 && <label className="check"><input type="checkbox" checked={inOrder} onChange={(e) => setInOrder(e.target.checked)} /> Do these in order. Each one starts after you accept the one before, and builds on it.</label>}
        {!(inOrder && n > 1) && open.length > 0 && (
          <Field label="Start after"><select value={after} onChange={(e) => setAfter(Number(e.target.value))}><option value={0}>Nothing, start when there is room</option>{open.map((t) => <option key={t.id} value={t.id}>#{t.id} {t.title}</option>)}</select></Field>
        )}
        <div className="dialog-foot">
          <button type="button" disabled={!n || busy || attaching} onClick={() => submit(false)}>Add to backlog</button>
          <button className="primary" disabled={!n || busy || attaching}>{n > 1 ? `Run ${n} tasks` : 'Run task'}</button>
        </div>
      </form>
    </Dialog>
  );
}
