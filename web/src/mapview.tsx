// How parts and links look, for the editor and for the small picture on an investigation.
import { Background, BaseEdge, ConnectionMode, getSmoothStepPath, Handle, MarkerType, NodeResizer, Position, ReactFlow, type Edge, type EdgeProps, type Node, type NodeProps } from '@xyflow/react';
import { useMemo, type ReactNode } from 'react';
import { isChannel, isStore, LINKS, NODES, SIZE, type Graph, type MapLink, type MapNode, type NodeKind, type Side } from '../../server/src/graph.ts';
import { useApp } from './api.ts';

export type N = Node<{ part: MapNode; repo?: string; mark?: 'culprit' | 'trail'; onSize?: () => void }, 'part' | 'boundary' | 'note'>;
interface Box { x: number; y: number; w: number; h: number }
/** `slot` tells links between the same two parts apart; `boxes` are what a label must not cover. */
export type E = Edge<{ link: MapLink; lines: Graph['lines']; slot: number; boxes: Box[] }, 'wire'>;

const K: Record<NodeKind, ReactNode> = {
  person: <><circle cx="8" cy="4.8" r="2.6" /><path d="M3 14c0-3 2.2-4.8 5-4.8s5 1.8 5 4.8" /></>,
  ui: <><rect x="1.5" y="2.5" width="13" height="11" rx="1.5" /><path d="M1.5 5.8h13M3.7 4.2h.01M5.7 4.2h.01" /></>,
  mobile: <><rect x="4.5" y="1.5" width="7" height="13" rx="1.5" /><path d="M7.2 12.3h1.6" /></>,
  gateway: <path d="M8 1.5v13M3 5h3.5L4.8 3.3M6.5 5 4.8 6.7M9.5 11H13l-1.7-1.7M13 11l-1.7 1.7" />,
  service: <path d="M8 1.5 13.8 4.8v6.4L8 14.5 2.2 11.2V4.8L8 1.5ZM2.4 4.9 8 8l5.6-3.1M8 8v6.3" />,
  worker: <><circle cx="8" cy="8" r="2.3" /><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6 5 5M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4" /></>,
  function: <path d="M4 2.5h1.6c.9 0 1.3.4 1.6 1.2l3.2 8.6c.3.8.7 1.2 1.6 1.2h.5M7.7 6 3.8 13.5" />,
  job: <><circle cx="8" cy="8.5" r="5.5" /><path d="M8 5.5v3l2 1.5M6.5 1.5h3" /></>,
  queue: <><rect x="1.5" y="5" width="13" height="6" rx="1" /><path d="M4.8 5v6M8 5v6M11.2 5v6" /></>,
  topic: <><circle cx="3.5" cy="8" r="1.7" /><path d="M5.2 8H8M8 3v10M8 3h2.5M8 8h2.5M8 13h2.5" /><circle cx="12" cy="3" r="1.3" /><circle cx="12" cy="8" r="1.3" /><circle cx="12" cy="13" r="1.3" /></>,
  bus: <path d="M1.5 8h13M4 8V3.5M8 8v4.5M12 8V3.5M2.8 3.5h2.4M6.8 12.5h2.4M10.8 3.5h2.4" />,
  stream: <path d="M1.5 5c2-2 4.3-2 6.5 0s4.5 2 6.5 0M1.5 8.5c2-2 4.3-2 6.5 0s4.5 2 6.5 0M1.5 12c2-2 4.3-2 6.5 0s4.5 2 6.5 0" />,
  database: <><ellipse cx="8" cy="3.8" rx="5" ry="2" /><path d="M3 3.8v8.4c0 1.1 2.2 2 5 2s5-.9 5-2V3.8M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" /></>,
  cache: <path d="M9 1.5 3.5 9H8l-1 5.5L12.5 7H8l1-5.5Z" />,
  storage: <path d="M2 4.5V13h12V5.5H8L6.5 3.5H2v1ZM2 8h12" />,
  search: <><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 4 4" /></>,
  external: <path d="M4.5 12.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.7-.6 3.3 3.3 0 0 1-.4 6.6h-7Z" />,
  boundary: <rect x="2" y="3" width="12" height="10" rx="1.5" strokeDasharray="2.5 2" />,
  note: <path d="M2.5 2.5h11V10L10 13.5H2.5v-11ZM13.5 10H10v3.5M5 6h6M5 8.5h3.5" />,
};
export const KindIcon = ({ kind }: { kind: NodeKind }) => <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">{K[kind]}</svg>;

