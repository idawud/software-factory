// Investigations: ask agents for the cause of a problem, look at the culprit, and turn it into a fix.
import { useState } from 'react';
import type { Graph } from '../../server/src/graph.ts';
import { isCode } from '../../server/src/graph.ts';
import { ago, api, count, money, plural, useAct, useApp, useLoad, type Clue, type Detail, type FileInfo, type Flow, type Report, type RunDetail, type SplitItem, type TaskRow } from './api.ts';
import { Editor, Files } from './editor.tsx';
import { ApprovalCard } from './inbox.tsx';
import { MapPicture } from './mapview.tsx';
import { Parts, RunLog, useDetail } from './task.tsx';
import { AgentSelect, DEBUG_TAGS, Dialog, Field, FlowSelect, linkTo, Md, Page, Status, Tags } from './ui.tsx';

/** Where an investigation looks: a repo, or a system map. */
function useWhere() {
  const { state } = useApp();
  return (t: TaskRow) => (t.debug?.mapId ? state.maps.find((m) => m.id === t.debug!.mapId)?.name ?? 'A deleted map' : state.repos.find((r) => r.id === t.repoId)?.name ?? '');
}

export function Debugging() {
  const { state } = useApp();
  const where = useWhere();
  const [open, setOpen] = useState(false);
  const all = state.tasks.filter((t) => t.kind === 'debug').sort((a, b) => b.updatedAt - a.updatedAt);
  const groups: [string, TaskRow[]][] = [['Needs you', all.filter((t) => t.status === 'review' || (t.status === 'working' && state.approvals.some((a) => a.taskId === t.id)))], ['Looking', all.filter((t) => ['working', 'queued', 'backlog'].includes(t.status) && !state.approvals.some((a) => a.taskId === t.id))], ['Done', all.filter((t) => ['accepted', 'discarded'].includes(t.status))]];
  const start = <button className="primary" disabled={!state.repos.length} onClick={() => setOpen(true)}>Start debugging</button>;
  return (
    <Page wide title="Debug" actions={start}>
      {state.settings.paused && all.some((t) => t.status === 'queued') && <p className="banner">The queue is paused, so nothing starts until you press Resume queue on the Tasks screen.</p>}
      {!all.length ? (
        <div className="empty"><h2>Nothing is being debugged</h2><p>Describe what goes wrong and add a screenshot or a log. An agent looks for the cause in one repo, or across a system you have drawn, and shows you the culprit. Nothing is changed until you approve a fix.</p>
          {state.repos.length ? start : <a className="button primary" href="#/repos">Register a repo first</a>}</div>
      ) : groups.map(([name, rows]) => rows.length > 0 && (
        <section key={name} className="group"><h2>{name}</h2>
          <ul className="rows">{rows.map((t) => {
            const by = t.run?.agentName ?? state.agents.find((a) => a.id === (t.agentId ?? state.roles.find((r) => r.id === 'debugger')?.agentId ?? state.settings.defaultAgentId))?.name;
            return <li key={t.id}><a className="row" href={linkTo(t)}><span className="num">#{t.id}</span><span className="row-title">{t.title}</span><span className="row-meta">{where(t)}</span><span className="row-meta">{by}</span><Status t={t} /><span className="row-time">{ago(t.updatedAt)}</span></a></li>;
          })}</ul>
        </section>
      ))}
      {open && <StartDebug onClose={() => setOpen(false)} />}
    </Page>
  );
}

const memory = { title: '', body: '', files: [] as FileInfo[] };

