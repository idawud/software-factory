import { useState } from 'react';
import { ago, api, useAct, useApp, type Approval, type TaskRow } from './api.ts';
import { Field, Md, Page, Status } from './ui.tsx';

export const needsYou = (tasks: TaskRow[]) => tasks.filter((t) => t.status === 'review');

export function Inbox() {
  const { state } = useApp();
  const tasks = needsYou(state.tasks);
  const questions = tasks.filter((t) => t.run?.question);
  const rest = tasks.filter((t) => !t.run?.question).sort((a, b) => (a.run?.endedAt ?? 0) - (b.run?.endedAt ?? 0));
  const drifted = state.maps.filter((m) => m.drift);
  const none = !state.approvals.length && !tasks.length && !state.suggestions && !drifted.length;
  return (
    <Page title="Inbox">
      {none && <div className="empty"><h2>Nothing needs you</h2><p>Permission requests, questions, plans and finished work show up here.</p></div>}
      {state.approvals.length > 0 && <section className="group"><h2>Agents waiting on you now</h2>{state.approvals.map((a) => <ApprovalCard key={a.id} a={a} showTask />)}</section>}
      {questions.length > 0 && <section className="group"><h2>Questions</h2>{questions.map((t) => <Question key={t.id} t={t} />)}</section>}
      {rest.length > 0 && (
        <section className="group"><h2>To review</h2>
          <ul className="rows">{rest.map((t) => (
            <li key={t.id}><a className="row row-short" href={`#/task/${t.id}`}><span className="num">#{t.id}</span><span className="row-title">{t.title}</span><span className="row-meta">{t.run?.agentName}</span><Status t={t} /><span className="row-time">{ago(t.updatedAt)}</span></a></li>
          ))}</ul>
        </section>
      )}
      {(state.suggestions > 0 || drifted.length > 0) && (
        <section className="group"><h2>For the factory itself</h2>
          <ul className="rows">
            {state.suggestions > 0 && <li><a className="row row-one" href="#/learning"><span className="row-title">{state.suggestions === 1 ? 'A suggestion for better instructions' : `${state.suggestions} suggestions for better instructions`}</span></a></li>}
            {drifted.map((m) => <li key={m.id}><a className="row row-one" href={`#/map/${m.id}`}><span className="row-title">{m.name}: the map and the code differ</span></a></li>)}
          </ul>
        </section>
      )}
    </Page>
  );
}

function Question({ t }: { t: TaskRow }) {
  const { act, busy } = useAct();
  const [text, setText] = useState('');
  return (
    <form className="decision" onSubmit={(e) => { e.preventDefault(); void act(() => api('POST', `/tasks/${t.id}/send-back`, { text }), 'Answer sent'); }}>
      <a className="from" href={`#/task/${t.id}`}>#{t.id} {t.title}</a>
      <Md text={t.run!.question} />
      <Field label="Your answer"><textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <div className="decision-foot"><span className="spring" /><button className="primary" disabled={busy || !text.trim()}>Send answer</button></div>
    </form>
  );
}

export function ApprovalCard({ a, showTask }: { a: Approval; showTask?: boolean }) {
  const { state } = useApp();
  const task = state.tasks.find((t) => t.id === a.taskId);
  const from = showTask && task && <a className="from" href={`#/task/${task.id}`}>#{task.id} {task.title}</a>;
  return a.tool === 'AskUserQuestion' ? <AskCard a={a} from={from} agent={task?.run?.agentName} /> : <PermitCard a={a} from={from} agent={task?.run?.agentName} />;
}

const VERB: Record<string, string> = { Bash: 'run a command', PowerShell: 'run a command', Write: 'write a file', Edit: 'change a file', WebFetch: 'open a web page', WebSearch: 'search the web', Read: 'read a file' };

function PermitCard({ a, from, agent }: { a: Approval; from: React.ReactNode; agent?: string }) {
  const { act, busy } = useAct();
  const [why, setWhy] = useState('');
  const i = a.input ?? {};
  const main = i.command ?? i.file_path ?? i.url ?? i.query;
  const more = i.command ? '' : i.content ?? (i.new_string != null ? `- ${i.old_string}\n+ ${i.new_string}` : main ? '' : JSON.stringify(i, null, 2));
  const answer = (allow: boolean) => act(() => api('POST', `/approvals/${a.id}`, { allow, message: why }), allow ? 'Allowed' : 'Denied');
  return (
    <section className="decision">
      {from}
      <h2>{agent ?? 'The agent'} wants to {VERB[a.tool] ?? `use ${a.tool}`}</h2>
      {i.description && i.command && <p>{i.description}</p>}
      {main && <pre>{main}</pre>}
      {more && <pre className="short">{String(more).slice(0, 4000)}</pre>}
      <div className="decision-foot">
        <input aria-label="Tell the agent why, or what to do instead (optional)" placeholder="Why not, or what to do instead (optional)" value={why} onChange={(e) => setWhy(e.target.value)} />
        <button disabled={busy} onClick={() => answer(false)}>Deny</button>
        <button className="primary" disabled={busy} onClick={() => answer(true)}>Allow once</button>
      </div>
    </section>
  );
}

function AskCard({ a, from, agent }: { a: Approval; from: React.ReactNode; agent?: string }) {
  const { act, busy } = useAct();
  const qs: any[] = a.input?.questions ?? [];
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const answers = Object.fromEntries(qs.map((q) => [q.question, [...(picked[q.question] ?? []), other[q.question]?.trim()].filter(Boolean).join(', ')]));
  const ready = qs.every((q) => answers[q.question]);
  const pick = (q: any, label: string) => {
    const now = picked[q.question] ?? [];
    setPicked({ ...picked, [q.question]: q.multiSelect ? (now.includes(label) ? now.filter((x) => x !== label) : [...now, label]) : [label] });
    if (!q.multiSelect) setOther({ ...other, [q.question]: '' });
  };
  return (
    <form className="decision" onSubmit={(e) => { e.preventDefault(); void act(() => api('POST', `/approvals/${a.id}`, { allow: true, answers }), 'Answer sent'); }}>
      {from}
      <h2>{agent ?? 'The agent'} has a question</h2>
      {qs.map((q) => (
        <fieldset key={q.question}>
          <legend>{q.question}</legend>
          {q.options?.map((o: any) => (
            <label key={o.label} className="option"><input type={q.multiSelect ? 'checkbox' : 'radio'} name={`${a.id}-${q.question}`} checked={(picked[q.question] ?? []).includes(o.label)} onChange={() => pick(q, o.label)} /><span><strong>{o.label}</strong>{o.description && <small>{o.description}</small>}</span></label>
          ))}
          <input aria-label="Another answer" placeholder="Another answer" value={other[q.question] ?? ''} onChange={(e) => { setOther({ ...other, [q.question]: e.target.value }); if (!q.multiSelect && e.target.value) setPicked({ ...picked, [q.question]: [] }); }} />
        </fieldset>
      ))}
      <div className="decision-foot"><span className="spring" /><button type="button" disabled={busy} onClick={() => act(() => api('POST', `/approvals/${a.id}`, { allow: false, message: 'Decide yourself and say what you chose.' }), 'The agent will decide')}>Let the agent decide</button><button className="primary" disabled={busy || !ready}>Send answer</button></div>
    </form>
  );
}
