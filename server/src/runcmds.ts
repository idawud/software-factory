// Works out how a project is usually started. Every suggestion can be changed.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SKIP = new Set(['node_modules', 'bin', 'obj', 'dist', 'build', 'target', 'vendor', 'venv']);

export const packageManager = (has: (f: string) => boolean) => (has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm');

/** Ways to start the app in a folder, most likely first. */
export function runCommands(p: string, win = process.platform === 'win32'): string[] {
  const has = (f: string) => existsSync(join(p, f));
  const read = (f: string) => { try { return readFileSync(join(p, f), 'utf8'); } catch { return ''; } };
  const names = (dir = p) => { try { return readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
  const out: string[] = [];
  const part = (fn: () => void) => { try { fn(); } catch { /* suggestions only */ } };

  part(() => {
    if (!has('package.json')) return;
    const scripts = JSON.parse(read('package.json')).scripts ?? {};
    const pm = packageManager(has);
    for (const s of ['dev', 'start', 'serve', 'start:dev', 'develop', 'preview']) if (scripts[s]) out.push(s === 'start' && pm !== 'bun' ? `${pm} start` : `${pm} run ${s}`);
  });
  part(() => {
    if (!has('pubspec.yaml')) return;
    out.push(/sdk:\s*flutter/.test(read('pubspec.yaml')) ? 'flutter run' : 'dart run');
  });
  part(() => {
    const gradle = read('build.gradle') + read('build.gradle.kts') + read('app/build.gradle') + read('app/build.gradle.kts');
    const g = has('gradlew') ? (win ? 'gradlew.bat' : './gradlew') : 'gradle';
    if (/org\.springframework\.boot/.test(gradle)) out.push(`${g} bootRun`);
    else if (/["'`(\s]application["'`)\s]/.test(gradle) && !/com\.android\.application/.test(gradle)) out.push(`${g} run`);
  });
  part(() => {
    if (!/spring-boot/.test(read('pom.xml'))) return;
    out.push(`${has('mvnw') ? (win ? 'mvnw.cmd' : './mvnw') : 'mvn'} spring-boot:run`);
  });
  part(() => {
    // A .NET solution can hold several programs. Libraries and tests cannot be started.
    const found: string[] = [];
    const look = (dir: string, rel: string, depth: number) => {
      for (const d of names(dir)) {
        if (d.isFile() && /\.(cs|fs|vb)proj$/.test(d.name)) {
          const x = readFileSync(join(dir, d.name), 'utf8');
          if (!/Microsoft\.NET\.Test\.Sdk/.test(x) && (/Sdk="Microsoft\.NET\.Sdk\.(Web|Worker|BlazorWebAssembly)"/.test(x) || /<OutputType>\s*(Win)?Exe/i.test(x))) found.push(rel ? `${rel}/${d.name}` : '');
        } else if (d.isDirectory() && depth && !SKIP.has(d.name) && !d.name.startsWith('.')) look(join(dir, d.name), rel ? `${rel}/${d.name}` : d.name, depth - 1);
      }
    };
    if (names().some((d) => /\.(slnx?|csproj|fsproj|vbproj)$/.test(d.name))) look(p, '', 3);
    for (const f of found.slice(0, 5)) out.push(f ? `dotnet run --project ${/\s/.test(f) ? `"${f}"` : f}` : 'dotnet run');
  });
  part(() => { if (has('Cargo.toml') && (has('src/main.rs') || /\[\[bin\]\]/.test(read('Cargo.toml')))) out.push('cargo run'); });
  part(() => {
    if (!has('go.mod')) return;
    if (has('main.go')) out.push('go run .');
    for (const d of names(join(p, 'cmd'))) if (d.isDirectory()) out.push(`go run ./cmd/${d.name}`);
  });
  part(() => {
    const deps = read('pyproject.toml') + read('requirements.txt');
    const pre = has('uv.lock') ? 'uv run ' : has('poetry.lock') ? 'poetry run ' : '';
    if (has('manage.py')) return void out.push(`${pre}python manage.py runserver`);
    const file = ['main.py', 'app.py', 'src/main.py', 'app/main.py'].find(has);
    if (!file) return;
    if (/fastapi|starlette/i.test(deps)) out.push(`${pre}uvicorn ${file.replace(/\.py$/, '').replaceAll('/', '.')}:app --reload`);
    else if (/flask/i.test(deps)) out.push(`${pre}flask --app ${file} run`);
    else if (/streamlit/i.test(deps)) out.push(`${pre}streamlit run ${file}`);
    else out.push(`${pre}python ${file}`);
  });
  part(() => { if (has('artisan')) out.push('php artisan serve'); });
  part(() => { if (has('bin/rails')) out.push(win ? 'ruby bin/rails server' : 'bin/rails server'); });
  part(() => { const web = read('Procfile').match(/^web:\s*(.+)$/m); if (web) out.push(web[1].trim()); });
  part(() => { const mk = read('Makefile'); for (const t of ['run', 'dev', 'start', 'serve']) if (new RegExp(`^${t}\\s*:(?!=)`, 'm').test(mk)) out.push(`make ${t}`); });
  part(() => { for (const f of ['start', 'run', 'dev']) { if (win && has(`${f}.cmd`)) out.push(`${f}.cmd`); else if (win && has(`${f}.bat`)) out.push(`${f}.bat`); else if (!win && has(`${f}.sh`)) out.push(`sh ${f}.sh`); } });
  part(() => { if (['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'].some(has)) out.push('docker compose up'); });
  return [...new Set(out)].slice(0, 8);
}