export function StartDebug({ onClose, repoId, mapId, startId }: { onClose: () => void; repoId?: number; mapId?: number; startId?: string }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const [title, setTitle] = useState(memory.title);
  const [body, setBody] = useState(memory.body);
  const [files, setFiles] = useState<FileInfo[]>(memory.files);
  Object.assign(memory, { title, body, files });
  const [attaching, setAttaching] = useState(false);
  const [where, setWhere] = useState(mapId ? `map:${mapId}` : `repo:${repoId ?? state.repos[0]?.id}`);
  const inMap = where.startsWith('map:') ? Number(where.slice(4)) : null;
  const [m] = useLoad<{ graph: Graph }>(inMap ? `/maps/${inMap}` : null);
  const [start, setStart] = useState(startId ?? '');
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [uncommitted, setUncommitted] = useState(false);
  const usual = state.roles.find((r) => r.id === 'debugger')?.agentId ?? state.settings.defaultAgentId;
  const [agents, setAgents] = useState<string[]>([usual]);
  const parts = inMap && m ? m.graph.nodes.filter((n) => n.kind !== 'boundary' && n.kind !== 'note') : [];
  const linked = parts.filter((n) => state.repos.some((r) => r.id === n.repoId));
  const looking = linked.filter((n) => !skip.has(n.id));
  const repos = inMap ? state.repos.filter((r) => looking.some((n) => n.repoId === r.id)) : state.repos.filter((r) => where === `repo:${r.id}`);
  const running = repos.filter((r) => state.apps.some((a) => a.repoId === r.id));
  const ready = !!title.trim() && agents.length > 0 && repos.length > 0 && !busy && !attaching;
  const go = async () => {
    let ids: number[] = [];
    const ok = await act(async () => {
      ids = (await api('POST', '/debug', { title, body, files: files.map((f) => f.id), ...(inMap ? { mapId: inMap, startId: start || null, partIds: looking.map((n) => n.id) } : { repoId: repos[0].id }), uncommitted, agentIds: agents.length === 1 && agents[0] === usual ? [] : agents })).ids;
    }, agents.length > 1 ? `${agents.length} agents are looking` : 'An agent is looking');
    if (!ok) return;
    onClose();
    Object.assign(memory, { title: '', body: '', files: [] });
    location.hash = ids.length === 1 ? `#/debug/${ids[0]}` : '#/debug';
  };
  return (
    <Dialog title="Start debugging" onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); if (ready) void go(); }}>
        <Field label="What goes wrong"><input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Some orders show a total of 0" /></Field>
        <Editor label="Details" hint="Say how to make it happen and what you expected. Paste a screenshot, or drop a log file on the editor." value={body} onChange={setBody} files={files} onFiles={setFiles} onBusy={setAttaching} rows={8} />
        <div className="fields">
          <Field label="Look in"><select value={where} onChange={(e) => { setWhere(e.target.value); setStart(''); setSkip(new Set()); }}>
            <optgroup label="One repo">{state.repos.map((r) => <option key={r.id} value={`repo:${r.id}`}>{r.name}</option>)}</optgroup>
            {state.maps.length > 0 && <optgroup label="A system you have drawn">{state.maps.map((x) => <option key={x.id} value={`map:${x.id}`}>{x.name}</option>)}</optgroup>}
          </select></Field>
          {inMap && <Field label="Where it shows up"><select value={start} onChange={(e) => setStart(e.target.value)}><option value="">I do not know</option>{parts.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</select></Field>}
          {repos.some((r) => r.isGit) && <Field label="Which code"><select value={uncommitted ? '1' : ''} onChange={(e) => setUncommitted(!!e.target.value)}><option value="">As committed{!inMap && repos[0]?.baseBranch ? ` on ${repos[0].baseBranch}` : ''}</option><option value="1">My folder as it is now, with uncommitted changes</option></select></Field>}
        </div>
        {inMap && m && (linked.length ? (
          <fieldset><legend className="label">Parts to look in</legend>
            <div className="picklist">{linked.map((n) => <label key={n.id} className="check"><input type="checkbox" checked={!skip.has(n.id)} onChange={(e) => { const s = new Set(skip); if (e.target.checked) s.delete(n.id); else s.add(n.id); setSkip(s); }} /> <span>{n.name}{(() => { const r = state.repos.find((x) => x.id === n.repoId)?.name; return r && r !== n.name ? <span className="muted"> in {r}</span> : null; })()}</span></label>)}</div>
            {parts.some((n) => isCode(n.kind) && !linked.includes(n)) && <p className="hint">No repo is linked to {parts.filter((n) => isCode(n.kind) && !linked.includes(n)).map((n) => n.name).join(', ')}, so agents know only what the map says about {parts.filter((n) => isCode(n.kind) && !linked.includes(n)).length === 1 ? 'it' : 'them'}.</p>}
          </fieldset>
        ) : <p className="banner">No part of this map is linked to a repo yet. <a href={`#/map/${inMap}`} onClick={onClose}>Open the map</a>, select a part and choose its repo.</p>)}
        <fieldset><legend className="label">Who looks into it</legend>
          <div className="picklist">{state.agents.map((a) => <label key={a.id} className="check"><input type="checkbox" checked={agents.includes(a.id)} onChange={(e) => setAgents(e.target.checked ? [...agents, a.id] : agents.filter((x) => x !== a.id))} /> {a.name}</label>)}</div>
          {agents.length > 1 && <p className="hint">Each one works on its own and uses its own run. You compare what they find and approve one.</p>}
        </fieldset>
        {running.length > 0 && <p className="hint">The agent also gets the latest output of {running.map((r) => r.name).join(', ')}, which you started from here.</p>}
        <div className="dialog-foot"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={!ready}>{agents.length > 1 ? `Start ${agents.length} agents` : 'Start looking'}</button></div>
      </form>
    </Dialog>
  );
}

