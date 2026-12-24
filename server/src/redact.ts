// Best-effort removal of credentials before anything is written to disk or shown on screen.
const PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{16,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];
const ASSIGN = /\b([A-Z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|API_?KEY|PRIVATE_KEY)[A-Z0-9_]*)(["']?\s*[=:]\s*)(["']?)([^\s"'\\]{6,})\3/g;

let known: string[] = [];
export const setKnownSecrets = (values: string[]) => { known = values.filter((v) => v.length >= 6).sort((a, b) => b.length - a.length); };

export function redact(s: string): string {
  if (!s) return s;
  let out = s;
  for (const k of known) if (out.includes(k)) out = out.replaceAll(k, '[secret removed]');
  for (const p of PATTERNS) out = out.replace(p, '[secret removed]');
  return out.replace(ASSIGN, (_m, k, eq, q) => `${k}${eq}${q}[secret removed]${q}`);
}

/** The same, for every string inside an object. */
export function redactDeep<T>(v: T): T {
  if (typeof v === 'string') return redact(v) as T;
  if (Array.isArray(v)) return v.map(redactDeep) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x)])) as T;
  return v;
}
