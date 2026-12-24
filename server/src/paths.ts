import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOME = process.env.FACTORY_HOME || join(homedir(), '.software-factory');
export const DIST = dirname(fileURLToPath(import.meta.url));
export const WORK = join(HOME, 'work');
export const LOGS = join(HOME, 'logs');
export const TMP = join(HOME, 'runs');
export const FILES = join(HOME, 'files');
for (const d of [HOME, WORK, LOGS, TMP, FILES]) mkdirSync(d, { recursive: true, mode: 0o700 });
