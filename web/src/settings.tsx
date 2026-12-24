import { useState } from 'react';
import { ago, api, useAct, useApp, useLoad, useStream, type Settings } from './api.ts';
import { AgentSelect, Dialog, Field, FlowSelect, Page, Tabs } from './ui.tsx';

type Tab = 'general' | 'limits' | 'secrets' | 'container' | 'backup' | 'history';

export function SettingsPage() {
  const [tab, setTab] = useState<Tab>('general');
  return (
    <Page title="Settings">
      <Tabs value={tab} onChange={setTab} tabs={[['general', 'General'], ['limits', 'Limits'], ['secrets', 'Secrets'], ['container', 'Container'], ['backup', 'Backup'], ['history', 'History']]} />
      {{ general: <General />, limits: <Limits />, secrets: <Secrets />, container: <Container />, backup: <Backup />, history: <Log /> }[tab]}
    </Page>
  );
}

function useSave() {
  const { act } = useAct();
  return (p: Partial<Settings>) => act(() => api('PATCH', '/settings', p), 'Saved');
}
/** A box that saves when you leave it. An empty box means "no limit" where that is allowed. */
function Box({ label, hint, k, number, empty, min = 1 }: { label: string; hint?: string; k: keyof Settings; number?: boolean; empty?: string; min?: number }) {
  const { state } = useApp();
  const save = useSave();
  const now = state.settings[k];
  const [v, setV] = useState(now == null ? '' : String(now));
  const commit = async () => {
    const next = number ? (v.trim() === '' ? (empty ? null : now) : Number(v)) : v.trim() || now;
    if (next === now) return setV(now == null ? '' : String(now));
    if (!(await save({ [k]: next } as Partial<Settings>))) setV(now == null ? '' : String(now));
  };
  return <Field label={label} hint={hint}><input type={number ? 'number' : 'text'} min={number ? min : undefined} step="any" value={v} placeholder={empty} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></Field>;
}

function General() {
  const { state } = useApp();
  const save = useSave();
  const s = state.settings;
  const [perm, setPerm] = useState(() => ('Notification' in window ? Notification.permission : 'denied'));
  return (
    <div className="settings">
      <Box label="Factory name" k="factoryName" />
      <Field label="Default agent" hint="Used for every task where you do not choose another one."><AgentSelect allowDefault={false} value={s.defaultAgentId} onChange={(v) => save({ defaultAgentId: v! })} /></Field>
      <Field label="How to work" hint="For new tasks. You can choose differently for each one."><FlowSelect value={s.defaultFlow} onChange={(f) => save({ defaultFlow: f })} /></Field>
      <Field label="Plan approval" hint={s.approveSpec === 'always' ? 'Every task stops with a plan, whichever way it works. That is one more agent run for a small task.' : undefined}><select value={s.approveSpec} onChange={(e) => save({ approveSpec: e.target.value as Settings['approveSpec'] })}><option value="always">Every task: no code before I approve its plan</option><option value="large">Only for large tasks</option><option value="never">Never, go straight on to code</option></select></Field>
      <Box label="Look for lessons after" hint="Pieces of new feedback before the coach looks by itself. 0 turns this off." k="learnEvery" number min={0} />
      <Field label="Appearance"><select value={s.theme} onChange={(e) => save({ theme: e.target.value as Settings['theme'] })}><option value="system">Same as this computer</option><option value="light">Light</option><option value="dark">Dark</option></select></Field>
      <div className="field"><span className="label">Notifications</span>{perm === 'granted' ? <span>On. You hear from the factory when a task needs you.</span> : perm === 'denied' ? <span>Blocked by the browser. Allow notifications for this page in its site settings.</span> : <button onClick={() => Notification.requestPermission().then(setPerm)}>Turn on notifications</button>}</div>
    </div>
  );
}

function Limits() {
  const { state } = useApp();
  return (
    <div className="settings">
      {state.cap && <p className="banner">{state.cap}</p>}
      <Box label="Spending limit for a day (USD)" hint="No new step starts after this. Counts what Claude Code and OpenCode report, which is an estimate." k="dailyCapUsd" number empty="No limit" min={0} />
      <Box label="Token limit for a day" hint="Useful for Codex and local models, which do not report a cost." k="dailyCapTokens" number empty="No limit" />
      <Box label="Tasks at the same time" hint="Each one is a separate agent process. Local models usually manage one." k="maxParallel" number />
      <Box label="Time limit for each step (minutes)" hint="Time spent waiting for your answer does not count." k="timeLimitMinutes" number />
      <Box label="Automatic fixes" hint="How often failed checks or a reviewer's must-fix comments go back to the agent before the task comes to you. 0 turns this off." k="maxFixes" number min={0} />
      <p className="hint">The budget for a single run is set on each Claude Code agent.</p>
    </div>
  );
}

