// A stand-in for the model services, so the real claude and codex programs can be tested without an account.
// It speaks just enough of the Anthropic Messages API and the OpenAI Responses API.
import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';

const LOG = process.env.MOCK_LOG;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Decides what the "model" does next from the conversation so far. */
const fence = (o) => 'I read the code first.\n```json\n' + JSON.stringify(o, null, 2) + '\n```';
const roles = {
  Triage: (t) => ({ text: fence({ clear: true, size: /discount|loyalty/i.test(t) ? 'large' : /tiny|typo/i.test(t) ? 'small' : 'medium', needs_spec: /discount|loyalty/i.test(t), needs_design: /screen|page/i.test(t), other_repos: /currency/i.test(t) ? ['billing-service'] : [], reason: 'It touches the price calculation and its tests.' }) }),
  Spec: () => ({ text: '## What changes\nReturning customers get a percentage off their order total.\n\n## Done when\n- The total shows the discount as its own line\n- Totals are rounded half up to two decimals\n- Orders without a discount stay the same\n\n## How\n1. Add `discount.ts` next to `total.ts`\n2. Apply it in `total()` before tax\n\n## Left out\nDiscount codes. They need their own screen.' }),
  Review: () => ({ text: fence({ verdict: 'approve', summary: 'Does what the plan asks. Two small things are worth a look.', findings: [{ severity: 'should', file: 'discount.ts', line: 12, text: 'A discount above 100% gives a negative total. Cap it.' }, { severity: 'nit', file: 'discount.ts', text: 'The name rate would be clearer than r.' }] }) }),
  Foreman: () => ({ text: fence({ reason: 'Billing reads the currency from the orders API, so the API has to offer it first.', tasks: [{ repo: 'orders-api', title: 'Add currency to the order response', details: 'Add a "currency" field, ISO code, to GET /orders/:id. Default to GBP for old orders.', after: [] }, { repo: 'billing-service', title: 'Show the order currency on invoices', details: 'Read "currency" from GET /orders/:id. Fall back to GBP when it is missing.', after: [0] }] }) }),
  Mapper: () => ({ text: fence({ nodes: [{ name: 'site', kind: 'ui', repo: 'site', about: 'Where customers shop' }, { name: 'orders-api', kind: 'service', repo: 'orders-api', about: 'Takes and stores orders', run: 'npm start' }, { name: 'billing-service', kind: 'service', repo: 'billing-service', about: 'Makes invoices', run: 'npm start' }, { name: 'Orders database', kind: 'database', about: 'Orders and customers' }, { name: 'order-placed', kind: 'queue', about: 'One message for each new order' }, { name: 'Stripe', kind: 'external', about: 'Takes payments' }], links: [{ from: 'site', to: 'orders-api', kind: 'calls', what: 'POST /orders', where: 'orders-api/openapi.yaml' }, { from: 'orders-api', to: 'Orders database', kind: 'reads', what: 'orders table' }, { from: 'orders-api', to: 'order-placed', kind: 'sends', what: 'order id and total' }, { from: 'billing-service', to: 'order-placed', kind: 'receives', what: 'order id and total' }, { from: 'billing-service', to: 'orders-api', kind: 'calls', what: 'GET /orders/:id', where: 'orders-api/openapi.yaml' }, { from: 'billing-service', to: 'Stripe', kind: 'calls', what: 'charges' }] }) }),
  Debugger: () => ({ text: fence({ found: false, sure: 'low', title: '', cause: '', evidence: [], ruled_out: ['The date format'], next: 'Attach the log of the last failed order.' }) }),
  Coach: (t) => ({ text: fence({ proposals: [{ target: 'role:implement', title: 'Put tests next to the code', why: 'You moved or asked for tests beside the file three times.', evidence: [...t.matchAll(/^\[(\d+)\]/gm)].map((m) => Number(m[1])).slice(-3), text: 'Follow the conventions of the surrounding code. Keep the change as small as the task allows and do not tidy unrelated code.\nAdd or update tests for the behaviour you change, and run them. Put each test file next to the file it tests.' }] }) }),
  Scorer: (t) => ({ text: fence({ score: /attempt/.test(t) ? 0.82 : 0.74, reason: 'Correct, with one missing edge case.' }) }),
};

