import { Background, Controls, Handle, MarkerType, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Connection, type Edge, type Node, type NodeProps, type OnEdgesChange, type OnNodesChange } from '@xyflow/react';
import '@xyflow/react/style.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Drift, Graph, LinkKind, MapLink, MapNode, NodeKind } from '../../server/src/maps.ts';
import { api, plural, useAct, useApp, useStream } from './api.ts';
import { Dialog, Field, Page } from './ui.tsx';

interface FullMap { id: number; name: string; about: string; graph: Graph; rules: string; drift: Drift | null; installedAt: number | null; updatedAt: number; skill: string; folder: string }
type N = Node<{ part: MapNode; repo?: string }, 'part'>;
type E = Edge<{ link: MapLink }>;

const KINDS: Record<NodeKind, string> = { service: 'Service', ui: 'App or website', database: 'Database', queue: 'Queue or topic', external: 'Outside service' };
const LINKS: Record<LinkKind, string> = { calls: 'calls', sends: 'sends to', reads: 'reads and writes', receives: 'receives from' };
const uid = () => Math.random().toString(36).slice(2, 10);

function Part({ data, selected }: NodeProps<N>) {
  const p = data.part;
  return (
    <div className={`part kind-${p.kind}${selected ? ' on' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <span className="part-kind">{KINDS[p.kind]}</span>
      <strong>{p.name}</strong>
      {data.repo && <span className="muted">{data.repo}</span>}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { part: Part };

export function MapPage({ id }: { id: number | null }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const current = id ?? state.maps[0]?.id ?? null;
  const create = async () => {
    let made = 0;
    if (await act(async () => { made = (await api('POST', '/maps', { name })).id; }, 'Map added')) { setAdding(false); setName(''); location.hash = `#/map/${made}`; }
  };
  const form = <form className="fields-row" onSubmit={(e) => { e.preventDefault(); void create(); }}><Field label="Name"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Webshop" /></Field><button className="primary" disabled={busy || !name.trim()}>Add map</button></form>;
  if (!current) return <Page title="System map"><div className="empty"><h2>Draw how your services fit together</h2><p>Add your services and connect them, or let an agent draft the map from your repos. The map becomes a skill that your agents read before they change anything shared.</p>{form}</div></Page>;
  return (
    <ReactFlowProvider key={current}>
      <Editor id={current} onAdd={() => setAdding(true)} />
      {adding && <Dialog title="Add map" onClose={() => setAdding(false)}>{form}</Dialog>}
    </ReactFlowProvider>
  );
}

function Editor({ id, onAdd }: { id: number; onAdd: () => void }) {
  const { state, toast } = useApp();
  const { act, busy } = useAct();
  const flow = useReactFlow();
  const [m, setM] = useState<FullMap | null>(null);
  const [nodes, setNodes] = useState<N[]>([]);
  const [edges, setEdges] = useState<E[]>([]);
  const [panel, setPanel] = useState<'scan' | 'skill' | 'about' | null>(null);
  const [saving, setSaving] = useState<'saved' | 'saving' | 'failed'>('saved');
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ nodes, edges });
  latest.current = { nodes, edges };
  const repoName = useCallback((rid: number | null) => state.repos.find((r) => r.id === rid)?.name, [state.repos]);

  const show = useCallback((x: FullMap, fit = false) => {
    setM(x);
    const picked = new Set(latest.current.nodes.filter((n) => n.selected).map((n) => n.id));
    setNodes(x.graph.nodes.map((p) => ({ id: p.id, type: 'part', position: { x: p.x, y: p.y }, selected: picked.has(p.id), data: { part: p, repo: repoName(p.repoId) } })));
    setEdges(x.graph.links.map(toEdge));
    if (fit) setTimeout(() => flow.fitView({ padding: '12%', maxZoom: 1.1 }), 60);
  }, [flow, repoName]);
  const load = useCallback((fit = false) => api<FullMap>('GET', `/maps/${id}`).then((x) => { if (!dirty.current) show(x, fit); }, (e) => toast(e.message, true)), [id, show, toast]);
  useEffect(() => { void load(true); }, [id]); // eslint-disable-line
  useStream((t) => { if ((t === 'changed' || t === 'online') && !dirty.current) void load(); });

  const graph = (): Graph => ({ nodes: latest.current.nodes.map((n) => ({ ...n.data.part, x: n.position.x, y: n.position.y })), links: latest.current.edges.map((e) => e.data!.link) });
  const save = useCallback(async (now = false) => {
    dirty.current = true;
    setSaving('saving');
    if (timer.current) clearTimeout(timer.current);
    const go = async () => {
      const sent = JSON.stringify(graph());
      try {
        await api('PATCH', `/maps/${id}`, { graph: JSON.parse(sent) });
        if (sent === JSON.stringify(graph())) { dirty.current = false; setSaving('saved'); }
      } catch (e) { setSaving('failed'); toast((e as Error).message, true); }
    };
    if (now) await go(); else timer.current = setTimeout(go, 500);
  }, [id, toast]);
  // Leaving the screen must not lose the last half second of work.
  useEffect(() => () => { if (dirty.current) void api('PATCH', `/maps/${id}`, { graph: graph() }).catch(() => {}); }, [id]); // eslint-disable-line

  const onNodes: OnNodesChange<N> = (c) => {
    // Read the changes now: the library may reuse the set after this call.
    const moved = c.getByType('position').some((x) => !x.dragging) || c.getByType('remove').length > 0;
    const next = c.applyTo(latest.current.nodes);
    latest.current.nodes = next;
    setNodes(next);
    if (moved) void save();
  };
  const onEdges: OnEdgesChange<E> = (c) => {
    const gone = c.getByType('remove').length > 0;
    const next = c.applyTo(latest.current.edges);
    latest.current.edges = next;
    setEdges(next);
    if (gone) void save();
  };
  const connect = (c: Connection) => {
    const to = latest.current.nodes.find((n) => n.id === c.target)?.data.part.kind;
    const link: MapLink = { id: uid(), from: c.source, to: c.target, kind: to === 'database' ? 'reads' : to === 'queue' ? 'sends' : 'calls', what: '', where: '' };
    if (c.source === c.target) return;
    setNodes((n) => n.map((x) => ({ ...x, selected: false })));
    const added: E = { ...toEdge(link), selected: true };
    setEdges((n) => [...n.map((x) => ({ ...x, selected: false })), added]);
    void save();
  };
  const addPart = (kind: NodeKind) => {
    const at = flow.screenToFlowPosition({ x: window.innerWidth / 2 - 100, y: window.innerHeight / 2 });
    const p: MapNode = { id: uid(), kind, name: `New ${KINDS[kind].toLowerCase()}`, repoId: null, path: '', about: '', run: '', x: at.x, y: at.y };
    setEdges((n) => n.map((x) => ({ ...x, selected: false })));
    setNodes((n) => [...n.map((x) => ({ ...x, selected: false })), { id: p.id, type: 'part', position: at, selected: true, data: { part: p } }]);
    void save();
  };
  const upPart = (pid: string, p: Partial<MapNode>) => { setNodes((n) => n.map((x) => (x.id === pid ? { ...x, data: { part: { ...x.data.part, ...p }, repo: 'repoId' in p ? repoName(p.repoId!) : x.data.repo } } : x))); void save(); };
  const upLink = (lid: string, p: Partial<MapLink>) => { setEdges((n) => n.map((x) => { if (x.id !== lid) return x; const link = { ...x.data!.link, ...p }; return { ...toEdge(link), selected: true }; })); void save(); };
  const removePicked = () => { setNodes((n) => { const gone = new Set(n.filter((x) => x.selected).map((x) => x.id)); setEdges((e) => e.filter((x) => !x.selected && !gone.has(x.source) && !gone.has(x.target))); return n.filter((x) => !x.selected); }); void save(); };

  if (!m) return <Page title="System map"><p className="muted">Loading…</p></Page>;
  const part = nodes.filter((n) => n.selected).length === 1 ? nodes.find((n) => n.selected)!.data.part : null;
  const link = !part ? edges.find((e) => e.selected)?.data!.link ?? null : null;
  const nameOf = (nid: string) => nodes.find((n) => n.id === nid)?.data.part.name ?? '';
  const job = state.busyJobs.find((j) => j.kind === 'scan' && j.ref === String(id));

  return (
    <div className="map-page">
      <header className="page-head">
        <h1>{state.maps.length > 1 ? <select className="title-select" aria-label="Map" value={id} onChange={(e) => (location.hash = `#/map/${e.target.value}`)}>{state.maps.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select> : m.name} <span className="muted save-state">{{ saved: '', saving: 'Saving…', failed: 'Not saved' }[saving]}</span></h1>
        <div className="actions">
          <select aria-label="Add a part" value="" onChange={(e) => e.target.value && addPart(e.target.value as NodeKind)}><option value="">Add part</option>{(Object.keys(KINDS) as NodeKind[]).map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}</select>
          <button disabled={!!job || !state.repos.length} onClick={() => setPanel('scan')}>{job ? 'Scanning…' : 'Scan repos'}</button>
          <button disabled={busy || nodes.length < 2} onClick={() => act(async () => { await save(true); await api('POST', `/maps/${id}/arrange`, {}); dirty.current = false; await load(true); })}>Tidy up</button>
          <button onClick={() => setPanel('about')}>Map details</button>
          <button onClick={onAdd}>New map</button>
          <button className="primary" disabled={!nodes.length} onClick={() => act(async () => { if (dirty.current) await save(true); await load(); setPanel('skill'); })}>View skill</button>
        </div>
      </header>
      {m.drift && <DriftBar m={m} onDone={() => { dirty.current = false; void load(); }} />}
      <div className="map-body">
        <div className="canvas">
          <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodes} onEdgesChange={onEdges} onConnect={connect} fitView fitViewOptions={{ padding: '12%', maxZoom: 1.1 }} minZoom={0.2} deleteKeyCode={['Backspace', 'Delete']} forceColorMode={state.settings.theme === 'system' ? undefined : state.settings.theme}>
            <Background gap={22} /><Controls showInteractive={false} />
          </ReactFlow>
          {!nodes.length && <div className="canvas-empty"><h2>Nothing drawn yet</h2><p>Add parts by hand, or scan your repos for a first draft.</p></div>}
        </div>
        <aside className="inspector">
          {part ? (
            <div key={part.id} className="stack">
              <h2>{KINDS[part.kind]}</h2>
              <Field label="Name"><input value={part.name} onChange={(e) => upPart(part.id, { name: e.target.value })} /></Field>
              <Field label="Kind"><select value={part.kind} onChange={(e) => upPart(part.id, { kind: e.target.value as NodeKind })}>{(Object.keys(KINDS) as NodeKind[]).map((k) => <option key={k} value={k}>{KINDS[k]}</option>)}</select></Field>
              {part.kind !== 'external' && <Field label="Repo"><select value={part.repoId ?? ''} onChange={(e) => upPart(part.id, { repoId: Number(e.target.value) || null })}><option value="">Not linked</option>{state.repos.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>}
              {part.repoId && <Field label="Folder in the repo"><input className="mono" value={part.path} onChange={(e) => upPart(part.id, { path: e.target.value })} placeholder="services/orders" /></Field>}
              <Field label="What it does"><textarea rows={3} value={part.about} onChange={(e) => upPart(part.id, { about: e.target.value })} /></Field>
              {part.kind !== 'external' && <Field label="Command to run it"><input className="mono" value={part.run} onChange={(e) => upPart(part.id, { run: e.target.value })} placeholder="npm run dev" /></Field>}
              <button className="danger-text" onClick={removePicked}>Delete part</button>
            </div>
          ) : link ? (
            <div key={link.id} className="stack">
              <h2>{nameOf(link.from)} {LINKS[link.kind]} {nameOf(link.to)}</h2>
              <Field label="How they connect"><select value={link.kind} onChange={(e) => upLink(link.id, { kind: e.target.value as LinkKind })}>{(Object.keys(LINKS) as LinkKind[]).map((k) => <option key={k} value={k}>{nameOf(link.from)} {LINKS[k]} {nameOf(link.to)}</option>)}</select></Field>
              <Field label="What passes between them"><input value={link.what} onChange={(e) => upLink(link.id, { what: e.target.value })} placeholder="POST /orders" /></Field>
              <Field label="Where that is defined"><input className="mono" value={link.where} onChange={(e) => upLink(link.id, { where: e.target.value })} placeholder="openapi.yaml" /></Field>
              <button className="danger-text" onClick={removePicked}>Delete link</button>
            </div>
          ) : (
            <div className="stack"><p>Select a part or a link to edit it. Drag from the right side of one part to the left side of another to connect them.</p><p className="hint">Draw a link from the part that starts it: the caller, the sender or the reader.</p></div>
          )}
        </aside>
      </div>
      {panel === 'scan' && <Scan id={id} linked={m.graph.nodes.map((n) => n.repoId)} empty={!nodes.length} onClose={() => setPanel(null)} />}
      {panel === 'about' && <About m={m} onClose={() => { setPanel(null); void load(); }} />}
      {panel === 'skill' && <Skill m={m} onClose={() => { setPanel(null); void load(); }} />}
    </div>
  );
}

