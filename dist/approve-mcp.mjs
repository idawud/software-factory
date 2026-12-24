import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);

// server/src/approve-mcp.ts
import { createInterface } from "node:readline";
var URL_ = process.env.FACTORY_URL;
var headers = { "content-type": "application/json", "x-factory": "1", authorization: `Bearer ${process.env.FACTORY_TOKEN}` };
var write = (m) => process.stdout.write(JSON.stringify(m) + "\n");
async function ask(args) {
  const r = await fetch(`${URL_}/bridge/ask`, { method: "POST", headers, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`The factory app answered ${r.status}`);
  const { id } = await r.json();
  for (; ; ) {
    const w = await fetch(`${URL_}/bridge/wait?id=${id}`, { headers });
    if (!w.ok) throw new Error(`The factory app answered ${w.status}`);
    const a = await w.json();
    if (!a.pending) return a.decision;
  }
}
createInterface({ input: process.stdin }).on("line", async (line) => {
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    return;
  }
  if (m.id === void 0) return;
  const ok = (result) => write({ jsonrpc: "2.0", id: m.id, result });
  if (m.method === "initialize")
    return ok({ protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "factory", version: "0.1.0" } });
  if (m.method === "ping") return ok({});
  if (m.method === "tools/list")
    return ok({
      tools: [{
        name: "approve",
        description: "Asks the person running the software factory to allow or deny a tool call.",
        inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" }, tool_use_id: { type: "string" } }, required: ["tool_name", "input"] }
      }]
    });
  if (m.method === "tools/call") {
    let decision;
    try {
      decision = await ask(m.params.arguments);
    } catch (e) {
      decision = { behavior: "deny", message: `No answer: ${e.message}` };
    }
    return ok({ content: [{ type: "text", text: JSON.stringify(decision) }] });
  }
  write({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Unknown method" } });
}).on("close", () => process.exit(0));
