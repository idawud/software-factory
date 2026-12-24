import { useState } from 'react';
import type { AutoConfig, Automation } from '../../server/src/automations.ts';
import { ago, api, useAct, useApp, useLoad, when } from './api.ts';
import { AgentSelect, Dialog, Field, FlowSelect, Page } from './ui.tsx';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
type Draft = { id?: number; name: string; kind: Automation['kind']; config: Partial<AutoConfig> };

const rhythm = (a: Automation) => {
  const c = a.config;
  if (a.kind === 'github') return `Looks for issues labelled "${c.label}" every ${c.minutes ?? 15} minutes`;
  if (c.repeat === 'hours') return c.hours === 1 || !c.hours ? 'Every hour' : `Every ${c.hours} hours`;
  return `${c.repeat === 'daily' ? 'Every day' : c.repeat === 'weekdays' ? 'Monday to Friday' : `Every ${DAYS[c.day ?? 1]}`} at ${c.time}`;
};

export function Automations() {
  const { state, toast } = useApp();
  const { act, busy } = useAct();
  const [list, reload] = useLoad<Automation[]>('/automations');
  const [edit, setEdit] = useState<Draft | null>(null);
  const base = () => ({ repoId: state.repos[0]?.id, agentId: null, flow: state.settings.defaultFlow });
  const schedule = () => setEdit({ name: '', kind: 'schedule', config: { ...base(), repeat: 'weekdays', time: '08:40', day: 1, hours: 4, text: '', run: true, inOrder: false, catchUp: false } });
  const github = () => setEdit({ name: '', kind: 'github', config: { ...base(), label: 'factory', minutes: 15, run: false } });
  return (
    <Page title="Automations" actions={<><button disabled={!state.repos.length} onClick={github}>Import GitHub issues</button><button className="primary" disabled={!state.repos.length} onClick={schedule}>Add schedule</button></>}>
      {!state.repos.length ? <div className="empty"><h2>Register a repo first</h2><p>An automation adds tasks to one of your repos.</p><a className="button primary" href="#/repos">Go to Repos</a></div>
        : list && !list.length && <div className="empty"><h2>No automations</h2><p>Add tasks on a schedule, or turn labelled GitHub issues into tasks. They only run while the factory is open.</p></div>}
      <ul className="cards">{list?.map((a) => (
        <li key={a.id} className="card">
          <div className="card-head"><h2>{a.name}</h2><label className="inline"><input type="checkbox" role="switch" checked={a.enabled} disabled={busy} onChange={(e) => act(() => api('PATCH', `/automations/${a.id}`, { enabled: e.target.checked }))} />{a.enabled ? 'On' : 'Off'}</label></div>
          <p>{rhythm(a)}, for {state.repos.find((r) => r.id === a.config.repoId)?.name ?? 'a removed repo'}. New tasks {a.config.run ? 'start by themselves' : 'wait in the backlog'}.</p>
          <p className="muted">{a.enabled && a.nextAt ? `Next ${a.kind === 'github' ? 'look' : 'run'} ${when(a.nextAt)}. ` : ''}{a.lastAt ? `Last time, ${ago(a.lastAt)}: ${a.lastResult}` : a.lastResult}</p>
          <div className="card-foot"><button onClick={() => setEdit({ id: a.id, name: a.name, kind: a.kind, config: a.config })}>Edit</button><button disabled={busy} onClick={async () => { let r = ''; if (await act(async () => { r = (await api('POST', `/automations/${a.id}/run`, {})).result; })) toast(r, /^Failed/.test(r)); void reload(); }}>Run now</button></div>
        </li>
      ))}</ul>
      {edit && <Edit d={edit} onClose={() => { setEdit(null); void reload(); }} />}
    </Page>
  );
}

function Edit({ d, onClose }: { d: Draft; onClose: () => void }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const [name, setName] = useState(d.name);
  const [c, setC] = useState(d.config);
  const up = (p: Partial<AutoConfig>) => setC({ ...c, ...p });
  const gh = d.kind === 'github';
  const save = async () => { const { seen: _seen, ...config } = c; if (await act(() => api(d.id ? 'PATCH' : 'POST', d.id ? `/automations/${d.id}` : '/automations', { name, kind: d.kind, config }), 'Saved')) onClose(); };
  return (
    <Dialog title={gh ? 'Import GitHub issues' : d.id ? 'Edit schedule' : 'Add schedule'} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={gh ? 'Shop issues' : 'Morning dependency check'} /></Field>
        {!gh && <Field label="Tasks" hint="One task per line. Indent a line to add detail to the task above it."><textarea rows={4} value={c.text} onChange={(e) => up({ text: e.target.value })} /></Field>}
        <div className="fields">
          <Field label="Repo"><select value={c.repoId} onChange={(e) => up({ repoId: Number(e.target.value) })}>{state.repos.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
          {gh ? <>
            <Field label="Label" hint="Only issues with this label are imported."><input value={c.label} onChange={(e) => up({ label: e.target.value })} /></Field>
            <Field label="Look every (minutes)"><input type="number" min="5" value={c.minutes} onChange={(e) => up({ minutes: Number(e.target.value) })} /></Field>
          </> : <>
            <Field label="Repeat"><select value={c.repeat} onChange={(e) => up({ repeat: e.target.value as AutoConfig['repeat'] })}><option value="hours">Every few hours</option><option value="daily">Every day</option><option value="weekdays">Monday to Friday</option><option value="weekly">Every week</option></select></Field>
            {c.repeat === 'hours' ? <Field label="Hours between runs"><input type="number" min="1" value={c.hours} onChange={(e) => up({ hours: Number(e.target.value) })} /></Field> : <Field label="Time"><input type="time" value={c.time} onChange={(e) => up({ time: e.target.value })} /></Field>}
            {c.repeat === 'weekly' && <Field label="Day"><select value={c.day} onChange={(e) => up({ day: Number(e.target.value) })}>{DAYS.map((x, i) => <option key={x} value={i}>{x}</option>)}</select></Field>}
          </>}
          <Field label="Agent"><AgentSelect value={c.agentId ?? null} onChange={(v) => up({ agentId: v })} /></Field>
          <Field label="How to work"><FlowSelect value={c.flow ?? 'auto'} onChange={(f) => up({ flow: f })} /></Field>
        </div>
        <label className="check"><input type="checkbox" checked={!!c.run} onChange={(e) => up({ run: e.target.checked })} /> Start new tasks right away. Otherwise they wait in the backlog.</label>
        {gh && c.run && <p className="banner">Issues can be written by people you do not know, and an agent will act on them. Use a label that only you or your team add, and consider running this repo in a container.</p>}
        {!gh && <>
          <label className="check"><input type="checkbox" checked={!!c.inOrder} onChange={(e) => up({ inOrder: e.target.checked })} /> Do these in order, each after you accept the one before.</label>
          {c.repeat !== 'hours' && <label className="check"><input type="checkbox" checked={!!c.catchUp} onChange={(e) => up({ catchUp: e.target.checked })} /> If the factory was closed at that time, run once when it opens.</label>}
        </>}
        <div className="dialog-foot">{d.id && <button type="button" className="danger-text" disabled={busy} onClick={async () => { if (await act(() => api('DELETE', `/automations/${d.id}`), 'Deleted')) onClose(); }}>Delete</button>}<span className="spring" /><button className="primary" disabled={busy || !name.trim()}>{d.id ? 'Save changes' : gh ? 'Start importing' : 'Add schedule'}</button></div>
      </form>
    </Dialog>
  );
}
