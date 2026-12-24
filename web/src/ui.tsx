import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useApp, type Flow, type RoleId, type TaskRow } from './api.ts';

const P: Record<string, ReactNode> = {
  tasks: <><path d="M2 8h12" /><circle cx="5" cy="8" r="2" /><circle cx="11" cy="8" r="2" /></>,
  inbox: <path d="M2 9.5 4 3h8l2 6.5V13H2V9.5Zm0 0h3.5L6.5 11h3l1-1.5H14" />,
  runs: <path d="M5 4h9M5 8h9M5 12h9M2 4h.01M2 8h.01M2 12h.01" />,
  repos: <path d="M2 4.5V13h12V5.5H8L6.5 3.5H2v1Z" />,
  agents: <><rect x="3" y="5" width="10" height="8" rx="1.5" /><path d="M8 5V2.5M6 9h.01M10 9h.01M1.5 8v2M14.5 8v2" /></>,
  learning: <path d="M13.5 8A5.5 5.5 0 1 1 11.6 3.8M13.5 2v3h-3M8 5v3l2 1.5" />,
  settings: <><path d="M2 5h6M12 5h2M2 11h2M8 11h6" /><circle cx="10" cy="5" r="2" /><circle cx="6" cy="11" r="2" /></>,
  map: <><rect x="1.5" y="6" width="4.5" height="4" rx="1" /><rect x="10" y="2" width="4.5" height="4" rx="1" /><rect x="10" y="10" width="4.5" height="4" rx="1" /><path d="M6 8h2V4h2M8 8v4h2" /></>,
  roles: <><circle cx="8" cy="3.5" r="2" /><circle cx="3" cy="12" r="2" /><circle cx="8" cy="12" r="2" /><circle cx="13" cy="12" r="2" /><path d="M8 5.5V10M3 10V8h10v2" /></>,
  automations: <path d="M9 1.5 3.5 9H8l-1 5.5L12.5 7H8l1-5.5Z" />,
  foreman: <path d="M2.5 11.5h11M3.5 11.5V10a4.5 4.5 0 0 1 9 0v1.5M8 5.5V4M6.2 6v2.5M9.8 6v2.5" />,
  triage: <path d="M2 3h12L9.5 8.5V13l-3-1.5v-3L2 3Z" />,
  design: <path d="m3 13 1-3.5L11 2.5l2.5 2.5-7 7L3 13ZM9.5 4 12 6.5" />,
  spec: <path d="M4 1.5h5.5L13 5v9.5H4v-13ZM9 1.5V5h4M6.5 8h4M6.5 11h4" />,
  implement: <path d="m5 4.5-3.5 3.5L5 11.5M11 4.5l3.5 3.5-3.5 3.5M9.2 3 6.8 13" />,
  review: <><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 4 4M5 7l1.5 1.5L9 6" /></>,
  mapper: <path d="M2 4l4-1.5 4 1.5 4-1.5v9.5L10 13.5 6 12l-4 1.5V4ZM6 2.5V12M10 4v9.5" />,
  coach: <path d="M8 2 1.5 5.5 8 9l6.5-3.5L8 2ZM4 7v4c2.5 2 5.5 2 8 0V7M14.5 5.5V10" />,
  scorer: <path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6L8 1.8Z" />,
  folder: <path d="M2 4.5V13h12V5.5H8L6.5 3.5H2v1Z" />,
  up: <path d="M8 13V3M4 7l4-4 4 4" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
};
export const Icon = ({ name }: { name: string }) => <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">{P[name]}</svg>;

export function Page({ title, actions, children, wide }: { title: ReactNode; actions?: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <>
      <header className="page-head"><h1>{title}</h1><div className="actions">{actions}</div></header>
      <div className={wide ? 'page' : 'page page-read'}>{children}</div>
    </>
  );
}

export function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? 'wide' : ''} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="dialog-head"><h2 id={id}>{title}</h2><button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button></div>
      {children}
    </dialog>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return <label className="field"><span className="label">{label}</span>{children}{hint && <span className="hint">{hint}</span>}</label>;
}

export const ROLE_NAME: Record<RoleId, string> = { foreman: 'Foreman', triage: 'Triage', design: 'Design', spec: 'Spec', implement: 'Implement', review: 'Review', mapper: 'Mapper', coach: 'Coach', scorer: 'Scorer' };
export const FLOW: Record<Flow, string> = { auto: 'Let triage decide', full: 'Full line, with a plan and a review', quick: 'Straight to code' };
const DOING: Partial<Record<RoleId, string>> = { foreman: 'Planning', triage: 'In triage', design: 'Designing', spec: 'Planning', implement: 'Coding', review: 'In review' };

