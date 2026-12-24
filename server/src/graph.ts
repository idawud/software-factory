// The drawing itself: which parts and links exist, what they mean, and how they are laid out.
// Used by the server and by the screen, so nothing in here may depend on Node or on the browser.
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max = 20_000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max));

export type NodeKind = 'person' | 'ui' | 'mobile' | 'gateway' | 'service' | 'worker' | 'function' | 'job' | 'queue' | 'topic' | 'bus' | 'stream' | 'database' | 'cache' | 'storage' | 'search' | 'external' | 'boundary' | 'note';
export type LinkKind = 'calls' | 'uses' | 'triggers' | 'sends' | 'publishes' | 'delivers' | 'receives' | 'streams' | 'reads' | 'gets' | 'writes' | 'copies';
export type Side = 't' | 'r' | 'b' | 'l';
export interface MapNode {
  id: string; kind: NodeKind; name: string; repoId: number | null; path: string; about: string; run: string; /** Such as Kafka or PostgreSQL. */ tech: string;
  /** The boundary this part is drawn in. */ inside: string | null; x: number; y: number; /** Only boundaries and notes have a size of their own. */ w: number; h: number;
}
export interface MapLink {
  id: string; from: string; to: string; kind: LinkKind; what: string; where: string;
  dir: 'one' | 'both' | 'none'; /** True when the sender does not wait for an answer. */ async: boolean; protocol: string; /** Order, retries, what happens when it fails. */ notes: string;
  fromSide: Side | null; toSide: Side | null;
}
/** Links in the order in which they happen, for example when someone places an order. */
export interface Flow { id: string; name: string; steps: string[] }
export interface Graph { nodes: MapNode[]; links: MapLink[]; flows: Flow[]; lines: 'curve' | 'step' | 'straight' }

