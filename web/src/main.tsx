import '@fontsource-variable/schibsted-grotesk';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Agents } from './agents.tsx';
import { Ctx, useAppState, useHash, useStream } from './api.ts';
import { Inbox, needsYou } from './inbox.tsx';
import { Automations } from './automations.tsx';
import { DebugPage, Debugging } from './debug.tsx';
import { Learning } from './learning.tsx';
import { MapPage } from './map.tsx';
import { Runs } from './other.tsx';
import { Repos } from './repos.tsx';
import { Roles } from './roles.tsx';
import { SettingsPage } from './settings.tsx';
import './style.css';
import { TaskPage } from './task.tsx';
import { Tasks } from './tasks.tsx';
import { Icon } from './ui.tsx';

const NAV = [['tasks', 'Tasks'], ['inbox', 'Inbox'], ['debug', 'Debug'], ['runs', 'Runs'], ['repos', 'Repos'], ['map', 'System map'], ['roles', 'Roles'], ['agents', 'Agents'], ['learning', 'Learning'], ['automations', 'Automations'], ['settings', 'Settings']] as const;

function App() {
  const { state, online, reload } = useAppState();
  const hash = useHash();
  const [msg, setMsg] = useState<{ text: string; bad?: boolean; n: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toast = useCallback((text: string, bad?: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    setMsg((m) => ({ text, bad, n: (m?.n ?? 0) + 1 }));
    timer.current = setTimeout(() => setMsg(null), bad ? 9000 : 3000);
  }, []);
  useStream((t, d) => {
    if (t !== 'notify' || !('Notification' in window) || Notification.permission !== 'granted' || document.hasFocus()) return;
    const n = new Notification(d.title ?? 'Software Factory', { body: d.body, tag: `task-${d.taskId}` });
    n.onclick = () => { focus(); location.hash = d.taskId ? `#/task/${d.taskId}` : '#/learning'; n.close(); };
  });
  const waiting = state ? new Set([...state.approvals.map((a) => a.taskId), ...needsYou(state.tasks).map((t) => t.id)]).size + (state.suggestions ? 1 : 0) + state.maps.filter((m) => m.drift).length : 0;
  useEffect(() => { if (state) document.title = `${waiting ? `(${waiting}) ` : ''}${state.settings.factoryName}`; }, [state, waiting]);
  useEffect(() => { document.documentElement.dataset.theme = state?.settings.theme ?? 'system'; }, [state?.settings.theme]);
  // A file dropped beside the editor must not replace the app with that file.
  useEffect(() => { const f = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); }; addEventListener('dragover', f); addEventListener('drop', f); return () => { removeEventListener('dragover', f); removeEventListener('drop', f); }; }, []);
  useEffect(() => { scrollTo(0, 0); }, [hash]);
  const ctx = useMemo(() => state && { state, reload, toast }, [state, reload, toast]);

  if (!ctx) return <p className="boot">{online ? 'Loading…' : 'The factory is not running. Start it, then reload this page.'}</p>;
  const [, page, arg] = hash.split('/');
  const here = page === 'task' ? 'tasks' : page;
  const Screen = { inbox: Inbox, runs: Runs, repos: Repos, agents: Agents, roles: Roles, automations: Automations, learning: Learning, settings: SettingsPage }[page as string] ?? Tasks;
  return (
    <Ctx.Provider value={ctx}>
      <div className="app">
        <nav className="side" aria-label="Main">
          <div className="brand">{state!.settings.factoryName}</div>
          {NAV.map(([k, label]) => <a key={k} href={`#/${k}`} title={here === 'map' ? label : undefined} aria-current={here === k ? 'page' : undefined}><Icon name={k} /><span>{label}</span>{k === 'inbox' && waiting > 0 && <b aria-label={`${waiting} waiting`}>{waiting}</b>}</a>)}
        </nav>
        <main key={hash}>{page === 'task' ? <TaskPage id={Number(arg)} /> : page === 'map' ? <MapPage id={Number(arg) || null} /> : page === 'debug' ? (Number(arg) ? <DebugPage id={Number(arg)} /> : <Debugging />) : <Screen />}</main>
      </div>
      {!online && <div className="toast bad" role="alert">The factory has stopped. Start it again to carry on.</div>}
      {online && msg && <div key={msg.n} className={`toast${msg.bad ? ' bad' : ''}`} role={msg.bad ? 'alert' : 'status'} onClick={() => setMsg(null)}>{msg.text}</div>}
    </Ctx.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