const SURE = { high: ['Sure', 'good'], medium: ['Fairly sure', 'work'], low: ['Not sure', 'need'] } as const;

function Code({ c, repo, open }: { c: Clue; repo?: string; open?: boolean }) {
  if (!c.file) return null;
  const at = <code>{repo ? `${repo}: ` : ''}{c.file}{c.line ? `:${c.line}` : ''}</code>;
  if (c.missing) return <p>{at} <span className="status bad">There is no such file</span></p>;
  if (!c.code?.lines.length) return <p>{at}</p>;
  const lines = <pre className="source">{c.code.lines.map((l, i) => { const n = c.code!.from + i; return <span key={n} className={n === c.line ? 'here' : ''}><i>{n}</i>{l || ' '}{'\n'}</span>; })}</pre>;
  return open ? <div className="where">{at}{lines}</div> : <details className="where"><summary>{at}</summary>{lines}</details>;
}

export function DebugPage({ id }: { id: number }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const where = useWhere();
  const { d, gone } = useDetail(id);
  const t = d?.task;
  const [m] = useLoad<{ graph: Graph }>(t?.debug?.mapId ? `/maps/${t.debug.mapId}` : null);
  if (gone) return <Page title="Debug"><p>{gone}</p><p><a href="#/debug">Back to Debug</a></p></Page>;
  if (!d || !t) return <Page title={`Debug ${id}`}><p className="muted">Loading…</p></Page>;
  if (!t.debug) return <Page title={`Task ${id}`}><p><a href={`#/task/${id}`}>This is a task. Open it.</a></p></Page>;
  const { runs } = d;
  const last = runs.at(-1);
  const report = t.debug.report;
  const waiting = d.approvals.filter((a) => a.status === 'pending');
  const twins = state.tasks.filter((x) => d.twins.includes(x.id));
  const over = t.status === 'accepted' || t.status === 'discarded';
  const tokens = runs.reduce((n, r) => n + r.tokensIn + r.tokensOut, 0);
  const repoName = (rid: number | null) => state.repos.find((r) => r.id === rid)?.name;
  const start = m?.graph.nodes.find((n) => n.id === t.debug!.startId)?.name;
  return (
    <Page wide title={<><a href="#/debug" className="crumb">Debug</a><span className="crumb-sep">/</span>{t.title}</>} actions={
      (t.status === 'working' || t.status === 'queued') && <button disabled={busy} className="danger-text" onClick={() => act(() => api('POST', `/tasks/${id}/stop`, {}))}>{t.status === 'working' ? 'Stop' : 'Take out of queue'}</button>
    }>
      <div className="task">
        <div className="task-main">
          {twins.length > 0 && <Twins t={t} twins={twins} />}
          {waiting.map((a) => <ApprovalCard key={a.id} a={a} />)}
          {t.status === 'review' && last && (last.status !== 'done' || last.question) && <Halted key={last.id} d={d} last={last} />}
          {t.status === 'backlog' && <section className="decision"><h2>Not started</h2><div className="decision-foot"><Close id={id} /><span className="spring" /><button className="primary" disabled={busy} onClick={() => act(() => api('POST', `/tasks/${id}/run`, {}))}>Start looking</button></div></section>}
          {t.status === 'accepted' && t.children.length > 0 && <Parts d={d} title={t.children.length === 1 ? 'Fix' : 'Fixes'} />}
          {report && t.status !== 'queued' && (t.status !== 'working' || runs.length > 1) && !(last?.question && t.status === 'review') && (
            <Found key={last?.id} d={d} r={report} old={t.status === 'working'} repoName={t.debug.mapId ? repoName : () => undefined} graph={m?.graph ?? null} />
          )}
          {t.body && <div className="brief"><Md text={t.body} /></div>}
          <Files files={d.files} />
          <section className="group"><h2>Activity</h2>
            {runs.length ? [...runs].reverse().map((r, i) => <RunLog key={r.id} r={r} approvals={d.approvals} open={i === 0 && r.status === 'running'} />) : <p className="muted pad">{t.status === 'queued' ? 'This starts when there is room.' : 'Nothing has run yet.'}</p>}
          </section>
        </div>
        <aside className="task-side">
          <dl>
            <dt>Status</dt><dd><Status t={t} /></dd>
            <dt>Agent</dt><dd>{over || t.status === 'working' ? last?.agent.name ?? 'None' : <AgentSelect value={t.agentId} noneLabel={state.roles.find((r) => r.id === 'debugger')?.agentId ? 'As set in Roles' : undefined} onChange={(v) => act(() => api('PATCH', `/tasks/${id}`, { agentId: v }))} />}</dd>
            <dt>Looks in</dt><dd>{t.debug.mapId ? <a href={`#/map/${t.debug.mapId}`}>{where(t)}</a> : where(t)}</dd>
            {start && <><dt>Shows up in</dt><dd>{start}</dd></>}
            <dt>Code</dt><dd>{t.debug.uncommitted ? 'Your folder when this started, with uncommitted changes' : 'As committed'}</dd>
            {runs.length > 0 && <><dt>Used</dt><dd>{[t.cost ? money(t.cost) : '', `${count(tokens)} tokens`, plural(runs.length, 'run')].filter(Boolean).map((x) => <div key={x}>{x}</div>)}</dd></>}
          </dl>
          {t.workDir && t.status === 'review' && <><button onClick={() => act(() => api('POST', `/tasks/${id}/open`, {}))}>Open its copy</button><p className="hint">A throwaway copy. It may hold logging the agent added.</p></>}
          {over && <button className="danger-text" onClick={async () => { if (await act(() => api('DELETE', `/tasks/${id}`), 'Deleted')) location.hash = '#/debug'; }}>Delete</button>}
        </aside>
      </div>
    </Page>
  );
}

