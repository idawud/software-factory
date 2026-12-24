import { useState } from 'react';
import { ago, api, plural, useAct, useApp, useLoad, type Role } from './api.ts';
import { AgentSelect, Dialog, Field, Icon, Page } from './ui.tsx';

const LINE = ['triage', 'design', 'spec', 'implement', 'review'];

export function Roles() {
  const { state } = useApp();
  const [edit, setEdit] = useState<Role | null>(null);
  const by = (id: string) => state.roles.find((r) => r.id === id)!;
  return (
    <Page wide title="Roles">
      <div className="org">
        <RoleCard r={by('foreman')} onEdit={setEdit} />
        <span className="stem" aria-hidden="true" />
        <div className="crew">{LINE.map((id) => <RoleCard key={id} r={by(id)} onEdit={setEdit} />)}</div>
      </div>
      <section className="group">
        <h2>Behind the line</h2>
        <div className="crew plain">{['debugger', 'mapper', 'coach', 'scorer'].map((id) => <RoleCard key={id} r={by(id)} onEdit={setEdit} />)}</div>
      </section>
      {edit && <EditRole role={edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

function RoleCard({ r, onEdit }: { r: Role; onEdit: (r: Role) => void }) {
  const { state } = useApp();
  const own = state.agents.find((a) => a.id === r.agentId);
  const onLine = LINE.includes(r.id);
  return (
    <button className={`role-card tone-${r.id}`} onClick={() => onEdit(r)}>
      <span className="role-icon"><Icon name={r.id} /></span>
      <strong>{r.name}</strong>
      <span className="role-about">{r.about}</span>
      <span className="hint">{own ? `${own.name}${r.model ? `, ${r.model}` : ''}` : onLine || r.id === 'foreman' ? 'Same agent as the task' : 'Default agent'}</span>
    </button>
  );
}

function EditRole({ role, onClose }: { role: Role; onClose: () => void }) {
  const { act, busy } = useAct();
  const [f, set] = useState({ agentId: role.agentId, model: role.model ?? '', instructions: role.instructions });
  const line = LINE.includes(role.id) || role.id === 'foreman';
  return (
    <Dialog title={role.name} onClose={onClose} wide>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act(() => api('PATCH', `/roles/${role.id}`, { ...f, model: f.model || null }), 'Saved')) onClose(); }}>
        <p>{role.about}</p>
        <div className="fields">
          <Field label="Agent" hint={role.id === 'implement' ? 'An agent chosen for a task comes first.' : undefined}><AgentSelect value={f.agentId} onChange={(v) => set({ ...f, agentId: v, model: '' })} noneLabel={line ? 'Same agent as the task' : undefined} /></Field>
          <Field label="Model"><input value={f.model} onChange={(e) => set({ ...f, model: e.target.value })} placeholder="The agent's own default" /></Field>
        </div>
        <Field label="Instructions" hint="The app adds the task, the plan and the reply format by itself."><textarea rows={9} value={f.instructions} onChange={(e) => set({ ...f, instructions: e.target.value })} /></Field>
        <History target={`role:${role.id}`} onRestored={onClose} />
        <div className="dialog-foot"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !f.instructions.trim()}>Save changes</button></div>
      </form>
    </Dialog>
  );
}

interface V { id: number; n: number; text: string; source: string; createdAt: number; tasks: number; first: number }
const SOURCE: Record<string, string> = { initial: 'Where it started', you: 'Changed by you', lesson: 'From a suggestion', rollback: 'Went back' };

/** Every wording so far, how it did, and a way back. */
export function History({ target, onRestored }: { target: string; onRestored: () => void }) {
  const { act, busy } = useAct();
  const [vs] = useLoad<V[]>(`/versions?target=${encodeURIComponent(target)}`);
  if (!vs?.length) return null;
  return (
    <details className="more"><summary>Earlier versions</summary>
      <ul className="versions">{vs.map((v, i) => (
        <li key={v.id}><details><summary><strong>Version {v.n}</strong> {SOURCE[v.source]}, {ago(v.createdAt)}. <span className="muted">{v.tasks ? `${plural(v.tasks, 'task')} accepted, ${v.first} without sending back` : 'No finished tasks yet'}</span></summary><pre>{v.text || 'Empty'}</pre>
          {i > 0 && <button type="button" disabled={busy} onClick={async () => { if (await act(() => api('POST', '/versions/restore', { target, id: v.id }), `Back to version ${v.n}`)) onRestored(); }}>Go back to this version</button>}</details></li>
      ))}</ul>
    </details>
  );
}
