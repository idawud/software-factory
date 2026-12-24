import { useEffect, useState } from 'react';
import { api, useAct, useApp, useStream, type Agent, type AgentConfig, type Preset } from './api.ts';
import { History } from './roles.tsx';
import { Dialog, Field, Page } from './ui.tsx';

interface Step { key: string; label: string; state: 'running' | 'ok' | 'fail' | 'skip'; detail: string }

export function Agents() {
  const { state } = useApp();
  const [picking, setPicking] = useState(false);
  const [edit, setEdit] = useState<Partial<Agent> | null>(null);
  const pick = (p: Preset) => { setPicking(false); setEdit({ name: p.name, kind: p.kind, config: structuredClone(p.config) }); };
  return (
    <Page wide title="Agents" actions={<button className="primary" onClick={() => setPicking(true)}>Add agent</button>}>
      <ul className="cards agents">{state.agents.map((a) => <AgentCard key={a.id} a={a} onEdit={() => setEdit(a)} />)}</ul>
      {picking && (
        <Dialog title="Add agent" onClose={() => setPicking(false)}>
          <ul className="presets">{state.presets.map((p) => <li key={p.key}><button onClick={() => pick(p)}><strong>{p.name}</strong><span>{p.about}</span></button></li>)}</ul>
        </Dialog>
      )}
      {edit && <EditAgent agent={edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

interface Detected { found: boolean; version: string; problem: string; models: string[] }
const about = (a: Agent) => {
  const c = a.config;
  if (c.localProvider) return `${c.model || 'Default model'} in ${c.localProvider === 'ollama' ? 'Ollama' : 'LM Studio'}`;
  return c.model || 'Default model';
};

function AgentCard({ a, onEdit }: { a: Agent; onEdit: () => void }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const [found, setFound] = useState<Detected | null>(null);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [running, setRunning] = useState(false);
  const isDefault = state.settings.defaultAgentId === a.id;
  useEffect(() => { api('GET', `/agents/${a.id}/detect`).then(setFound, () => setFound(null)); }, [a.id, JSON.stringify(a.config)]);
  useStream((t, d) => {
    if (t !== 'test' || d.agentId !== a.id) return;
    if (d.done) { setRunning(false); if (d.error) setSteps((s) => [...(s ?? []), { key: 'error', label: 'Test stopped', state: 'fail', detail: d.error }]); return; }
    setSteps((s) => [...(s ?? []).filter((x) => x.key !== d.step.key), d.step]);
  });
  return (
    <li className="card">
      <div className="card-head"><h2>{a.name}</h2>{isDefault && <span className="badge">Default</span>}</div>
      <p>{about(a)}</p>
      <p>{found === null ? <span className="muted">Looking for {a.config.command}…</span> : found.problem ? <span className="status need">{found.problem}</span> : <span className="status good">{found.version || 'Installed'}</span>}</p>
      {steps && <ul className="steps">{steps.map((s) => <li key={s.key} className={s.state}><span>{s.label}</span><small>{s.detail || (s.state === 'running' ? 'Testing…' : '')}</small></li>)}</ul>}
      <div className="card-foot">
        <button onClick={onEdit}>Edit</button>
        <button disabled={running || !found?.found} title="Sends a few short prompts, which uses a little of your allowance" onClick={async () => { setSteps([]); setRunning(true); if (!(await act(() => api('POST', `/agents/${a.id}/test`, {})))) setRunning(false); }}>{running ? 'Testing…' : 'Test'}</button>
        {!isDefault && <button disabled={busy} onClick={() => act(() => api('PATCH', '/settings', { defaultAgentId: a.id }), `${a.name} is now the default`)}>Make default</button>}
      </div>
    </li>
  );
}

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

function EditAgent({ agent, onClose }: { agent: Partial<Agent>; onClose: () => void }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const c0 = agent.config ?? {};
  const [name, setName] = useState(agent.name ?? '');
  const [c, setC] = useState<AgentConfig>(c0);
  const [txt, setTxt] = useState({ allowed: (c0.allowedTools ?? []).join('\n'), extra: (c0.extraArgs ?? []).join('\n'), env: Object.entries(c0.env ?? {}).map(([k, v]) => `${k}=${v}`).join('\n'), args: (c0.args ?? []).join('\n'), resume: (c0.resumeArgs ?? []).join('\n') });
  const up = (p: Partial<AgentConfig>) => setC({ ...c, ...p });
  const k = agent.kind;
  const [models, setModels] = useState<string[]>([]);
  useEffect(() => { if (agent.id) api<Detected>('GET', `/agents/${agent.id}/detect`).then((d) => setModels(d.models), () => {}); }, [agent.id]);
  const save = async () => {
    const env = Object.fromEntries(txt.env.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]));
    const config: AgentConfig = { ...c, env, extraArgs: lines(txt.extra), ...(k === 'claude' ? { allowedTools: lines(txt.allowed) } : {}), ...(k === 'custom' ? { args: lines(txt.args), resumeArgs: lines(txt.resume) } : {}) };
    if (await act(() => (agent.id ? api('PATCH', `/agents/${agent.id}`, { name, config }) : api('POST', '/agents', { name, kind: k, config })), agent.id ? 'Saved' : 'Agent added')) onClose();
  };
  return (
    <Dialog title={agent.id ? `Edit ${agent.name}` : 'Add agent'} onClose={onClose} wide>
      <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="fields">
          <Field label="Name"><input value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Command" hint={k === 'custom' ? 'A program name or its full path' : undefined}><input className="mono" value={c.command ?? ''} onChange={(e) => up({ command: e.target.value })} /></Field>
          <Field label="Model"><input list="models" value={c.model ?? ''} onChange={(e) => up({ model: e.target.value })} placeholder="The command's own default" /><datalist id="models">{models.map((m) => <option key={m} value={m} />)}</datalist></Field>
          {k === 'codex' && <Field label="Where the model runs"><select value={c.localProvider ?? ''} onChange={(e) => up({ localProvider: e.target.value as any })}><option value="">OpenAI, or your Codex settings</option><option value="ollama">This computer, with Ollama</option><option value="lmstudio">This computer, with LM Studio</option></select></Field>}
          {k === 'codex' && <Field label="Sandbox"><select value={c.sandbox} onChange={(e) => up({ sandbox: e.target.value as any })}><option value="workspace-write">Can change files in the working copy</option><option value="read-only">Can only read</option><option value="danger-full-access">No sandbox, full access to this computer</option></select></Field>}
          {k === 'claude' && <Field label="Permissions"><select value={c.permissionMode} onChange={(e) => up({ permissionMode: e.target.value as any })}><option value="acceptEdits">Edit files freely, ask before other commands</option><option value="default">Ask before edits and commands</option><option value="auto">Claude Code decides what is safe</option><option value="dontAsk">Never ask, refuse what is not allowed below</option><option value="plan">Plan only, change nothing</option></select></Field>}
          {k === 'claude' && <Field label="Budget for each run (USD)"><input type="number" min="0" step="0.5" value={c.maxBudgetUsd ?? ''} onChange={(e) => up({ maxBudgetUsd: e.target.value ? Number(e.target.value) : null })} placeholder="No limit" /></Field>}
          {k === 'custom' && <Field label="Send the prompt" hint={state.platform === 'win32' ? 'Windows can cut off long prompts sent as an argument.' : undefined}><select value={c.promptVia ?? 'stdin'} onChange={(e) => up({ promptVia: e.target.value as any })}><option value="stdin">Through standard input</option><option value="arg">As an argument</option><option value="file">In a file</option></select></Field>}
        </div>
        {k === 'claude' && <Field label="Always allow" hint="One rule per line. These commands run without asking you."><textarea className="mono" rows={3} value={txt.allowed} onChange={(e) => setTxt({ ...txt, allowed: e.target.value })} placeholder={'Bash(npm test *)\nBash(git status *)'} /></Field>}
        {k === 'opencode' && <label className="check"><input type="checkbox" checked={!!c.autoApprove} onChange={(e) => up({ autoApprove: e.target.checked })} /> Approve every permission request by itself. OpenCode cannot ask you through this app, so without this it refuses anything its own settings do not allow.</label>}
        {k === 'custom' && <>
          <Field label="Arguments" hint="One per line. You can use {prompt}, {promptFile}, {model} and {cwd}."><textarea className="mono" rows={3} value={txt.args} onChange={(e) => setTxt({ ...txt, args: e.target.value })} placeholder={'--model\n{model}\n--yes'} /></Field>
          <Field label="Arguments for a follow-up" hint="Leave empty if the command cannot continue where it left off. Follow-ups then start with a handover note."><textarea className="mono" rows={2} value={txt.resume} onChange={(e) => setTxt({ ...txt, resume: e.target.value })} placeholder="--continue" /></Field>
        </>}
        <Field label="Standing instructions" hint="Added to everything this agent does. Instructions for one kind of work belong under Roles."><textarea rows={4} value={c.instructions ?? ''} onChange={(e) => up({ instructions: e.target.value })} /></Field>
        {agent.id && <History target={`agent:${agent.id}`} onRestored={onClose} />}
        <details className="more"><summary>More settings</summary>
          {k !== 'custom' && <Field label="Extra arguments" hint="One per line, passed to the command as they are."><textarea className="mono" rows={2} value={txt.extra} onChange={(e) => setTxt({ ...txt, extra: e.target.value })} /></Field>}
          <Field label="Environment" hint="NAME=value, one per line. Stored unencrypted in the data folder, so prefer the command's own login, or Secrets in Settings."><textarea className="mono" rows={3} value={txt.env} onChange={(e) => setTxt({ ...txt, env: e.target.value })} /></Field>
        </details>
        <div className="dialog-foot">
          {agent.id && state.settings.defaultAgentId !== agent.id && <button type="button" className="danger-text" disabled={busy} onClick={async () => { if (await act(() => api('DELETE', `/agents/${agent.id}`), 'Agent removed')) onClose(); }}>Remove agent</button>}
          <span className="spring" /><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>{agent.id ? 'Save changes' : 'Add agent'}</button>
        </div>
      </form>
    </Dialog>
  );
}
