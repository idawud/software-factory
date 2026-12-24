import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useApp, type Flow, type RoleId, type TaskRow } from './api.ts';

export { Md } from './md.tsx';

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
  debug: <><rect x="5" y="5" width="6" height="8.5" rx="3" /><path d="M6 5a2 2 0 0 1 4 0M5 9H2M14 9h-3M5 6.5 3 4.5M11 6.5l2-2M5 11.5 3 13.5M11 11.5l2 2M8 7.5v6" /></>,
  heading: <path d="M4 3v10M12 3v10M4 8h8" />,
  bold: <path d="M4.5 3H9a2.4 2.4 0 0 1 0 5H4.5V3ZM4.5 8h5a2.5 2.5 0 0 1 0 5h-5V8Z" />,
  italic: <path d="M6.5 3h5M4.5 13h5M9.5 3l-3 10" />,
  block: <><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="m4.5 6 2 2-2 2M8.5 10h3" /></>,
  numbers: <path d="M7 4h7M7 8h7M7 12h7M2.2 3.2 3.4 2.6v3M2 9.6c.3-.9 1.9-.9 1.9.2 0 .8-1.9 1.3-1.9 2.4h2" />,
  todo: <><rect x="2" y="3" width="4" height="4" rx=".8" /><path d="M9 5h5M9 11.5h5M2 11.3l1.4 1.4L6 10" /></>,
  quote: <path d="M3 3v10M7 4.5h7M7 8h7M7 11.5h4" />,
  link: <path d="M6.5 9.5a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.5 6.5a2.6 2.6 0 0 0-3.7 0L3.6 8.7a2.6 2.6 0 0 0 3.7 3.7l.9-.9" />,
  clip: <path d="m13 7-5.3 5.3a3 3 0 0 1-4.2-4.2L9 2.6a2 2 0 0 1 2.8 2.8L6.4 10.8a1 1 0 0 1-1.4-1.4l4.7-4.7" />,
  undo: <path d="M6 3 2.5 6.5 6 10M2.5 6.5H10a3.5 3.5 0 0 1 0 7H6.5" />,
  redo: <path d="m10 3 3.5 3.5L10 10M13.5 6.5H6a3.5 3.5 0 0 0 0 7h3.5" />,
  box: <><rect x="2" y="2" width="9" height="9" rx=".5" strokeDasharray="2.2 1.8" /><path d="m8.5 8.5 5.5 2-2.3 1.1-1.1 2.4-2.1-5.5Z" /></>,
  'align-left': <path d="M2 2v12M4.5 4.5h8v2.5h-8zM4.5 9.5h5V12h-5z" />,
  'align-middle': <path d="M8 1.5v3M8 7v2.5M8 12v2.5M4 4.5h8V7H4zM5.5 9.5h5V12h-5z" />,
  'align-right': <path d="M14 2v12M3.5 4.5h8v2.5h-8zM6.5 9.5h5V12h-5z" />,
  'align-top': <path d="M2 2h12M4.5 4.5v8H7v-8zM9.5 4.5v5H12v-5z" />,
  'align-center': <path d="M1.5 8h3M7 8h2.5M12 8h2.5M4.5 4v8H7V4zM9.5 5.5v5H12v-5z" />,
  'align-bottom': <path d="M2 14h12M4.5 3.5v8H7v-8zM9.5 6.5v5H12v-5z" />,
  'arrow-one': <path d="M1.5 8h13M11 4.5 14.5 8 11 11.5" />,
  'arrow-both': <path d="M1.5 8h13M11 4.5 14.5 8 11 11.5M5 4.5 1.5 8 5 11.5" />,
  'arrow-none': <path d="M1.5 8h13" />,
  folder: <path d="M2 4.5V13h12V5.5H8L6.5 3.5H2v1Z" />,
  up: <path d="M8 13V3M4 7l4-4 4 4" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
};
P.debugger = P.debug;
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

