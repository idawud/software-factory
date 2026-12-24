// npm run doctor [agent id]: the same test as the Agents screen, in a terminal.
import { createServer } from 'node:http';
import { bridge } from './bridge.ts';
import { detect, doctor } from './doctor.ts';
import { setBaseUrl } from './drive.ts';
import * as store from './store.ts';

store.boot();
const only = process.argv[2];
const srv = createServer((req, res) => { void bridge(req, res).then((h) => { if (!h) { res.writeHead(404); res.end(); } }); });
await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
setBaseUrl(`http://127.0.0.1:${(srv.address() as any).port}`);

const mark = { ok: '  ok  ', fail: ' FAIL ', skip: ' skip ', running: '' };
let bad = 0;
for (const a of store.agents()) {
  if (only && a.id !== only) continue;
  console.log(`\n${a.name}`);
  const d = await detect(a);
  if (!only && (!d.found || d.problem)) { console.log(`[ skip ] ${d.problem}`); continue; }
  const ok = await doctor(a, (s) => { if (s.state !== 'running') console.log(`[${mark[s.state]}] ${s.label}${s.detail ? `: ${s.detail.split('\n')[0]}` : ''}`); });
  if (!ok) bad++;
}
srv.close();
process.exit(bad ? 1 : 0);