/** The same problem, looked at by other agents. */
function Twins({ t, twins }: { t: TaskRow; twins: TaskRow[] }) {
  const all = [t, ...twins].sort((a, b) => a.id - b.id);
  const spot = (x: TaskRow) => { const c = x.debug?.report?.found ? x.debug.report.culprit : null; return c?.file ? `${c.repoId}:${c.file.toLowerCase()}` : ''; };
  const spots = all.map(spot).filter(Boolean);
  const done = all.filter((x) => x.debug?.report).length;
  return (
    <section className="twins">
      <ul>{all.map((x) => <li key={x.id}><a href={linkTo(x)} aria-current={x.id === t.id ? 'page' : undefined}><strong>{x.run?.agentName ?? `#${x.id}`}</strong><Status t={x} />{x.debug?.report?.found && <span className="muted">{x.debug.report.title}</span>}</a></li>)}</ul>
      {spots.length > 1 && <p>{new Set(spots).size === 1 ? `${spots.length === all.length ? 'All agents' : 'The agents that found something'} point at the same file.` : 'The agents point at different places.'}</p>}
      {done < all.length && spots.length === 1 && all.some((x) => x.status === 'working') && <p className="muted">Another agent is still looking.</p>}
    </section>
  );
}

function Halted({ d, last }: { d: Detail; last: RunDetail }) {
  const q = last.question;
  return (
    <section className={`decision${last.status === 'failed' ? ' bad' : ''}`}>
      <h2>{q ? `${last.agent.name} has a question` : last.status === 'failed' ? 'This run failed' : last.status === 'stopped' ? 'You stopped this run' : 'This run was interrupted'}</h2>
      {last.status === 'failed' && last.error && <pre className="error">{last.error}</pre>}
      {q && <Md text={q} />}
      <Again d={d} label={q ? 'Your answer' : 'Add anything the agent should know (optional)'} button={q ? 'Send answer' : last.status === 'failed' ? 'Try again' : 'Continue'} must={!!q} main />
    </section>
  );
}

