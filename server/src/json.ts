/** Finds the JSON object in an agent's reply: the last fenced block, or the last balanced {...}. */
export function extractJson(text: string): any | null {
  const tryParse = (s: string) => { try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : null; } catch { return null; } };
  const blocks = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const b of blocks.reverse()) { const v = tryParse(b.trim()); if (v) return v; }
  for (let end = text.lastIndexOf('}'); end >= 0; end = text.lastIndexOf('}', end - 1)) {
    let depth = 0;
    for (let i = end; i >= 0; i--) {
      if (text[i] === '}') depth++;
      else if (text[i] === '{' && --depth === 0) { const v = tryParse(text.slice(i, end + 1)); if (v) return v; }
    }
    if (text.length - end > 4000) break;
  }
  return null;
}
export const str = (v: unknown, max = 20_000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max));
export const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);
