import { Background, ConnectionMode, Controls, MiniMap, ReactFlow, ReactFlowProvider, SelectionMode, useReactFlow, type Connection, type OnEdgesChange, type OnNodesChange } from '@xyflow/react';
import '@xyflow/react/style.css';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { clean, GROUPS, isChannel, isCode, isDrawing, isStore, likely, LINKS, linkText, mermaid, newId, newLink, newNode, NODES, PROTOCOLS, reversed, SIZE, TEMPLATES, type Flow, type Graph, type LinkKind, type MapLink, type MapNode, type NodeKind, type Side } from '../../server/src/graph.ts';
import type { Drift } from '../../server/src/maps.ts';
import { api, plural, useAct, useApp, useStream } from './api.ts';
import { StartDebug } from './debug.tsx';
import { edgeTypes, Key, KindIcon, nodeTypes, toEdges, toNodes, toParts, type E, type N } from './mapview.tsx';
import { Dialog, Field, Icon, Page } from './ui.tsx';

interface FullMap { id: number; name: string; about: string; graph: Graph; rules: string; drift: Drift | null; installedAt: number | null; updatedAt: number; skill: string; folder: string }
const KIND_LIST = Object.keys(NODES) as NodeKind[];
const LINK_GROUPS = ['Requests', 'Messages', 'Data'] as const;
const LINK_LIST = Object.keys(LINKS) as LinkKind[];

export function MapPage({ id }: { id: number | null }) {
  const { state } = useApp();
  const [adding, setAdding] = useState(false);
  const current = id ?? state.maps[0]?.id ?? null;
  if (!current) return <Page wide title="System map"><div className="empty wide-empty"><h2>Draw how your system fits together</h2><p>Draw services, queues, topics, databases and what passes between them, or let an agent draft the map from your repos. The map becomes a skill that your agents read before they change anything shared.</p><NewMap /></div></Page>;
  return (
    <ReactFlowProvider key={current}>
      <Editor id={current} onAdd={() => setAdding(true)} />
      {adding && <Dialog title="New map" onClose={() => setAdding(false)} wide><NewMap onDone={() => setAdding(false)} /></Dialog>}
    </ReactFlowProvider>
  );
}

function NewMap({ onDone }: { onDone?: () => void }) {
  const { act, busy } = useAct();
  const [name, setName] = useState('');
  const [template, setTemplate] = useState('');
  const choices: [string, string, string][] = [['', 'Empty', 'Draw it yourself, or scan your repos'], ...Object.entries(TEMPLATES).map(([k, t]) => [k, t.name, t.about] as [string, string, string])];
  const create = async () => {
    let made = 0;
    if (await act(async () => { made = (await api('POST', '/maps', { name, template })).id; }, 'Map added')) { onDone?.(); location.hash = `#/map/${made}`; }
  };
  return (
    <form className="new-map" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      <Field label="Name"><input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Webshop" /></Field>
      <fieldset><legend className="label">Start from</legend>
        <div className="choices">{choices.map(([k, n, about]) => <label key={k} className="choice"><input type="radio" name="template" checked={template === k} onChange={() => setTemplate(k)} /><span><strong>{n}</strong><small>{about}</small></span></label>)}</div>
      </fieldset>
      <div className="dialog-foot"><button className="primary" disabled={busy || !name.trim()}>Add map</button></div>
    </form>
  );
}

/** Copied parts, kept while you move between maps. */
let clipboard: { nodes: MapNode[]; links: MapLink[] } | null = null;
const MIME = 'application/x-factory-part';
const center = (p: MapNode) => ({ x: p.x + (p.w || SIZE.w) / 2, y: p.y + (p.h || SIZE.h) / 2 });

