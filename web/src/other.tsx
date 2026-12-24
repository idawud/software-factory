import { useState } from 'react';
import { ago, api, count, money, plural, span, useAct, useApp, useLoad, useNow, type JobRow } from './api.ts';
import { linkTo, Page, ROLE_NAME } from './ui.tsx';

export function Runs() {
  const { state } = useApp();
  const [rows] = useLoad<any[]>('/runs');
  const [jobs] = useLoad<JobRow[]>('/jobs');
  const { act } = useAct();
  const [all, setAll] = useState(false);
  const now = useNow(!!rows?.some((r) => r.status === 'running'));
  const word: any = { running: ['Running', 'work'], done: ['Finished', 'good'], failed: ['Failed', 'bad'], stopped: ['Stopped', 'quiet'], interrupted: ['Interrupted', 'quiet'], waiting: ['Waiting', 'quiet'] };
  return (
    <Page wide title="Runs">
      <p className="muted">Today: {plural(state.today.runs, 'run')}, {count(state.today.tokens)} tokens{state.today.cost > 0 && <>, about {money(state.today.cost)}</>}. Costs are the estimates that Claude Code and OpenCode report. Codex reports tokens only.</p>
      {rows && !rows.length && <div className="empty"><h2>No runs yet</h2><p>Each time an agent works on a task, it is listed here.</p></div>}
      {!!rows?.length && (
        <div className="scroll"><table>
          <thead><tr><th>Task</th><th>Role</th><th>Repo</th><th>Agent</th><th>Result</th><th className="r">Time</th><th className="r">Tokens</th><th className="r">Cost</th><th className="r">Started</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><td><a href={linkTo({ id: r.taskId, kind: r.role === 'debugger' ? 'debug' : 'build' })}>#{r.taskId} {r.title}</a></td><td>{ROLE_NAME[r.role as keyof typeof ROLE_NAME]}</td><td>{state.repos.find((x) => x.id === r.repoId)?.name}</td><td>{r.agentName}</td><td><span className={`status ${word[r.status][1]}`}>{r.status === 'running' && r.phase ? r.phase.split(':')[0] : word[r.status][0]}</span></td><td className="r">{span((r.endedAt ?? now) - r.startedAt)}</td><td className="r">{count(r.tokensIn + r.tokensOut)}</td><td className="r">{money(r.costUsd)}</td><td className="r">{ago(r.startedAt)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {!!jobs?.length && (
        <section className="group"><h2>Work for the factory itself</h2>
          <div className="scroll"><table>
            <thead><tr><th>Job</th><th>Agent</th><th>Result</th><th className="r">Time</th><th className="r">Tokens</th><th className="r">Cost</th><th className="r">Started</th><th /></tr></thead>
            <tbody>{jobs.slice(0, all ? undefined : 8).map((j) => (
              <tr key={j.id}><td>{j.title}<div className="hint">{j.error || j.detail}</div></td><td>{j.agent}</td><td><span className={`status ${word[j.status]?.[1] ?? 'quiet'}`}>{word[j.status]?.[0] ?? j.status}</span></td><td className="r">{span((j.endedAt ?? Date.now()) - j.startedAt)}</td><td className="r">{count(j.tokens)}</td><td className="r">{money(j.costUsd)}</td><td className="r">{ago(j.startedAt)}</td><td className="r">{(j.status === 'running' || j.status === 'waiting') && <button className="danger-text" onClick={() => act(() => api('POST', `/jobs/${j.id}/stop`, {}))}>Stop</button>}</td></tr>
            ))}</tbody>
          </table></div>
          {jobs.length > 8 && !all && <button className="link" onClick={() => setAll(true)}>Show all {jobs.length}</button>}
        </section>
      )}
    </Page>
  );
}