const toEdge = (l: MapLink): E => ({ id: l.id, source: l.from, target: l.to, label: l.what || LINKS[l.kind], data: { link: l }, markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 }, animated: false, className: `link-${l.kind}` });

function Scan({ id, linked, empty, onClose }: { id: number; linked: (number | null)[]; empty: boolean; onClose: () => void }) {
  const { state } = useApp();
  const { act, busy } = useAct();
  const [ids, setIds] = useState<number[]>(() => { const l = state.repos.filter((r) => linked.includes(r.id)).map((r) => r.id); return l.length ? l : state.repos.map((r) => r.id); });
  const mapper = state.agents.find((a) => a.id === (state.roles.find((r) => r.id === 'mapper')?.agentId ?? state.settings.defaultAgentId));
  return (
    <Dialog title="Scan repos" onClose={onClose}>
      <p>{mapper?.name ?? 'The default agent'} reads a copy of these repos and {empty ? 'drafts the map' : 'lists what differs from your map. Nothing changes until you choose'}.</p>
      <div className="picklist">{state.repos.map((r) => <label key={r.id} className="check"><input type="checkbox" checked={ids.includes(r.id)} onChange={(e) => setIds(e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id))} /> {r.name}</label>)}</div>
      <div className="dialog-foot"><button onClick={onClose}>Cancel</button><button className="primary" disabled={busy || !ids.length} onClick={async () => { if (await act(() => api('POST', `/maps/${id}/scan`, { repoIds: ids }), 'Scan started')) onClose(); }}>Scan {plural(ids.length, 'repo')}</button></div>
    </Dialog>
  );
}