export const ROLE_NAME: Record<RoleId, string> = { foreman: 'Foreman', triage: 'Triage', design: 'Design', spec: 'Spec', implement: 'Implement', review: 'Review', debugger: 'Debugger', mapper: 'Mapper', coach: 'Coach', scorer: 'Scorer' };
/** What each way of working is called. When every plan needs your approval, none of them goes straight to code. */
export function useFlows(): Record<Flow, string> {
  const plan = useApp().state.settings.approveSpec === 'always';
  return { auto: 'Let triage decide', full: 'Full line, with a plan and a review', quick: plan ? 'Plan, then code' : 'Straight to code' };
}
const DOING: Partial<Record<RoleId, string>> = { foreman: 'Planning', triage: 'In triage', design: 'Designing', spec: 'Planning', implement: 'Coding', review: 'In review', debugger: 'Looking' };

export type Tone = 'work' | 'need' | 'good' | 'bad' | 'quiet';
/** Investigations have their own screen. */
export const linkTo = (t: { id: number; kind?: string }) => `#/${t.kind === 'debug' ? 'debug' : 'task'}/${t.id}`;

export function statusOf(t: TaskRow, waiting: boolean, fixes: TaskRow[] = []): { text: string; tone: Tone } {
  if (t.status === 'working') {
    if (waiting) return { text: 'Waiting for permission', tone: 'need' };
    const p = t.run?.phase ?? '';
    return { text: /^(Checking|Setting)/.test(p) ? p.split(':')[0] : (t.run && DOING[t.run.role]) || 'Working', tone: 'work' };
  }
  if (t.status === 'queued') return t.blockedBy.length ? { text: `Waits for ${t.blockedBy.map((d) => '#' + d).join(', ')}`, tone: 'quiet' } : { text: 'Queued', tone: 'quiet' };
  if (t.status === 'split') return { text: `Split into ${t.children.length}`, tone: 'work' };
  if (t.kind === 'debug') {
    const open = fixes.filter((f) => f.status !== 'discarded');
    if (t.status === 'accepted') return open.length && open.every((f) => f.status === 'accepted') ? { text: 'Fixed', tone: 'good' } : { text: open.length ? 'Fix on its way' : 'Fix discarded', tone: open.length ? 'work' : 'quiet' };
    if (t.status === 'discarded') return { text: 'Closed', tone: 'quiet' };
  }
  if (t.status === 'accepted') return { text: t.merged ? 'Merged' : 'Accepted', tone: 'good' };
  if (t.status === 'discarded') return { text: 'Discarded', tone: 'quiet' };
  if (t.status === 'backlog') return { text: 'Not started', tone: 'quiet' };
  const r = t.run;
  if (r?.question) return { text: 'Has a question', tone: 'need' };
  if (r?.status === 'failed') return { text: 'Failed', tone: 'bad' };
  if (r?.status === 'stopped') return { text: 'Stopped', tone: 'need' };
  if (r?.status === 'interrupted') return { text: 'Interrupted', tone: 'need' };
  if (t.gate === 'culprit') return { text: t.debug?.report?.found ? 'Culprit found' : 'No culprit yet', tone: 'need' };
  if (t.gate === 'spec') return { text: 'Plan to approve', tone: 'need' };
  if (t.gate === 'design') return { text: 'Design to choose', tone: 'need' };
  if (t.gate === 'split') return { text: 'Split to approve', tone: 'need' };
  if (r?.checksFailed) return { text: r.checksFailed === 1 ? 'A check failed' : `${r.checksFailed} checks failed`, tone: 'bad' };
  return { text: 'Ready for review', tone: 'need' };
}
export function Status({ t }: { t: TaskRow }) {
  const { state } = useApp();
  const s = statusOf(t, state.approvals.some((a) => a.taskId === t.id), t.kind === 'debug' ? state.tasks.filter((x) => t.children.includes(x.id)) : []);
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
  const flows = useFlows();
  return <select value={value} onChange={(e) => onChange(e.target.value as Flow)}>{(Object.keys(flows) as Flow[]).map((f) => <option key={f} value={f}>{flows[f]}</option>)}</select>;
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
export const DEBUG_TAGS = ['Wrong culprit', 'Too vague', 'No proof', 'Looked in the wrong place', 'Wrong fix'];
export function Tags({ value, onChange, options = TAGS }: { value: string[]; onChange: (v: string[]) => void; options?: string[] }) {
  return (
    <div className="tags" role="group" aria-label="What went wrong (optional)">
      {options.map((t) => <button type="button" key={t} aria-pressed={value.includes(t)} onClick={() => onChange(value.includes(t) ? value.filter((x) => x !== t) : [...value, t])}>{t}</button>)}
    </div>
  );
}
