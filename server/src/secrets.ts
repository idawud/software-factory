// Secrets you give to runs. They are encrypted in the database with a key that the operating system keeps:
// Windows data protection, the macOS keychain, or the Linux secret service. Without one of those, a private file.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { all, run } from './db.ts';
import { HOME } from './paths.ts';
import { setKnownSecrets } from './redact.ts';

const KEYFILE = join(HOME, 'secret.key');
const exec = (cmd: string, args: string[], input?: string) => {
  const r = spawnSync(cmd, args, { input, encoding: 'utf8', windowsHide: true, timeout: 20_000 });
  return r.status === 0 ? r.stdout.trim() : null;
};
const ps = (script: string, input: string) => exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $d=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${script}($d,$null,'CurrentUser'))`], input);

let cached: { key: Buffer; keeper: string } | null = null;
function master(): { key: Buffer; keeper: string } {
  if (cached) return cached;
  const fresh = randomBytes(32).toString('base64');
  const ok = (b64: string, keeper: string) => (cached = { key: Buffer.from(b64, 'base64'), keeper });
  const saved = existsSync(KEYFILE) ? readFileSync(KEYFILE, 'utf8').trim() : '';
  if (process.env.FACTORY_KEYFILE_ONLY !== '1') {
    if (process.platform === 'win32') {
      if (saved.startsWith('dpapi:')) { const v = ps('Unprotect', saved.slice(6)); if (v) return ok(v, 'Windows'); throw new Error('Windows could not unlock the stored secrets. They can only be read by the Windows user who saved them.'); }
      if (!saved) { const v = ps('Protect', fresh); if (v && ps('Unprotect', v) === fresh) { writeFileSync(KEYFILE, 'dpapi:' + v, { mode: 0o600 }); return ok(fresh, 'Windows'); } }
    } else if (process.platform === 'darwin') {
      const v = exec('security', ['find-generic-password', '-a', 'software-factory', '-s', 'software-factory', '-w']);
      if (v) return ok(v, 'the macOS keychain');
      if (!saved && exec('security', ['add-generic-password', '-a', 'software-factory', '-s', 'software-factory', '-w', fresh]) !== null) return ok(fresh, 'the macOS keychain');
    } else {
      const v = exec('secret-tool', ['lookup', 'app', 'software-factory']);
      if (v) return ok(v, 'the system keyring');
      if (!saved && exec('secret-tool', ['store', '--label=Software Factory', 'app', 'software-factory'], fresh) !== null && exec('secret-tool', ['lookup', 'app', 'software-factory']) === fresh) return ok(fresh, 'the system keyring');
    }
  }
  if (saved.startsWith('dpapi:')) throw new Error('These secrets were saved on Windows and can only be read there.');
  if (saved) return ok(saved, 'a private file');
  writeFileSync(KEYFILE, fresh, { mode: 0o600 });
  try { chmodSync(KEYFILE, 0o600); } catch { /* Windows */ }
  return ok(fresh, 'a private file');
}
export const keeper = () => { try { return master().keeper; } catch (e) { return (e as Error).message; } };

function seal(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', master().key, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
function open(s: string) {
  const b = Buffer.from(s, 'base64');
  const d = createDecipheriv('aes-256-gcm', master().key, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

export interface SecretInfo { name: string; repoIds: number[] | null; forAgent: boolean; createdAt: number }
export const listSecrets = (): SecretInfo[] => all('SELECT name, repo_ids, for_agent, created_at FROM secrets ORDER BY name').map((r) => ({ name: r.name, repoIds: r.repo_ids ? JSON.parse(r.repo_ids) : null, forAgent: !!r.for_agent, createdAt: r.created_at }));

export function saveSecret(s: { name: string; value?: string; repoIds: number[] | null; forAgent: boolean }) {
  const ids = s.repoIds ? JSON.stringify(s.repoIds) : null;
  if (s.value) run('INSERT INTO secrets (name, value, repo_ids, for_agent, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value, repo_ids = excluded.repo_ids, for_agent = excluded.for_agent', s.name, seal(s.value), ids, s.forAgent ? 1 : 0, Date.now());
  else run('UPDATE secrets SET repo_ids = ?, for_agent = ? WHERE name = ?', ids, s.forAgent ? 1 : 0, s.name);
  loadKnown();
}
export function deleteSecret(name: string) { run('DELETE FROM secrets WHERE name = ?', name); loadKnown(); }

/** Values for one repo. The agent itself only gets those you marked for it; setup and checks get them all. */
export function secretEnv(repoId: number, who: 'agent' | 'commands'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of listSecrets()) {
    if (s.repoIds && !s.repoIds.includes(repoId)) continue;
    if (who === 'agent' && !s.forAgent) continue;
    out[s.name] = open(all('SELECT value FROM secrets WHERE name = ?', s.name)[0].value);
  }
  return out;
}

/** Your saved secrets are also removed from logs by exact value, not only by pattern. */
export function loadKnown() {
  try { setKnownSecrets(all('SELECT value FROM secrets').map((r) => open(r.value))); } catch (e) { console.error((e as Error).message); }
}