export const GROUPS = ['People and apps', 'Services', 'Messages', 'Data', 'Outside', 'Drawing'] as const;
export const NODES: Record<NodeKind, { name: string; word: string; group: (typeof GROUPS)[number]; tech: string[] }> = {
  person: { name: 'Person', word: 'person or role', group: 'People and apps', tech: [] },
  ui: { name: 'App or website', word: 'app or website', group: 'People and apps', tech: ['React', 'Angular', 'Vue', 'Next.js', 'Blazor'] },
  mobile: { name: 'Mobile app', word: 'mobile app', group: 'People and apps', tech: ['Flutter', 'React Native', 'Android', 'iOS'] },
  gateway: { name: 'API gateway', word: 'gateway or load balancer', group: 'Services', tech: ['NGINX', 'Kong', 'YARP', 'Envoy', 'AWS API Gateway', 'Azure API Management'] },
  service: { name: 'Service', word: 'service', group: 'Services', tech: ['Node.js', '.NET', 'Java', 'Go', 'Python', 'Rust'] },
  worker: { name: 'Worker', word: 'background worker', group: 'Services', tech: ['Node.js', '.NET', 'Java', 'Go', 'Python'] },
  function: { name: 'Function', word: 'serverless function', group: 'Services', tech: ['AWS Lambda', 'Azure Functions', 'Google Cloud Functions', 'Cloudflare Workers'] },
  job: { name: 'Scheduled job', word: 'job that runs on a schedule', group: 'Services', tech: ['cron', 'Hangfire', 'Quartz', 'Airflow'] },
  queue: { name: 'Queue', word: 'queue, where each message goes to one consumer', group: 'Messages', tech: ['RabbitMQ', 'Amazon SQS', 'Azure Service Bus', 'Redis'] },
  topic: { name: 'Topic', word: 'topic, where every subscriber gets each message', group: 'Messages', tech: ['Kafka', 'Amazon SNS', 'Google Pub/Sub', 'Azure Service Bus', 'NATS'] },
  bus: { name: 'Event bus', word: 'event bus', group: 'Messages', tech: ['Amazon EventBridge', 'Azure Event Grid', 'MassTransit', 'NServiceBus'] },
  stream: { name: 'Event stream', word: 'event stream that keeps its messages', group: 'Messages', tech: ['Kafka', 'Amazon Kinesis', 'Azure Event Hubs', 'Redpanda'] },
  database: { name: 'Database', word: 'database', group: 'Data', tech: ['PostgreSQL', 'SQL Server', 'MySQL', 'MongoDB', 'DynamoDB', 'SQLite'] },
  cache: { name: 'Cache', word: 'cache', group: 'Data', tech: ['Redis', 'Memcached'] },
  storage: { name: 'File storage', word: 'file storage', group: 'Data', tech: ['Amazon S3', 'Azure Blob Storage', 'Google Cloud Storage'] },
  search: { name: 'Search index', word: 'search index', group: 'Data', tech: ['Elasticsearch', 'OpenSearch', 'Meilisearch'] },
  external: { name: 'Outside service', word: 'outside service', group: 'Outside', tech: [] },
  boundary: { name: 'Boundary', word: 'boundary', group: 'Drawing', tech: [] },
  note: { name: 'Note', word: 'note', group: 'Drawing', tech: [] },
};
/** `gives`: which end decides what passes over the link, and so has to change first. */
export const LINKS: Record<LinkKind, { verb: string; async: boolean; gives: 'from' | 'to'; group: 'Requests' | 'Messages' | 'Data'; about: string }> = {
  calls: { verb: 'calls', async: false, gives: 'to', group: 'Requests', about: 'A request that gets an answer' },
  triggers: { verb: 'starts', async: true, gives: 'to', group: 'Requests', about: 'Sets something going, such as a schedule or a webhook' },
  uses: { verb: 'depends on', async: false, gives: 'to', group: 'Requests', about: 'Needs it in some other way' },
  sends: { verb: 'sends to', async: true, gives: 'from', group: 'Messages', about: 'A message or command' },
  publishes: { verb: 'publishes to', async: true, gives: 'from', group: 'Messages', about: 'An event for whoever wants it' },
  delivers: { verb: 'delivers to', async: true, gives: 'from', group: 'Messages', about: 'Messages on their way to a consumer' },
  receives: { verb: 'receives from', async: true, gives: 'to', group: 'Messages', about: 'The same, drawn from the consumer' },
  streams: { verb: 'streams to', async: true, gives: 'from', group: 'Messages', about: 'A steady flow, such as a WebSocket' },
  reads: { verb: 'reads and writes', async: false, gives: 'to', group: 'Data', about: '' },
  gets: { verb: 'reads from', async: false, gives: 'to', group: 'Data', about: '' },
  writes: { verb: 'writes to', async: false, gives: 'to', group: 'Data', about: '' },
  copies: { verb: 'copies data to', async: true, gives: 'from', group: 'Data', about: 'Replication, or an export' },
};
export const PROTOCOLS = ['HTTP', 'REST', 'GraphQL', 'gRPC', 'WebSocket', 'Server-sent events', 'Webhook', 'AMQP', 'Kafka', 'MQTT', 'NATS', 'SQS', 'SNS', 'SQL', 'SMTP', 'SFTP', 'TCP'];

const CHANNEL = new Set<NodeKind>(['queue', 'topic', 'bus', 'stream']);
const CODE = new Set<NodeKind>(['ui', 'mobile', 'gateway', 'service', 'worker', 'function', 'job']);
const STORE = new Set<NodeKind>(['database', 'cache', 'storage', 'search']);
export const isChannel = (k: NodeKind) => CHANNEL.has(k);
/** Parts that are made of code you can start. */
export const isCode = (k: NodeKind) => CODE.has(k);
export const isStore = (k: NodeKind) => STORE.has(k);
export const isDrawing = (k: NodeKind) => k === 'boundary' || k === 'note';

