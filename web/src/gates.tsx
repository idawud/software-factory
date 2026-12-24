// The three decisions that come before code: the plan, the design and the split.
import { useState } from 'react';
import { api, useAct, useApp, type Detail, type SplitItem } from './api.ts';
import { Discard } from './task.tsx';
import { Field, Md } from './ui.tsx';

function Back({ id, label, children }: { id: number; label: string; children: React.ReactNode }) {
  const { act, busy } = useAct();
  const [text, setText] = useState('');
  return (
    <>
      <Field label={label}><textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <div className="decision-foot">
        <Discard id={id} />
        <span className="spring" />
        <button disabled={busy || !text.trim()} onClick={() => act(() => api('POST', `/tasks/${id}/send-back`, { text }), 'Sent back')}>Send back</button>
        {children}
      </div>
    </>
  );
}

export function SpecGate({ d }: { d: Detail }) {
  const { act, busy } = useAct();
  const { task: t } = d;
  const [edit, setEdit] = useState(false);
  const [spec, setSpec] = useState(t.spec);
  return (
    <section className="decision">
      <div className="card-head"><h2>Approve the plan</h2><button onClick={() => setEdit(!edit)}>{edit ? 'Preview' : 'Edit plan'}</button></div>
      {edit ? <textarea className="mono" aria-label="Plan" rows={18} value={spec} onChange={(e) => setSpec(e.target.value)} /> : <div className="plan"><Md text={spec} /></div>}
      <Back id={t.id} label="What should change in the plan">
        <button className="primary" disabled={busy || !spec.trim()} onClick={() => act(() => api('POST', `/tasks/${t.id}/spec`, { text: spec }), 'Plan approved')}>{spec === t.spec ? 'Approve plan' : 'Approve my version'}</button>
      </Back>
    </section>
  );
}

export function DesignGate({ d }: { d: Detail }) {
  const { act, busy } = useAct();
  const { task: t } = d;
  const [pick, setPick] = useState(0);
  const [note, setNote] = useState('');
  const options = t.design?.options ?? [];
  return (
    <section className="decision">
      <h2>Choose a design</h2>
      <div className="tabs" role="tablist">{options.map((o, i) => <button key={i} role="tab" aria-selected={pick === i} onClick={() => setPick(i)}>{o.name}</button>)}</div>
      {options[pick] && <iframe className="mock" title={options[pick].name} sandbox="" srcDoc={options[pick].html} />}
      <Field label="Anything to change about this one (optional)"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Back id={t.id} label="Or ask for different designs">
        <button className="primary" disabled={busy || !options[pick]} onClick={() => act(() => api('POST', `/tasks/${t.id}/design`, { choice: pick, text: note }), 'Design chosen')}>Use this design</button>
      </Back>
    </section>
  );
}

export function SplitGate({ d }: { d: Detail }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const { task: t } = d;
  const [items, setItems] = useState<SplitItem[]>(t.split?.items ?? []);
  const up = (i: number, p: Partial<SplitItem>) => setItems(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const drop = (i: number) => setItems(items.filter((_x, j) => j !== i).map((x) => ({ ...x, after: x.after.filter((n) => n !== i).map((n) => (n > i ? n - 1 : n)) })));
  return (
    <section className="decision">
      <h2>Approve the split</h2>
      {t.split?.reason && <p>{t.split.reason}</p>}
      <ol className="split">
        {items.map((x, i) => (
          <li key={i}>
            <div className="split-head">
              <span className="num">{i + 1}</span>
              <select aria-label={`Repo for part ${i + 1}`} value={x.repoId} onChange={(e) => up(i, { repoId: Number(e.target.value) })}>{state.repos.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
              <input aria-label={`Title of part ${i + 1}`} value={x.title} onChange={(e) => up(i, { title: e.target.value })} />
              {items.length > 1 && <button className="danger-text" onClick={() => drop(i)}>Remove</button>}
            </div>
            <textarea aria-label={`Details of part ${i + 1}`} rows={3} value={x.details} onChange={(e) => up(i, { details: e.target.value })} />
            {x.after.length > 0 && <p className="hint">Starts after you accept {x.after.map((n) => `part ${n + 1}`).join(' and ')}.</p>}
          </li>
        ))}
      </ol>
      <Back id={t.id} label="What should change in the split">
        <button className="primary" disabled={busy || !items.length} onClick={() => act(() => api('POST', `/tasks/${t.id}/split`, { items }), 'Split approved')}>Start {items.length === 1 ? 'this part' : `these ${items.length} parts`}</button>
      </Back>
    </section>
  );
}