function Editor({ id, onAdd }: { id: number; onAdd: () => void }) {
  const { state, toast } = useApp();
  const { act, busy } = useAct();
  const flow = useReactFlow<N, E>();
  const [m, setM] = useState<FullMap | null>(null);
  const [nodes, setNodesNow] = useState<N[]>([]);
  const [links, setLinksNow] = useState<MapLink[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set()); // links
  const [flows, setFlowsNow] = useState<Flow[]>([]);
  const [lines, setLinesNow] = useState<Graph['lines']>('curve');
  const [kind, setKind] = useState<LinkKind | ''>('');
  const [boxing, setBoxing] = useState(false);
  const [shown, setShown] = useState<string | null>(null); // the flow you are looking at
  const [adding, setAdding] = useState(false); // clicks on links add steps to it
  const [panel, setPanel] = useState<'scan' | 'skill' | 'about' | 'debug' | null>(null);
  const [saving, setSaving] = useState<'saved' | 'saving' | 'failed'>('saved');
  const [steps, setSteps] = useState({ back: 0, on: 0 });
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const now = useRef({ nodes, links, flows, lines });
  const past = useRef<string[]>([]), next = useRef<string[]>([]), last = useRef('');
  const stored = useRef(''); // what the server has
  const canvas = useRef<HTMLDivElement>(null);
  const began = useRef<boolean | undefined>(undefined);
  const repoIds = useMemo(() => new Set(state.repos.map((r) => r.id)), [state.repos]);

  // The newest state is kept beside React's, because several changes can come in before the next render.
  const setNodes = (v: N[]) => { now.current.nodes = v; setNodesNow(v); };
  const setLinks = (v: MapLink[]) => { now.current.links = v; setLinksNow(v); };
  const setFlows = (v: Flow[]) => { now.current.flows = v; setFlowsNow(v); };
  const setLines = (v: Graph['lines']) => { now.current.lines = v; setLinesNow(v); };
  const graph = useCallback((): Graph => clean({ nodes: toParts(now.current.nodes), links: now.current.links, flows: now.current.flows, lines: now.current.lines }, repoIds), [repoIds]);
  const count = () => setSteps({ back: past.current.length, on: next.current.length });

  const save = useCallback(async (at: 'soon' | 'now' = 'soon') => {
    dirty.current = true;
    setSaving('saving');
    if (timer.current) clearTimeout(timer.current);
    const go = async () => {
      const sent = JSON.stringify(graph());
      if (sent !== last.current) { past.current = [...past.current.slice(-99), last.current]; next.current = []; last.current = sent; count(); }
      try {
        if (sent !== stored.current) { await api('PATCH', `/maps/${id}`, { graph: JSON.parse(sent) }); stored.current = sent; }
        if (sent === JSON.stringify(graph())) { dirty.current = false; setSaving('saved'); }
      } catch (e) { setSaving('failed'); toast((e as Error).message, true); }
    };
    if (at === 'now') await go(); else timer.current = setTimeout(go, 450);
  }, [id, toast, graph]);

  /** Shown under the name, unless it says the same. */
  const repoName = useCallback((rid: number | null, name: string) => { const r = state.repos.find((x) => x.id === rid)?.name; return r === name ? undefined : r; }, [state.repos]);
  const draw = useCallback((g: Graph) => {
    const sel = new Set(now.current.nodes.filter((n) => n.selected).map((n) => n.id));
    setNodes(toNodes(g, (p) => ({ onSize: () => void save(), repo: repoName(p.repoId, p.name) })).map((n) => ({ ...n, selected: sel.has(n.id) })));
    setLinks(g.links); setFlows(g.flows); setLines(g.lines);
  }, [save, repoName]);
  const fit = () => setTimeout(() => void flow.fitView({ padding: '10%', maxZoom: 1.1 }), 60);
  const load = useCallback((first = false) => api<FullMap>('GET', `/maps/${id}`).then((x) => {
    if (dirty.current) return;
    setM(x);
    const got = JSON.stringify(clean(x.graph, repoIds));
    stored.current = got;
    // What you see is left alone when it is the same, so nothing jumps while you type.
    if (got === JSON.stringify(graph()) && !first) return;
    if (last.current && last.current !== got) { past.current.push(last.current); next.current = []; count(); }
    last.current = got;
    draw(JSON.parse(got));
  }, (e) => toast(e.message, true)), [id, draw, graph, repoIds, toast]);
  useEffect(() => { void load(true); }, [id]); // eslint-disable-line
  useStream((t) => { if ((t === 'changed' || t === 'online') && !dirty.current) void load(); });
  // Leaving the screen must not lose the last half second of work.
  useEffect(() => () => { if (dirty.current) void api('PATCH', `/maps/${id}`, { graph: graph() }).catch(() => {}); }, [id]); // eslint-disable-line

  const travel = async (from: typeof past, to: typeof past) => {
    if (dirty.current) await save('now');
    const g = from.current.pop();
    if (!g) return;
    to.current.push(last.current);
    last.current = g;
    count();
    draw(JSON.parse(g));
    void save();
  };
  const undo = () => travel(past, next), redo = () => travel(next, past);

  // ── what is selected ──
  const parts = useMemo(() => toParts(nodes), [nodes]);
  const chosen = nodes.filter((n) => n.selected).map((n) => parts.find((p) => p.id === n.id)!);
  const part = chosen.length === 1 && !picked.size ? chosen[0] : null;
  const link = !chosen.length && picked.size === 1 ? links.find((l) => picked.has(l.id)) ?? null : null;
  const active = flows.find((f) => f.id === shown) ?? null;
  const nameOf = (x: string) => parts.find((p) => p.id === x)?.name ?? '';
  const only = (nodeIds: Iterable<string>, linkIds: Iterable<string> = []) => { const s = new Set(nodeIds); setNodes(now.current.nodes.map((n) => (!!n.selected === s.has(n.id) ? n : { ...n, selected: s.has(n.id) }))); setPicked(new Set(linkIds)); };
  const edges = useMemo(() => {
    const steps = active ? new Map<string, string>() : undefined;
    active?.steps.forEach((s, i) => steps!.set(s, steps!.has(s) ? `${steps!.get(s)}, ${i + 1}` : String(i + 1)));
    const real = new Map(nodes.map((n) => [n.id, n.measured]));
    return toEdges(links, parts, { selected: picked, lines, steps }, (p) => ({ w: real.get(p.id)?.width ?? (p.w || SIZE.w), h: real.get(p.id)?.height ?? (p.h || SIZE.h) }));
  }, [links, parts, nodes, picked, lines, active]);

  // ── changes from the canvas ──
  const onNodes: OnNodesChange<N> = (c) => {
    // Read the changes now: the library may reuse the set after this call.
    const moved = c.getByType('position').some((x) => !x.dragging) || c.getByType('remove').length > 0;
    const gone = new Set(c.getByType('remove').map((x) => x.id));
    setNodes(c.applyTo(now.current.nodes));
    if (gone.size) setLinks(now.current.links.filter((l) => !gone.has(l.from) && !gone.has(l.to)));
    if (moved) void save();
  };
  const onEdges: OnEdgesChange<E> = (c) => {
    const gone = new Set(c.getByType('remove').map((x) => x.id));
    const sel = c.getByType('select');
    if (sel.length) setPicked((s) => { const n = new Set(s); for (const x of sel) if (x.selected) n.add(x.id); else n.delete(x.id); return n; });
    if (gone.size) { dropLinks(gone); void save(); }
  };
  const dropLinks = (gone: Set<string>) => {
    setLinks(now.current.links.filter((l) => !gone.has(l.id)));
    setFlows(now.current.flows.map((f) => ({ ...f, steps: f.steps.filter((s) => !gone.has(s)) })));
    setPicked((s) => new Set([...s].filter((x) => !gone.has(x))));
  };
  const linkable = (a: string | null, b: string | null) => !!a && !!b && a !== b && ![a, b].some((x) => { const k = now.current.nodes.find((n) => n.id === x)?.data.part.kind; return !k || isDrawing(k); });
  const connect = (c: Connection) => {
    if (!linkable(c.source, c.target)) return;
    const k = (x: string) => now.current.nodes.find((n) => n.id === x)!.data.part.kind;
    const l = newLink({ from: c.source, to: c.target, kind: kind || likely(k(c.source), k(c.target)), fromSide: (c.sourceHandle as Side) ?? null, toSide: (c.targetHandle as Side) ?? null });
    setLinks([...now.current.links, l]);
    only([], [l.id]);
    void save();
  };
  const reconnect = (old: E, c: Connection) => {
    if (!linkable(c.source, c.target)) return;
    setLinks(now.current.links.map((l) => (l.id === old.id ? { ...l, from: c.source, to: c.target, fromSide: (c.sourceHandle as Side) ?? null, toSide: (c.targetHandle as Side) ?? null } : l)));
    void save();
  };
  /** After a move: a part belongs to the innermost boundary that its middle is in. */
  const settle = (moved: N[]) => {
    const all = toParts(now.current.nodes);
    const ids = new Set(moved.map((n) => n.id));
    const under = (p: MapNode): string | null => {
      const c = center(p);
      const inside = (x: string, of: string): boolean => { for (let n = all.find((a) => a.id === x); n; n = n.inside ? all.find((a) => a.id === n!.inside) : undefined) if (n.id === of) return true; return false; };
      return all.filter((b) => b.kind === 'boundary' && b.id !== p.id && !inside(b.id, p.id) && c.x > b.x && c.x < b.x + b.w && c.y > b.y && c.y < b.y + b.h).sort((a, b) => a.w * a.h - b.w * b.h)[0]?.id ?? null;
    };
    let changed = false;
    const out = all.map((p) => { if (!ids.has(p.id) || (p.inside && ids.has(p.inside))) return p; const u = under(p); if (u === p.inside) return p; changed = true; return { ...p, inside: u }; });
    if (changed) draw({ nodes: out, links: now.current.links, flows: now.current.flows, lines: now.current.lines });
    void save();
  };

  // ── tools ──
  const put = (made: MapNode[], more: MapLink[] = []) => {
    draw({ nodes: [...toParts(now.current.nodes), ...made], links: [...now.current.links, ...more], flows: now.current.flows, lines: now.current.lines });
    only(made.map((p) => p.id));
    void save();
  };
  const addPart = (k: NodeKind, at?: { x: number; y: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    const mid = at ?? flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    const p = newNode({ kind: k });
    p.x = mid.x - (p.w || SIZE.w) / 2; p.y = mid.y - (p.h || SIZE.h) / 2;
    if (!at) while (toParts(now.current.nodes).some((o) => Math.abs(o.x - p.x) < 24 && Math.abs(o.y - p.y) < 24)) { p.x += 33; p.y += 33; }
    put([p]);
    if (at) settle([{ id: p.id } as N]);
  };
  const upPart = (pid: string, p: Partial<MapNode>) => { setNodes(now.current.nodes.map((x) => (x.id === pid ? { ...x, data: { ...x.data, part: { ...x.data.part, ...p }, repo: repoName(p.repoId === undefined ? x.data.part.repoId : p.repoId, p.name ?? x.data.part.name) } } : x))); void save(); };
  const upLink = (lid: string, p: Partial<MapLink>) => { setLinks(now.current.links.map((x) => (x.id === lid ? { ...x, ...p } : x))); void save(); };
  const remove = () => {
    const gone = new Set(now.current.nodes.filter((n) => n.selected).map((n) => n.id));
    // What was in a deleted boundary stays, one level up.
    const all = toParts(now.current.nodes), at = new Map(all.map((p) => [p.id, p]));
    const home = (p: MapNode): string | null => { let x = p.inside; while (x && gone.has(x)) x = at.get(x)?.inside ?? null; return x; };
    const deadLinks = new Set(now.current.links.filter((l) => picked.has(l.id) || gone.has(l.from) || gone.has(l.to)).map((l) => l.id));
    dropLinks(deadLinks);
    if (gone.size) draw({ nodes: all.filter((p) => !gone.has(p.id)).map((p) => ({ ...p, inside: home(p) })), links: now.current.links, flows: now.current.flows, lines: now.current.lines });
    void save();
  };
  const copy = () => {
    const ids = new Set(chosen.map((p) => p.id));
    for (let grew = true; grew;) { grew = false; for (const p of parts) if (p.inside && ids.has(p.inside) && !ids.has(p.id)) { ids.add(p.id); grew = true; } }
    if (!ids.size) return false;
    clipboard = { nodes: parts.filter((p) => ids.has(p.id)), links: links.filter((l) => ids.has(l.from) && ids.has(l.to)) };
    return true;
  };
  const paste = () => {
    if (!clipboard) return;
    const id_ = new Map(clipboard.nodes.map((p) => [p.id, newId()]));
    const known = new Set(parts.map((p) => p.id));
    put(clipboard.nodes.map((p) => ({ ...p, id: id_.get(p.id)!, inside: p.inside ? id_.get(p.inside) ?? (known.has(p.inside) ? p.inside : null) : null, x: p.x + 33, y: p.y + 33, repoId: repoIds.has(p.repoId!) ? p.repoId : null })),
      clipboard.links.map((l) => ({ ...l, id: newId(), from: id_.get(l.from)!, to: id_.get(l.to)! })));
    clipboard = { ...clipboard, nodes: clipboard.nodes.map((p) => ({ ...p, x: p.x + 33, y: p.y + 33 })) };
  };
  const duplicate = () => { const keep = clipboard; if (copy()) paste(); clipboard = keep ?? clipboard; };
  const size = (p: MapNode) => { const n = nodes.find((x) => x.id === p.id); return { w: n?.measured?.width ?? (p.w || SIZE.w), h: n?.measured?.height ?? (p.h || SIZE.h) }; };
  const line = (how: 'left' | 'middle' | 'right' | 'top' | 'center' | 'bottom' | 'across' | 'down') => {
    const xs = chosen.map((p) => ({ p, ...size(p) }));
    const l = Math.min(...xs.map((x) => x.p.x)), r = Math.max(...xs.map((x) => x.p.x + x.w)), t = Math.min(...xs.map((x) => x.p.y)), b = Math.max(...xs.map((x) => x.p.y + x.h));
    const to = new Map<string, { x?: number; y?: number }>();
    if (how === 'across' || how === 'down') {
      const h = how === 'across', order = [...xs].sort((a, c) => (h ? a.p.x - c.p.x : a.p.y - c.p.y));
      const gap = ((h ? r - l : b - t) - order.reduce((s, x) => s + (h ? x.w : x.h), 0)) / (order.length - 1);
      let at = h ? l : t;
      for (const x of order) { to.set(x.p.id, h ? { x: at } : { y: at }); at += (h ? x.w : x.h) + gap; }
    } else for (const x of xs) to.set(x.p.id, { left: { x: l }, middle: { x: (l + r - x.w) / 2 }, right: { x: r - x.w }, top: { y: t }, center: { y: (t + b - x.h) / 2 }, bottom: { y: b - x.h } }[how]);
    const all = parts.map((p) => ({ ...p, ...to.get(p.id) }));
    // A boundary takes what is in it along.
    const moved = (p: MapNode): { dx: number; dy: number } => { let dx = 0, dy = 0; for (let h = p.inside; h; h = parts.find((x) => x.id === h)?.inside ?? null) { const a = parts.find((x) => x.id === h)!, c = to.get(h); if (c && !to.has(p.id)) { dx += (c.x ?? a.x) - a.x; dy += (c.y ?? a.y) - a.y; } } return { dx, dy }; };
    draw({ nodes: all.map((p) => { const d = moved(p); return { ...p, x: p.x + d.dx, y: p.y + d.dy }; }), links: now.current.links, flows: now.current.flows, lines: now.current.lines });
    void save();
  };
  const surround = () => {
    const xs = chosen.map((p) => ({ p, ...size(p) }));
    const l = Math.min(...xs.map((x) => x.p.x)) - 26, t = Math.min(...xs.map((x) => x.p.y)) - 44;
    const b = newNode({ kind: 'boundary', x: l, y: t, w: Math.max(...xs.map((x) => x.p.x + x.w)) - l + 26, h: Math.max(...xs.map((x) => x.p.y + x.h)) - t + 26 });
    const ids = new Set(chosen.map((p) => p.id));
    const homes = new Set(chosen.map((p) => p.inside));
    b.inside = homes.size === 1 ? [...homes][0] : null;
    draw({ nodes: [...parts.map((p) => (ids.has(p.id) && !(p.inside && ids.has(p.inside)) ? { ...p, inside: b.id } : p)), b], links: now.current.links, flows: now.current.flows, lines: now.current.lines });
    only([b.id]);
    void save();
  };
  const keys = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea, select')) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    const run = mod && k === 'z' ? (e.shiftKey ? redo : undo) : mod && k === 'y' ? redo : mod && k === 'c' ? copy : mod && k === 'v' ? paste : mod && k === 'x' ? () => { if (copy()) remove(); } : mod && k === 'd' ? duplicate : mod && k === 'a' ? () => only(nodes.map((n) => n.id)) : k === 'delete' || k === 'backspace' ? remove : k === 'escape' ? () => { only([]); setAdding(false); } : null;
    if (run) { e.preventDefault(); void run(); }
  };
  const picture = async () => {
    const { toPng } = await import('html-to-image');
    const xs = parts.map((p) => ({ x: p.x, y: p.y, ...size(p) }));
    const l = Math.min(...xs.map((x) => x.x)) - 40, t = Math.min(...xs.map((x) => x.y)) - 40, w = Math.max(...xs.map((x) => x.x + x.w)) - l + 40, h = Math.max(...xs.map((x) => x.y + x.h)) - t + 40;
    const el = canvas.current!.querySelector<HTMLElement>('.react-flow__viewport')!;
    only([]);
    await new Promise((r) => setTimeout(r, 80));
    const url = await toPng(el, { backgroundColor: getComputedStyle(canvas.current!).backgroundColor, width: w, height: h, pixelRatio: Math.min(2, 8000 / Math.max(w, h)), style: { width: `${w}px`, height: `${h}px`, transform: `translate(${-l}px, ${-t}px) scale(1)` } });
    const a = document.createElement('a');
    a.href = url;
    a.download = `${m!.name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'map'}.png`;
    a.click();
  };

  // Only a map that opens with parts is moved into view. The first part you drop must stay where you put it.
  if (m && began.current === undefined) began.current = m.graph.nodes.length > 0;
  if (!m) return <Page title="System map"><p className="muted">Loading…</p></Page>;
  const job = state.busyJobs.find((j) => j.kind === 'scan' && j.ref === String(id));
  const linked = m.graph.nodes.some((n) => n.repoId);

  return (
    <div className="map-page" onKeyDown={keys}>
      <header className="page-head">
        <h1>{state.maps.length > 1 ? <select className="title-select" aria-label="Map" value={id} onChange={(e) => (location.hash = `#/map/${e.target.value}`)}>{state.maps.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select> : m.name} <span className="muted save-state">{{ saved: '', saving: 'Saving…', failed: 'Not saved' }[saving]}</span></h1>
        <div className="actions">
          <button onClick={onAdd}>New map</button>
          <button onClick={() => setPanel('about')}>Map details</button>
          <button disabled={!!job || !state.repos.length} onClick={() => setPanel('scan')}>{job ? 'Scanning…' : 'Scan repos'}</button>
          <button disabled={!linked} title={linked ? undefined : 'Link a part to a repo first'} onClick={() => setPanel('debug')}>Debug</button>
          <button className="primary" disabled={!nodes.length} onClick={() => act(async () => { if (dirty.current) await save('now'); await load(); setPanel('skill'); })}>View skill</button>
        </div>
      </header>
      {m.drift && <DriftBar m={m} onDone={() => { dirty.current = false; void load(); }} />}
      <div className="map-tools" role="toolbar" aria-label="Drawing tools">
        <button className="icon-btn" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!steps.back} onClick={() => void undo()}><Icon name="undo" /></button>
        <button className="icon-btn" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!steps.on} onClick={() => void redo()}><Icon name="redo" /></button>
        <button className="icon-btn" title="Select several by dragging a box. Without this, hold Shift and drag." aria-label="Select with a box" aria-pressed={boxing} onClick={() => setBoxing(!boxing)}><Icon name="box" /></button>
        <label className="inline">New links <select value={kind} onChange={(e) => setKind(e.target.value as LinkKind)}><option value="">by what they connect</option><KindOptions /></select></label>
        <label className="inline">Lines <select value={lines} onChange={(e) => { setLines(e.target.value as Graph['lines']); void save(); }}><option value="curve">Curved</option><option value="step">Stepped</option><option value="straight">Straight</option></select></label>
        <button disabled={busy || nodes.length < 2} onClick={() => act(async () => { await save('now'); await api('POST', `/maps/${id}/arrange`, {}); dirty.current = false; await load(); fit(); })}>Tidy up</button>
        <span className="spring" />
        <button disabled={!nodes.length} onClick={() => navigator.clipboard.writeText(mermaid(graph())).then(() => toast('Copied as Mermaid'), () => toast('Could not copy.', true))}>Copy as Mermaid</button>
        <button disabled={!nodes.length || busy} onClick={() => act(picture)}>Download picture</button>
      </div>
      <div className="map-body">
        <div className="palette" aria-label="Parts to add">
          {GROUPS.map((g) => <div key={g} className="palette-group"><h3>{g}</h3>{KIND_LIST.filter((k) => NODES[k].group === g).map((k) => (
            <button key={k} draggable onDragStart={(e) => { e.dataTransfer.setData(MIME, k); e.dataTransfer.effectAllowed = 'copy'; }} onClick={() => addPart(k)}><KindIcon kind={k} />{NODES[k].name}</button>
          ))}</div>)}
        </div>
        <div className={`canvas${adding ? ' adding' : ''}`} ref={canvas} tabIndex={-1}
          onDragOver={(e: DragEvent) => { if (e.dataTransfer.types.includes(MIME)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
          onDrop={(e: DragEvent) => { const k = e.dataTransfer.getData(MIME) as NodeKind; if (k in NODES) { e.preventDefault(); addPart(k, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY })); } }}>
          <ReactFlow<N, E> nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodes} onEdgesChange={onEdges} onConnect={connect} onReconnect={reconnect} isValidConnection={(c) => linkable(c.source, c.target)}
            onNodeDragStop={(_e, _n, moved) => settle(moved)} onSelectionDragStop={(_e, moved) => settle(moved)}
            onEdgeClick={(_e, x) => { if (adding && active) { setFlows(now.current.flows.map((f) => (f.id === active.id ? { ...f, steps: [...f.steps, x.id] } : f))); void save(); } }}
            connectionMode={ConnectionMode.Loose} snapToGrid snapGrid={[11, 11]} selectionOnDrag={boxing} panOnDrag={boxing ? [1, 2] : true} selectionMode={SelectionMode.Partial}
            fitView={began.current} fitViewOptions={{ padding: '10%', maxZoom: 1.1 }} minZoom={0.1} deleteKeyCode={null} forceColorMode={state.settings.theme === 'system' ? undefined : state.settings.theme}>
            <Background gap={22} /><Controls showInteractive={false} />
            {nodes.length > 11 && <MiniMap pannable zoomable />}
          </ReactFlow>
          {!nodes.length && <div className="canvas-empty"><h2>Nothing drawn yet</h2><p>Drag parts in from the left, or scan your repos for a first draft.</p></div>}
          {!!links.length && <Key />}
          {adding && active && <div className="canvas-hint" role="status">Click the links in the order they happen. <button onClick={() => setAdding(false)}>Done</button></div>}
        </div>
        <aside className="inspector">
          {part && !adding ? <PartPanel key={part.id} part={part} up={(p) => upPart(part.id, p)} foot={<div className="actions"><button onClick={duplicate}>Duplicate</button><button className="danger-text" onClick={remove}>Delete</button></div>} />
            : link && !adding ? <LinkPanel key={link.id} link={link} nameOf={nameOf} up={(p) => upLink(link.id, p)} foot={<button className="danger-text" onClick={remove}>Delete link</button>} />
            : chosen.length + picked.size > 1 && !adding ? (
              <div className="stack">
                <h2>{chosen.length ? plural(chosen.length, 'part') : plural(picked.size, 'link')} selected</h2>
                {chosen.length > 1 && <>
                  <div className="align" role="group" aria-label="Line up">{([['left', 'Left edges'], ['middle', 'Middles, side to side'], ['right', 'Right edges'], ['top', 'Top edges'], ['center', 'Middles, up and down'], ['bottom', 'Bottom edges']] as const).map(([k, t]) => <button key={k} className="icon-btn" title={`Line up: ${t.toLowerCase()}`} aria-label={`Line up: ${t.toLowerCase()}`} onClick={() => line(k)}><Icon name={`align-${k}`} /></button>)}</div>
                  {chosen.length > 2 && <div className="actions"><button onClick={() => line('across')}>Space evenly across</button><button onClick={() => line('down')}>Space evenly down</button></div>}
                  <button onClick={surround}>Put a boundary around them</button>
                </>}
                <div className="actions">{chosen.length > 0 && <button onClick={duplicate}>Duplicate</button>}<button className="danger-text" onClick={remove}>Delete</button></div>
              </div>
            ) : (
              <div className="stack">
                <FlowPanel flows={flows} active={active} adding={adding} links={links} nameOf={nameOf} onShow={(x) => { setShown(x); setAdding(false); }} onAdding={setAdding}
                  onChange={(f) => { setFlows(f); void save(); }} />
                <details className="more" open={nodes.length < 3}><summary>How to draw</summary>
                  <ul className="tips"><li>Drag from a dot on one part to a dot on another to connect them.</li><li>Draw a link the way the request or message goes: from the caller, or from the sender to the queue and on to the consumer.</li><li>Drag the end of a link to connect it somewhere else.</li><li>Drag parts into a boundary to put them in it.</li><li>Hold Shift and drag to select several. Ctrl+C, Ctrl+V and Ctrl+D copy, paste and duplicate.</li></ul>
                </details>
              </div>
            )}
        </aside>
      </div>
      {panel === 'scan' && <Scan id={id} linked={m.graph.nodes.map((n) => n.repoId)} empty={!nodes.length} onClose={() => setPanel(null)} />}
      {panel === 'about' && <About m={m} onClose={() => { setPanel(null); void load(); }} />}
      {panel === 'skill' && <Skill m={m} onClose={() => { setPanel(null); void load(); }} />}
      {panel === 'debug' && <StartDebug mapId={id} startId={part?.id} onClose={() => setPanel(null)} />}
    </div>
  );
}