/** The link you most likely mean when you connect these two. */
export function likely(from: NodeKind, to: NodeKind): LinkKind {
  if (isStore(from) && isStore(to)) return 'copies';
  if (isChannel(from)) return 'delivers';
  if (to === 'topic' || to === 'bus') return 'publishes';
  if (to === 'stream') return 'streams';
  if (to === 'queue') return 'sends';
  if (isStore(to)) return to === 'cache' || to === 'database' ? 'reads' : 'writes';
  return from === 'job' ? 'triggers' : 'calls';
}
/** The same link seen from the other end. Receiving from a queue is the queue delivering. */
export function reversed(l: MapLink): MapLink {
  const kind = l.kind === 'receives' ? 'delivers' : l.kind === 'delivers' ? 'receives' : l.kind;
  return { ...l, kind, from: l.to, to: l.from, fromSide: l.toSide, toSide: l.fromSide };
}

export const newId = () => Math.random().toString(36).slice(2, 10);
export const SIZE = { w: 200, h: 88 };
export const newNode = (p: Partial<MapNode> & { kind: NodeKind }): MapNode => ({
  id: newId(), name: p.kind === 'note' ? 'Note' : `New ${NODES[p.kind].name.toLowerCase()}`, repoId: null, path: '', about: '', run: '', tech: '', inside: null, x: 0, y: 0,
  w: p.kind === 'boundary' ? 420 : p.kind === 'note' ? 200 : 0, h: p.kind === 'boundary' ? 260 : p.kind === 'note' ? 100 : 0, ...p,
});
export const newLink = (p: Partial<MapLink> & { from: string; to: string; kind: LinkKind }): MapLink => ({ id: newId(), what: '', where: '', dir: 'one', async: LINKS[p.kind].async, protocol: '', notes: '', fromSide: null, toSide: null, ...p });

/** Brings any input into shape: from the screen, from a scan, or from a map made with an earlier version. */
export function clean(g: any, repoIds: Set<number>): Graph {
  const num = (v: unknown) => Math.round(Number(v)) || 0;
  const side = (v: unknown): Side | null => (v === 't' || v === 'r' || v === 'b' || v === 'l' ? v : null);
  const seen = new Set<string>();
  const nodes: MapNode[] = list(g?.nodes).slice(0, 500).map((n) => {
    const kind = (n.kind in NODES ? n.kind : 'service') as NodeKind;
    let id = str(n.id, 60) || newId();
    if (seen.has(id)) id = newId();
    seen.add(id);
    const sized = isDrawing(kind);
    return {
      id, kind, name: str(n.name, 80) || (kind === 'note' ? 'Note' : 'Unnamed'), repoId: repoIds.has(n.repoId) && !sized ? n.repoId : null, path: str(n.path, 300), about: str(n.about, 2000), run: str(n.run, 500), tech: str(n.tech, 80),
      inside: str(n.inside, 60) || null, x: num(n.x), y: num(n.y), w: sized ? Math.min(6000, Math.max(120, num(n.w) || 200)) : 0, h: sized ? Math.min(6000, Math.max(60, num(n.h) || 100)) : 0,
    };
  });
  const at = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    // A part can only be inside a boundary, and a boundary cannot end up inside itself.
    const trail = new Set([n.id]);
    for (let p = n.inside; p; p = at.get(p)?.inside ?? null) if (trail.has(p) || at.get(p)?.kind !== 'boundary') { n.inside = null; break; } else trail.add(p);
  }
  const links: MapLink[] = list(g?.links).slice(0, 2000).filter((l) => at.has(l.from) && at.has(l.to) && l.from !== l.to && !isDrawing(at.get(l.from)!.kind) && !isDrawing(at.get(l.to)!.kind)).map((l) => {
    const kind = (l.kind in LINKS ? l.kind : 'calls') as LinkKind;
    return {
      id: str(l.id, 60) || newId(), from: l.from, to: l.to, kind, what: str(l.what, 200), where: str(l.where, 300), dir: l.dir === 'both' || l.dir === 'none' ? l.dir : 'one',
      async: typeof l.async === 'boolean' ? l.async : LINKS[kind].async, protocol: str(l.protocol, 60), notes: str(l.notes, 1000), fromSide: side(l.fromSide), toSide: side(l.toSide),
    };
  });
  const known = new Set(links.map((l) => l.id));
  const flows: Flow[] = list(g?.flows).slice(0, 50).map((f) => ({ id: str(f.id, 60) || newId(), name: str(f.name, 100) || 'Unnamed', steps: list(f.steps).filter((s) => known.has(s)).slice(0, 100) }));
  return { nodes, links, flows, lines: g?.lines === 'step' || g?.lines === 'straight' ? g.lines : 'curve' };
}

