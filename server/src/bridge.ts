// Where a running agent's permission requests and questions arrive.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { changed, send } from './bus.ts';
import { run as sql } from './db.ts';
import { testTokens } from './doctor.ts';
import { redactDeep } from './redact.ts';
import { liveByToken } from './runner.ts';
import * as store from './store.ts';

export async function readJson(req: IncomingMessage, limit = 5_000_000): Promise<any> {
  let n = 0;
  const parts: Buffer[] = [];
  for await (const c of req) {
    n += c.length;
    if (n > limit) throw new store.UserError('That is too large to send.');
    parts.push(c as Buffer);
  }
  const s = Buffer.concat(parts).toString('utf8');
  return s ? JSON.parse(s) : {};
}

// The exact input is needed to approve a call, so it stays in memory. The database gets a copy without secrets.
const inputs = new Map<number, any>();
const waiters = new Map<number, Set<() => void>>();
const wake = (id: number) => waiters.get(id)?.forEach((f) => f());

/** Handles /bridge/*. Returns false when the request is for something else. */
export async function bridge(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url!, 'http://x');
  if (!url.pathname.startsWith('/bridge/')) return false;
  const json = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); return true; };
  const token = (req.headers.authorization ?? '').replace(/^Bearer /, '');
  const test = testTokens.get(token);
  const l = liveByToken(token);
  if (!test && !l) return json(401, { error: 'This run has ended.' });

  if (url.pathname === '/bridge/ask' && req.method === 'POST') {
    const b = await readJson(req);
    if (test) { test.asked++; return json(200, { id: test.asked }); }
    const { id } = sql('INSERT INTO approvals (run_id, tool, input, created_at) VALUES (?, ?, ?, ?)', l!.runId, b.tool_name, JSON.stringify(redactDeep(b.input ?? {})), store.now());
    inputs.set(id, b.input ?? {});
    store.addEvent(l!.runId, l!.taskId, { type: 'approval', approvalId: id });
    changed(l!.taskId);
    send('notify', { taskId: l!.taskId, title: store.task(l!.taskId)?.title, body: b.tool_name === 'AskUserQuestion' ? 'Has a question for you' : `Wants to use ${b.tool_name}` });
    return json(200, { id });
  }

  if (url.pathname === '/bridge/wait') {
    if (test) return json(200, { decision: { behavior: 'allow' } });
    const id = Number(url.searchParams.get('id'));
    const a = store.approval(id);
    if (!a || a.runId !== l!.runId) return json(404, { error: 'No such request.' });
    if (a.status === 'pending') {
      await new Promise<void>((resolve) => {
        const set = waiters.get(id) ?? new Set();
        waiters.set(id, set);
        const done = () => { clearTimeout(t); set.delete(done); resolve(); };
        const t = setTimeout(done, 25_000);
        set.add(done);
        res.on('close', done);
      });
    }
    const now = store.approval(id)!;
    if (now.status === 'pending') return json(200, { pending: true });
    const input = inputs.get(id);
    if (now.status !== 'allowed') return json(200, { decision: { behavior: 'deny', message: now.answer?.message || 'The person running this said no. Try another way, or stop and explain why this is needed.' } });
    const updatedInput = now.tool === 'AskUserQuestion' ? { questions: input?.questions ?? [], answers: now.answer?.answers ?? {} } : input;
    return json(200, { decision: { behavior: 'allow', updatedInput } });
  }
  return json(404, { error: 'Not found' });
}

export function answer(id: number, o: { allow: boolean; message?: string; answers?: Record<string, string> }) {
  const a = store.approval(id);
  if (!a || a.status !== 'pending') throw new store.UserError('This request is no longer waiting. The run may have ended.');
  sql('UPDATE approvals SET status = ?, answer = ?, resolved_at = ? WHERE id = ?', o.allow ? 'allowed' : 'denied', JSON.stringify({ message: o.message, answers: o.answers }), store.now(), id);
  const run = store.runById(a.runId)!;
  store.feedback({
    taskId: a.taskId, runId: a.runId, repoId: store.task(a.taskId)?.repoId, agentId: run.agentId,
    kind: a.tool === 'AskUserQuestion' ? 'answer' : o.allow ? 'allow' : 'deny',
    text: a.tool === 'AskUserQuestion' ? Object.entries(o.answers ?? {}).map(([q, v]) => `${q}\n${v}`).join('\n\n') : o.message ?? '',
    data: { tool: a.tool, input: a.input },
  });
  wake(id);
  changed(a.taskId);
}
