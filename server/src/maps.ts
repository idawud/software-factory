// The system map: services, what they call, and the skill that is written from it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { changed } from './bus.ts';
import { all, get, run } from './db.ts';
import { list, str } from './json.ts';
import { audit, now, repo, repos, UserError } from './store.ts';

export type NodeKind = 'service' | 'ui' | 'database' | 'queue' | 'external';
export type LinkKind = 'calls' | 'sends' | 'reads' | 'receives';
export interface MapNode { id: string; kind: NodeKind; name: string; repoId: number | null; path: string; about: string; run: string; x: number; y: number }
export interface MapLink { id: string; from: string; to: string; kind: LinkKind; what: string; where: string }
export interface Graph { nodes: MapNode[]; links: MapLink[] }
export interface Drift { at: number; addNodes: MapNode[]; addLinks: MapLink[]; goneNodes: string[]; goneLinks: string[] }
export interface SystemMap { id: number; name: string; about: string; graph: Graph; rules: string; drift: Drift | null; installedAt: number | null; updatedAt: number }

const toMap = (r: any): SystemMap => ({ id: r.id, name: r.name, about: r.about, graph: JSON.parse(r.graph), rules: r.rules, drift: r.drift ? JSON.parse(r.drift) : null, installedAt: r.installed_at, updatedAt: r.updated_at });
export const maps = () => all('SELECT * FROM maps ORDER BY id').map(toMap);
export const map = (id: number): SystemMap => { const r = get('SELECT * FROM maps WHERE id = ?', id); if (!r) throw new UserError('That map does not exist any more.'); return toMap(r); };

const NODE = new Set(['service', 'ui', 'database', 'queue', 'external']);
const LINK = new Set(['calls', 'sends', 'reads', 'receives']);
const uid = () => Math.random().toString(36).slice(2, 10);

function clean(g: any): Graph {
  const known = new Set(repos().map((r) => r.id));
  const nodes = list(g?.nodes).slice(0, 300).map((n) => ({
    id: str(n.id, 60) || uid(), kind: (NODE.has(n.kind) ? n.kind : 'service') as NodeKind, name: str(n.name, 80) || 'Unnamed', repoId: known.has(n.repoId) ? n.repoId : null,
    path: str(n.path, 300), about: str(n.about, 1000), run: str(n.run, 500), x: Math.round(Number(n.x)) || 0, y: Math.round(Number(n.y)) || 0,
  }));
  const ids = new Set(nodes.map((n) => n.id));
  const links = list(g?.links).slice(0, 1000).filter((l) => ids.has(l.from) && ids.has(l.to) && l.from !== l.to)
    .map((l) => ({ id: str(l.id, 60) || uid(), from: l.from, to: l.to, kind: (LINK.has(l.kind) ? l.kind : 'calls') as LinkKind, what: str(l.what, 200), where: str(l.where, 300) }));
  return { nodes, links };
}

export function saveMap(id: number | null, p: { name?: string; about?: string; graph?: any; rules?: string; drift?: Drift | null }): number {
  if (id === null) {
    if (!p.name?.trim()) throw new UserError('Give the map a name.');
    id = run('INSERT INTO maps (name, about, graph, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', p.name.trim(), p.about ?? '', JSON.stringify(clean(p.graph)), now(), now()).id;
  } else {
    const m = map(id);
    if (p.name !== undefined && !p.name.trim()) throw new UserError('Give the map a name.');
    run('UPDATE maps SET name = ?, about = ?, graph = ?, rules = ?, drift = ?, updated_at = ? WHERE id = ?', p.name?.trim() ?? m.name, p.about ?? m.about,
      JSON.stringify(p.graph ? clean(p.graph) : m.graph), p.rules ?? m.rules, p.drift === undefined ? (m.drift ? JSON.stringify(m.drift) : null) : p.drift ? JSON.stringify(p.drift) : null, p.drift === undefined ? now() : m.updatedAt, id);
  }
  changed();
  return id;
}
export const deleteMap = (id: number) => { run('DELETE FROM maps WHERE id = ?', id); changed(); };

export const mapsFor = (repoId: number) => maps().filter((m) => m.graph.nodes.some((n) => n.repoId === repoId));

/** Who provides and who uses: a caller uses what it calls, a consumer uses what is sent to its queue. */
function provides(g: Graph): { provider: MapNode; user: MapNode; link: MapLink }[] {
  const at = new Map(g.nodes.map((n) => [n.id, n]));
  const out: { provider: MapNode; user: MapNode; link: MapLink }[] = [];
  for (const l of g.links) {
    const from = at.get(l.from)!, to = at.get(l.to)!;
    // The sender decides what a message looks like, so for "sends" the sender is the provider.
    out.push(l.kind === 'sends' ? { provider: from, user: to, link: l } : { provider: to, user: from, link: l });
  }
  return out;
}