/** Who provides something and who uses it. For a message, whoever sends it decides what it looks like. */
export function provides(g: Graph): { provider: MapNode; user: MapNode; link: MapLink }[] {
  const at = new Map(g.nodes.map((n) => [n.id, n]));
  return g.links.flatMap((link) => {
    const from = at.get(link.from)!, to = at.get(link.to)!;
    const one = LINKS[link.kind].gives === 'from' ? { provider: from, user: to, link } : { provider: to, user: from, link };
    return link.dir === 'none' ? [] : link.dir === 'both' ? [one, { provider: one.user, user: one.provider, link }] : [one];
  });
}

/** Everyone a change reaches. A queue or topic only passes messages on, so whoever reads from it counts as the user. */
export function reached(g: Graph): { provider: MapNode; user: MapNode; link: MapLink; through: MapNode | null }[] {
  const all = provides(g);
  const readers = (c: MapNode, seen = new Set<string>()): MapNode[] => {
    if (seen.has(c.id)) return [];
    seen.add(c.id);
    return all.filter((p) => p.provider.id === c.id).flatMap((p) => (isChannel(p.user.kind) ? readers(p.user, seen) : [p.user]));
  };
  return all.flatMap((p): { provider: MapNode; user: MapNode; link: MapLink; through: MapNode | null }[] => {
    if (isChannel(p.provider.kind)) return [];
    if (!isChannel(p.user.kind)) return [{ ...p, through: null }];
    return [...new Set(readers(p.user))].filter((u) => u.id !== p.provider.id).map((user) => ({ provider: p.provider, user, link: p.link, through: p.user }));
  });
}

/** Order in which to change things: providers before the parts that use them. Parts of a loop share a step. */
export function changeOrder(g: Graph): MapNode[][] {
  const nodes = g.nodes.filter((n) => !isDrawing(n.kind));
  const needs = new Map(nodes.map((n) => [n.id, new Set<string>()]));
  for (const p of provides(g)) needs.get(p.user.id)!.add(p.provider.id);
  const steps: MapNode[][] = [];
  const done = new Set<string>();
  while (done.size < nodes.length) {
    let ready = nodes.filter((n) => !done.has(n.id) && [...needs.get(n.id)!].every((d) => done.has(d)));
    if (!ready.length) ready = nodes.filter((n) => !done.has(n.id));
    ready.forEach((n) => done.add(n.id));
    steps.push(ready);
  }
  return steps;
}

/** A link in words: "storefront calls orders-api: POST /orders (REST, defined in `openapi.yaml`)". */
export function linkText(l: MapLink, name: (id: string) => string, tick = '`'): string {
  const extra = [
    l.protocol, l.async === LINKS[l.kind].async ? '' : l.async ? 'does not wait for an answer' : 'waits for the answer', l.dir === 'both' ? 'in both directions' : '', l.where ? `defined in ${tick}${l.where}${tick}` : '',
  ].filter(Boolean).join(', ');
  return `${name(l.from)} ${l.dir === 'none' ? 'is connected to' : LINKS[l.kind].verb} ${name(l.to)}${l.what ? `: ${l.what}` : ''}${extra ? ` (${extra})` : ''}`;
}

/** Lays the map out from callers to providers: left to right, or top to bottom when that can be shown larger. */
export function arrange(g: Graph) {
  const across = plan(g, false), down = plan(g, true);
  // About the size of the canvas on a laptop or beside the panels on a larger screen.
  const fit = (p: { w: number; h: number }) => Math.min(1, 900 / Math.max(1, p.w), 700 / Math.max(1, p.h));
  const best = fit(down) > fit(across) * 1.15 ? down : across;
  best.apply();
  let x = 0;
  for (const n of g.nodes) if (n.kind === 'note') { n.inside = null; n.x = x; n.y = Math.round(best.h + 60); x += n.w + 24; }
  for (const l of g.links) { l.fromSide = null; l.toSide = null; }
}