function About({ m, onClose }: { m: FullMap; onClose: () => void }) {
  const { act, busy } = useAct();
  const [f, set] = useState({ name: m.name, about: m.about, rules: m.rules });
  return (
    <Dialog title="Map details" onClose={onClose} wide>
      <form onSubmit={async (e) => { e.preventDefault(); if (await act(() => api('PATCH', `/maps/${m.id}`, f), 'Saved')) onClose(); }}>
        <Field label="Name"><input value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>
        <Field label="What this system does"><textarea rows={3} value={f.about} onChange={(e) => set({ ...f, about: e.target.value })} /></Field>
        <Field label="Rules for changes across services" hint="Goes into the skill as it is."><textarea rows={5} value={f.rules} onChange={(e) => set({ ...f, rules: e.target.value })} placeholder="Never remove a field in the same release that stops using it." /></Field>
        <div className="dialog-foot"><button type="button" className="danger-text" disabled={busy} onClick={async () => { if (await act(() => api('DELETE', `/maps/${m.id}`), 'Map deleted')) location.hash = '#/map'; }}>Delete map</button><span className="spring" /><button className="primary" disabled={busy}>Save changes</button></div>
      </form>
    </Dialog>
  );
}

function Skill({ m, onClose }: { m: FullMap; onClose: () => void }) {
  const { toast } = useApp();
  const { act, busy } = useAct();
  const old = m.installedAt && m.updatedAt > m.installedAt;
  return (
    <Dialog title="Skill from this map" onClose={onClose} wide>
      <p>Every task in a linked repo already gets this skill. Install it to use it in Claude Code and Codex outside the factory too.</p>
      <pre className="skill">{m.skill}</pre>
      <p className="hint">{m.installedAt ? (old ? 'Installed, but the map has changed since then.' : 'Installed and up to date.') : `Installs to .claude/skills/${m.folder} and .agents/skills/${m.folder} in your home folder.`}</p>
      <div className="dialog-foot">
        <button onClick={() => navigator.clipboard.writeText(m.skill).then(() => toast('Copied'), () => toast('Could not copy. Select the text instead.', true))}>Copy</button>
        <button className="primary" disabled={busy || (!!m.installedAt && !old)} onClick={async () => { if (await act(() => api('POST', `/maps/${m.id}/install`, {}), 'Skill installed')) onClose(); }}>{m.installedAt ? 'Update installed skill' : 'Install skill'}</button>
      </div>
    </Dialog>
  );
}

