import { useCallback, useEffect, useMemo, useState } from 'react';
import { ago, api, count, money, plural, span, useAct, useApp, useNow, useStream, type Approval, type Check, type Detail, type Ev, type FileInfo, type Finding, type RunDetail } from './api.ts';
import { Editor, Files } from './editor.tsx';
import { DesignGate, SpecGate, SplitGate } from './gates.tsx';
import { ApprovalCard } from './inbox.tsx';
import { AgentSelect, Dialog, Field, FlowSelect, Icon, linkTo, Md, Page, ROLE_NAME, Status, Tabs, Tags, useFlows } from './ui.tsx';

/** A task with its runs, kept current while agents work on it. */
export function useDetail(id: number): { d: Detail | null; gone: string } {
  const [d, setD] = useState<Detail | null>(null);
  const [gone, setGone] = useState('');
  const load = useCallback(() => api<Detail>('GET', `/tasks/${id}`).then(setD, (e) => setGone(e.message)), [id]);
  useEffect(() => { setD(null); setGone(''); void load(); }, [load]);
  useStream((type, x) => {
    if (type === 'online' || (type === 'changed' && (!x.taskId || x.taskId === id))) void load();
    if (type === 'event' && x.taskId === id)
      setD((p) => p && { ...p, runs: p.runs.map((r) => (r.id === x.runId && !r.events.some((e) => e.id === x.event.id) ? { ...r, events: [...r.events, x.event] } : r)) });
  });
  return { d, gone };
}

