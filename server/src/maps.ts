// The system map: services, what they call, and the skill that is written from it.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { changed } from './bus.ts';
import { all, get, run } from './db.ts';
import { arrange, changeOrder, clean as tidy, fromTemplate, isChannel, isCode, isDrawing, LINKS, linkText, newId, newLink, newNode, NODES, provides, reached, type Graph, type LinkKind, type MapLink, type MapNode, type NodeKind } from './graph.ts';
import { list, str } from './json.ts';
import { audit, now, repo, repos, UserError } from './store.ts';

export type { Graph, LinkKind, MapLink, MapNode, NodeKind } from './graph.ts';
export interface Drift { at: number; addNodes: MapNode[]; addLinks: MapLink[]; goneNodes: string[]; goneLinks: string[] }
export interface SystemMap { id: number; name: string; about: string; graph: Graph; rules: string; drift: Drift | null; installedAt: number | null; updatedAt: number }

const toMap = (r: any): SystemMap => ({ id: r.id, name: r.name, about: r.about, graph: clean(JSON.parse(r.graph)), rules: r.rules, drift: r.drift ? JSON.parse(r.drift) : null, installedAt: r.installed_at, updatedAt: r.updated_at });
export const maps = () => all('SELECT * FROM maps ORDER BY id').map(toMap);
export const map = (id: number): SystemMap => { const r = get('SELECT * FROM maps WHERE id = ?', id); if (!r) throw new UserError('That map does not exist any more.'); return toMap(r); };

/** Maps from earlier versions are brought up to date whenever they are read or saved. */
const clean = (g: any): Graph => tidy(g, new Set(repos().map((r) => r.id)));

export function saveMap(id: number | null, p: { name?: string; about?: string; graph?: any; rules?: string; drift?: Drift | null; template?: string }): number {
  if (id === null) {
    if (!p.name?.trim()) throw new UserError('Give the map a name.');
    id = run('INSERT INTO maps (name, about, graph, created_at, updated_at) VALUES (?, ?, ?, ?, ?)', p.name.trim(), p.about ?? '', JSON.stringify(clean(p.template ? fromTemplate(p.template) : p.graph)), now(), now()).id;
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

/** One line for each direct neighbour of a repo, for prompts. */
export function neighbours(repoId: number): string[] {
  const out = new Set<string>();
  for (const m of mapsFor(repoId)) {
    const at = new Map(m.graph.nodes.map((n) => [n.id, n]));
    const mine = new Set(m.graph.nodes.filter((n) => n.repoId === repoId).map((n) => n.id));
    for (const l of m.graph.links) if (mine.has(l.from) !== mine.has(l.to)) out.add(`- ${linkText(l, (id) => at.get(id)!.name, '')}`);
  }
  return [...out];
}

export const skillFolder = (m: { name: string }) => `system-${m.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'map'}`;

export function skill(m: SystemMap): string {
  const g = m.graph;
  const at = new Map(g.nodes.map((n) => [n.id, n]));
  const name = (id: string) => at.get(id)!.name;
  const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
  const line = (s: string) => s.trim().replace(/\s*\n\s*/g, ' ');
  const where = (n: MapNode) => { const r = n.repoId ? repo(n.repoId) : null; return r ? `${r.name}${n.path ? `, ${n.path}` : ''}` : ''; };
  const parts = g.nodes.filter((n) => !isDrawing(n.kind));
  const names = parts.filter((n) => isCode(n.kind)).map((n) => n.name);
  const shown = names.slice(0, 12).join(', ') + (names.length > 12 ? ' and others' : '');
  const steps = changeOrder(g).map((s) => s.filter((n) => n.kind !== 'external' && n.kind !== 'person')).filter((s) => s.length);
  // A part without its own command is started the way its repo is.
  const start = (n: MapNode) => n.run || (isCode(n.kind) ? repo(n.repoId ?? 0)?.runCmd ?? '' : '');
  const runs = parts.filter(start);
  const use = reached(g).filter((p) => p.provider.kind !== 'database' && p.link.what);
  const tech = parts.some((n) => n.tech);
  const channels = parts.filter((n) => isChannel(n.kind)).map((c) => {
    const p = provides(g);
    const from = p.filter((x) => x.user.id === c.id), to = p.filter((x) => x.provider.id === c.id);
    const side = (xs: typeof p, who: 'provider' | 'user') => [...new Set(xs.map((x) => `${x[who].name}${x.link.what ? ` (${x.link.what})` : ''}`))].join(', ') || 'nobody on this map';
    const notes = [...new Set([...from, ...to].map((x) => line(x.link.notes)).filter(Boolean))];
    return `- **${c.name}**, a ${NODES[c.kind].word}. Written by ${side(from, 'provider')}. Read by ${side(to, 'user')}.${notes.length ? ` ${notes.join(' ')}` : ''}`;
  });
  const flows = g.flows.filter((f) => f.steps.length);
  const groups = g.nodes.filter((n) => n.kind === 'boundary');
  const notes = g.nodes.filter((n) => n.kind === 'note' && (n.about || n.name !== 'Note'));
  const desc = `How the parts of ${m.name} fit together: ${shown || 'no services yet'}. Use before changing an API, event, message, shared table or anything else that another part relies on, and when planning work across these repos.`;
  return [
    `---\nname: ${skillFolder(m)}\ndescription: ${JSON.stringify(desc.slice(0, 1000))}\n---`,
    `# ${m.name}`, m.about,
    `## Parts\n\n| Name | Kind |${tech ? ' Made with |' : ''} Repo | What it does |\n|---|---|${tech ? '---|' : ''}---|---|\n${parts.map((n) => `| ${cell(n.name)} | ${NODES[n.kind].word.split(',')[0]} |${tech ? ` ${cell(n.tech)} |` : ''} ${cell(where(n))} | ${cell(n.about)} |`).join('\n')}`,
    groups.length ? `## Boundaries\n\n${groups.map((b) => `- ${b.name}${b.about ? ` (${line(b.about)})` : ''}: ${g.nodes.filter((n) => n.inside === b.id && n.kind !== 'note').map((n) => n.name).join(', ') || 'empty'}`).join('\n')}` : '',
    g.links.length ? `## Who talks to whom\n\n${g.links.map((l) => `- ${linkText(l, name)}${l.notes && !isChannel(at.get(l.from)!.kind) && !isChannel(at.get(l.to)!.kind) ? `. ${line(l.notes)}` : ''}`).join('\n')}` : '',
    channels.length ? `## Messages\n\nThese links are asynchronous: the sender does not wait and does not see a failure. Messages that are already waiting still have the old shape, so change readers to accept both forms before you change the sender.\n\n${channels.join('\n')}` : '',
    flows.length ? `## What happens, step by step\n\n${flows.map((f) => `### ${f.name}\n\n${f.steps.map((s, i) => `${i + 1}. ${linkText(g.links.find((l) => l.id === s)!, name)}`).join('\n')}`).join('\n\n')}` : '',
    use.length ? `## Shared contracts\n\nChanging one of these affects the parts listed after it.\n\n${[...new Set(use.map((p) => `- ${p.link.what}, provided by ${p.provider.name}, used by ${p.user.name}${p.through ? ` through ${p.through.name}` : ''}`))].join('\n')}` : '',
    steps.length > 1 ? `## Order for a change that crosses parts\n\nProviders come first, so nothing calls something that does not exist yet. Keep the old form working until every user has moved.\n\n${steps.map((s, i) => `${i + 1}. ${s.map((n) => n.name).join(', ')}`).join('\n')}` : '',
    runs.length ? `## Running it locally\n\n${runs.map((n) => `- ${n.name}: \`${start(n).replace(/`/g, "'")}\`${n.path && !n.run ? ` (starts all of ${repo(n.repoId!)!.name})` : ''}`).join('\n')}` : '',
    m.rules.trim() ? `## Rules\n\n${m.rules.trim()}` : '',
    notes.length ? `## Notes from the drawing\n\n${notes.map((n) => `- ${line([n.name === 'Note' ? '' : n.name, n.about].filter(Boolean).join(': '))}`).join('\n')}` : '',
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

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const same = (a: string, b: string) => !!plain(a) && plain(a) === plain(b);