/** What the last scan found that the map does not show. Each difference is applied on its own. */
function DriftBar({ m, onDone }: { m: FullMap; onDone: () => void }) {
  const { act, busy } = useAct();
  const [open, setOpen] = useState(false);
  const d = m.drift!;
  const name = (id: string) => [...m.graph.nodes, ...d.addNodes].find((n) => n.id === id)?.name ?? '?';
  type Item = { key: string; text: string; on: boolean };
  const items: Item[] = [
    ...d.addNodes.map((n) => ({ key: `an:${n.id}`, text: `Add ${n.name}, found in the code`, on: true })),
    ...d.addLinks.map((l) => ({ key: `al:${l.id}`, text: `Add link: ${name(l.from)} ${LINKS[l.kind]} ${name(l.to)}${l.what ? `, ${l.what}` : ''}`, on: true })),
    ...d.goneNodes.map((id) => ({ key: `gn:${id}`, text: `Remove ${name(id)}, no longer found`, on: false })),
    ...d.goneLinks.map((id) => { const l = m.graph.links.find((x) => x.id === id); return { key: `gl:${id}`, text: `Remove link: ${l ? `${name(l.from)} ${LINKS[l.kind]} ${name(l.to)}` : 'unknown'}, no longer found`, on: false }; }),
  ];
  const [on, setOn] = useState<Set<string>>(() => new Set(items.filter((i) => i.on).map((i) => i.key)));
  const apply = async (keep: Set<string>) => {
    const has = (k: string) => keep.has(k);
    const gone = new Set(d.goneNodes.filter((x) => has(`gn:${x}`)));
    const right = Math.max(0, ...m.graph.nodes.map((n) => n.x)) + 330;
    const nodes = [...m.graph.nodes.filter((n) => !gone.has(n.id)), ...d.addNodes.filter((n) => has(`an:${n.id}`)).map((n, i) => ({ ...n, x: right, y: i * 130 }))];
    const ids = new Set(nodes.map((n) => n.id));
    const links = [...m.graph.links.filter((l) => !has(`gl:${l.id}`)), ...d.addLinks.filter((l) => has(`al:${l.id}`))].filter((l) => ids.has(l.from) && ids.has(l.to));
    if (await act(async () => { if (keep.size) await api('PATCH', `/maps/${m.id}`, { graph: { nodes, links } }); await api('PATCH', `/maps/${m.id}`, { drift: null }); }, keep.size ? 'Map updated' : 'Differences ignored')) { setOpen(false); onDone(); }
  };
  return (
    <>
      <div className="banner map-banner">The code and this map differ in {plural(items.length, 'place')}. <button onClick={() => setOpen(true)}>Look at differences</button></div>
      {open && (
        <Dialog title="Differences from the code" onClose={() => setOpen(false)} wide>
          <p>Tick what should change on the map.</p>
          <div className="picklist tall">{items.map((i) => <label key={i.key} className="check"><input type="checkbox" checked={on.has(i.key)} onChange={(e) => { const s = new Set(on); e.target.checked ? s.add(i.key) : s.delete(i.key); setOn(s); }} /> {i.text}</label>)}</div>
          <div className="dialog-foot"><button disabled={busy} onClick={() => apply(new Set())}>Ignore all</button><button className="primary" disabled={busy || !on.size} onClick={() => apply(on)}>Apply {plural(on.size, 'change')}</button></div>
        </Dialog>
      )}
    </>
  );
}