/** One way to lay the map out. Each boundary is laid out inside itself first. */
function plan(g: Graph, down: boolean) {
  const GAP = down ? { along: 74, beside: 44 } : { along: 118, beside: 40 }, PAD = 26, HEAD = 44;
  const at = new Map(g.nodes.map((n) => [n.id, n]));
  type Size = { w: number; h: number };
  const along = (s: Size) => (down ? s.h : s.w), beside = (s: Size) => (down ? s.w : s.h);
  /** The ancestor of a part that lies directly in this level. */
  const lift = (id: string, level: string | null): string | null => { for (let n = at.get(id); n; n = n.inside ? at.get(n.inside) : undefined) if (n.inside === level) return n.id; return null; };
  const place = new Map<string, Size & { x: number; y: number }>();

  const layout = (level: string | null): Size => {
    const items = g.nodes.filter((n) => n.inside === level && n.kind !== 'note');
    const size = new Map(items.map((n) => [n.id, n.kind === 'boundary' ? layout(n.id) : { ...SIZE }]));
    const into = new Map(items.map((n) => [n.id, new Set<string>()]));
    for (const l of g.links) {
      // Messages move from the queue to whoever receives them, whichever way the link was drawn.
      const [a, b] = l.kind === 'receives' ? [l.to, l.from] : [l.from, l.to];
      const x = lift(a, level), y = lift(b, level);
      if (x && y && x !== y) into.get(y)?.add(x);
    }
    const depth = new Map<string, number>();
    const visit = (id: string, seen: Set<string>): number => {
      if (depth.has(id)) return depth.get(id)!;
      if (seen.has(id)) return -1;
      const d = Math.max(0, ...[...into.get(id)!].map((f) => visit(f, new Set([...seen, id])) + 1));
      depth.set(id, d);
      return d;
    };
    items.forEach((n) => visit(n.id, new Set()));
    // Parts called by the same caller belong side by side, so the nearest caller decides. Only what nothing follows,
    // such as a shared database, may move one step further.
    const near = new Map(items.filter((n) => !into.get(n.id)!.size).map((n) => [n.id, 0]));
    if (!near.size && items[0]) near.set(items[0].id, 0);
    for (let round = [...near.keys()], d = 1; round.length; d++) {
      const next = items.map((n) => n.id).filter((id) => !near.has(id) && [...into.get(id)!].some((f) => round.includes(f)));
      next.forEach((id) => near.set(id, d));
      round = next;
    }
    const ends = (id: string) => ![...into.values()].some((s) => s.has(id));
    const ranks: string[][] = [];
    for (const n of items) (ranks[Math.max(0, Math.min(depth.get(n.id)!, (near.get(n.id) ?? 0) + (ends(n.id) ? 1 : 0)))] ??= []).push(n.id);
    const used = ranks.filter(Boolean);
    // Next to whatever points at it, so that lines cross less.
    const spot = new Map<string, number>();
    used.forEach((r, i) => {
      const pull = (id: string) => { const f = [...into.get(id)!].filter((x) => spot.has(x)); return f.length ? f.reduce((s, x) => s + spot.get(x)!, 0) / f.length : 1e6; };
      if (i) r.sort((a, b) => pull(a) - pull(b));
      r.forEach((id, k) => spot.set(id, r.length === 1 ? 0.5 : k / (r.length - 1)));
    });
    const full = used.map((r) => r.reduce((s, id) => s + beside(size.get(id)!), 0) + GAP.beside * (r.length - 1));
    const most = Math.max(0, ...full);
    let a = 0;
    used.forEach((r, i) => {
      const deep = Math.max(...r.map((id) => along(size.get(id)!)));
      let b = (most - full[i]) / 2;
      for (const id of r) {
        const s = size.get(id)!, mid = a + (deep - along(s)) / 2;
        place.set(id, { ...s, x: down ? b : mid, y: down ? mid : b });
        b += beside(s) + GAP.beside;
      }
      a += deep + GAP.along;
    });
    const long = Math.max(0, a - GAP.along), w = down ? most : long, h = down ? long : most;
    return level === null ? { w, h } : { w: Math.max(260, w + 2 * PAD), h: Math.max(150, h + HEAD + PAD) };
  };
  const total = layout(null);

  const set = (level: string | null, dx: number, dy: number) => {
    for (const n of g.nodes) {
      const p = n.inside === level ? place.get(n.id) : undefined;
      if (!p) continue;
      n.x = Math.round(dx + p.x); n.y = Math.round(dy + p.y);
      if (n.kind === 'boundary') { n.w = Math.round(p.w); n.h = Math.round(p.h); set(n.id, n.x + PAD, n.y + HEAD); }
    }
  };
  return { ...total, apply: () => set(null, 0, 0) };
}