/** Order in which to change things: providers before the parts that use them. Parts of a loop share a step. */
export function changeOrder(g: Graph): MapNode[][] {
  const needs = new Map(g.nodes.map((n) => [n.id, new Set<string>()]));
  for (const p of provides(g)) needs.get(p.user.id)!.add(p.provider.id);
  const steps: MapNode[][] = [];
  const done = new Set<string>();
  while (done.size < g.nodes.length) {
    let ready = g.nodes.filter((n) => !done.has(n.id) && [...needs.get(n.id)!].every((d) => done.has(d)));
    if (!ready.length) ready = g.nodes.filter((n) => !done.has(n.id));
    ready.forEach((n) => done.add(n.id));
    steps.push(ready);
  }
  return steps;
}

const VERB: Record<LinkKind, string> = { calls: 'calls', sends: 'sends to', reads: 'reads and writes', receives: 'receives from' };
const KIND: Record<NodeKind, string> = { service: 'service', ui: 'app or website', database: 'database', queue: 'queue or topic', external: 'outside service' };

/** One line for each direct neighbour of a repo, for prompts. */
export function neighbours(repoId: number): string[] {
  const out = new Set<string>();
  for (const m of mapsFor(repoId)) {
    const at = new Map(m.graph.nodes.map((n) => [n.id, n]));
    const mine = new Set(m.graph.nodes.filter((n) => n.repoId === repoId).map((n) => n.id));
    for (const l of m.graph.links) if (mine.has(l.from) !== mine.has(l.to)) out.add(`- ${at.get(l.from)!.name} ${VERB[l.kind]} ${at.get(l.to)!.name}${l.what ? `: ${l.what}` : ''}${l.where ? ` (defined in ${l.where})` : ''}`);
  }
  return [...out];
}

export const skillFolder = (m: { name: string }) => `system-${m.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'map'}`;

export function skill(m: SystemMap): string {
  const g = m.graph;
  const at = new Map(g.nodes.map((n) => [n.id, n]));
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
  const where = (n: MapNode) => { const r = n.repoId ? repo(n.repoId) : null; return r ? `${r.name}${n.path ? `, ${n.path}` : ''}` : ''; };
  const names = g.nodes.filter((n) => n.kind === 'service' || n.kind === 'ui').map((n) => n.name);
  const shown = names.slice(0, 12).join(', ') + (names.length > 12 ? ' and others' : '');
  const steps = changeOrder(g).map((s) => s.filter((n) => n.kind !== 'external')).filter((s) => s.length);
  const runs = g.nodes.filter((n) => n.run);
  const use = provides(g).filter((p) => p.provider.kind !== 'database' && p.link.what);
  const desc = `How the parts of ${m.name} fit together: ${shown || 'no services yet'}. Use before changing an API, event, shared table or anything else that another part relies on, and when planning work across these repos.`;
  return [
    `---\nname: ${skillFolder(m)}\ndescription: ${JSON.stringify(desc.slice(0, 1000))}\n---`,
    `# ${m.name}`, m.about,
    `## Parts\n\n| Name | Kind | Repo | What it does |\n|---|---|---|---|\n${g.nodes.map((n) => `| ${cell(n.name)} | ${KIND[n.kind]} | ${cell(where(n))} | ${cell(n.about)} |`).join('\n')}`,
    g.links.length ? `## Who talks to whom\n\n${g.links.map((l) => `- ${at.get(l.from)!.name} ${VERB[l.kind]} ${at.get(l.to)!.name}${l.what ? `: ${l.what}` : ''}${l.where ? ` (defined in \`${l.where}\`)` : ''}`).join('\n')}` : '',
    use.length ? `## Shared contracts\n\nChanging one of these affects the parts listed after it.\n\n${use.map((p) => `- ${p.link.what}, provided by ${p.provider.name}, used by ${p.user.name}`).join('\n')}` : '',
    steps.length > 1 ? `## Order for a change that crosses parts\n\nProviders come first, so nothing calls something that does not exist yet. Keep the old form working until every user has moved.\n\n${steps.map((s, i) => `${i + 1}. ${s.map((n) => n.name).join(', ')}`).join('\n')}` : '',
    runs.length ? `## Running it locally\n\n${runs.map((n) => `- ${n.name}: \`${n.run.replace(/`/g, "'")}\``).join('\n')}` : '',
    m.rules.trim() ? `## Rules\n\n${m.rules.trim()}` : '',
  ].filter((x) => x?.trim()).join('\n\n') + '\n';
}