interface Secret { name: string; repoIds: number[] | null; forAgent: boolean; createdAt: number }
function Secrets() {
  const { state } = useApp();
  const { act, busy } = useAct();
  const [d, reload] = useLoad<{ keeper: string; secrets: Secret[] }>('/secrets');
  const [edit, setEdit] = useState<(Secret & { value: string; old: boolean }) | null>(null);
  return (
    <>
      <p>Values your setup and check commands need, given to them as environment variables. They are removed from logs.</p>
      {d && <p className="hint">Encrypted in the database. The key is kept by {d.keeper}.</p>}
      {!!d?.secrets.length && <ul className="cards">{d.secrets.map((s) => <li key={s.name} className="card"><div className="card-head"><h2><code>{s.name}</code></h2><button onClick={() => setEdit({ ...s, value: '', old: true })}>Edit</button></div><p className="muted">{s.repoIds ? s.repoIds.map((id) => state.repos.find((r) => r.id === id)?.name).filter(Boolean).join(', ') || 'No repo' : 'All repos'}. {s.forAgent ? 'Agents can read it too.' : 'Agents do not get it.'}</p></li>)}</ul>}
      <div><button onClick={() => setEdit({ name: '', value: '', repoIds: null, forAgent: false, createdAt: 0, old: false })}>Add secret</button></div>
      {edit && (
        <Dialog title={edit.old ? `Edit ${edit.name}` : 'Add secret'} onClose={() => setEdit(null)}>
          <form autoComplete="off" onSubmit={async (e) => { e.preventDefault(); if (await act(() => api('POST', '/secrets', { name: edit.name, value: edit.value, repoIds: edit.repoIds, forAgent: edit.forAgent }), 'Secret saved')) { setEdit(null); void reload(); } }}>
            {!edit.old && <Field label="Name"><input className="mono" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="DATABASE_URL" /></Field>}
            <Field label="Value" hint={edit.old ? 'Leave empty to keep the value it has.' : undefined}><input type="password" autoComplete="new-password" value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} /></Field>
            <Field label="For"><select value={edit.repoIds ? 'some' : 'all'} onChange={(e) => setEdit({ ...edit, repoIds: e.target.value === 'all' ? null : [] })}><option value="all">All repos</option><option value="some">Only some repos</option></select></Field>
            {edit.repoIds && <div className="picklist">{state.repos.map((r) => <label key={r.id} className="check"><input type="checkbox" checked={edit.repoIds!.includes(r.id)} onChange={(e) => setEdit({ ...edit, repoIds: e.target.checked ? [...edit.repoIds!, r.id] : edit.repoIds!.filter((x) => x !== r.id) })} /> {r.name}</label>)}</div>}
            <label className="check"><input type="checkbox" checked={edit.forAgent} onChange={(e) => setEdit({ ...edit, forAgent: e.target.checked })} /> Give it to the agent as well. Only do this if the agent itself needs it.</label>
            <div className="dialog-foot">{edit.old && <button type="button" className="danger-text" disabled={busy} onClick={async () => { if (await act(() => api('DELETE', `/secrets/${edit.name}`), 'Secret deleted')) { setEdit(null); void reload(); } }}>Delete secret</button>}<span className="spring" /><button className="primary" disabled={busy || !edit.name || (!edit.old && !edit.value)}>Save secret</button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}

function Container() {
  const { toast } = useApp();
  const { act, busy } = useAct();
  const [d, reload] = useLoad<{ state: 'none' | 'off' | 'noimage' | 'ready'; login: string }>('/container');
  const [line, setLine] = useState<string | null>(null);
  useStream((t, x) => {
    if (t !== 'build') return;
    if (x.done) { setLine(null); toast(x.ok ? 'Image built' : 'The image could not be built. Run "docker build docker" in the app folder to see why.', !x.ok); void reload(); } else setLine(x.line);
  });
  const word = { none: ['Docker is not installed', 'quiet'], off: ['Docker is not running', 'need'], noimage: ['Image not built yet', 'need'], ready: ['Ready', 'good'] } as const;
  return (
    <div className="settings">
      <p>Repos you set to run in a container are worked on inside Docker. The agent sees the working copy and nothing else on this computer, so it can work without asking. It can still reach the internet.</p>
      <div className="field"><span className="label">Status</span>{d ? <span><span className={`status ${word[d.state][1]}`}>{word[d.state][0]}</span></span> : <span className="muted">Looking for Docker…</span>}</div>
      {d && (d.state === 'noimage' || d.state === 'ready') && <div className="field"><span className="label">Image</span><button disabled={busy || line !== null} onClick={() => { setLine('Starting'); void act(() => api('POST', '/container/build', {})); }}>{line !== null ? 'Building…' : d.state === 'ready' ? 'Build again' : 'Build image'}</button>{line && <span className="hint break">{line}</span>}<span className="hint">Made from docker/Dockerfile in the app folder. Add the languages your repos need there.</span></div>}
      {d?.state === 'ready' && <div className="field"><span className="label">Sign in once</span><span>Run this in a terminal and sign in. Do the same with <code>codex</code> at the end if you use it.</span><div className="copy"><code>{d.login}</code><button onClick={() => navigator.clipboard.writeText(d.login).then(() => toast('Copied'), () => toast('Could not copy. Select the text instead.', true))}>Copy</button></div></div>}
      <Box label="Image name" k="containerImage" />
      <Box label="Memory for each container" k="containerMemory" />
    </div>
  );
}

function Backup() {
  const { state } = useApp();
  const { act, busy } = useAct();
  const save = useSave();
  const [list, reload] = useLoad<{ name: string; size: number; at: number }[]>('/backups');
  const [ask, setAsk] = useState('');
  const word = (n: string) => (n.startsWith('daily') ? 'Daily' : n.startsWith('manual') ? 'Made by you' : n.startsWith('before-upgrade') ? 'Before an upgrade' : 'Before a restore');
  return (
    <>
      <p>A backup holds your tasks, settings, maps, feedback and lessons. Your code is not in it, because that stays in your repos. Files you attached stay in the data folder, in the folder files.</p>
      <label className="check"><input type="checkbox" checked={state.settings.autoBackup} onChange={(e) => save({ autoBackup: e.target.checked })} /> Make one every day and keep the last seven.</label>
      <div><button className="primary" disabled={busy} onClick={async () => { if (await act(() => api('POST', '/backups', {}), 'Backup made')) void reload(); }}>Back up now</button></div>
      {!!list?.length && <div className="scroll"><table><thead><tr><th>Backup</th><th>File</th><th className="r">Size</th><th className="r">Made</th><th /></tr></thead><tbody>{list.map((b) => <tr key={b.name}><td>{word(b.name)}</td><td className="path">{b.name}</td><td className="r">{b.size > 1e6 ? `${(b.size / 1e6).toFixed(1)} MB` : `${Math.ceil(b.size / 1000)} kB`}</td><td className="r">{ago(b.at)}</td><td className="r"><button onClick={() => setAsk(b.name)}>Restore</button></td></tr>)}</tbody></table></div>}
      <p className="hint break">Kept in {state.home}, in the folder backups.</p>
      {ask && (
        <Dialog title="Restore this backup?" onClose={() => setAsk('')}>
          <p>Close the factory and start it again to finish. What you have now is kept as a backup too.</p>
          <div className="dialog-foot"><button onClick={() => setAsk('')}>Cancel</button><button className="danger" disabled={busy} onClick={async () => { if (await act(() => api('POST', '/backups/restore', { name: ask }), 'Ready. Close the factory and start it again.')) setAsk(''); }}>Restore on next start</button></div>
        </Dialog>
      )}
    </>
  );
}

function Log() {
  const [rows] = useLoad<{ id: number; who: string; action: string; detail: string; createdAt: number }[]>('/audit');
  if (!rows?.length) return <p className="muted">Nothing yet. Every change and decision is listed here.</p>;
  return <div className="scroll"><table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Details</th></tr></thead><tbody>{rows.map((r) => <tr key={r.id}><td title={new Date(r.createdAt).toLocaleString()}>{ago(r.createdAt)}</td><td>{r.who}</td><td>{r.action}</td><td className="break">{r.detail}</td></tr>)}</tbody></table></div>;
}