export function plan(last, history, lastIsTool) {
  const role = last.match(/^Your role: (\w+)/)?.[1];
  const task = last.match(/# Task\n([\s\S]*?)(?=\n# |$)/)?.[1] ?? '';
  if (role === 'Design') return { write: ['.factory/design/option-1.html', '<title>List first</title><style>body{font:16px sans-serif;padding:24px}li{padding:12px;border-bottom:1px solid #ddd}</style><h1>Your rewards</h1><ul><li>10% off your next order</li><li>Free delivery until Friday</li></ul>'] };
  if (role && role !== 'Implement') return roles[role](role === 'Coach' || role === 'Scorer' ? last : task);
  if (lastIsTool) return { text: `Done. I made the change and nothing else needs your attention.` };
  if (/Remember the word/.test(last)) return { text: 'READY' };
  if (/Which word did I ask/.test(last)) return { text: /lathe/.test(history) ? 'lathe' : 'I do not know' };
  if (/Create a file called made-by-agent/.test(last)) return { write: ['made-by-agent.txt', 'ok\n'] };
  const sh = last.match(/Run exactly this shell command once: (.+)/);
  if (sh) return { shell: sh[1] };
  if (/Count slowly/.test(last)) return { slow: true };
  if (/ask me which/i.test(last)) return { ask: true };
  if (/leave a question/i.test(last)) return { text: 'I looked at the code.\nQUESTION: Should prices include tax?' };
  if (/break the model/i.test(last)) return { status: 400 };
  const f = [...last.matchAll(/add `?([\w./-]+\.\w+)/gi)].at(-1);
  return f ? { write: [f[1], `// ${last.split('\n')[1] ?? 'made by the stand-in model'}\n`] } : { text: 'There was nothing to change.' };
}

const text = (c) => (typeof c === 'string' ? c : (c ?? []).map((b) => b.text ?? b.input_text ?? (typeof b.content === 'string' ? b.content : text(b.content)) ?? '').join('\n'));

async function anthropic(b, res) {
  const msgs = b.messages.filter((m) => m.role === 'user');
  const lastMsg = msgs.at(-1); // the program may add its own system messages after yours
  const lastIsTool = Array.isArray(lastMsg.content) && lastMsg.content.some((x) => x.type === 'tool_result');
  const userText = text(Array.isArray(lastMsg.content) ? lastMsg.content.filter((x) => x.type === 'text') : lastMsg.content).replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
  const p = plan(userText, msgs.map((m) => text(m.content)).join('\n'), lastIsTool);
  if (p.status) { res.writeHead(p.status, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'The stand-in model refused this request.' } })); }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const ev = (type, d) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
  ev('message_start', { message: { id: 'msg_' + Math.random().toString(36).slice(2), type: 'message', role: 'assistant', model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } });
  const tool = (name, input) => {
    ev('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 'toolu_' + Math.random().toString(36).slice(2), name, input: {} } });
    ev('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } });
  };
  let stop = 'tool_use';
  const names = (b.tools ?? []).map((t) => t.name);
  if (p.write && names.includes('write')) tool('write', { filePath: `${globalThis.CWD(b)}/${p.write[0]}`, content: p.write[1] }); // OpenCode
  else if (p.write) tool('Write', { file_path: `${globalThis.CWD(b)}/${p.write[0]}`, content: p.write[1] });
  else if (p.shell) tool('Bash', { command: p.shell, description: 'Run the command' });
  else if (p.ask) tool('AskUserQuestion', { questions: [{ question: 'Which colour should the button be?', header: 'Colour', multiSelect: false, options: [{ label: 'Blue', description: 'Matches the header' }, { label: 'Green', description: 'Matches the logo' }] }] });
  else {
    stop = 'end_turn';
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
    if (p.slow) for (let i = 1; i <= 100 && !res.destroyed; i++) { ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: `${i}\n` } }); await sleep(300); }
    else ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: p.text } });
  }
  ev('content_block_stop', { index: 0 });
  ev('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 50 } });
  ev('message_stop', {});
  res.end();
}
// Claude Code tells the model its working directory in the system prompt or in a reminder.
globalThis.CWD = (b) => (JSON.stringify(b.system ?? '') + JSON.stringify(b.messages)).match(/[Ww]orking directory: ([^\\"\n]+)/)?.[1]?.trim() ?? '/tmp';

/** Codex wraps attached pictures in tags of their own. */
const plain = (c) => text(c).replace(/<\/?image[^>]*>\s*/g, '').trim();

async function openai(b, res) {
  const items = Array.isArray(b.input) ? b.input : [{ role: 'user', content: b.input }];
  const last = items.at(-1);
  const lastIsTool = /_output$/.test(last.type ?? '');
  const users = items.filter((i) => i.role === 'user').map((i) => plain(i.content)).filter((t) => !t.startsWith('<'));
  const p = plan(users.at(-1) ?? '', users.join('\n'), lastIsTool);
  if (LOG) appendFileSync(LOG, JSON.stringify({ tools: (b.tools ?? []).map((t) => t.name ?? t.type) }) + '\n');
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const ev = (type, d) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
  const id = 'resp_' + Math.random().toString(36).slice(2);
  ev('response.created', { response: { id } });
  const shell = p.shell ?? (p.write ? `printf '%s' ${JSON.stringify(p.write[1]).replace(/\\n/g, '\n')} > ${p.write[0]}` : null);
  let item;
  if (shell) {
    const names = (b.tools ?? []).map((t) => t.name);
    const call_id = 'call_' + Math.random().toString(36).slice(2);
    item = names.includes('exec_command') ? { type: 'function_call', call_id, name: 'exec_command', arguments: JSON.stringify({ cmd: shell }) }
      : names.includes('shell_command') ? { type: 'function_call', call_id, name: 'shell_command', arguments: JSON.stringify({ command: shell }) }
      : { type: 'function_call', call_id, name: names.find((n) => /shell/.test(n)) ?? 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', shell] }) };
  } else item = { type: 'message', role: 'assistant', id: 'msg_' + id, content: [{ type: 'output_text', text: p.text ?? 'counting' }] };
  if (p.slow) for (let i = 1; i <= 100 && !res.destroyed; i++) { res.write(': wait\n\n'); await sleep(300); }
  ev('response.output_item.done', { item });
  ev('response.completed', { response: { id, usage: { input_tokens: 1200, input_tokens_details: { cached_tokens: 0 }, output_tokens: 40, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 1240 } } });
  res.end();
}

export function startMock(port = 0) {
  const srv = createServer(async (req, res) => {
    let s = '';
    for await (const c of req) s += c;
    if (LOG) appendFileSync(LOG, `${req.method} ${req.url}\n`);
    if (/\/messages\/count_tokens/.test(req.url)) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"input_tokens":100}'); }
    if (req.method === 'POST' && /\/messages/.test(req.url)) return anthropic(JSON.parse(s), res);
    if (req.method === 'POST' && /\/responses/.test(req.url)) return openai(JSON.parse(s), res);
    // Just enough of Ollama for "codex --oss"
    if (req.url === '/api/tags') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"models":[{"name":"gpt-oss:20b","model":"gpt-oss:20b"}]}'); }
    if (req.url === '/api/version') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"version":"0.99.0"}'); }
    if (/\/v1\/models/.test(req.url)) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"object":"list","data":[{"id":"gpt-oss:20b","object":"model"}]}'); }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"error":{"message":"not found"}}');
  });
  return new Promise((r) => srv.listen(port, process.env.MOCK_HOST ?? '127.0.0.1', () => r({ port: srv.address().port, close: () => { srv.closeAllConnections(); srv.close(); } })));
}
if (process.argv[2]) startMock(Number(process.argv[2])).then((m) => console.log('stand-in model on port', m.port));