/** Sends the agent on, with what you know. */
function Again({ d, label, button, must, main }: { d: Detail; label: string; button: string; must: boolean; main?: boolean }) {
  const { act, busy } = useAct();
  const { task: t } = d;
  const [text, setText] = useState('');
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [agentId, setAgent] = useState<string | null>(t.agentId);
  return (
    <>
      <Editor label={label} rows={3} value={text} onChange={setText} files={files} onFiles={setFiles} onBusy={setAttaching} />
      <div className="decision-foot">
        <label className="inline next">Next run by <AgentSelect value={agentId} onChange={setAgent} /></label>
        {main && <Close id={t.id} />}
        <span className="spring" />
        <button className={main ? 'primary' : ''} disabled={busy || attaching || (must && !text.trim())} onClick={() => act(() => api('POST', `/tasks/${t.id}/send-back`, { text, files: files.map((f) => f.id), agentId }), 'The agent goes on')}>{button}</button>
      </div>
    </>
  );
}

function Close({ id }: { id: number }) {
  const { act, busy } = useAct();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  return (
    <>
      <button type="button" className="danger-text" onClick={() => setOpen(true)}>Close without a fix</button>
      {open && (
        <Dialog title="Close without a fix?" onClose={() => setOpen(false)}>
          <p>The throwaway copy is deleted. The report and the activity stay on this page.</p>
          <Tags value={tags} onChange={setTags} options={DEBUG_TAGS} />
          <Field label="Why (optional)"><textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="dialog-foot"><button onClick={() => setOpen(false)}>Keep it open</button><button className="danger" disabled={busy} onClick={async () => { if (await act(() => api('POST', `/tasks/${id}/discard`, { text, tags }), 'Closed')) setOpen(false); }}>Close it</button></div>
        </Dialog>
      )}
    </>
  );
}

function Found({ d, r, old, repoName, graph }: { d: Detail; r: Report; old: boolean; repoName: (id: number | null) => string | undefined; graph: Graph | null }) {
  const { task: t } = d;
  const open = t.status === 'review' && t.gate === 'culprit';
  const part = graph?.nodes.find((n) => n.id === r.culprit?.partId);
  return (
    <section className={`decision found${open ? '' : ' past-report'}`}>
      <div className="found-head"><h2>{old ? 'What the last run found' : r.found ? (open ? 'Culprit found' : 'The culprit') : 'No culprit yet'}</h2>{r.found && <span className={`status ${SURE[r.sure][1]}`}>{SURE[r.sure][0]}</span>}</div>
      {r.found && <p className="cause">{r.title}</p>}
      {r.culprit && <Code c={r.culprit} repo={repoName(r.culprit.repoId)} open />}
      {part && part.name !== repoName(r.culprit!.repoId) && <p>Part of the system: <strong>{part.name}</strong></p>}
      {r.cause && <Md fold text={r.cause} />}
      {graph && r.culprit?.partId && part && <MapPicture graph={graph} culprit={r.culprit.partId} trail={r.trail.length > 1 ? r.trail : t.debug!.startId && t.debug!.startId !== r.culprit.partId ? [t.debug!.startId, r.culprit.partId] : [r.culprit.partId]} />}
      {r.reproduced && <><h3>How it was made to happen</h3><Md text={r.reproduced} /></>}
      {r.evidence.length > 0 && <><h3>Evidence</h3><ul className="clues">{r.evidence.map((e, i) => <li key={i}>{e.text && <Md text={e.text} />}<Code c={e} repo={repoName(e.repoId)} /></li>)}</ul></>}
      {r.ruledOut.length > 0 && <details className="more"><summary>Ruled out</summary><ul className="md-list">{r.ruledOut.map((x, i) => <li key={i}>{x}</li>)}</ul></details>}
      {r.next && <><h3>{r.found ? 'Still open' : 'What to check next'}</h3><Md text={r.next} /></>}
      {open && r.found && <Approve d={d} r={r} many={!!graph} />}
      {open && (r.found ? <details className="more"><summary>Not convinced? Have it look again</summary><Again d={d} label="What does not fit, or what else you know" button="Look again" must /></details>
        : <Again d={d} label="What else you know" button="Keep looking" must={false} main />)}
    </section>
  );
}

