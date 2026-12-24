// Writes THIRD-PARTY-NOTICES.txt from what really ends up in dist, so the list cannot fall behind.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';
import { build as buildWeb } from 'vite';

/** The package a file belongs to, as the path of its folder: node_modules/react */
const folder = (file) => file.replaceAll('\\', '/').match(/^.*(node_modules\/(?:@[^/]+\/)?[^/]+)/)?.[1];

const server = await build({ entryPoints: ['server/src/index.ts', 'server/src/doctor-cli.ts', 'server/src/approve-mcp.ts'], bundle: true, platform: 'node', format: 'esm', write: false, metafile: true, outdir: 'dist', logLevel: 'error' });
const web = await buildWeb({ root: 'web', logLevel: 'error', build: { write: false } });
const files = [
  ...Object.keys(server.metafile.inputs),
  ...[web].flat().flatMap((o) => o.output).flatMap((c) => (c.type === 'chunk' ? Object.keys(c.modules).filter((m) => c.modules[m].renderedLength) : c.originalFileNames ?? [])),
];

// These packages come without a copy of their licence. They share a repository, and so a licence, with the other one.
const SAME_AS = { 'react-compiler-runtime': 'react' };

const parts = [...new Set(files.map(folder).filter(Boolean))].map((dir) => {
  const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  const from = SAME_AS[p.name] ? join('node_modules', SAME_AS[p.name]) : dir;
  const file = existsSync(from) && readdirSync(from).find((f) => /^licen[cs]e/i.test(f));
  if (!file) throw new Error(`${p.name} is in the app, but its licence text was not found.`);
  return { name: p.name, version: p.version, license: p.license, text: readFileSync(join(from, file), 'utf8').replace(/\r/g, '').trim() };
}).sort((a, b) => a.name.localeCompare(b.name, 'en'));

// Packages with the same licence text share one copy of it.
const groups = new Map();
for (const p of parts) groups.set(p.text, [...(groups.get(p.text) ?? []), p]);
const line = '-'.repeat(78);
const out = [
  'Third-party notices',
  '',
  'Software Factory itself is under the MIT License, in the file LICENSE.',
  'The built app in the folder "dist" also contains the open-source software below.',
  ...[...groups].flatMap(([text, ps]) => ['', line, ...ps.map((p) => `${p.name} ${p.version} (${p.license})`), line, '', text]),
];
writeFileSync('THIRD-PARTY-NOTICES.txt', out.join('\n') + '\n');
console.log(`Notices for ${parts.length} packages`);