/** One dot on each side. A link can start or end at any of them. */
const Dots = () => <><Handle type="source" id="t" position={Position.Top} /><Handle type="source" id="r" position={Position.Right} /><Handle type="source" id="b" position={Position.Bottom} /><Handle type="source" id="l" position={Position.Left} /></>;
const shape = (k: NodeKind) => (isStore(k) ? 'store' : isChannel(k) ? 'channel' : k === 'person' ? 'person' : k === 'external' ? 'external' : 'box');

function Part({ data, selected }: NodeProps<N>) {
  const p = data.part;
  const under = [p.tech, data.repo].filter(Boolean).join(', ');
  return (
    <div className={`part shape-${shape(p.kind)} kind-${p.kind}${selected ? ' on' : ''}${data.mark ? ` mark-${data.mark}` : ''}`}>
      <Dots />
      <span className="part-kind"><KindIcon kind={p.kind} />{NODES[p.kind].name}</span>
      <strong>{p.name}</strong>
      {under && <span className="muted">{under}</span>}
    </div>
  );
}
function Boundary({ data, selected }: NodeProps<N>) {
  return (
    <div className={`boundary${selected ? ' on' : ''}`}>
      {data.onSize && <NodeResizer isVisible={selected} minWidth={160} minHeight={90} onResizeEnd={data.onSize} />}
      <strong>{data.part.name}</strong>
    </div>
  );
}
function Note({ data, selected }: NodeProps<N>) {
  const p = data.part;
  return (
    <div className={`note-card${selected ? ' on' : ''}`}>
      {data.onSize && <NodeResizer isVisible={selected} minWidth={120} minHeight={60} onResizeEnd={data.onSize} />}
      {p.name !== 'Note' && <strong>{p.name}</strong>}
      <span>{p.about || (p.name === 'Note' ? 'Write something here' : '')}</span>
    </div>
  );
}
export const nodeTypes = { part: Part, boundary: Boundary, note: Note };

const OUT: Record<Position, [number, number]> = { [Position.Top]: [0, -1], [Position.Bottom]: [0, 1], [Position.Left]: [-1, 0], [Position.Right]: [1, 0] };
function route(p: EdgeProps<E>): string {
  const { sourcePosition: sp, targetPosition: tp } = p;
  // The library ends a line at the outer edge of the dot. The dots are hidden, so go on to the part itself.
  const IN = 5, sx = p.sourceX - OUT[sp][0] * IN, sy = p.sourceY - OUT[sp][1] * IN, tx = p.targetX - OUT[tp][0] * IN, ty = p.targetY - OUT[tp][1] * IN;
  const { lines, slot } = p.data!;
  const far = Math.hypot(tx - sx, ty - sy) || 1;
  // Sideways, so that a second link between the same parts gets a path of its own.
  const [nx, ny] = [(-(ty - sy) / far) * slot * 46, ((tx - sx) / far) * slot * 46];
  if (lines === 'step') return getSmoothStepPath({ sourceX: sx, sourceY: sy, sourcePosition: sp, targetX: tx, targetY: ty, targetPosition: tp, offset: 22, centerX: slot ? (sx + tx) / 2 + slot * 26 : undefined, centerY: slot ? (sy + ty) / 2 + slot * 26 : undefined })[0];
  if (lines === 'straight') return slot ? `M${sx},${sy} Q${(sx + tx) / 2 + nx},${(sy + ty) / 2 + ny} ${tx},${ty}` : `M${sx},${sy} L${tx},${ty}`;
  const reach = Math.min(150, Math.max(28, far * 0.42)), [ax, ay] = OUT[sp], [bx, by] = OUT[tp];
  return `M${sx},${sy} C${sx + ax * reach + nx},${sy + ay * reach + ny} ${tx + bx * reach + nx},${ty + by * reach + ny} ${tx},${ty}`;
}
/** The place on a line where its label covers the least, as near to the middle as possible. */
function spot(d: string, text: string, boxes: Box[], slot: number): { x: number; y: number } {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const long = path.getTotalLength(), w = text.length * 6.3 + 12, h = 20;
  let best = { x: 0, y: 0 }, least = Infinity;
  for (const t of [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82]) {
    const at = path.getPointAtLength(long * Math.min(0.9, Math.max(0.1, t + slot * 0.06)));
    const cover = boxes.reduce((s, b) => s + Math.max(0, Math.min(at.x + w / 2, b.x + b.w) - Math.max(at.x - w / 2, b.x)) * Math.max(0, Math.min(at.y + h / 2, b.y + b.h) - Math.max(at.y - h / 2, b.y)), 0);
    if (cover < least - 1) { least = cover; best = { x: at.x, y: at.y }; }
    if (!cover) break;
  }
  return best;
}
function Wire(p: EdgeProps<E>) {
  const d = route(p), text = String(p.label ?? ''), { boxes, slot } = p.data!;
  const at = useMemo(() => spot(d, text, boxes, slot), [d, text, boxes, slot]);
  return <BaseEdge id={p.id} path={d} markerStart={p.markerStart} markerEnd={p.markerEnd} label={text} labelX={at.x} labelY={at.y} labelBgPadding={[5, 2]} labelBgBorderRadius={3} interactionWidth={18} />;
}
export const edgeTypes = { wire: Wire };