export type Tone = 'work' | 'need' | 'good' | 'bad' | 'quiet';
export function statusOf(t: TaskRow, waiting: boolean): { text: string; tone: Tone } {
  if (t.status === 'working') {
    if (waiting) return { text: 'Waiting for permission', tone: 'need' };
    const p = t.run?.phase ?? '';
    return { text: /^(Checking|Setting)/.test(p) ? p.split(':')[0] : (t.run && DOING[t.run.role]) || 'Working', tone: 'work' };
  }
  if (t.status === 'queued') return t.blockedBy.length ? { text: `Waits for ${t.blockedBy.map((d) => '#' + d).join(', ')}`, tone: 'quiet' } : { text: 'Queued', tone: 'quiet' };
  if (t.status === 'split') return { text: `Split into ${t.children.length}`, tone: 'work' };
  if (t.status === 'accepted') return { text: t.merged ? 'Merged' : 'Accepted', tone: 'good' };
  if (t.status === 'discarded') return { text: 'Discarded', tone: 'quiet' };
  if (t.status === 'backlog') return { text: 'Not started', tone: 'quiet' };
  const r = t.run;
  if (r?.question) return { text: 'Has a question', tone: 'need' };
  if (r?.status === 'failed') return { text: 'Failed', tone: 'bad' };
  if (r?.status === 'stopped') return { text: 'Stopped', tone: 'need' };
  if (r?.status === 'interrupted') return { text: 'Interrupted', tone: 'need' };
  if (t.gate === 'spec') return { text: 'Plan to approve', tone: 'need' };
  if (t.gate === 'design') return { text: 'Design to choose', tone: 'need' };
  if (t.gate === 'split') return { text: 'Split to approve', tone: 'need' };
  if (r?.checksFailed) return { text: r.checksFailed === 1 ? 'A check failed' : `${r.checksFailed} checks failed`, tone: 'bad' };
  return { text: 'Ready for review', tone: 'need' };
}
export function Status({ t }: { t: TaskRow }) {
  const { state } = useApp();
  const s = statusOf(t, state.approvals.some((a) => a.taskId === t.id));
  return <span className={`status ${s.tone}`}>{s.text}</span>;
}

export function AgentSelect({ value, onChange, allowDefault = true, noneLabel, id }: { value: string | null; onChange: (v: string | null) => void; allowDefault?: boolean; noneLabel?: string; id?: string }) {
  const { state } = useApp();
  const d = state.agents.find((a) => a.id === state.settings.defaultAgentId);
  return (
    <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
      {allowDefault && <option value="">{noneLabel ?? `Default (${d?.name ?? 'none'})`}</option>}
      {state.agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  );
}

export function FlowSelect({ value, onChange }: { value: Flow; onChange: (f: Flow) => void }) {
  return <select value={value} onChange={(e) => onChange(e.target.value as Flow)}>{(Object.keys(FLOW) as Flow[]).map((f) => <option key={f} value={f}>{FLOW[f]}</option>)}</select>;
}

export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: [T, string][]; value: T; onChange: (t: T) => void }) {
  return <div className="tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}>{label}</button>)}</div>;
}

/** Shows what changed between two texts, line by line. */
export function TextDiff({ before, after }: { before: string; after: string }) {
  const a = before.split('\n'), b = after.split('\n');
  const n = a.length, m = b.length;
  const len = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out: ReactNode[] = [];
  for (let i = 0, j = 0; i < n || j < m;) {
    if (i < n && j < m && a[i] === b[j]) { out.push(<span key={`s${i}`}>{'  ' + a[i] + '\n'}</span>); i++; j++; }
    else if (i < n && (j >= m || len[i + 1][j] >= len[i][j + 1])) out.push(<span key={`d${i}`} className="d">{'- ' + a[i++] + '\n'}</span>);
    else out.push(<span key={`a${j}`} className="a">{'+ ' + b[j++] + '\n'}</span>);
  }
  return <pre className="diff framed">{out}</pre>;
}

export const TAGS = ['Misunderstood the task', 'Missed something', 'Did too much', 'Wrong approach', 'Broke something', 'Style'];
export function Tags({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="tags" role="group" aria-label="What went wrong (optional)">
      {TAGS.map((t) => <button type="button" key={t} aria-pressed={value.includes(t)} onClick={() => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t])}>{t}</button>)}
    </div>
  );
}

/** Just enough Markdown for an agent's messages. Builds elements, never HTML strings. */
export function Md({ text }: { text: string }) {
  const inline = (s: string): ReactNode[] => s.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((p, i) => (p[0] === '`' && p.length > 2 ? <code key={i}>{p.slice(1, -1)}</code> : p.startsWith('**') && p.length > 4 ? <strong key={i}>{p.slice(2, -2)}</strong> : p));
  const out: ReactNode[] = [];
  const lines = text.replace(/\r/g, '').split('\n');
  const item = /^\s*(?:([-*+])|\d+[.)])\s+/;
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    const fence = l.match(/^\s*```(\w*)/);
    if (fence) {
      const body: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) body.push(lines[i]);
      i++;
      const pre = <pre key={i}>{body.join('\n')}</pre>;
      // Roles answer the app in JSON. What it says is already on the page, so it stays folded.
      out.push(fence[1] === 'json' ? <details key={i} className="answer"><summary>Answer to the factory</summary>{pre}</details> : pre);
      continue;
    }
    const head = l.match(/^#{1,6}\s+(.*)/);
    if (head) { out.push(<h3 key={i}>{inline(head[1])}</h3>); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      const cells = (r: string) => r.trim().slice(1, -1).split('|').map((c) => c.trim());
      const top = cells(l), rows: string[][] = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      out.push(<div key={i} className="scroll"><table><thead><tr>{top.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead><tbody>{rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    const first = l.match(item);
    if (first) {
      const items: string[] = [];
      for (; i < lines.length && lines[i].trim() && (item.test(lines[i]) || /^\s{2,}/.test(lines[i])); i++) item.test(lines[i]) ? items.push(lines[i].replace(item, '')) : (items[items.length - 1] += ' ' + lines[i].trim());
      const li = items.map((t, j) => <li key={j}>{inline(t)}</li>);
      out.push(first[1] ? <ul key={i}>{li}</ul> : <ol key={i}>{li}</ol>);
      continue;
    }
    const para: string[] = [];
    for (; i < lines.length && lines[i].trim() && !item.test(lines[i]) && !/^(#{1,6}\s|\s*```)/.test(lines[i]); i++) para.push(lines[i]);
    out.push(<p key={i}>{para.map((x, j) => <span key={j}>{j > 0 && <br />}{inline(x)}</span>)}</p>);
  }
  return <div className="md">{out}</div>;
}
