import { useState } from 'react';
import { ago, api, count, money, plural, span, useAct, useApp, useLoad, type Feedback } from './api.ts';
import { Dialog, Field, Md, Page, Tabs, TextDiff } from './ui.tsx';

interface Replay { id: number; taskId: number; variant: 'before' | 'after'; status: string; checksOk: number | null; score: number | null; reason: string; costUsd: number | null; tokens: number | null; ms: number | null }
interface Lesson { id: number; target: string; targetName: string; title: string; why: string; evidence: number[]; before: string; after: string; status: string; createdAt: number; decidedAt: number | null; replays: Replay[]; canReplay: string }
interface Scorer { id: number; name: string; rubric: string; sample: number; threshold: number; enabled: boolean; count: number; average: number | null; passed: number }

export function Learning() {
  const { state } = useApp();
  const { act, busy } = useAct();
  const [tab, setTab] = useState<'lessons' | 'scores' | 'record'>('lessons');
  const [d] = useLoad<{ lessons: Lesson[]; scorers: Scorer[]; waiting: number }>('/learning');
  const [log] = useLoad<Feedback[]>('/feedback');
  const looking = state.busyJobs.some((j) => j.kind === 'learn');
  return (
    <Page title="Learning" actions={tab === 'lessons' ? <button className="primary" disabled={busy || looking} onClick={() => act(() => api('POST', '/learning/look', {}), 'Looking through your feedback')}>{looking ? 'Looking…' : 'Look for lessons'}</button> : tab === 'record' && log?.length ? <a className="button" href="/api/feedback/export" download>Export</a> : undefined}>
      <Tabs value={tab} onChange={setTab} tabs={[['lessons', 'Suggestions'], ['scores', 'Scorers'], ['record', 'Record']]} />
      {tab === 'lessons' && d && <Lessons d={d} log={log ?? []} />}
      {tab === 'scores' && d && <Scorers list={d.scorers} />}
      {tab === 'record' && <Record rows={log} />}
    </Page>
  );
}

function Lessons({ d, log }: { d: { lessons: Lesson[]; waiting: number }; log: Feedback[] }) {
  const { state } = useApp();
  const open = d.lessons.filter((l) => l.status === 'proposed');
  const past = d.lessons.filter((l) => l.status === 'approved' || l.status === 'rejected');
  const every = state.settings.learnEvery;
  return (
    <>
      <p className="muted">{plural(d.waiting, 'new piece', 'new pieces')} of feedback since the last look. {every ? `The coach looks by itself after ${every}.` : 'Looking by itself is turned off in Settings.'} Nothing changes until you accept it.</p>
      {!open.length && <div className="empty"><h2>No suggestions right now</h2><p>When you send work back, answer questions or edit results by hand, the coach looks for a pattern and suggests better instructions.</p></div>}
      {open.map((l) => <LessonCard key={l.id} l={l} log={log} />)}
      {past.length > 0 && <section className="group"><h2>Decided</h2><ul className="rows">{past.map((l) => <li key={l.id}><details className="past"><summary><span className={`status ${l.status === 'approved' ? 'good' : 'quiet'}`}>{l.status === 'approved' ? 'Accepted' : 'Turned down'}</span> <strong>{l.title}</strong> <span className="muted">{l.targetName}, {ago(l.decidedAt ?? l.createdAt)}</span></summary><TextDiff before={l.before} after={l.after} /></details></li>)}</ul></section>}
    </>
  );
}

function LessonCard({ l, log }: { l: Lesson; log: Feedback[] }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const [edit, setEdit] = useState<string | null>(null);
  const [n, setN] = useState(3);
  const evidence = l.evidence.map((id) => log.find((f) => f.id === id)).filter((f): f is Feedback => !!f);
  const job = state.busyJobs.find((j) => j.kind === 'replay' && j.ref === String(l.id));
  const decide = (approve: boolean) => act(() => api('POST', `/lessons/${l.id}/decide`, { approve, text: approve && edit !== null ? edit : undefined }), approve ? 'Accepted. New runs use it from now on.' : 'Turned down');
  return (
    <section className="decision">
      <div><span className="from">{l.targetName}</span><h2>{l.title}</h2></div>
      {l.why && <p>{l.why}</p>}
      {edit === null ? <TextDiff before={l.before} after={l.after} /> : <textarea aria-label="New wording" rows={10} value={edit} onChange={(e) => setEdit(e.target.value)} />}
      {evidence.length > 0 && <details className="more"><summary>Based on {plural(evidence.length, 'piece', 'pieces')} of feedback</summary><ul className="feedback">{evidence.map((f) => <Entry key={f.id} r={f} />)}</ul></details>}
      {l.replays.length > 0 && <Compare rows={l.replays} />}
      <div className="decision-foot">
        {job ? <span className="muted">{job.detail || 'Waiting to start'}</span> : l.canReplay ? <span className="hint">{l.canReplay}</span> : (
          <span className="inline"><button disabled={busy} onClick={() => act(() => api('POST', `/lessons/${l.id}/replay`, { count: n }), 'Trying it out')}>Try on past tasks</button><select aria-label="How many past tasks" value={n} onChange={(e) => setN(Number(e.target.value))}>{[1, 3, 5, 10].map((x) => <option key={x} value={x}>{x}</option>)}</select></span>
        )}
        <span className="spring" />
        <button onClick={() => setEdit(edit === null ? l.after : null)}>{edit === null ? 'Edit' : 'Undo my edits'}</button>
        <button disabled={busy} onClick={() => decide(false)}>Turn down</button>
        <button className="primary" disabled={busy || !!job || (edit !== null && !edit.trim())} onClick={() => decide(true)}>Accept</button>
      </div>
      {!job && !l.canReplay && !l.replays.length && <p className="hint">Trying it out does each past task twice, once with each wording, and has both graded. It uses about as much as that many tasks.</p>}
    </section>
  );
}