const typeOf = (k: NodeKind): N['type'] => (k === 'boundary' ? 'boundary' : k === 'note' ? 'note' : 'part');
/** The drawing keeps places on the whole canvas; the library wants them relative to the boundary a part is in. */
export function toNodes(g: Graph, extra: (p: MapNode) => Partial<N['data']> = () => ({})): N[] {
  const at = new Map(g.nodes.map((n) => [n.id, n]));
  const level = (n: MapNode): number => (n.inside && at.has(n.inside) ? level(at.get(n.inside)!) + 1 : 0);
  // A boundary has to come before what is inside it.
  return [...g.nodes].sort((a, b) => level(a) - level(b)).map((p) => {
    const home = p.inside ? at.get(p.inside) : undefined;
    return {
      id: p.id, type: typeOf(p.kind), position: { x: p.x - (home?.x ?? 0), y: p.y - (home?.y ?? 0) }, ...(home ? { parentId: home.id } : {}),
      ...(p.w ? { width: p.w, height: p.h } : {}), zIndex: p.kind === 'boundary' ? -10 + level(p) : 0, data: { part: p, ...extra(p) },
    };
  });
}
/** And back again. */
export function toParts(nodes: N[]): MapNode[] {
  const at = new Map(nodes.map((n) => [n.id, n]));
  const place = (n: N): { x: number; y: number } => { const home = n.parentId ? at.get(n.parentId) : undefined, o = home ? place(home) : { x: 0, y: 0 }; return { x: n.position.x + o.x, y: n.position.y + o.y }; };
  return nodes.map((n) => ({ ...n.data.part, ...place(n), inside: n.parentId ?? null, ...(n.type === 'part' ? { w: 0, h: 0 } : { w: n.width ?? n.measured?.width ?? n.data.part.w, h: n.height ?? n.measured?.height ?? n.data.part.h }) }));
}

const box = (p: MapNode) => ({ w: p.w || SIZE.w, h: p.h || SIZE.h });
/** The sides that face each other, for links where you did not pick one. */
function facing(a: MapNode, b: MapNode): [Side, Side] {
  const A = box(a), B = box(b);
  const dx = b.x + B.w / 2 - (a.x + A.w / 2), dy = b.y + B.h / 2 - (a.y + A.h / 2);
  const gapX = Math.max(b.x - (a.x + A.w), a.x - (b.x + B.w)), gapY = Math.max(b.y - (a.y + A.h), a.y - (b.y + B.h));
  return gapX > gapY ? (dx > 0 ? ['r', 'l'] : ['l', 'r']) : dy > 0 ? ['b', 't'] : ['t', 'b'];
}