/** Your approval turns the culprit into a task, or into one for each repo that has to change. */
function Approve({ d, r, many }: { d: Detail; r: Report; many: boolean }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const { task: t } = d;
  const [items, setItems] = useState<SplitItem[]>(r.fixes);
  const [agentId, setAgent] = useState<string | null>(null);
  const [flow, setFlow] = useState<Flow>(state.settings.defaultFlow);
  const up = (i: number, p: Partial<SplitItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const drop = (i: number) => setItems(items.filter((_x, j) => j !== i).map((x) => ({ ...x, after: x.after.filter((n) => n !== i).map((n) => (n > i ? n - 1 : n)) })));
  const go = (run: boolean) => act(async () => {
    const { ids } = await api('POST', `/tasks/${t.id}/culprit`, { items, agentId, flow, run });
    if (ids.length === 1) location.hash = `#/task/${ids[0]}`;
    else scrollTo(0, 0);
  }, run ? (items.length === 1 ? 'The fix is a task now' : `${items.length} fixes are tasks now`) : 'Added to the backlog');
  const one = items.length === 1;
  return (
    <div className="approve">
      <h3>{one ? 'The fix' : 'The fixes'}</h3>
      <ol className="split">{items.map((x, i) => (
        <li key={i}>
          <div className="split-head">
            {!one && <span className="num">{i + 1}</span>}
            {many && <select aria-label={`Repo for fix ${i + 1}`} value={x.repoId} onChange={(e) => up(i, { repoId: Number(e.target.value) })}>{state.repos.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
            <input aria-label={`Title of fix ${i + 1}`} value={x.title} onChange={(e) => up(i, { title: e.target.value })} />
            {!one && <button className="danger-text" onClick={() => drop(i)}>Remove</button>}
          </div>
          <textarea aria-label={`Details of fix ${i + 1}`} rows={4} value={x.details} onChange={(e) => up(i, { details: e.target.value })} />
          {x.after.length > 0 && <p className="hint">Starts after you accept {x.after.map((n) => `fix ${n + 1}`).join(' and ')}.</p>}
        </li>
      ))}</ol>
      <div className="fields">
        <Field label="Agent for the fix"><AgentSelect value={agentId} onChange={setAgent} /></Field>
        <Field label="How to work"><FlowSelect value={flow} onChange={setFlow} /></Field>
      </div>
      <p className="hint">The {one ? 'task gets' : 'tasks get'} the cause, the evidence and your files.{state.settings.approveSpec === 'always' ? ' You approve a plan before any code is written.' : ''}{t.debug!.uncommitted ? ' If the culprit is in changes you have not committed, commit them first, because tasks start from committed code.' : ''}</p>
      <div className="decision-foot">
        <Close id={t.id} />
        <span className="spring" />
        <button disabled={busy || items.some((x) => !x.title.trim())} onClick={() => go(false)}>Approve, but only add to backlog</button>
        <button className="primary" disabled={busy || items.some((x) => !x.title.trim())} onClick={() => go(true)}>{one ? 'Approve and start the fix' : `Approve and start ${items.length} fixes`}</button>
      </div>
    </div>
  );
}