function Compare({ rows }: { rows: Replay[] }) {
  const { state } = useApp();
  const ids = [...new Set(rows.map((r) => r.taskId))];
  const of = (id: number, v: string) => rows.find((r) => r.taskId === id && r.variant === v);
  const both = ids.map((id) => [of(id, 'before'), of(id, 'after')] as const).filter(([a, b]) => a?.score != null && b?.score != null);
  const avg = (i: 0 | 1) => both.reduce((s, p) => s + p[i]!.score!, 0) / both.length;
  const cell = (r?: Replay) => !r || r.status === 'waiting' ? <span className="muted">Waiting</span> : r.status === 'running' ? <span className="status work">Running</span> : r.score == null ? <span className="status bad" title={r.reason}>Failed</span> : <span title={r.reason}><strong>{Math.round(r.score * 100)}%</strong>{r.checksOk != null && <span className={r.checksOk ? 'add' : 'del'}> {r.checksOk ? 'checks passed' : 'checks failed'}</span>}</span>;
  const use = (r?: Replay) => (!r || r.score == null ? '' : [r.costUsd != null ? money(r.costUsd) : r.tokens ? `${count(r.tokens)} tokens` : '', r.ms ? span(r.ms) : ''].filter(Boolean).join(', '));
  const diff = both.length ? avg(1) - avg(0) : 0;
  return (
    <div>
      <div className="scroll"><table>
        <thead><tr><th>Past task</th><th>Current wording</th><th>New wording</th></tr></thead>
        <tbody>{ids.map((id) => <tr key={id}><td><a href={`#/task/${id}`}>#{id} {state.tasks.find((t) => t.id === id)?.title}</a></td>{(['before', 'after'] as const).map((v) => <td key={v}>{cell(of(id, v))}<div className="hint">{use(of(id, v))}</div></td>)}</tr>)}</tbody>
        {both.length > 1 && <tfoot><tr><td>Average</td><td><strong>{Math.round(avg(0) * 100)}%</strong></td><td><strong>{Math.round(avg(1) * 100)}%</strong></td></tr></tfoot>}
      </table></div>
      {both.length === ids.length && <p className="hint">{Math.abs(diff) < 0.05 ? 'No clear difference.' : diff > 0 ? 'The new wording did better.' : 'The new wording did worse.'} {both.length < 5 && 'This is a small sample, so read it as a hint rather than proof.'}</p>}
    </div>
  );
}

function Scorers({ list }: { list: Scorer[] }) {
  const { act, busy } = useAct();
  const [edit, setEdit] = useState<Partial<Scorer> | null>(null);
  return (
    <>
      <p className="muted">A scorer has an agent grade work after you accept it. Each score is one extra agent run, so scorers start turned off. Low scores count as feedback for the coach.</p>
      <ul className="cards">{list.map((s) => (
        <li key={s.id} className="card">
          <div className="card-head"><h2>{s.name}</h2><label className="inline"><input type="checkbox" role="switch" checked={s.enabled} disabled={busy} onChange={(e) => act(() => api('PATCH', `/scorers/${s.id}`, { enabled: e.target.checked }))} />{s.enabled ? 'On' : 'Off'}</label></div>
          <p>{s.rubric}</p>
          <p className="muted">{s.count ? `${plural(s.count, 'score')}, ${Math.round((s.average ?? 0) * 100)}% on average, ${s.passed} passed` : 'No scores yet'}. Grades {s.sample === 100 ? 'every task' : `${s.sample}% of tasks`}, pass mark {Math.round(s.threshold * 100)}%.</p>
          <div className="card-foot"><button onClick={() => setEdit(s)}>Edit</button></div>
        </li>
      ))}</ul>
      <div><button onClick={() => setEdit({ name: '', rubric: '', sample: 100, threshold: 0.7, enabled: true })}>Add scorer</button></div>
      {edit && (
        <Dialog title={edit.id ? 'Edit scorer' : 'Add scorer'} onClose={() => setEdit(null)}>
          <form onSubmit={async (e) => { e.preventDefault(); if (await act(() => api(edit.id ? 'PATCH' : 'POST', edit.id ? `/scorers/${edit.id}` : '/scorers', { name: edit.name, rubric: edit.rubric, sample: edit.sample, threshold: edit.threshold }), 'Saved')) setEdit(null); }}>
            <Field label="Name"><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Rubric" hint="Say what 1 means and what 0 means."><textarea rows={5} value={edit.rubric} onChange={(e) => setEdit({ ...edit, rubric: e.target.value })} /></Field>
            <div className="fields">
              <Field label="Tasks to grade (%)"><input type="number" min="1" max="100" value={edit.sample} onChange={(e) => setEdit({ ...edit, sample: Number(e.target.value) })} /></Field>
              <Field label="Pass mark (%)"><input type="number" min="0" max="100" value={Math.round((edit.threshold ?? 0) * 100)} onChange={(e) => setEdit({ ...edit, threshold: Number(e.target.value) / 100 })} /></Field>
            </div>
            <div className="dialog-foot">{edit.id && <button type="button" className="danger-text" disabled={busy} onClick={async () => { if (await act(() => api('DELETE', `/scorers/${edit.id}`), 'Scorer deleted')) setEdit(null); }}>Delete scorer</button>}<span className="spring" /><button className="primary" disabled={busy}>Save scorer</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}

const KIND: Record<string, string> = { task: 'Task written', task_edit: 'Task edited', send_back: 'Sent back', answer: 'Question answered', accept: 'Accepted', discard: 'Discarded', my_edits: 'Your own edits', spec_edit: 'Plan edited', design: 'Design chosen', culprit: 'Culprit approved', split: 'Split approved', allow: 'Permission given', deny: 'Permission denied', instructions: 'Instructions changed', low_score: 'Low score' };

function Entry({ r }: { r: Feedback }) {
  return (
    <li>
      <div className="fb-head"><strong>{KIND[r.kind] ?? r.kind}</strong>{r.taskId ? <a href={`#/task/${r.taskId}`}>#{r.taskId}{r.taskTitle ? ` ${r.taskTitle}` : ''}</a> : null}<span className="spring" /><span className="muted">{ago(r.createdAt)}</span></div>
      {r.data.question && <p className="muted">{r.data.question}</p>}
      {(r.kind === 'allow' || r.kind === 'deny') && <code>{r.data.input?.command ?? r.data.input?.file_path ?? r.data.tool}</code>}
      {r.kind === 'design' && <p>{r.data.chosen}</p>}
      {r.text && r.kind !== 'task' && <Md text={r.text.slice(0, 1200)} />}
      {r.tags.length > 0 && <p className="muted">{r.tags.join(', ')}</p>}
    </li>
  );
}

function Record({ rows }: { rows: Feedback[] | null }) {
  const { state } = useApp();
  const [kind, setKind] = useState('');
  const list = rows?.filter((r) => !kind || r.kind === kind) ?? [];
  const kinds = [...new Set(rows?.map((r) => r.kind))];
  const perAgent = state.agents.map((a) => {
    const mine = rows?.filter((r) => r.agentId === a.id) ?? [];
    const accepted = mine.filter((r) => r.kind === 'accept');
    return { a, accepted: accepted.length, first: accepted.filter((r) => !r.data.sendBacks).length, back: mine.filter((r) => r.kind === 'send_back').length, gone: mine.filter((r) => r.kind === 'discard').length };
  }).filter((x) => x.accepted + x.back + x.gone > 0);
  return (
    <>
      <p className="muted">Everything you tell the agents: tasks, answers, corrections, decisions, and the edits you make by hand.</p>
      {perAgent.length > 0 && (
        <div className="scroll"><table>
          <thead><tr><th>Agent</th><th className="r">Accepted</th><th className="r">Without sending back</th><th className="r">Sent back</th><th className="r">Discarded</th></tr></thead>
          <tbody>{perAgent.map((x) => <tr key={x.a.id}><td>{x.a.name}</td><td className="r">{x.accepted}</td><td className="r">{x.first}</td><td className="r">{x.back}</td><td className="r">{x.gone}</td></tr>)}</tbody>
        </table></div>
      )}
      {rows && !rows.length ? <div className="empty"><h2>Nothing recorded yet</h2><p>This fills up as you use the factory.</p></div> : <>
        <label className="inline">Show <select value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Everything</option>{kinds.map((k) => <option key={k} value={k}>{KIND[k] ?? k}</option>)}</select></label>
        <ul className="feedback">{list.slice(0, 300).map((r) => <Entry key={r.id} r={r} />)}</ul>
      </>}
    </>
  );
}
