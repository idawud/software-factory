import type { ServerResponse } from 'node:http';

const clients = new Set<ServerResponse>();
export function addClient(res: ServerResponse) {
  clients.add(res);
  res.on('close', () => clients.delete(res));
}
export function send(type: string, data: unknown = {}) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
}
setInterval(() => { for (const c of clients) c.write(': keep-alive\n\n'); }, 20_000).unref();
/** Tell open screens that something changed, so they reload what they show. */
export const changed = (taskId?: number) => send('changed', { taskId });