/** The map as text for GitHub, wikis and other places that draw Mermaid. */
export function mermaid(g: Graph): string {
  const key = new Map(g.nodes.map((n, i) => [n.id, `n${i + 1}`]));
  const esc = (s: string) => s.replace(/"/g, '#quot;').replace(/\s*\n\s*/g, '<br/>');
  const SHAPE: Partial<Record<NodeKind, [string, string]>> = { person: ['([', '])'], database: ['[(', ')]'], cache: ['[(', ')]'], storage: ['[(', ')]'], search: ['[(', ')]'], queue: ['[[', ']]'], topic: ['[[', ']]'], bus: ['[[', ']]'], stream: ['[[', ']]'], external: ['{{', '}}'], function: ['[/', '/]'] };
  const out = ['flowchart LR'];
  const draw = (level: string | null, pad: string) => {
    for (const n of g.nodes.filter((x) => x.inside === level)) {
      if (n.kind === 'boundary') { out.push(`${pad}subgraph ${key.get(n.id)}["${esc(n.name)}"]`); draw(n.id, pad + '  '); out.push(`${pad}end`); }
      else if (n.kind !== 'note') { const [a, b] = SHAPE[n.kind] ?? ['[', ']']; out.push(`${pad}${key.get(n.id)}${a}"${esc(n.name)}${n.tech ? `<br/>${esc(n.tech)}` : ''}"${b}`); }
    }
  };
  draw(null, '  ');
  for (const l of g.links) {
    const line = l.dir === 'none' ? (l.async ? '-.-' : '---') : `${l.dir === 'both' ? '<' : ''}${l.async ? '-.->' : '-->'}`;
    out.push(`  ${key.get(l.from)} ${line}|"${esc(l.what || LINKS[l.kind].verb)}"| ${key.get(l.to)}`);
  }
  return out.join('\n') + '\n';
}

// ── starting points for a new map ─────────────────────────────────────
type T = { name: string; about: string; nodes: [key: string, kind: NodeKind, name: string, about?: string, inside?: string][]; links: [from: string, to: string, kind: LinkKind, what?: string, more?: Partial<MapLink>][]; flow?: [string, number[]] };
export const TEMPLATES: Record<string, T> = {
  web: {
    name: 'Website with an API', about: 'A site, an API, a database and a cache',
    nodes: [['user', 'person', 'Customer'], ['site', 'ui', 'Website'], ['api', 'service', 'API'], ['db', 'database', 'Database'], ['cache', 'cache', 'Cache']],
    links: [['user', 'site', 'uses'], ['site', 'api', 'calls', '', { protocol: 'REST' }], ['api', 'db', 'reads'], ['api', 'cache', 'reads']],
  },
  micro: {
    name: 'Services behind a gateway', about: 'Each service has its own data, and events between them',
    nodes: [['site', 'ui', 'Website'], ['app', 'mobile', 'Mobile app'], ['gate', 'gateway', 'API gateway'], ['oB', 'boundary', 'Orders'], ['orders', 'service', 'Orders API', '', 'oB'], ['odb', 'database', 'Orders database', '', 'oB'], ['pB', 'boundary', 'Payments'], ['pay', 'service', 'Payments API', '', 'pB'], ['pdb', 'database', 'Payments database', '', 'pB'], ['bus', 'bus', 'Event bus']],
    links: [['site', 'gate', 'calls', '', { protocol: 'HTTP' }], ['app', 'gate', 'calls', '', { protocol: 'HTTP' }], ['gate', 'orders', 'calls'], ['gate', 'pay', 'calls'], ['orders', 'odb', 'reads'], ['pay', 'pdb', 'reads'], ['orders', 'bus', 'publishes', 'order placed'], ['bus', 'pay', 'delivers', 'order placed']],
  },
  events: {
    name: 'Publish and subscribe', about: 'One event, several subscribers that do not know each other',
    nodes: [['orders', 'service', 'Orders'], ['topic', 'topic', 'order-placed'], ['bill', 'worker', 'Billing'], ['mail', 'worker', 'Emails'], ['stock', 'worker', 'Stock']],
    links: [['orders', 'topic', 'publishes', 'order placed'], ['topic', 'bill', 'delivers', 'order placed'], ['topic', 'mail', 'delivers', 'order placed'], ['topic', 'stock', 'delivers', 'order placed']],
  },
  queue: {
    name: 'Work queue', about: 'Slow work done in the background, with a place for messages that keep failing',
    nodes: [['api', 'service', 'API'], ['q', 'queue', 'jobs'], ['worker', 'worker', 'Worker'], ['db', 'database', 'Database'], ['dead', 'queue', 'failed-jobs', 'Messages that failed too often']],
    links: [['api', 'q', 'sends', 'job'], ['q', 'worker', 'delivers', 'job', { notes: 'At least once, so the worker must cope with the same job twice.' }], ['worker', 'db', 'reads'], ['worker', 'dead', 'sends', 'failed job']],
  },
  reply: {
    name: 'Request and reply over queues', about: 'An answer that comes back later, on a queue of its own',
    nodes: [['ask', 'service', 'Requester'], ['req', 'queue', 'requests'], ['do', 'worker', 'Responder'], ['rep', 'queue', 'replies']],
    links: [['ask', 'req', 'sends', 'request', { notes: 'Carries an ID that the reply repeats.' }], ['req', 'do', 'delivers', 'request'], ['do', 'rep', 'sends', 'reply'], ['ask', 'rep', 'receives', 'reply']],
    flow: ['Ask and get an answer', [0, 1, 2, 3]],
  },
  stream: {
    name: 'Stream processing', about: 'A steady flow of events that is worked on as it arrives',
    nodes: [['src', 'service', 'Producer'], ['raw', 'stream', 'raw-events'], ['proc', 'worker', 'Processor'], ['out', 'stream', 'clean-events'], ['db', 'database', 'Reporting database'], ['ui', 'ui', 'Live dashboard']],
    links: [['src', 'raw', 'streams', 'events'], ['raw', 'proc', 'delivers', 'events'], ['proc', 'out', 'streams', 'clean events'], ['proc', 'db', 'writes', 'totals'], ['out', 'ui', 'streams', 'clean events', { protocol: 'WebSocket' }]],
  },
};
export function fromTemplate(key: string): Graph {
  const t = TEMPLATES[key];
  if (!t) return { nodes: [], links: [], flows: [], lines: 'curve' };
  const id = new Map(t.nodes.map((n) => [n[0], newId()]));
  const nodes = t.nodes.map(([k, kind, name, about = '', inside]) => newNode({ id: id.get(k)!, kind, name, about, inside: inside ? id.get(inside)! : null }));
  const links = t.links.map(([a, b, kind, what = '', more]) => newLink({ from: id.get(a)!, to: id.get(b)!, kind, what, ...more }));
  const g: Graph = { nodes, links, flows: t.flow ? [{ id: newId(), name: t.flow[0], steps: t.flow[1].map((i) => links[i].id) }] : [], lines: 'curve' };
  arrange(g);
  return g;
}