/** Makes the skill available to your agents outside the factory too. */
export function installSkill(id: number): string[] {
  const m = map(id);
  const home = process.env.FACTORY_SKILLS_HOME || homedir();
  const out: string[] = [];
  for (const base of ['.claude', '.agents']) {
    const dir = join(home, base, 'skills', skillFolder(m));
    const file = join(dir, 'SKILL.md');
    const text = skill(m) + `\n<!-- Written by Software Factory from the system map "${m.name}". Change the map, not this file. -->\n`;
    if (existsSync(file) && !readFileSync(file, 'utf8').includes('Written by Software Factory')) throw new UserError(`${file} already exists and was not made by the factory, so it was left alone. Rename the map to use another folder.`);
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, text);
    out.push(file);
  }
  run('UPDATE maps SET installed_at = ? WHERE id = ?', now(), id);
  audit('You', 'Installed a skill', out.join(', '));
  changed();
  return out;
}

const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, '') === b.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Turns the mapper's reply into a drawing, laid out in columns from callers on the left to providers on the right. */
export function fromScan(j: any): Graph {
  const rs = repos();
  const nodes: MapNode[] = [];
  for (const n of list(j?.nodes)) {
    const name = str(n.name, 80);
    if (!name || nodes.some((x) => same(x.name, name))) continue;
    nodes.push({ id: uid(), name, kind: NODE.has(n.kind) ? n.kind : 'service', repoId: rs.find((r) => same(r.name, str(n.repo)))?.id ?? null, path: str(n.path, 300), about: str(n.about, 1000), run: str(n.run, 500), x: 0, y: 0 });
  }
  const links: MapLink[] = [];
  for (const l of list(j?.links)) {
    const from = nodes.find((n) => same(n.name, str(l.from))), to = nodes.find((n) => same(n.name, str(l.to)));
    if (from && to && from !== to) links.push({ id: uid(), from: from.id, to: to.id, kind: LINK.has(l.kind) ? l.kind : 'calls', what: str(l.what, 200), where: str(l.where, 300) });
  }
  const g = clean({ nodes, links });
  arrange(g);
  return g;
}

export function arrange(g: Graph) {
  const depth = new Map<string, number>();
  const into = (id: string) => g.links.filter((l) => l.to === id).map((l) => l.from);
  const visit = (id: string, seen: Set<string>): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const d = Math.max(0, ...into(id).map((f) => visit(f, seen) + 1));
    depth.set(id, d);
    return d;
  };
  const row: number[] = [];
  for (const n of g.nodes) { const d = visit(n.id, new Set()); n.x = d * 330; n.y = (row[d] = (row[d] ?? -1) + 1) * 130; }
}

/** What a new scan found that the map does not show, and the other way round. */
export function compare(now_: Graph, found: Graph): Drift {
  const twin = (n: MapNode, g: Graph) => g.nodes.find((x) => same(x.name, n.name));
  const key = (l: MapLink, g: Graph) => { const at = new Map(g.nodes.map((n) => [n.id, n.name.toLowerCase().replace(/[^a-z0-9]/g, '')])); return `${at.get(l.from)}>${at.get(l.to)}`; };
  const have = new Set(now_.links.map((l) => key(l, now_)));
  const seen = new Set(found.links.map((l) => key(l, found)));
  const addNodes = found.nodes.filter((n) => !twin(n, now_));
  const idIn = (id: string) => { const n = found.nodes.find((x) => x.id === id)!; return twin(n, now_)?.id ?? n.id; };
  return {
    at: now(), addNodes,
    addLinks: found.links.filter((l) => !have.has(key(l, found))).map((l) => ({ ...l, from: idIn(l.from), to: idIn(l.to) })),
    // Things you added by hand that have no repo, such as an outside service, are not reported as gone.
    goneNodes: now_.nodes.filter((n) => n.repoId && !twin(n, found)).map((n) => n.id),
    goneLinks: now_.links.filter((l) => !seen.has(key(l, now_))).map((l) => l.id),
  };
}

/** Repos that rely on a repo, for warning you about the reach of a change. */
export function usersOf(repoId: number): string[] {
  const out = new Set<string>();
  for (const m of mapsFor(repoId)) for (const p of provides(m.graph)) if (p.provider.repoId === repoId && p.user.repoId !== repoId && (p.user.kind === 'service' || p.user.kind === 'ui')) out.add(p.user.name);
  return [...out];
}