const KindOptions = () => <>{LINK_GROUPS.map((g) => <optgroup key={g} label={g}>{LINK_LIST.filter((k) => LINKS[k].group === g).map((k) => <option key={k} value={k}>{LINKS[k].verb}</option>)}</optgroup>)}</>;

function PartPanel({ part, up, foot }: { part: MapNode; up: (p: Partial<MapNode>) => void; foot: ReactNode }) {
  const { state } = useApp();
  const repo = state.repos.find((r) => r.id === part.repoId);
  if (part.kind === 'note') return <div className="stack"><h2>Note</h2><Field label="Title"><input value={part.name} onChange={(e) => up({ name: e.target.value })} /></Field><Field label="Text"><textarea rows={6} value={part.about} onChange={(e) => up({ about: e.target.value })} /></Field>{foot}</div>;
  return (
    <div className="stack">
      <h2>{NODES[part.kind].name}</h2>
      <Field label="Name"><input value={part.name} onChange={(e) => up({ name: e.target.value })} /></Field>
      {part.kind === 'boundary' ? <Field label="What it stands for" hint="Such as a team, a network or a cluster. Drag parts in or out of it."><textarea rows={3} value={part.about} onChange={(e) => up({ about: e.target.value })} /></Field> : <>
        <Field label="Kind"><select value={part.kind} onChange={(e) => up({ kind: e.target.value as NodeKind })}>{GROUPS.filter((g) => g !== 'Drawing').map((g) => <optgroup key={g} label={g}>{KIND_LIST.filter((k) => NODES[k].group === g).map((k) => <option key={k} value={k}>{NODES[k].name}</option>)}</optgroup>)}</select></Field>
        {part.kind !== 'person' && <Field label="Made with"><input value={part.tech} list={`tech-${part.kind}`} onChange={(e) => up({ tech: e.target.value })} placeholder={NODES[part.kind].tech[0]} /><datalist id={`tech-${part.kind}`}>{NODES[part.kind].tech.map((t) => <option key={t} value={t} />)}</datalist></Field>}
        {part.kind !== 'external' && part.kind !== 'person' && <Field label="Repo"><select value={part.repoId ?? ''} onChange={(e) => up({ repoId: Number(e.target.value) || null })}><option value="">Not linked</option>{state.repos.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>}
        {part.repoId && <Field label="Folder in the repo"><input className="mono" value={part.path} onChange={(e) => up({ path: e.target.value })} placeholder="services/orders" /></Field>}
        <Field label="What it does"><textarea rows={3} value={part.about} onChange={(e) => up({ about: e.target.value })} /></Field>
        {part.kind !== 'external' && part.kind !== 'person' && <Field label="Command to run it" hint={!part.run && isCode(part.kind) && repo?.runCmd ? `Empty means the repo's own: ${repo.runCmd}` : undefined}><input className="mono" value={part.run} onChange={(e) => up({ run: e.target.value })} placeholder={(isCode(part.kind) && repo?.runCmd) || (isCode(part.kind) ? 'npm run dev' : 'docker compose up')} /></Field>}
      </>}
      {foot}
    </div>
  );
}

function LinkPanel({ link: l, nameOf, up, foot }: { link: MapLink; nameOf: (id: string) => string; up: (p: Partial<MapLink>) => void; foot: ReactNode }) {
  const from = nameOf(l.from), to = nameOf(l.to);
  const dirs = [['one', 'arrow-one', `From ${from} to ${to}`], ['both', 'arrow-both', 'Both ways'], ['none', 'arrow-none', 'No direction']] as const;
  return (
    <div className="stack">
      <h2>{linkText({ ...l, what: '', protocol: '', where: '', async: LINKS[l.kind].async, dir: l.dir === 'none' ? 'none' : 'one' }, nameOf, '')}</h2>
      <Field label="Kind" hint={LINKS[l.kind].about || undefined}><select value={l.kind} onChange={(e) => { const kind = e.target.value as LinkKind; up({ kind, async: LINKS[kind].async }); }}><KindOptions /></select></Field>
      <div className="field"><span className="label">Direction</span>
        <div className="actions"><div className="segmented" role="group" aria-label="Direction">{dirs.map(([d, icon, t]) => <button key={d} title={t} aria-label={t} aria-pressed={l.dir === d} onClick={() => up({ dir: d })}><Icon name={icon} /></button>)}</div><button onClick={() => up(reversed(l))}>Turn around</button></div>
      </div>
      <div className="field"><span className="label">Timing</span>
        <div className="segmented wide" role="group" aria-label="Timing"><button aria-pressed={!l.async} onClick={() => up({ async: false })}>Waits for an answer</button><button aria-pressed={l.async} onClick={() => up({ async: true })}>Does not wait</button></div>
      </div>
      <Field label="What passes over it"><input value={l.what} onChange={(e) => up({ what: e.target.value })} placeholder={l.async ? 'order placed' : 'POST /orders'} /></Field>
      <Field label="Protocol"><input value={l.protocol} list="protocols" onChange={(e) => up({ protocol: e.target.value })} placeholder={l.async ? 'AMQP' : 'REST'} /><datalist id="protocols">{PROTOCOLS.map((p) => <option key={p} value={p} />)}</datalist></Field>
      <Field label="Where that is defined"><input className="mono" value={l.where} onChange={(e) => up({ where: e.target.value })} placeholder={l.async ? 'asyncapi.yaml' : 'openapi.yaml'} /></Field>
      <Field label={l.async ? 'Order, retries and failures' : 'Timeouts and failures'}><textarea rows={3} value={l.notes} onChange={(e) => up({ notes: e.target.value })} placeholder={l.async ? 'At least once, in order per customer. After 5 tries it goes to failed-jobs.' : 'Gives up after 2 seconds and tries once more.'} /></Field>
      {foot}
    </div>
  );
}

/** Named sequences of links, such as what happens when an order is placed. */
function FlowPanel({ flows, active, adding, links, nameOf, onShow, onAdding, onChange }: { flows: Flow[]; active: Flow | null; adding: boolean; links: MapLink[]; nameOf: (id: string) => string; onShow: (id: string | null) => void; onAdding: (on: boolean) => void; onChange: (f: Flow[]) => void }) {
  const up = (p: Partial<Flow>) => onChange(flows.map((f) => (f.id === active!.id ? { ...f, ...p } : f)));
  if (active) return (
    <section className="stack flow-panel">
      <div className="card-head"><h2>Flow</h2><button onClick={() => onShow(null)}>Close</button></div>
      <Field label="Name"><input value={active.name} onChange={(e) => up({ name: e.target.value })} /></Field>
      {!active.steps.length && !adding && <p className="hint">No steps yet.</p>}
      <ol className="flow-steps">{active.steps.map((s, i) => { const l = links.find((x) => x.id === s); return l && <li key={i}><span>{linkText({ ...l, protocol: '', where: '', async: LINKS[l.kind].async, dir: 'one' }, nameOf, '')}</span><button className="icon-btn" aria-label={`Remove step ${i + 1}`} onClick={() => up({ steps: active.steps.filter((_x, j) => j !== i) })}><Icon name="close" /></button></li>; })}</ol>
      <div className="actions">{adding ? <button className="primary" onClick={() => onAdding(false)}>Done</button> : <button className="primary" disabled={!links.length} onClick={() => onAdding(true)}>Add steps</button>}<button className="danger-text" onClick={() => { onChange(flows.filter((f) => f.id !== active.id)); onShow(null); }}>Delete flow</button></div>
    </section>
  );
  return (
    <section className="stack flow-panel">
      <h2>Flows</h2>
      <p className="hint">What happens step by step, for example when someone places an order. Agents get these in the skill.</p>
      {flows.length > 0 && <ul className="flow-list">{flows.map((f) => <li key={f.id}><button className="link" onClick={() => onShow(f.id)}>{f.name}</button><span className="muted">{plural(f.steps.length, 'step')}</span></li>)}</ul>}
      <button disabled={!links.length} onClick={() => { const f = { id: newId(), name: 'New flow', steps: [] }; onChange([...flows, f]); onShow(f.id); onAdding(true); }}>Add flow</button>
    </section>
  );
}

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
    ...d.addLinks.map((l) => ({ key: `al:${l.id}`, text: `Add link: ${name(l.from)} ${LINKS[l.kind].verb} ${name(l.to)}${l.what ? `, ${l.what}` : ''}`, on: true })),
    ...d.goneNodes.map((id) => ({ key: `gn:${id}`, text: `Remove ${name(id)}, no longer found`, on: false })),
    ...d.goneLinks.map((id) => { const l = m.graph.links.find((x) => x.id === id); return { key: `gl:${id}`, text: `Remove link: ${l ? `${name(l.from)} ${LINKS[l.kind].verb} ${name(l.to)}` : 'unknown'}, no longer found`, on: false }; }),
  ];
  const [on, setOn] = useState<Set<string>>(() => new Set(items.filter((i) => i.on).map((i) => i.key)));
  const apply = async (keep: Set<string>) => {
    const has = (k: string) => keep.has(k);
    const gone = new Set(d.goneNodes.filter((x) => has(`gn:${x}`)));
    const right = Math.max(0, ...m.graph.nodes.map((n) => n.x)) + 330;
    const nodes = [...m.graph.nodes.filter((n) => !gone.has(n.id)), ...d.addNodes.filter((n) => has(`an:${n.id}`)).map((n, i) => ({ ...n, x: right, y: i * 130 }))];
    const ids = new Set(nodes.map((n) => n.id));
    const links = [...m.graph.links.filter((l) => !has(`gl:${l.id}`)), ...d.addLinks.filter((l) => has(`al:${l.id}`))].filter((l) => ids.has(l.from) && ids.has(l.to));
    if (await act(async () => { if (keep.size) await api('PATCH', `/maps/${m.id}`, { graph: { ...m.graph, nodes, links } }); await api('PATCH', `/maps/${m.id}`, { drift: null }); }, keep.size ? 'Map updated' : 'Differences ignored')) { setOpen(false); onDone(); }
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