/** Turns the mapper's reply into a drawing, laid out in columns from callers on the left to providers on the right. */
export function fromScan(j: any): Graph {
  const rs = repos();
  const nodes: MapNode[] = [];
  for (const n of list(j?.nodes)) {
    const name = str(n.name, 80);
    const kind: NodeKind = n.kind in NODES && !isDrawing(n.kind) ? n.kind : 'service';
    if (!name || nodes.some((x) => same(x.name, name))) continue;
    nodes.push(newNode({ kind, name, repoId: rs.find((r) => same(r.name, str(n.repo)))?.id ?? null, path: str(n.path, 300), about: str(n.about, 1000), run: str(n.run, 500), tech: str(n.tech, 80) }));
  }
  const links: MapLink[] = [];
  for (const l of list(j?.links)) {
    const from = nodes.find((n) => same(n.name, str(l.from))), to = nodes.find((n) => same(n.name, str(l.to)));
    const kind: LinkKind = l.kind in LINKS ? l.kind : 'calls';
    if (from && to && from !== to) links.push(newLink({ from: from.id, to: to.id, kind, what: str(l.what, 200), where: str(l.where, 300), protocol: str(l.protocol, 60), notes: str(l.notes, 1000), ...(typeof l.async === 'boolean' ? { async: l.async } : {}), ...(l.both === true ? { dir: 'both' as const } : {}) }));
  }
  const g = clean({ nodes, links });
  arrange(g);
  return g;
}

/** What a new scan found that the map does not show, and the other way round. */
export function compare(now_: Graph, found: Graph): Drift {
  const twin = (n: MapNode, g: Graph) => g.nodes.find((x) => same(x.name, n.name));
  const key = (l: MapLink, g: Graph) => { const at = new Map(g.nodes.map((n) => [n.id, plain(n.name)])); return `${at.get(l.from)}>${at.get(l.to)}`; };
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
  for (const m of mapsFor(repoId)) for (const p of reached(m.graph)) if (p.provider.repoId === repoId && p.user.repoId !== repoId && isCode(p.user.kind)) out.add(p.user.name);
  return [...out];
}