export interface Look { selected?: Set<string>; /** Number of each link in the flow that is shown. */ steps?: Map<string, string>; trail?: Set<string>; lines: Graph['lines'] }
export function toEdges(links: MapLink[], parts: MapNode[], look: Look, size: (p: MapNode) => { w: number; h: number } = box): E[] {
  const at = new Map(parts.map((p) => [p.id, p]));
  const boxes = parts.filter((p) => p.kind !== 'boundary').map((p) => ({ x: p.x, y: p.y, ...size(p) }));
  const pairs = new Map<string, number>();
  return links.filter((l) => at.has(l.from) && at.has(l.to)).map((l) => {
    const auto = facing(at.get(l.from)!, at.get(l.to)!);
    const from = l.fromSide ?? auto[0], to = l.toSide ?? auto[1];
    // Links that would lie on top of each other fan out: 0, 1, -1, 2, and so on. The sign follows the direction.
    const turned = l.from > l.to, pair = turned ? `${l.to}${to}|${l.from}${from}` : `${l.from}${from}|${l.to}${to}`;
    const nth = pairs.get(pair) ?? 0;
    pairs.set(pair, nth + 1);
    const slot = Math.ceil(nth / 2) * (nth % 2 ? 1 : -1) * (turned ? -1 : 1) || 0;
    const step = look.steps?.get(l.id), lit = look.trail?.has(l.id);
    const color = lit ? 'var(--bad)' : look.selected?.has(l.id) || step ? 'var(--accent)' : 'var(--mute)';
    // As in most notations: a full arrowhead waits for the answer, an open one with a dashed line does not.
    const marker = { type: l.async ? MarkerType.Arrow : MarkerType.ArrowClosed, width: 18, height: 18, color, strokeWidth: l.async ? 1.6 : 1 };
    const label = `${step ? `${step}. ` : ''}${l.what || LINKS[l.kind].verb}${l.protocol ? ` (${l.protocol})` : ''}`;
    return {
      id: l.id, source: l.from, target: l.to, sourceHandle: from, targetHandle: to, type: 'wire' as const, label, data: { link: l, lines: look.lines, slot, boxes },
      ...(l.dir !== 'none' ? { markerEnd: marker } : {}), ...(l.dir === 'both' ? { markerStart: { ...marker, orient: 'auto-start-reverse' } } : {}),
      selected: look.selected?.has(l.id) ?? false, className: `${l.async ? 'link-async' : 'link-sync'}${lit ? ' link-lit' : ''}${step ? ' link-step' : look.steps ? ' link-dim' : ''}`,
    };
  });
}

/** What the two kinds of line mean. */
export const Key = () => (
  <div className="map-key">
    <span><svg viewBox="0 0 40 10" aria-hidden="true"><path d="M1 5h30" /><path className="full" d="m30 1 8 4-8 4z" /></svg>waits for an answer</span>
    <span><svg viewBox="0 0 40 10" aria-hidden="true"><path d="M1 5h35" strokeDasharray="5 3.5" /><path d="m31 1 6 4-6 4" /></svg>does not wait</span>
  </div>
);

/** A picture of the map that marks where a problem comes from. */
export function MapPicture({ graph, culprit, trail }: { graph: Graph; culprit: string | null; trail: string[] }) {
  const { state } = useApp();
  const on = new Set(trail);
  const lit = new Set(graph.links.filter((l) => trail.some((a, i) => { const b = trail[i + 1]; return b && ((l.from === a && l.to === b) || (l.from === b && l.to === a)); })).map((l) => l.id));
  const nodes = toNodes(graph, (p) => ({ repo: state.repos.find((r) => r.id === p.repoId && r.name !== p.name)?.name, mark: p.id === culprit ? 'culprit' : on.has(p.id) ? 'trail' : undefined }));
  const edges = toEdges(graph.links, graph.nodes, { lines: graph.lines, trail: lit });
  const xs = graph.nodes.map((n) => ({ l: n.x, r: n.x + (n.w || SIZE.w), t: n.y, b: n.y + (n.h || SIZE.h) }));
  const wide = Math.max(...xs.map((x) => x.r)) - Math.min(...xs.map((x) => x.l)), tall = Math.max(...xs.map((x) => x.b)) - Math.min(...xs.map((x) => x.t));
  return (
    <div className="canvas map-picture" style={{ height: Math.round(Math.min(380, Math.max(150, 700 * (tall / wide) * 1.1 + 40))) }}>
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} connectionMode={ConnectionMode.Loose} nodesDraggable={false} nodesConnectable={false} edgesReconnectable={false} elementsSelectable={false} nodesFocusable={false} edgesFocusable={false} zoomOnScroll={false} preventScrolling={false} fitView fitViewOptions={{ padding: '4%', maxZoom: 1 }} minZoom={0.1} deleteKeyCode={null}
        forceColorMode={state.settings.theme === 'system' ? undefined : state.settings.theme}>
        <Background gap={22} />
      </ReactFlow>
    </div>
  );
}