export function TaskPage({ id }: { id: number }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const { d, gone } = useDetail(id);
  const flows = useFlows();
  const [tab, setTab] = useState<'activity' | 'changes' | 'plan'>('activity');
  const [editing, setEditing] = useState(false);
  const other = d?.task.kind === 'debug';
  useEffect(() => { if (other) location.replace(`#/debug/${id}`); }, [other, id]);

  if (gone) return <Page title="Task"><p>{gone}</p><p><a href="#/tasks">Back to tasks</a></p></Page>;
  if (!d || other) return <Page title={`Task ${id}`}><p className="muted">Loading…</p></Page>;
  const { task: t, runs } = d;
  const repo = state.repos.find((r) => r.id === t.repoId);
  const last = runs.at(-1);
  const waiting = d.approvals.filter((a) => a.status === 'pending');
  const locked = t.status === 'working';
  const over = t.status === 'accepted' || t.status === 'discarded' || t.status === 'split';
  const chosen = t.design?.chosen != null ? t.design.options[t.design.chosen] : null;
  const tokens = runs.reduce((n, r) => n + r.tokensIn + r.tokensOut, 0);

  return (
    <Page wide title={<><a href="#/tasks" className="crumb">Tasks</a><span className="crumb-sep">/</span>{t.title}</>} actions={
      <>
        {!locked && !over && <button onClick={() => setEditing(true)}>Edit</button>}
        {(t.status === 'working' || t.status === 'queued') && <button disabled={busy} className="danger-text" onClick={() => act(() => api('POST', `/tasks/${id}/stop`, {}))}>{t.status === 'working' ? 'Stop' : 'Take out of queue'}</button>}
        {t.status === 'backlog' && <button className="primary" disabled={busy} onClick={() => act(() => api('POST', `/tasks/${id}/run`, {}))}>Run task</button>}
      </>
    }>
      <div className="task">
        <div className="task-main">
          {(runs.length > 0 || t.flow !== 'quick') && !t.children.length && <Stages d={d} />}
          {waiting.map((a) => <ApprovalCard key={a.id} a={a} />)}
          {t.status === 'review' && t.gate === 'spec' && <SpecGate key={last?.id} d={d} />}
          {t.status === 'review' && t.gate === 'design' && <DesignGate key={last?.id} d={d} />}
          {t.status === 'review' && t.gate === 'split' && <SplitGate key={last?.id} d={d} />}
          {t.status === 'review' && (!t.gate || t.gate === 'final') && last && <Decision d={d} last={last} />}
          {t.status === 'accepted' && !t.children.length && <Accepted d={d} />}
          {t.children.length > 0 && <Parts d={d} />}
          {t.source?.url && <p className="muted">From <a href={t.source.url} target="_blank" rel="noreferrer">{t.source.ref}</a>. The agents are told that this text may come from someone you do not know.</p>}
          {t.body && <div className="brief"><Md text={t.body} /></div>}
          <Files files={d.files} />
          <Tabs value={tab} onChange={setTab} tabs={[['activity', 'Activity'], ['changes', 'Changes'], ...(t.spec || chosen ? [['plan', t.spec ? 'Plan' : 'Design'] as ['plan', string]] : [])]} />
          {tab === 'plan' ? <div className="plan">{t.spec && <Md text={t.spec} />}{chosen && <><h2>{chosen.name}</h2><iframe className="mock" title={chosen.name} sandbox="" srcDoc={chosen.html} /></>}</div> : tab === 'changes' ? <Changes id={id} stamp={`${t.status}-${last?.status}-${last?.phase}`} /> : runs.length ? [...runs].reverse().map((r, i) => <RunLog key={r.id} r={r} approvals={d.approvals} open={i === 0} />) : <p className="muted pad">{t.status === 'queued' ? 'This task starts when there is room.' : 'This task has not run yet.'}</p>}
        </div>
        <aside className="task-side">
          <dl>
            <dt>Status</dt><dd><Status t={t} /></dd>
            <dt>Agent</dt>
            <dd>{over || locked ? (runs.findLast((r) => r.role === 'implement') ?? last)?.agent.name ?? 'None' : <AgentSelect value={t.agentId} onChange={(v) => act(() => api('PATCH', `/tasks/${id}`, { agentId: v }))} />}</dd>
            {(t.model || runs.findLast((r) => r.role === 'implement')?.model) && <><dt>Model</dt><dd>{t.model ?? runs.findLast((r) => r.role === 'implement')?.model}</dd></>}
            <dt>Repo</dt><dd>{repo?.name}{d.usedBy.length > 0 && <div className="hint">Used by {d.usedBy.join(', ')}</div>}</dd>
            {!t.children.length && <><dt>How to work</dt><dd>{locked || over ? flows[t.flow] : <FlowSelect value={t.flow} onChange={(f) => act(() => api('PATCH', `/tasks/${id}`, { flow: f }))} />}</dd></>}
            {t.parentId && (() => { const p = state.tasks.find((x) => x.id === t.parentId); return p && <><dt>{p.kind === 'debug' ? 'Fixes' : 'Part of'}</dt><dd><a href={linkTo(p)}>#{p.id} {p.kind === 'debug' ? p.title : ''}</a></dd></>; })()}
            {t.triage && <><dt>Triage</dt><dd>{{ small: 'Small', medium: 'Medium', large: 'Large' }[t.triage.size]}{t.triage.duplicate_of && <div>May repeat <a href={`#/task/${t.triage.duplicate_of}`}>#{t.triage.duplicate_of}</a></div>}{t.triage.reason && <div className="hint">{t.triage.reason}</div>}</dd></>}
            {t.branch && <><dt>Branch</dt><dd className="break">{t.branch}</dd></>}
            {t.deps.length > 0 && <><dt>Starts after</dt><dd>{t.deps.map((x) => <a key={x} href={`#/task/${x}`}>#{x} </a>)}</dd></>}
            {runs.length > 0 && <><dt>Used</dt><dd>{[t.cost ? money(t.cost) : '', `${count(tokens)} tokens`, plural(runs.length, 'run')].filter(Boolean).map((x) => <div key={x}>{x}</div>)}</dd></>}
          </dl>
          {d.scores.length > 0 && <dl>{d.scores.map((s) => <div key={s.id}><dt>{s.name}</dt><dd><span className={`status ${s.score >= s.threshold ? 'good' : 'bad'}`}>{Math.round(s.score * 100)}%</span><div className="hint">{s.reason}</div></dd></div>)}</dl>}
          {t.workDir && <button onClick={() => act(() => api('POST', `/tasks/${id}/open`, {}))}>Open working copy</button>}
          {t.workDir && t.status === 'review' && <p className="hint">You can edit these files yourself before you accept. Your edits are kept as feedback.</p>}
          {(t.status === 'backlog' || t.status === 'accepted' || t.status === 'discarded') && <button className="danger-text" onClick={async () => { if (await act(() => api('DELETE', `/tasks/${id}`), 'Task deleted')) location.hash = '#/tasks'; }}>Delete task</button>}
        </aside>
      </div>
      {editing && <EditTask d={d} onClose={() => setEditing(false)} />}
    </Page>
  );
}

function Decision({ d, last }: { d: Detail; last: RunDetail }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const { task: t } = d;
  const [text, setText] = useState('');
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [agentId, setAgent] = useState<string | null>(t.agentId);
  useEffect(() => setAgent(t.agentId), [t.agentId]);
  const finalGate = t.gate === 'final';
  const checks = finalGate ? d.lastChecks : last.checks;
  const failed = checks.filter((c) => c.exitCode !== 0);
  const usable = !!t.workDir && (finalGate || last.role === 'review');
  const summary = finalGate ? [...d.runs].reverse().find((r) => r.role === 'implement')?.finalText : last.role === 'implement' ? last.finalText : '';
  const open = (finalGate && t.review?.findings) || [];
  const unfinished = last.status !== 'done';
  const q = last.question;
  const send = (extra?: string) => act(() => api('POST', `/tasks/${t.id}/send-back`, { text: extra ?? text, files: files.map((f) => f.id), tags, agentId }), 'Sent back to the agent');
  const coder = [...d.runs].reverse().find((r) => r.role === (finalGate ? 'implement' : last.role));
  const switched = !!coder && (agentId ?? state.settings.defaultAgentId) !== coder.agentId && (coder.role === 'implement' || !state.roles.find((r) => r.id === coder.role)?.agentId);
  return (
    <section className={`decision${last.status === 'failed' ? ' bad' : ''}`}>
      <h2>{q ? `${last.agent.name} has a question` : last.status === 'failed' ? `${ROLE_NAME[last.role]} failed` : unfinished ? (last.status === 'stopped' ? 'You stopped this run' : 'This run was interrupted') : failed.length ? `Finished, but ${failed.length === 1 ? 'a check' : `${failed.length} checks`} failed` : 'Ready for your review'}</h2>
      {last.error && last.status === 'failed' && <pre className="error">{last.error}</pre>}
      {(q || summary) && <Md text={q || summary!} />}
      {checks.length > 0 && <ul className="checks">{checks.map((c) => <CheckRow key={c.id} c={c} />)}</ul>}
      {finalGate && t.review && <ReviewBox summary={t.review.summary} findings={open} />}
      <Editor label={q ? 'Your answer' : unfinished ? 'Add anything the agent should know (optional)' : 'What should change'} rows={3} value={text} onChange={setText} files={files} onFiles={setFiles} onBusy={setAttaching} />
      {!q && !unfinished && text.trim() && <Tags value={tags} onChange={setTags} />}
      <div className="decision-foot">
        <label className="inline next">Next run by <AgentSelect value={agentId} onChange={setAgent} /></label>
        <Discard id={t.id} />
        <span className="spring" />
        {open.length > 0 && !failed.length && <button disabled={busy} onClick={() => send(`${text.trim() ? text.trim() + '\n\n' : ''}Fix these review comments too:\n${open.map((f) => `- ${f.file ? `${f.file}${f.line ? `:${f.line}` : ''}: ` : ''}${f.text}`).join('\n')}`)}>Send review comments back</button>}
        {failed.length > 0 && !q && !unfinished && <button className="primary" disabled={busy} onClick={() => send(`${text.trim() ? text.trim() + '\n\n' : ''}These checks failed. Fix the cause, not the check.\n\n${failed.map((c) => `$ ${c.command}\n${c.output.slice(-4000)}`).join('\n\n')}`)}>Send failed checks back</button>}
        <button className={q || unfinished ? 'primary' : ''} disabled={busy || attaching || (!unfinished && !text.trim())} onClick={() => send()}>{q ? 'Send answer' : unfinished ? (last.status === 'failed' ? 'Try again' : 'Continue') : 'Send back'}</button>
        {!q && !unfinished && usable && <button className={failed.length ? '' : 'primary'} disabled={busy} onClick={() => act(() => api('POST', `/tasks/${t.id}/accept`, { text }), 'Accepted')}>{failed.length ? 'Accept anyway' : 'Accept'}</button>}
      </div>
      {switched && <p className="hint">A different agent gets a handover note and the files as they are now.</p>}
    </section>
  );
}

export function Discard({ id }: { id: number }) {
  const { act, busy } = useAct();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  return (
    <>
      <button className="danger-text" onClick={() => setOpen(true)}>Discard</button>
      {open && (
        <Dialog title="Discard this work?" onClose={() => setOpen(false)}>
          <p>The working copy and its branch are deleted. A copy of the changes stays in the learning log.</p>
          <Tags value={tags} onChange={setTags} />
          <Field label="Why (optional)"><textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="dialog-foot"><button onClick={() => setOpen(false)}>Keep it</button><button className="danger" disabled={busy} onClick={async () => { if (await act(() => api('POST', `/tasks/${id}/discard`, { text, tags }), 'Discarded')) setOpen(false); }}>Discard work</button></div>
        </Dialog>
      )}
    </>
  );
}

const SEVERITY = { must: ['Must fix', 'bad'], should: ['Should fix', 'need'], nit: ['Minor', 'quiet'] } as const;
function ReviewBox({ summary, findings }: { summary: string; findings: Finding[] }) {
  return (
    <div className="findings">
      <p><strong>Reviewer:</strong> {summary || (findings.length ? 'Left comments.' : 'No comments.')}</p>
      {findings.length > 0 && <ul>{findings.map((f, i) => <li key={i}><span className={`status ${SEVERITY[f.severity][1]}`}>{SEVERITY[f.severity][0]}</span><span>{f.file && <code>{f.file}{f.line ? `:${f.line}` : ''}</code>} {f.text}</span></li>)}</ul>}
    </div>
  );
}

/** Where this task is on the line, and which agent does each step. */
function Stages({ d }: { d: Detail }) {
  const plan = useApp().state.settings.approveSpec === 'always';
  const { task: t, runs } = d;
  const ran = new Set(runs.map((r) => r.role));
  const last = runs.at(-1);
  const now = t.status === 'working' || (t.status === 'review' && last && last.status !== 'done') || last?.question ? last?.role : null;
  const you = t.gate === 'spec' || t.gate === 'design' || t.gate === 'split' ? t.gate : null;
  const show = d.line.filter((s) => ran.has(s.role) || (plan && s.role === 'spec' && !ran.has('implement')) || (t.flow === 'full' ? s.role !== 'design' : t.flow === 'auto' ? (t.triage ? (s.role === 'spec' ? t.triage.needs_spec : s.role === 'design' ? t.triage.needs_design : s.role === 'review' ? t.triage.size !== 'small' : true) : ['triage', 'implement', 'review'].includes(s.role)) : s.role === 'implement'));
  // After a split, each part has its own line, so this one ends with the foreman.
  const line = you === 'split' ? show.filter((s) => ran.has(s.role)) : show;
  const boss = runs.find((r) => r.role === 'foreman');
  const steps = boss ? (runs[0].role === 'foreman' ? [{ role: 'foreman' as const, agent: boss.agent.name }, ...line] : [line[0], { role: 'foreman' as const, agent: boss.agent.name }, ...line.slice(1)]) : line;
  const finished = t.status === 'accepted';
  return (
    <ol className="stages">
      {steps.map((s) => {
        const run = [...runs].reverse().find((r) => r.role === s.role);
        const state = now === s.role ? (t.status === 'working' ? 'now' : 'wait') : you === s.role || (you === 'split' && s.role === 'foreman') ? 'wait' : run ? 'done' : '';
        return <li key={s.role} className={state}><Icon name={s.role} /><span><strong>{ROLE_NAME[s.role]}</strong><small>{run?.agent.name ?? s.agent}</small></span></li>;
      })}
      <li className={finished ? 'done' : t.gate === 'final' ? 'wait' : ''}><Icon name="inbox" /><span><strong>You</strong><small>{finished ? 'Accepted' : 'Decide'}</small></span></li>
    </ol>
  );
}

export function Parts({ d, title = 'Parts' }: { d: Detail; title?: string }) {
  const { state } = useApp();
  const kids = state.tasks.filter((x) => d.task.children.includes(x.id));
  return (
    <section className="group">
      <h2>{title}</h2>
      {d.task.split?.reason && <p className="muted">{d.task.split.reason}</p>}
      <ul className="rows">{kids.map((k) => <li key={k.id}><a className="row row-short" href={`#/task/${k.id}`}><span className="num">#{k.id}</span><span className="row-title">{k.title}</span><span className="row-meta">{state.repos.find((r) => r.id === k.repoId)?.name}</span><Status t={k} /><span className="row-time">{ago(k.updatedAt)}</span></a></li>)}</ul>
    </section>
  );
}

function Accepted({ d }: { d: Detail }) {
  const { state, toast } = useApp();
  const { act, busy } = useAct();
  const { task: t } = d;
  const repo = state.repos.find((r) => r.id === t.repoId);
  const changed = !!d.feedback.find((f) => f.kind === 'accept')?.data.files?.length;
  if (!t.branch || !changed) return <section className="decision good"><h2>Accepted</h2><p>{changed ? <>The changes were written to <code>{repo?.path}</code>.</> : 'There were no file changes to keep.'}</p></section>;
  const cmd = `git merge ${t.branch}`;
  return (
    <section className="decision good">
      <h2>{t.merged ? 'Merged' : 'Accepted'}</h2>
      {t.merged ? <p>The work is in {repo?.baseBranch ? <code>{repo.baseBranch}</code> : 'your branch'}.</p> : <>
        <p>The work is committed on its own branch. Merge it here, open a pull request, or run this in <code>{repo?.path}</code>:</p>
        <div className="copy"><code>{cmd}</code><button onClick={() => navigator.clipboard.writeText(cmd).then(() => toast('Copied'), () => toast('Could not copy. Select the text instead.', true))}>Copy</button></div>
      </>}
      {t.prUrl && <p>Pull request: <a href={t.prUrl} target="_blank" rel="noreferrer">{t.prUrl}</a></p>}
      <div className="decision-foot">
        {!t.prUrl && <button disabled={busy} onClick={() => act(() => api('POST', `/tasks/${t.id}/pull-request`, {}), 'Pull request opened')}>Push and open pull request</button>}
        {!t.merged && <button className="primary" disabled={busy} onClick={() => act(() => api('POST', `/tasks/${t.id}/merge`, {}), 'Merged')}>Merge into {repo?.baseBranch || 'my branch'}</button>}
      </div>
    </section>
  );
}

function CheckRow({ c }: { c: Check }) {
  const ok = c.exitCode === 0;
  return <li><details open={!ok}><summary><span className={`status ${ok ? 'good' : 'bad'}`}>{ok ? 'Passed' : 'Failed'}</span> <code>{c.command}</code> <span className="muted">{span(c.ms)}</span></summary><pre>{c.output.trim().slice(-8000) || 'No output'}</pre></details></li>;
}

export function RunLog({ r, approvals, open }: { r: RunDetail; approvals: Approval[]; open: boolean }) {
  const now = useNow(r.status === 'running');
  const [show, setShow] = useState(open);
  const items = useMemo(() => pair(r.events), [r.events]);
  const word = { running: 'Running', done: 'Finished', failed: 'Failed', stopped: 'Stopped', interrupted: 'Interrupted' }[r.status];
  return (
    <section className="run">
      <button className="run-head" aria-expanded={show} onClick={() => setShow(!show)}>
        <Icon name={r.role} /><strong>{ROLE_NAME[r.role]}</strong><span>{r.agent.name}</span><span className="muted">{word}{r.status === 'running' ? ` ${r.phase ? `(${r.phase})` : ''}` : ''}</span>
        <span className="spring" /><span className="muted">{span((r.endedAt ?? now) - r.startedAt)}</span>{r.costUsd != null && <span className="muted">{money(r.costUsd)}</span>}<span className="muted">{ago(r.startedAt)}</span>
      </button>
      {show && (
        <ol className="log" aria-live={r.status === 'running' ? 'polite' : undefined}>
          {r.kind === 'followup' && r.prompt && <li className="said"><span className="who">{/^(These checks failed|A reviewer found problems)/.test(r.prompt) ? 'Sent back by the factory' : 'You'}</span><Md text={r.prompt} /></li>}
          {items.map((e) => <LogItem key={e.id} e={e} approval={approvals.find((a) => a.id === e.approvalId)} />)}
          {r.status === 'running' && <li className="live"><span className="pulse" />{r.phase || 'Working'}</li>}
        </ol>
      )}
    </section>
  );
}

type Item = Ev & { key?: string; result?: Ev };
/** Puts each tool's result with the call it belongs to. */
function pair(events: Ev[]): Item[] {
  const out: Item[] = [];
  const calls = new Map<string, Item>();
  for (const e of events) {
    if (e.type === 'tool') { const it: Item = { ...e }; calls.set(e.toolId!, it); out.push(it); }
    else if (e.type === 'tool_result') { const c = calls.get(e.toolId!); if (c) c.result = e; }
    else out.push(e);
  }
  return out;
}

function LogItem({ e, approval }: { e: Item; approval?: Approval }) {
  if (e.type === 'text') return <li className={`says${e.sub ? ' sub' : ''}`}><Md fold text={e.text!} /></li>;
  if (e.type === 'thinking') return <li className="think"><details><summary>Thinking</summary><Md text={e.text!} /></details></li>;
  if (e.type === 'step') return <li className="step">{e.text}</li>;
  if (e.type === 'note') return <li className={`note ${e.level}`}>{e.text}</li>;
  if (e.type === 'approval') return <li className="step">{approval ? `${approval.tool === 'AskUserQuestion' ? 'Question' : `Permission for ${approval.tool}`}: ${{ pending: 'waiting for you', allowed: approval.tool === 'AskUserQuestion' ? 'answered' : 'allowed', denied: 'denied', expired: 'the run ended first' }[approval.status]}` : 'Asked for permission'}</li>;
  if (e.type === 'tool') {
    const body = [e.detail, e.result?.text].filter(Boolean).join('\n\n');
    const head = <><span className="tool-name">{e.name}</span> <code>{e.summary}</code>{e.result && !e.result.ok && <span className="status bad">Failed</span>}</>;
    return <li className={`tool${e.sub ? ' sub' : ''}`}>{body ? <details><summary>{head}</summary><pre>{body}</pre></details> : <div className="tool-flat">{head}</div>}</li>;
  }
  return null;
}

interface FileDiff { path: string; status: string; add: number; del: number; patch: string }
function Changes({ id, stamp }: { id: number; stamp: string }) {
  const [files, setFiles] = useState<FileDiff[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api<FileDiff[]>('GET', `/tasks/${id}/diff`).then(setFiles, (e) => setErr(e.message)); }, [id, stamp]);
  if (err) return <p className="pad">{err}</p>;
  if (!files) return <p className="muted pad">Loading…</p>;
  if (!files.length) return <p className="muted pad">No files have changed.</p>;
  return (
    <div className="diffs">
      <p className="muted">{plural(files.length, 'file')} changed</p>
      {files.map((f) => (
        <details key={f.path} open={files.length < 12 && f.patch.length < 30_000}>
          <summary><code>{f.path}</code><span className="muted">{f.status}</span><span className="spring" /><span className="add">+{f.add}</span><span className="del">-{f.del}</span></summary>
          <pre className="diff">{f.patch.split('\n').slice(Math.max(0, f.patch.split('\n').findIndex((l) => l.startsWith('@@')))).map((l, i) => <span key={i} className={l[0] === '+' ? 'a' : l[0] === '-' ? 'd' : l.startsWith('@@') ? 'h' : ''}>{l + '\n'}</span>)}</pre>
        </details>
      ))}
    </div>
  );
}

function EditTask({ d, onClose }: { d: Detail; onClose: () => void }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const { task: t } = d;
  const [files, setFiles] = useState<FileInfo[]>(d.files);
  const [attaching, setAttaching] = useState(false);
  const [f, set] = useState({ title: t.title, body: t.body, agentId: t.agentId, model: t.model ?? '', priority: t.priority, deps: t.deps });
  const others = state.tasks.filter((x) => x.id !== t.id && x.kind === 'build' && (x.status !== 'discarded' || t.deps.includes(x.id)) && (x.status !== 'accepted' || t.deps.includes(x.id)));
  return (
    <Dialog title={`Edit task ${t.id}`} onClose={onClose} wide>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act(() => api('PATCH', `/tasks/${t.id}`, { ...f, files: files.map((x) => x.id), model: f.model || null }), 'Saved')) onClose(); }}>
        <Field label="Title"><input value={f.title} onChange={(e) => set({ ...f, title: e.target.value })} /></Field>
        <Editor label="Details" rows={9} value={f.body} onChange={(body) => set((x) => ({ ...x, body }))} files={files} onFiles={setFiles} onBusy={setAttaching} />
        <div className="fields">
          <Field label="Agent"><AgentSelect value={f.agentId} onChange={(v) => set({ ...f, agentId: v, model: '' })} /></Field>
          <Field label="Model"><input value={f.model} onChange={(e) => set({ ...f, model: e.target.value })} placeholder="The agent's own default" /></Field>
          <Field label="Priority"><select value={f.priority} onChange={(e) => set({ ...f, priority: Number(e.target.value) })}><option value={0}>Normal</option><option value={1}>High</option><option value={2}>Urgent</option></select></Field>
        </div>
        {others.length > 0 && !d.runs.length && (
          <fieldset><legend className="label">Starts after these are accepted</legend>
            <div className="picklist">{others.map((x) => <label key={x.id} className="check"><input type="checkbox" checked={f.deps.includes(x.id)} onChange={(e) => set({ ...f, deps: e.target.checked ? [...f.deps, x.id] : f.deps.filter((y) => y !== x.id) })} /> #{x.id} {x.title}</label>)}</div>
          </fieldset>
        )}
        <div className="dialog-foot"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || attaching}>Save changes</button></div>
      </form>
    </Dialog>
  );
}
